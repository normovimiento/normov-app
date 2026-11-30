import type { SupabaseClient } from '@supabase/supabase-js';

/** Una cuenta está "pendiente de aprobación" si no tiene acceso y nunca se le guardaron permisos (recién creada).
 *  Las que un administrador desactivó también están "sin acceso", pero ya tienen sus filas en permisos. */
export function esPendiente(rol: string, tienePermisosGuardados: boolean): boolean {
  return rol === 'sin_acceso' && !tienePermisosGuardados;
}

/** Cuántas cuentas esperan aprobación. Pensado para administradores (RLS: solo ellos ven todos los perfiles). */
export async function contarPendientes(supabase: SupabaseClient): Promise<number> {
  const { data: sin } = await supabase.from('profiles').select('id').eq('rol', 'sin_acceso');
  const ids = (sin ?? []).map((p) => p.id as string);
  if (!ids.length) return 0;
  const { data: conPermisos, error } = await supabase.from('permisos').select('user_id').in('user_id', ids);
  if (error) return 0;
  const guardados = new Set((conPermisos ?? []).map((p) => p.user_id as string));
  return ids.filter((id) => esPendiente('sin_acceso', guardados.has(id))).length;
}
