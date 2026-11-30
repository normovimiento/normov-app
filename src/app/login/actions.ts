'use server';
import { crearClienteAdmin } from '@/lib/supabase/admin';

/** Alta de cuenta desde el login. Queda "sin acceso" (pendiente) hasta que un administrador le asigne permisos
 *  en Usuarios. Se crea ya confirmada con la service role porque Supabase no tiene SMTP propio para mandar el mail
 *  de confirmación; como la cuenta no puede ver nada hasta que la aprueben, no hace falta verificar el email. */
export async function registrarse(input: { nombre: string; email: string; password: string }): Promise<{ error: string | null }> {
  const email = String(input.email ?? '').trim().toLowerCase();
  const nombre = String(input.nombre ?? '').trim().slice(0, 80);
  const password = String(input.password ?? '');
  if (!nombre) return { error: 'Poné tu nombre y apellido.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return { error: 'El email no es válido.' };
  if (password.length < 8) return { error: 'La contraseña tiene que tener al menos 8 caracteres.' };
  if (password.length > 72) return { error: 'La contraseña es demasiado larga.' };

  try {
    const { data, error } = await crearClienteAdmin().auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: nombre },
    });
    if (error || !data.user) {
      return { error: /already|registered|exists/i.test(error?.message ?? '') ? 'Ya existe una cuenta con ese email. Ingresá con tu contraseña.' : 'No se pudo crear la cuenta. Probá de nuevo más tarde.' };
    }
    // El trigger on_auth_user_created crea el perfil con rol 'sin_acceso': no se toca nada más.
    return { error: null };
  } catch {
    return { error: 'No se pudo crear la cuenta. Probá de nuevo más tarde.' };
  }
}
