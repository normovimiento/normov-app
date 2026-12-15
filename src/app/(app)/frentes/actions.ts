'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { DOC_TIPOS } from '@/lib/frentes';

export type Res = { error: string | null };

/** Registra un archivo ya subido al almacenamiento (la subida la hace el navegador, con el permiso de la carpeta frentes/). */
export async function agregarArchivo(e: { frenteId: string; tipo: string; nombre: string; path: string; notas?: string }): Promise<Res> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('frentes')) return { error: 'No tenés permiso para adjuntar archivos en Frentes de obra.' };
  const tipo = DOC_TIPOS.some(([t]) => t === e.tipo) ? e.tipo : 'Otro';
  const nombre = e.nombre.trim().slice(0, 200);
  if (!nombre || !/^frentes\/[\w-]+\/[\w.-]+$/.test(e.path)) return { error: 'Archivo inválido.' };
  const supabase = await createClient();
  const { error } = await supabase.from('frente_archivos').insert({
    frente_id: e.frenteId, tipo, nombre, path: e.path, notas: e.notas?.trim() || null, creado_por: a.userId, autor: a.nombre,
  });
  if (error) return { error: /frente_archivos|schema cache|does not exist/.test(error.message) ? 'Falta correr la migración 0033_frentes.sql en Supabase.' : error.message };
  revalidatePath(`/frentes/${encodeURIComponent(e.frenteId)}`);
  return { error: null };
}

export interface ParteHoras { frenteId: string; fecha: string; operador: string; observaciones: string; horas: { equipo: string; hs: number }[] }

/** Deja el parte de horas en la cola: el Apps Script de Proyectos NORMOV lo escribe en la hoja Horas (la planilla es la fuente). */
export async function cargarHoras(p: ParteHoras): Promise<Res> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('frentes')) return { error: 'No tenés permiso para cargar horas en Frentes de obra.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fecha)) return { error: 'Poné la fecha del parte.' };
  const filas = p.horas.filter((h) => h.hs > 0);
  if (!filas.length) return { error: 'Cargá las horas de al menos una máquina.' };
  if (filas.some((h) => !h.equipo.trim() || !Number.isFinite(h.hs) || h.hs > 1000)) return { error: 'Revisá las horas: tienen que ser números válidos.' };
  const supabase = await createClient();
  const { data: fr } = await supabase.from('frentes').select('id').eq('id', p.frenteId).maybeSingle();
  if (!fr) return { error: 'No se encontró el frente.' };
  const { error } = await supabase.from('sheet_cola').insert(filas.map((h) => ({
    tipo: 'horas',
    datos: { frenteId: p.frenteId, fecha: p.fecha, equipo: h.equipo.trim(), horas: Math.round(h.hs * 100) / 100, operador: p.operador.trim().slice(0, 80), observaciones: p.observaciones.trim().slice(0, 300), autor: a.nombre },
  })));
  if (error) return { error: /sheet_cola_tipo_check|violates check/.test(error.message) ? 'Falta correr la migración 0034_horas_cola.sql en Supabase.' : error.message };
  return { error: null };
}

export async function quitarArchivo(id: string): Promise<Res> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('frentes')) return { error: 'No tenés permiso para quitar archivos.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('frente_archivos').select('path,frente_id').eq('id', id).maybeSingle();
  if (error || !data) return { error: 'No se encontró el archivo.' };
  const r = await supabase.from('frente_archivos').delete().eq('id', id);
  if (r.error) return { error: r.error.message };
  await supabase.storage.from('adjuntos').remove([data.path as string]);
  revalidatePath(`/frentes/${encodeURIComponent(data.frente_id as string)}`);
  return { error: null };
}
