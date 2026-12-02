/* Lo que falta cobrar o pagar por viajes, con el mismo criterio que la sección Cobros y pagos:
   un viaje está pendiente de cobro si no está en un certificado vigente, y pendiente de pago si tiene costo y no está en una
   liquidación vigente. En los dos casos, salvo que una liberación de deuda (cortes_deuda) cubra su fecha. Solo servidor. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/fetch-all';

export interface Pendiente { viajes: number; importe: number; desde: string | null }
const vacio = (): Pendiente => ({ viajes: 0, importe: 0, desde: null });
const sumar = (p: Pendiente, importe: number, fecha: string) => {
  p.viajes++; p.importe += importe;
  if (!p.desde || fecha < p.desde) p.desde = fecha;
};

/** Normaliza un nombre para emparejar cantera con proveedor (sin tildes, mayúsculas ni espacios de más). */
export const normNombre = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

async function cortes(db: SupabaseClient, tipo: 'cobro' | 'pago') {
  const { data } = await db.from('cortes_deuda').select('clave,hasta').eq('tipo', tipo).eq('anulado', false);
  const hasta = new Map<string | null, string>();
  for (const c of data ?? []) {
    const k = c.clave as string | null, h = c.hasta as string;
    if (!hasta.has(k) || h > hasta.get(k)!) hasta.set(k, h);
  }
  return (clave: string, fecha: string) => [hasta.get(null), hasta.get(clave)].some((h) => !!h && fecha <= h);
}

/** Viajes sin certificar por cliente (id del cliente). */
export async function sinCertificarPorCliente(db: SupabaseClient): Promise<Map<string, Pendiente>> {
  const [viajes, items, liberado] = await Promise.all([
    fetchAll<{ id: string; fecha: string; cliente_id: string | null; cantidad: number; precio: number }>((f, t) =>
      db.from('remitos').select('id,fecha,cliente_id,cantidad,precio').not('cliente_id', 'is', null).order('id').range(f, t)),
    fetchAll<{ remito_id: string }>((f, t) =>
      db.from('certificado_items').select('remito_id').eq('cert_activo', true).not('remito_id', 'is', null).order('remito_id').range(f, t)),
    cortes(db, 'cobro'),
  ]);
  const certificados = new Set(items.map((i) => i.remito_id));
  const out = new Map<string, Pendiente>();
  for (const v of viajes) {
    if (!v.cliente_id || certificados.has(v.id) || liberado(v.cliente_id, v.fecha)) continue;
    const p = out.get(v.cliente_id) ?? vacio();
    sumar(p, Number(v.cantidad) * Number(v.precio), v.fecha);
    out.set(v.cliente_id, p);
  }
  return out;
}

/** Viajes con costo sin liquidar por cantera (nombre tal como figura en los viajes). */
export async function sinLiquidarPorCantera(db: SupabaseClient): Promise<Map<string, Pendiente>> {
  const [viajes, items, liberado] = await Promise.all([
    fetchAll<{ id: string; fecha: string; cantera: string | null; costo: number }>((f, t) =>
      db.from('remitos').select('id,fecha,cantera,costo').gt('costo', 0).order('id').range(f, t)),
    fetchAll<{ remito_id: string }>((f, t) =>
      db.from('liquidacion_items').select('remito_id').eq('activo', true).order('remito_id').range(f, t)).catch(() => []),
    cortes(db, 'pago'),
  ]);
  const liquidados = new Set(items.map((i) => i.remito_id));
  const out = new Map<string, Pendiente>();
  for (const v of viajes) {
    const cantera = v.cantera || '(sin cantera)';
    if (liquidados.has(v.id) || liberado(cantera, v.fecha)) continue;
    const p = out.get(cantera) ?? vacio();
    sumar(p, Number(v.costo), v.fecha);
    out.set(cantera, p);
  }
  return out;
}
