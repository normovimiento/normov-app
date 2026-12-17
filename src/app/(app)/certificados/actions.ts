'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { encolar } from '@/lib/sheets/cola';
import { publicarCertificado } from '@/lib/sheets/cert-planilla';
import { certNo, fecha as fechaCorta } from '@/lib/format';

const SIN_PERMISO = 'No tenés permiso para cargar en Certificados.';

export interface RemitoDisponible {
  remito_id: string; numero: string; fecha: string; cantidad: number; precio: number;
}

export async function buscarRemitos(clienteId: string, desde: string, hasta: string, incluirSinNumero = false): Promise<{ rows: RemitoDisponible[]; error: string | null }> {
  const acceso = await getAcceso();
  if (!acceso?.puedeEscribir('certificados')) return { rows: [], error: SIN_PERMISO };
  if (!clienteId || !desde || !hasta) return { rows: [], error: 'Elegí cliente y fechas.' };
  const supabase = await createClient();
  let query = supabase
    .from('v_remitos_estado')
    .select('id,numero,fecha,cantidad,precio')
    .eq('cliente_id', clienteId).gte('fecha', desde).lte('fecha', hasta).is('cert_numero', null);
  // Los viajes sin número propio se guardan con una clave interna "SR-…" (ver lib/sheets/importar.ts);
  // por defecto no se ofrecen para certificar, salvo que se pidan explícitamente.
  if (!incluirSinNumero) query = query.not('numero', 'like', 'SR-%');
  const { data, error } = await query.order('fecha', { ascending: true }).limit(2000);
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []).map((r) => ({ remito_id: r.id, numero: r.numero, fecha: r.fecha, cantidad: r.cantidad, precio: r.precio })), error: null };
}

export interface ItemPayload {
  remito_id: string | null; remito_numero: string; fecha: string; cantidad: number; precio: number; total: number; origen: 'planilla' | 'manual';
}
export interface CrearCertificadoPayload {
  clienteId: string; desde: string; hasta: string; unidad: 'm3' | 't' | 'h'; emision: string; items: ItemPayload[];
}

export async function guardarCertificado(p: CrearCertificadoPayload): Promise<{ error: string | null; numero: number | null; aviso?: string | null }> {
  const acceso = await getAcceso();
  if (!acceso?.puedeEscribir('certificados')) return { error: SIN_PERMISO, numero: null };
  if (!p.clienteId || !p.desde || !p.hasta || !p.emision) return { error: 'Faltan datos del certificado.', numero: null };
  if (!p.items.length) return { error: 'Agregá al menos un remito.', numero: null };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('crear_certificado', {
    p_cliente_id: p.clienteId, p_desde: p.desde, p_hasta: p.hasta, p_unidad: p.unidad, p_emision: p.emision, p_items: p.items,
  });

  if (error) {
    if (error.code === '23505') {
      // Postgres informa la clave en `details` (a veces en `message`). Los viajes de la planilla se identifican por
      // remito_id; los agregados a mano, por (remito_numero, fecha).
      const texto = `${error.message} ${error.details ?? ''}`;
      const porId = texto.match(/\(remito_id\)=\(([0-9a-f-]{36})\)/i);
      const porNum = texto.match(/\(remito_numero, fecha\)=\(([^,]+), ([^)]+)\)/);
      const item = porId ? p.items.find((i) => i.remito_id === porId[1]) : null;
      const detalle = item ? `El remito ${item.remito_numero} del ${item.fecha}` : porNum ? `El remito ${porNum[1]} del ${porNum[2]}` : 'Uno de estos remitos';
      return { error: `${detalle} ya está en otro certificado vigente. Quitalo y guardá de nuevo.`, numero: null };
    }
    return { error: error.message, numero: null };
  }
  // Además de la base, se publica en la Planilla NORMOV 2026 (REGISTRO CERTIFICADOS, CERT_ITEMS y estado de los viajes).
  const cert = data as { id: string; numero: number } | null;
  const aviso = cert ? await publicarCertificado(supabase, cert.id, acceso.nombre || acceso.email) : null;
  revalidatePath('/certificados');
  return { error: null, numero: cert?.numero ?? null, aviso };
}

const hoyAR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Tucuman' });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refrescar = (id: string) => { revalidatePath('/certificados'); revalidatePath(`/certificados/${id}`); revalidatePath('/clientes'); };

export async function setEstado(id: string, estado: 'pendiente' | 'aprobado' | 'anulado'): Promise<{ error: string | null; aviso?: string | null }> {
  const acceso = await getAcceso();
  if (!acceso?.puedeEscribir('certificados')) return { error: SIN_PERMISO };
  if (estado === 'aprobado' && !acceso.esAdmin) return { error: 'Solo un administrador puede aprobar certificados.' };
  const supabase = await createClient();
  // Antes de la migración 0020 no existe la columna origen: se sigue como certificado propio de la app.
  const previo = await supabase.from('certificados').select('numero,origen,planilla_pendiente').eq('id', id).maybeSingle();
  const cert = (previo.error ? (await supabase.from('certificados').select('numero,origen').eq('id', id).maybeSingle()).data : previo.data) as
    { numero: number; origen: string; planilla_pendiente?: boolean } | null;
  // Recién armado en la app: hasta que la planilla le dé su N°, aprobarlo o anularlo no llegaría a la planilla ni a NORMOV Diego.
  if (cert?.planilla_pendiente) return { error: 'Se está publicando en la planilla (tarda hasta 5 minutos). Esperá a que tome su N° de la planilla y probá de nuevo.' };
  const deLaPlanilla = cert?.origen === 'planilla';
  if (deLaPlanilla && estado === 'pendiente') return { error: 'La planilla no permite volver a pendiente: anulalo y emití uno nuevo.' };
  const { data, error } = await supabase.from('certificados').update({ estado }).eq('id', id).select('id');
  refrescar(id);
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'No se pudo modificar el certificado (¿ya no existe o no tenés permiso?).' };
  let aviso: string | null = null;
  if (deLaPlanilla && cert) {
    aviso = await encolar(supabase, 'certEstado', {
      numero: cert.numero, estado: estado === 'aprobado' ? 'Aprobado' : 'Anulado', fecha: hoyAR(), autor: acceso.nombre || acceso.email,
    });
  }
  return { error: null, aviso };
}

export interface CobroInput { certificadoId: string; monto: number; fecha: string; forma: 'efectivo' | 'transferencia' | 'cheque' | 'especie'; cheque: string; nota: string }

/** Cobro parcial o total de un certificado aprobado. Queda como cobranza en la app y, si el certificado es de la planilla,
 *  se copia como Haber en Cta Cte Clientes con el texto que la planilla usa para marcarlo Pagado sola. */
export async function cobrarCertificado(c: CobroInput): Promise<{ error: string | null; aviso?: string | null }> {
  const acceso = await getAcceso();
  if (!acceso?.puedeEscribir('clientes')) return { error: 'Para registrar cobros necesitás permiso de carga en Saldos de clientes.' };
  if (!UUID.test(c.certificadoId) || !/^\d{4}-\d{2}-\d{2}$/.test(c.fecha)) return { error: 'Datos inválidos.' };
  const monto = Math.round(c.monto * 100) / 100;
  if (!(monto > 0)) return { error: 'El monto cobrado tiene que ser mayor a cero.' };
  const supabase = await createClient();
  const { data, error: errCert } = await supabase.from('certificados')
    .select('numero,emision,cliente_id,origen,cliente_planilla,unidad_negocio,clientes(razon_social)').eq('id', c.certificadoId).maybeSingle();
  if (errCert) return { error: /column/.test(errCert.message) ? 'Falta correr la migración 0020_registro_certificados.sql en Supabase.' : errCert.message };
  if (!data) return { error: 'No se encontró el certificado.' };
  const cert = data as unknown as { numero: number; emision: string; cliente_id: string; origen: string; cliente_planilla: string | null; unidad_negocio: string | null; clientes: { razon_social: string } | null };
  const autor = acceso.nombre || acceso.email;
  const { error } = await supabase.rpc('registrar_cobranza', {
    p_cliente: cert.cliente_id, p_fecha: c.fecha, p_monto: monto, p_medio: c.forma, p_obs: c.nota,
    p_imputaciones: [{ certificado_id: c.certificadoId, monto }], p_autor: autor,
  });
  if (error) return { error: error.message };
  let aviso: string | null = null;
  if (cert.origen === 'planilla') {
    const comp = `Certificado N° ${certNo(cert.numero)}`;
    const mueve = c.forma === 'efectivo' || c.forma === 'transferencia';
    aviso = await encolar(supabase, 'cliente', {
      fecha: c.fecha, cliente: cert.cliente_planilla || cert.clientes?.razon_social || '', unidad: cert.unidad_negocio ?? '',
      comprobante: comp, detalle: `Cobro del ${comp}`, debe: '', haber: monto,
      forma: c.forma.charAt(0).toUpperCase() + c.forma.slice(1), cheque: c.cheque.trim(), fechaCobro: mueve ? c.fecha : '',
      obs: `Cobra ${comp} del ${fechaCorta(cert.emision)}${c.nota.trim() ? ` · ${c.nota.trim()}` : ''}`, autor,
    });
  }
  refrescar(c.certificadoId);
  revalidatePath('/caja');
  return { error: null, aviso };
}

/** Certificados armados en la app antes de que se publicaran solos: se mandan a la planilla a pedido. */
export async function publicarEnPlanilla(id: string): Promise<{ error: string | null; aviso?: string | null }> {
  const acceso = await getAcceso();
  if (!acceso?.puedeEscribir('certificados')) return { error: SIN_PERMISO };
  if (!UUID.test(id)) return { error: 'Datos inválidos.' };
  const supabase = await createClient();
  const { data } = await supabase.from('certificados').select('estado,origen,planilla_pendiente').eq('id', id).maybeSingle();
  const c = data as { estado: string; origen: string; planilla_pendiente: boolean } | null;
  if (!c) return { error: 'No se encontró el certificado (¿falta correr la migración 0042?).' };
  if (c.origen === 'planilla' || c.planilla_pendiente) return { error: 'Ya está publicado (o publicándose) en la planilla.' };
  if (c.estado !== 'pendiente') return { error: 'Solo se publican certificados pendientes de aprobación.' };
  const aviso = await publicarCertificado(supabase, id, acceso.nombre || acceso.email);
  refrescar(id);
  return aviso ? { error: aviso } : { error: null };
}
