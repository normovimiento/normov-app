'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { addDays, hoyAR } from '@/lib/periodo';

const SIN_PERMISO = 'No tenés permiso para cargar en Pedidos.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIORIDADES = ['urgente', 'alta', 'normal', 'baja'] as const;
export type Prioridad = (typeof PRIORIDADES)[number];
export type Resultado = { error: string | null };

async function autor() {
  const a = await getAcceso();
  return a?.puedeEscribir('pedidos') ? a : null;
}

export interface PedidoInput {
  id: string | null; clienteId: string; obraId: string | null; prioridad: Prioridad; fechaEntrega: string | null;
  items: { materialId: string; cantidad: number }[];
  /** Minorista (viajes de hasta 12 m³) o mayorista. Define en qué pestaña de Planeación aparece. */
  segmento?: 'minorista' | 'mayorista';
}

export async function guardarPedido(p: PedidoInput): Promise<Resultado> {
  const a = await autor();
  if (!a) return { error: SIN_PERMISO };
  if (!UUID.test(p.clienteId)) return { error: 'Elegí el cliente.' };
  if (p.obraId && !UUID.test(p.obraId)) return { error: 'Obra inválida.' };
  if (p.id && !UUID.test(p.id)) return { error: 'Pedido inválido.' };
  if (!PRIORIDADES.includes(p.prioridad)) return { error: 'Prioridad inválida.' };
  if (p.fechaEntrega && !/^\d{4}-\d{2}-\d{2}$/.test(p.fechaEntrega)) return { error: 'Fecha inválida.' };
  const items = p.items.filter((i) => i.materialId);
  if (!items.length) return { error: 'Agregá al menos un material.' };
  if (items.some((i) => !UUID.test(i.materialId) || !(i.cantidad > 0))) return { error: 'Cada material necesita una cantidad mayor a cero.' };
  if (new Set(items.map((i) => i.materialId)).size !== items.length) return { error: 'Hay un material repetido.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('guardar_pedido', {
    p_id: p.id, p_cliente: p.clienteId, p_obra: p.obraId || null, p_prioridad: p.prioridad, p_fecha: p.fechaEntrega || null,
    p_items: items.map((i) => ({ material_id: i.materialId, cantidad: i.cantidad })), p_autor: a.nombre || a.email,
  });
  if (error) return { error: error.message };
  revalidatePath('/pedidos');
  revalidatePath('/planeacion');
  // El segmento se guarda aparte: así el pedido se guarda igual aunque todavía no esté corrida la migración 0018
  const id = (typeof data === 'string' ? data : p.id) as string | null;
  if (p.segmento && id) {
    const { error: e2 } = await supabase.from('pedidos').update({ segmento: p.segmento }).eq('id', id);
    if (e2 && p.segmento === 'mayorista') return { error: 'El pedido se guardó, pero no quedó como mayorista: falta correr la migración 0018_segmentos_costos.sql en Supabase.' };
  }
  return { error: null };
}

export type Columna = 'pendiente' | 'realizado' | 'remitado';
const COLUMNAS: Columna[] = ['pendiente', 'realizado', 'remitado'];
const AVISO_0011 = 'Falta correr la migración 0011_pedidos_entregado.sql en Supabase para usar la columna "Con remitos".';

/** Cambia de columna (pendiente → realizado → con remitos, y de vuelta). Un pedido archivado no se mueve. */
export async function moverPedido(id: string, estado: Columna): Promise<Resultado> {
  if (!(await autor())) return { error: SIN_PERMISO };
  if (!UUID.test(id) || !COLUMNAS.includes(estado)) return { error: 'Pedido inválido.' };
  const supabase = await createClient();
  const mover = (abiertos: string[]) => supabase.from('pedidos').update({ estado }).eq('id', id).in('estado', abiertos).select('id');
  let { data, error } = await mover(COLUMNAS);
  if (error && /estado_pedido/.test(error.message) && estado !== 'remitado') ({ data, error } = await mover(['pendiente', 'realizado'])); // antes de la migración 0011
  if (error) return { error: /estado_pedido/.test(error.message) ? AVISO_0011 : error.message };
  if (!data?.length) return { error: 'No se pudo mover: el pedido ya no está en el tablero.' };
  revalidatePath('/pedidos');
  return { error: null };
}

/** Completar o cancelar: el pedido se archiva y deja de verse en el tablero. */
export async function cerrarPedido(id: string, motivo: 'completado' | 'cancelado'): Promise<Resultado> {
  if (!(await autor())) return { error: SIN_PERMISO };
  if (!UUID.test(id) || (motivo !== 'completado' && motivo !== 'cancelado')) return { error: 'Pedido inválido.' };
  const supabase = await createClient();
  const cerrar = (abiertos: string[]) => supabase.from('pedidos').update({ estado: motivo, cerrado: new Date().toISOString() }).eq('id', id).in('estado', abiertos).select('id');
  let { data, error } = await cerrar(COLUMNAS);
  if (error && /estado_pedido/.test(error.message)) ({ data, error } = await cerrar(['pendiente', 'realizado'])); // antes de la migración 0011
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'El pedido ya estaba cerrado.' };
  revalidatePath('/pedidos');
  return { error: null };
}

/** Anota los metros entregados de un material, sin necesidad de tener los viajes cargados (se reemplaza por lo que sumen los
 *  viajes vinculados cuando éstos lo superan). */
export async function registrarEntregado(itemId: string, cantidad: number): Promise<Resultado> {
  if (!(await autor())) return { error: SIN_PERMISO };
  if (!UUID.test(itemId)) return { error: 'Material inválido.' };
  if (!Number.isFinite(cantidad) || cantidad < 0 || cantidad > 1_000_000) return { error: 'Escribí una cantidad válida (0 o más).' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('pedido_items').update({ entregado_declarado: Math.round(cantidad * 100) / 100 }).eq('id', itemId).select('id');
  if (error) return { error: /entregado_declarado/.test(error.message) ? 'Falta correr la migración 0011_pedidos_entregado.sql en Supabase.' : error.message };
  if (!data?.length) return { error: 'No se pudo guardar: el material ya no está en el pedido.' };
  revalidatePath('/pedidos');
  return { error: null };
}

// ───────────── vincular viajes ─────────────
export interface ViajeLista { id: string; idViaje: string | null; numero: string; fecha: string; material: string; cantidad: number; obra: string | null; camion: string | null }
type FilaViaje = { id: string; id_viaje?: string | null; numero: string; fecha: string; cantidad: number; camion: string | null; materiales: { nombre: string } | null; obras: { nombre: string } | null };
const aLista = (r: FilaViaje): ViajeLista => ({ id: r.id, idViaje: r.id_viaje ?? null, numero: r.numero, fecha: r.fecha, material: r.materiales?.nombre ?? '—', cantidad: r.cantidad, obra: r.obras?.nombre ?? null, camion: r.camion });

/** Viajes ya cargados que podrían ser de este pedido: mismo cliente (y obra, si el pedido la tiene), de un material
 *  pedido, de los últimos 60 días y que no estén vinculados a ningún pedido. */
export async function sugerirViajes(pedidoId: string): Promise<{ rows: ViajeLista[]; error: string | null }> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('pedidos') || !a.puedeVer('viajes')) return { rows: [], error: 'Para vincular viajes necesitás cargar Pedidos y ver Viajes.' };
  if (!UUID.test(pedidoId)) return { rows: [], error: 'Pedido inválido.' };
  const supabase = await createClient();
  const { data: ped, error: e1 } = await supabase.from('pedidos').select('cliente_id,obra_id,pedido_items(material_id)').eq('id', pedidoId).maybeSingle();
  if (e1 || !ped) return { rows: [], error: e1?.message ?? 'No se encontró el pedido.' };
  const materiales = ((ped as unknown as { pedido_items: { material_id: string }[] }).pedido_items ?? []).map((i) => i.material_id);
  if (!materiales.length) return { rows: [], error: null };

  const sel = (conId: boolean): string => `id,${conId ? 'id_viaje,' : ''}numero,fecha,cantidad,camion,materiales(nombre),obras(nombre)`;
  const pedir = (conId: boolean) => {
    let q = supabase.from('remitos').select(sel(conId)).eq('cliente_id', ped.cliente_id).in('material_id', materiales).gte('fecha', addDays(hoyAR(), -60));
    if (ped.obra_id) q = q.eq('obra_id', ped.obra_id);
    return q.order('fecha', { ascending: false }).order('id').limit(150);
  };
  let res = await pedir(true);
  if (res.error && /id_viaje/.test(res.error.message)) res = await pedir(false);
  if (res.error) return { rows: [], error: res.error.message };
  const filas = (res.data ?? []) as unknown as FilaViaje[];
  if (!filas.length) return { rows: [], error: null };

  const { data: usados, error: e3 } = await supabase.from('pedido_remitos').select('remito_id').in('remito_id', filas.map((f) => f.id));
  if (e3) return { rows: [], error: e3.message };
  const ocupados = new Set((usados ?? []).map((u) => u.remito_id as string));
  return { rows: filas.filter((f) => !ocupados.has(f.id)).map(aLista), error: null };
}

export async function viajesDelPedido(pedidoId: string): Promise<{ rows: ViajeLista[]; error: string | null }> {
  const a = await getAcceso();
  if (!a?.puedeVer('pedidos')) return { rows: [], error: 'Sin permiso.' };
  if (!UUID.test(pedidoId)) return { rows: [], error: 'Pedido inválido.' };
  const supabase = await createClient();
  const { data: vin, error } = await supabase.from('pedido_remitos').select('remito_id').eq('pedido_id', pedidoId);
  if (error) return { rows: [], error: error.message };
  const ids = (vin ?? []).map((v) => v.remito_id as string);
  if (!ids.length) return { rows: [], error: null };
  const pedir = (conId: boolean) => supabase.from('remitos').select(`id,${conId ? 'id_viaje,' : ''}numero,fecha,cantidad,camion,materiales(nombre),obras(nombre)`).in('id', ids).order('fecha', { ascending: false }).order('id');
  let res = await pedir(true);
  if (res.error && /id_viaje/.test(res.error.message)) res = await pedir(false);
  // Sin permiso para ver Viajes, la lista llega vacía aunque haya vinculados
  if (res.error) return { rows: [], error: res.error.message };
  return { rows: ((res.data ?? []) as unknown as FilaViaje[]).map(aLista), error: null };
}

export async function vincularViajes(pedidoId: string, remitoIds: string[]): Promise<Resultado> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('pedidos') || !a.puedeVer('viajes')) return { error: 'Para vincular viajes necesitás cargar Pedidos y ver Viajes.' };
  if (!UUID.test(pedidoId) || !remitoIds.length || remitoIds.some((r) => !UUID.test(r))) return { error: 'Datos inválidos.' };
  const supabase = await createClient();
  const { error } = await supabase.from('pedido_remitos').insert(remitoIds.map((remito_id) => ({ remito_id, pedido_id: pedidoId, autor: a.nombre || a.email })));
  if (error) return { error: error.code === '23505' ? 'Alguno de esos viajes ya está vinculado a un pedido. Actualizá la lista.' : error.message };
  revalidatePath('/pedidos');
  return { error: null };
}

export async function desvincularViaje(pedidoId: string, remitoId: string): Promise<Resultado> {
  if (!(await autor())) return { error: SIN_PERMISO };
  if (!UUID.test(pedidoId) || !UUID.test(remitoId)) return { error: 'Datos inválidos.' };
  const supabase = await createClient();
  const { error } = await supabase.from('pedido_remitos').delete().eq('pedido_id', pedidoId).eq('remito_id', remitoId);
  if (error) return { error: error.message };
  revalidatePath('/pedidos');
  return { error: null };
}

// ───────────── pedidos hechos por clientes desde el portal ─────────────
const SEGMENTOS = ['minorista', 'mayorista'] as const;

/** Acepta un pedido "a confirmar": pasa a Pendientes (tablero y Planeación) con la fecha, prioridad y tipo elegidos.
 *  La respuesta (opcional) la ve el cliente en el portal. */
export async function confirmarPedido(input: { id: string; fechaEntrega: string | null; prioridad: Prioridad; segmento: 'minorista' | 'mayorista'; respuesta: string; reemplazos?: { materialId: string; cantidad: number }[] }): Promise<Resultado> {
  const a = await autor();
  if (!a) return { error: SIN_PERMISO };
  if (!UUID.test(input.id)) return { error: 'Pedido inválido.' };
  if (!PRIORIDADES.includes(input.prioridad)) return { error: 'Prioridad inválida.' };
  if (!SEGMENTOS.includes(input.segmento)) return { error: 'Tipo de pedido inválido.' };
  if (input.fechaEntrega && !/^\d{4}-\d{2}-\d{2}$/.test(input.fechaEntrega)) return { error: 'Fecha inválida.' };
  if (input.respuesta.length > 1000) return { error: 'La respuesta es demasiado larga.' };
  const reemplazos = input.reemplazos ?? [];
  if (reemplazos.some((r) => !UUID.test(r.materialId) || !(r.cantidad > 0))) return { error: 'Elegí qué material corresponde a cada "Otro" y su cantidad.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('confirmar_pedido', {
    p_id: input.id, p_fecha: input.fechaEntrega || null, p_prioridad: input.prioridad, p_segmento: input.segmento,
    p_respuesta: input.respuesta.trim() || null, p_autor: a.nombre || a.email,
    // Solo se manda si hay "Otro": así confirmar sigue andando antes de la migración 0027
    ...(reemplazos.length ? { p_reemplazos: reemplazos.map((r) => ({ material_id: r.materialId, cantidad: r.cantidad })) } : {}),
  });
  if (error) return { error: error.message };
  revalidatePath('/pedidos');
  revalidatePath('/planeacion');
  return { error: null };
}

/** Rechaza un pedido "a confirmar". El motivo es obligatorio: el cliente lo ve en el portal. */
export async function rechazarPedido(id: string, motivo: string): Promise<Resultado> {
  const a = await autor();
  if (!a) return { error: SIN_PERMISO };
  if (!UUID.test(id)) return { error: 'Pedido inválido.' };
  if (!motivo.trim()) return { error: 'Escribí el motivo: el cliente lo va a ver.' };
  if (motivo.length > 1000) return { error: 'El motivo es demasiado largo.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('rechazar_pedido', { p_id: id, p_respuesta: motivo.trim(), p_autor: a.nombre || a.email });
  if (error) return { error: error.message };
  revalidatePath('/pedidos');
  return { error: null };
}
