'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { encolar } from '@/lib/sheets/cola';
import { sha, partesMov, siguienteLibre } from '@/lib/sheets/claves';
import { clean } from '@/lib/sheets/parsers';
import { fecha as fmtFecha } from '@/lib/format';

type Res = { error: string | null; aviso?: string | null; mensaje?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (n: number) => Math.round(n * 100) / 100;
const msgDb = (m: string) => (/does not exist|schema cache|Could not find/i.test(m)
  ? 'Falta correr la migración 0029_liquidaciones_proveedor.sql en Supabase.' : m);
const refrescar = () => { revalidatePath('/cobros-pagos'); revalidatePath('/proveedores'); revalidatePath('/cargar'); };

/** Source hash igual al que calcula el sync para esa fila de Cta Cte Proveedores, así no se duplica cuando vuelve de la planilla. */
async function hashLibre(supabase: Awaited<ReturnType<typeof createClient>>, m: Parameters<typeof partesMov>[0]) {
  const base = sha(partesMov(m));
  const { data } = await supabase.from('movimientos_proveedor').select('source_hash').like('source_hash', `${base}:%`);
  return siguienteLibre(base, (data ?? []).map((r) => r.source_hash as string));
}

export interface LiquidarInput {
  proveedor: string; desde: string; hasta: string; fecha: string; remitos: string[]; factura: string; obs: string; yaEnPlanilla: boolean;
}

/** Marca los viajes como liquidados al proveedor y carga la compra (Debe) por su costo de material. */
export async function liquidar(p: LiquidarInput): Promise<Res> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('proveedores') || !a.puedeVer('viajes')) return { error: 'Para liquidar viajes necesitás cargar en Saldos de proveedores y ver Viajes.' };
  const proveedor = clean(p.proveedor);
  if (!proveedor) return { error: 'Elegí o escribí el proveedor.' };
  if (![p.desde, p.hasta, p.fecha].every((d) => ISO.test(d))) return { error: 'Fechas inválidas.' };
  const ids = [...new Set(p.remitos)].filter((id) => UUID.test(id));
  if (!ids.length) return { error: 'Marcá al menos un viaje.' };

  const supabase = await createClient();
  const { data: viajes, error: e1 } = await supabase.from('remitos').select('id,fecha,costo,materiales(nombre)').in('id', ids);
  if (e1) return { error: e1.message };
  if ((viajes ?? []).length !== ids.length) return { error: 'Algún viaje ya no existe. Recargá la página.' };
  const total = r2((viajes ?? []).reduce((s, v) => s + Number(v.costo), 0));
  const fechas = (viajes ?? []).map((v) => v.fecha as string).sort();
  const desde = fechas[0] < p.desde ? fechas[0] : p.desde;
  const materiales = [...new Set((viajes ?? []).map((v) => (v.materiales as unknown as { nombre: string } | null)?.nombre).filter(Boolean))];

  const prov = await supabase.from('proveedores').upsert({ nombre: proveedor }, { onConflict: 'nombre' }).select('id').single();
  if (prov.error || !prov.data) return { error: prov.error?.message ?? 'No se pudo guardar el proveedor.' };

  const detalle = `Material ${ids.length} viaje${ids.length === 1 ? '' : 's'} del ${fmtFecha(desde).slice(0, 5)} al ${fmtFecha(p.hasta).slice(0, 5)}`;
  const factura = clean(p.factura), obs = clean(p.obs);
  const mov = { centro: 'Cantera', rubro: 'Compras de Material', subrubro: materiales.length === 1 ? materiales[0] : 'Varios', detalle, factura, obs, unidad: '' };
  const source_hash = p.yaEnPlanilla ? null
    : await hashLibre(supabase, { fecha: p.fecha, proveedor, detalle, factura, debe: total, haber: 0, forma: '', cheque: '' });

  const { data, error } = await supabase.rpc('crear_liquidacion', {
    p_proveedor_id: prov.data.id, p_desde: desde, p_hasta: p.hasta, p_fecha: p.fecha, p_remitos: ids, p_total: total,
    p_sin_movimiento: p.yaEnPlanilla, p_obs: obs, p_mov: p.yaEnPlanilla ? null : { ...mov, source_hash }, p_autor: a.nombre || a.email,
  });
  if (error) return { error: msgDb(error.message) };
  const numero = (data as { numero: number } | null)?.numero;
  let aviso: string | null = null;
  if (!p.yaEnPlanilla) {
    aviso = await encolar(supabase, 'proveedor', {
      fecha: p.fecha, proveedor, unidad: '', centro: mov.centro, rubro: mov.rubro, subrubro: mov.subrubro, detalle, factura,
      debe: total, haber: '', forma: '', cheque: '', obs: `Liquidación N° ${numero}${obs ? ` · ${obs}` : ''}`, autor: a.nombre, fechaCobro: '',
    });
  }
  refrescar();
  return { error: null, aviso, mensaje: `Liquidación N° ${numero} cargada: ${ids.length} viajes a ${proveedor}.` };
}

export interface PagoInput { liquidacionId: string; monto: number; fecha: string; forma: string; cheque: string; fechaPago: string; obs: string }

/** Pago (Haber) imputado a una liquidación. Se copia a Cta Cte Proveedores de la planilla. */
export async function pagarLiquidacion(p: PagoInput): Promise<Res> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('proveedores')) return { error: 'No tenés permiso para cargar pagos a proveedores.' };
  if (!UUID.test(p.liquidacionId) || !ISO.test(p.fecha) || (p.fechaPago && !ISO.test(p.fechaPago))) return { error: 'Datos inválidos.' };
  const monto = r2(p.monto);
  if (!(monto > 0)) return { error: 'El monto pagado tiene que ser mayor a cero.' };
  const supabase = await createClient();
  const { data: liq, error: e1 } = await supabase.from('v_liquidaciones').select('numero,proveedor').eq('id', p.liquidacionId).maybeSingle();
  if (e1) return { error: msgDb(e1.message) };
  if (!liq) return { error: 'No se encontró la liquidación.' };
  const { data: compra } = await supabase.from('movimientos_proveedor').select('detalle,centro_costo,rubro,subrubro,nro_factura')
    .eq('liquidacion_id', p.liquidacionId).gt('debe', 0).limit(1).maybeSingle();
  const forma = clean(p.forma), cheque = forma.toLowerCase() === 'cheque' ? clean(p.cheque) : '';
  const fechaPago = p.fechaPago || (forma.toLowerCase() === 'cheque' ? '' : p.fecha);
  const detalle = (compra?.detalle as string | null) ?? `Liquidación N° ${liq.numero}`;
  const source_hash = await hashLibre(supabase, { fecha: p.fecha, proveedor: liq.proveedor, detalle, factura: '', debe: 0, haber: monto, forma, cheque });
  const obs = clean(p.obs);
  const { error } = await supabase.rpc('pagar_liquidacion', {
    p_liq: p.liquidacionId, p_fecha: p.fecha, p_monto: monto, p_forma: forma, p_cheque: cheque, p_fecha_pago: fechaPago || null,
    p_obs: obs, p_source_hash: source_hash, p_autor: a.nombre || a.email,
  });
  if (error) return { error: msgDb(error.message) };
  const aviso = await encolar(supabase, 'proveedor', {
    fecha: p.fecha, proveedor: liq.proveedor, unidad: '', centro: compra?.centro_costo ?? '', rubro: compra?.rubro ?? '', subrubro: compra?.subrubro ?? '',
    detalle, factura: '', debe: '', haber: monto, forma, cheque, obs: `Pago liquidación N° ${liq.numero}${obs ? ` · ${obs}` : ''}`,
    autor: a.nombre, fechaCobro: fechaPago,
  });
  refrescar();
  return { error: null, aviso };
}

export async function anularLiquidacion(id: string): Promise<Res> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('proveedores')) return { error: 'No tenés permiso para anular liquidaciones.' };
  if (!UUID.test(id)) return { error: 'Liquidación inválida.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('anular_liquidacion', { p_liq: id });
  if (error) return { error: msgDb(error.message) };
  refrescar();
  return { error: null };
}

export async function anularPago(movId: string): Promise<Res> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('proveedores')) return { error: 'No tenés permiso para anular pagos.' };
  if (!UUID.test(movId)) return { error: 'Pago inválido.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('anular_pago_liquidacion', { p_mov: movId });
  if (error) return { error: msgDb(error.message) };
  refrescar();
  return { error: null };
}

// ───────────── liberar deuda hasta una fecha ─────────────
export interface CorteInput {
  tipo: 'cobro' | 'pago';
  /** cobro: id del cliente · pago: nombre de la cantera · null: todos */
  clave: string | null; nombre: string | null; hasta: string; nota: string; viajes: number; importe: number;
}
const MOD_CORTE = { cobro: 'certificados', pago: 'proveedores' } as const;
const msgCorte = (m: string) => (/cortes_deuda|schema cache|does not exist|Could not find/i.test(m) ? 'Falta correr la migración 0031_cortes_deuda.sql en Supabase.' : m);

/** Da por saldado todo lo anterior a `hasta` (inclusive): esos viajes dejan de aparecer para cobrar o pagar. No borra nada. */
export async function liberarDeuda(c: CorteInput): Promise<Res> {
  const a = await getAcceso();
  if (c.tipo !== 'cobro' && c.tipo !== 'pago') return { error: 'Datos inválidos.' };
  if (!a?.puedeEscribir(MOD_CORTE[c.tipo])) return { error: 'No tenés permiso para liberar deuda en esta sección.' };
  if (!ISO.test(c.hasta)) return { error: 'Elegí la fecha hasta la que se libera.' };
  if (c.tipo === 'cobro' && c.clave !== null && !UUID.test(c.clave)) return { error: 'Cliente inválido.' };
  const supabase = await createClient();
  const { error } = await supabase.from('cortes_deuda').insert({
    tipo: c.tipo, clave: c.clave ? c.clave.trim() : null, nombre: c.nombre ? clean(c.nombre) : null, hasta: c.hasta,
    viajes: Math.max(0, Math.round(c.viajes)) || 0, importe: r2(c.importe) || 0, nota: clean(c.nota) || null,
    autor: a.nombre || a.email, creado_por: a.userId,
  });
  if (error) return { error: msgCorte(error.message) };
  revalidatePath('/cobros-pagos');
  return { error: null };
}

export async function deshacerCorte(id: string): Promise<Res> {
  const a = await getAcceso();
  if (!a || !UUID.test(id)) return { error: 'Corte inválido.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('cortes_deuda').update({ anulado: true }).eq('id', id).select('id');
  if (error) return { error: msgCorte(error.message) };
  if (!data?.length) return { error: 'No se pudo deshacer (¿ya estaba deshecho o no tenés permiso?).' };
  revalidatePath('/cobros-pagos');
  return { error: null };
}
