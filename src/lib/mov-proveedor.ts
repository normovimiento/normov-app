/* Clave (source_hash) de un movimiento de Cta Cte Proveedores cargado desde la app. Es la misma que calcula el sync para esa
   fila de la planilla de Diego, así cuando vuelve desde la planilla se reconoce y no se duplica. Solo servidor. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { sha, partesMov, siguienteLibre } from '@/lib/sheets/claves';

export async function hashMovLibre(db: Pick<SupabaseClient, 'from'>, m: Parameters<typeof partesMov>[0]): Promise<string> {
  const base = sha(partesMov(m));
  const { data } = await db.from('movimientos_proveedor').select('source_hash').like('source_hash', `${base}:%`);
  return siguienteLibre(base, (data ?? []).map((r) => r.source_hash as string));
}
