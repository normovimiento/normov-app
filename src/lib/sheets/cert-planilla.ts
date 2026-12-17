/* Publicar en la Planilla NORMOV 2026 un certificado armado en la app (cola tipo 'certificado', migración 0042). Solo servidor.
   El Apps Script (app-a-planilla) le da el próximo N° de la planilla, escribe REGISTRO CERTIFICADOS, CERT_ITEMS y marca sus
   viajes en PRINCIPAL; al confirmar, la app renumera el certificado con ese N° y pasa a tratarlo como uno de la planilla. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { encolar } from './cola';

const UNIDAD: Record<string, string> = { m3: 'm³', t: 'tn', h: 'h' };

interface CertFila {
  id: string; numero: number; emision: string; desde: string; hasta: string; unidad: string; cantidad: number; total: number; origen?: string;
  clientes: { razon_social: string } | null;
  certificado_items: {
    remito_numero: string; fecha: string; cantidad: number; precio: number; total: number;
    remitos: { id_viaje: string | null; obras: { nombre: string } | null; materiales: { nombre: string } | null } | null;
  }[];
}

/** Deja el certificado en la cola de la planilla. Devuelve un aviso (texto) si no se pudo; null si quedó en camino. */
export async function publicarCertificado(db: Pick<SupabaseClient, 'from'>, certId: string, autor: string): Promise<string | null> {
  const { data, error } = await db.from('certificados')
    .select('id,numero,emision,desde,hasta,unidad,cantidad,total,origen,clientes(razon_social),certificado_items(remito_numero,fecha,cantidad,precio,total,remitos(id_viaje,obras(nombre),materiales(nombre)))')
    .eq('id', certId).maybeSingle();
  if (error || !data) return `No se pudo preparar el certificado para la planilla (${error?.message ?? 'no se encontró'}).`;
  const c = data as unknown as CertFila;
  if (c.origen === 'planilla') return null; // ya está en la planilla
  const cliente = c.clientes?.razon_social ?? '';
  const unidad = UNIDAD[c.unidad] ?? c.unidad;
  const items = [...c.certificado_items]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.remito_numero.localeCompare(b.remito_numero, undefined, { numeric: true }))
    .map((i) => ({
      idViaje: i.remitos?.id_viaje ?? '',
      fecha: i.fecha,
      // los viajes sin número propio se guardan con una clave interna "SR-…": en la planilla van sin remito
      remito: i.remito_numero.startsWith('SR-') ? '' : i.remito_numero,
      obra: i.remitos?.obras?.nombre ?? '',
      material: i.remitos?.materiales?.nombre ?? '',
      cantidad: Number(i.cantidad), unidad, precio: Number(i.precio), importe: Number(i.total), razon: cliente,
    }));

  const aviso = await encolar(db, 'certificado', {
    certId: c.id, numeroApp: c.numero, emision: c.emision, cliente, desde: c.desde, hasta: c.hasta, unidad,
    neto: Number(c.total), total: Number(c.total), viajes: items.length, cantidad: Number(c.cantidad), autor, items,
  });
  // sin la 0042 la cola rechaza el tipo (por el check o por la política): encolar() lo atribuiría a la 0019
  if (aviso) return /0019|check constraint|row-level security/i.test(aviso)
    ? 'Falta correr la migración 0042_publicar_certificados.sql para que se publique en la planilla.' : aviso;
  // Si la columna todavía no existe (falta la 0042) la cola tampoco acepta el tipo: no se llega acá.
  await db.from('certificados').update({ planilla_pendiente: true }).eq('id', c.id);
  return null;
}
