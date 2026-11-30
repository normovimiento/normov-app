'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { calcularTotales, errorRenglon, type Renglon, type Resultado as ResultadoPresu } from '@/lib/presupuestos';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const ARCHIVO = /^presupuestos\/[\w./-]+$/;
export type Resultado = { error: string | null };

export interface DatosPresupuesto {
  cliente: string; obra: string; fecha: string; vence: string;
  condiciones: string; observaciones: string;
  renglones: Renglon[];
  /** ruta del archivo ya subido (presupuestos/...), o null si no tiene */
  archivo_path: string | null;
}

async function permitido() {
  const a = await getAcceso();
  return a?.puedeEscribir('presupuestos') ? a : null;
}
const SIN_PERMISO = 'No tenés permiso para cargar presupuestos.';
const texto = (s: string) => s.trim() || null;

function errorDeBase(msg: string) {
  if (/guardar_presupuesto|presupuesto_items/.test(msg) && /does not exist|schema cache|could not find/i.test(msg)) return 'Falta correr la migración 0024_presupuesto_items.sql en Supabase.';
  if (/presupuestos/.test(msg) && /does not exist|schema cache/.test(msg)) return 'Falta correr las migraciones 0021_modulo_presupuestos.sql y 0022_presupuestos.sql en Supabase.';
  if (/presupuestos_check|vence/.test(msg)) return 'La fecha de vencimiento no puede ser anterior a la del presupuesto.';
  return msg;
}

function validar(d: DatosPresupuesto): string | null {
  if (!d.cliente.trim()) return 'Poné el cliente.';
  if (!FECHA.test(d.fecha)) return 'Falta la fecha del presupuesto.';
  if (!FECHA.test(d.vence)) return 'Falta la fecha de vencimiento (o los días de validez).';
  if (d.vence < d.fecha) return 'La fecha de vencimiento no puede ser anterior a la del presupuesto.';
  if (!Array.isArray(d.renglones) || !d.renglones.length) return 'Agregá al menos un renglón.';
  if (d.renglones.length > 200) return 'Demasiados renglones.';
  for (let i = 0; i < d.renglones.length; i++) { const e = errorRenglon(d.renglones[i], i + 1); if (e) return e; }
  if (d.archivo_path !== null && (!ARCHIVO.test(d.archivo_path) || d.archivo_path.includes('..'))) return 'Archivo adjunto inválido.';
  return null;
}

/** Los importes se recalculan acá: no se confía en lo que manda el navegador. Cabecera y renglones se graban juntos. */
async function guardar(id: string | null, d: DatosPresupuesto, autor: string) {
  const limpios: Renglon[] = d.renglones.map((r) => ({
    concepto: String(r.concepto).trim(), cantidad: Number(r.cantidad), unidad: r.unidad ? String(r.unidad).trim() || null : null,
    precio: Math.round(Number(r.precio) * 100) / 100, iva_incluido: !!r.iva_incluido,
  }));
  const { renglones, totales } = calcularTotales(limpios);
  const supabase = await createClient();
  return supabase.rpc('guardar_presupuesto', {
    p_id: id,
    p: {
      cliente: d.cliente.trim(), obra: texto(d.obra), fecha: d.fecha, vence: d.vence,
      condiciones: texto(d.condiciones), observaciones: texto(d.observaciones), archivo_path: d.archivo_path,
      neto: totales.neto, iva: totales.iva, monto: totales.total,
      items: renglones.map((r) => r.concepto).join('\n'), autor,
    },
    p_items: renglones,
  });
}

export async function crearPresupuesto(d: DatosPresupuesto): Promise<Resultado> {
  const a = await permitido();
  if (!a) return { error: SIN_PERMISO };
  const mal = validar(d);
  if (mal) return { error: mal };
  const { error } = await guardar(null, d, a.nombre || a.email);
  if (error) return { error: errorDeBase(error.message) };
  revalidatePath('/presupuestos');
  return { error: null };
}

/** Edita los datos y los renglones. Si se cambió el archivo, borra el anterior del almacenamiento. */
export async function editarPresupuesto(id: string, d: DatosPresupuesto): Promise<Resultado> {
  const a = await permitido();
  if (!a) return { error: SIN_PERMISO };
  if (!UUID.test(id)) return { error: 'Presupuesto inválido.' };
  const mal = validar(d);
  if (mal) return { error: mal };
  const supabase = await createClient();
  const { data: antes } = await supabase.from('presupuestos').select('archivo_path').eq('id', id).maybeSingle();
  const { error } = await guardar(id, d, a.nombre || a.email);
  if (error) return { error: errorDeBase(error.message) };
  const viejo = antes?.archivo_path as string | null | undefined;
  if (viejo && viejo !== d.archivo_path) await supabase.storage.from('adjuntos').remove([viejo]);
  revalidatePath('/presupuestos');
  return { error: null };
}

export async function marcarResultado(id: string, resultado: ResultadoPresu, fecha: string | null): Promise<Resultado> {
  if (!(await permitido())) return { error: SIN_PERMISO };
  if (!UUID.test(id) || !['pendiente', 'aceptado', 'rechazado'].includes(resultado)) return { error: 'Datos inválidos.' };
  if (resultado !== 'pendiente' && (!fecha || !FECHA.test(fecha))) return { error: 'Falta la fecha.' };
  const supabase = await createClient();
  const { error } = await supabase.from('presupuestos')
    .update({ resultado, resultado_fecha: resultado === 'pendiente' ? null : fecha }).eq('id', id);
  if (error) return { error: errorDeBase(error.message) };
  revalidatePath('/presupuestos');
  return { error: null };
}

export async function borrarPresupuesto(id: string): Promise<Resultado> {
  if (!(await permitido())) return { error: SIN_PERMISO };
  if (!UUID.test(id)) return { error: 'Presupuesto inválido.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('presupuestos').delete().eq('id', id).select('archivo_path').maybeSingle();
  if (error) return { error: errorDeBase(error.message) };
  if (!data) return { error: 'No se encontró el presupuesto (¿ya estaba borrado?).' };
  if (data.archivo_path) await supabase.storage.from('adjuntos').remove([data.archivo_path as string]);
  revalidatePath('/presupuestos');
  return { error: null };
}
