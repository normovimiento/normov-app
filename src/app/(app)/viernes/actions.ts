'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';

export type Res = { error: string | null };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

async function admin() {
  const a = await getAcceso();
  return a?.esAdmin ? a : null;
}
const falla = (m: string): Res => ({ error: /viernes_items|schema cache|does not exist/.test(m) ? 'Falta correr la migración 0040_viernes.sql en Supabase.' : m });

/** Anota (o quita, con importe 0) un cobro, el pago a una cantera u otro pago de ese viernes. */
export async function anotar(x: { viernes: string; tipo: 'cobro' | 'cantera' | 'otro'; clave: string; importe: number }): Promise<Res> {
  const a = await admin();
  if (!a) return { error: 'Solo los administradores pueden cargar en Viernes.' };
  if (!FECHA.test(x.viernes) || !['cobro', 'cantera', 'otro'].includes(x.tipo) || !x.clave.trim() || !(x.importe >= 0)) return { error: 'Datos inválidos.' };
  const db = await createClient();
  const nombre = x.clave.trim().slice(0, 120);
  const { error } = x.importe === 0
    ? await db.from('viernes_items').delete().eq('viernes', x.viernes).eq('tipo', x.tipo).eq('clave', nombre)
    : await db.from('viernes_items').upsert({ viernes: x.viernes, tipo: x.tipo, clave: nombre, importe: x.importe, autor: a.nombre }, { onConflict: 'viernes,tipo,clave' });
  if (error) return falla(error.message);
  revalidatePath('/viernes');
  return { error: null };
}

export async function marcarHecho(id: string, hecho: boolean): Promise<Res> {
  if (!(await admin())) return { error: 'Solo los administradores pueden cargar en Viernes.' };
  const db = await createClient();
  const { error } = await db.from('viernes_items').update({ hecho }).eq('id', id);
  if (error) return falla(error.message);
  revalidatePath('/viernes');
  return { error: null };
}
