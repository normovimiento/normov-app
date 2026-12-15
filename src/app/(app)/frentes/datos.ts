import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/fetch-all';
import type { DatosFrentes, FilaFrente, FrenteRaw } from '@/lib/frentes';

/** Lee todos los frentes y su detalle (los que vinieron de la planilla). Se necesitan todos juntos para detectar
 *  choques de equipos entre obras. */
export async function cargarFrentes(): Promise<{ datos: DatosFrentes; error: string | null }> {
  const supabase = await createClient();
  try {
    const [frentes, filas] = await Promise.all([
      fetchAll<{ datos: FrenteRaw }>((a, b) => supabase.from('frentes').select('datos').order('id').range(a, b)),
      fetchAll<FilaFrente>((a, b) => supabase.from('frente_filas').select('frente_id,hoja,n,datos').order('frente_id').order('hoja').order('n').range(a, b)),
    ]);
    return { datos: { frentes: frentes.map((f) => f.datos), filas }, error: null };
  } catch (e) {
    return { datos: { frentes: [], filas: [] }, error: e instanceof Error ? e.message : String(e) };
  }
}
