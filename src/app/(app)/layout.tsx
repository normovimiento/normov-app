import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAcceso, rutasVisibles, etiquetaRol } from '@/lib/permisos';
import { contarPendientes } from '@/lib/usuarios-pendientes';
import { ShellClient } from '@/components/shell-client';
import { MenuButton } from '@/components/menu-button';
import { CuentaPendiente } from '@/components/cuenta-pendiente';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const acceso = await getAcceso();
  if (!acceso) redirect('/login');
  // Las cuentas de clientes usan el portal, no el sistema interno
  if (acceso.esCliente) redirect('/portal');

  let pendientesCert = 0;
  if (acceso.activo && acceso.puedeVer('certificados')) {
    const supabase = await createClient();
    const { count } = await supabase.from('certificados').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente');
    pendientesCert = count ?? 0;
  }

  // Pedidos pendientes (si todavía no se corrieron las migraciones 0008/0009, la consulta falla y queda en 0)
  let pendientesPedidos = 0;
  if (acceso.activo && acceso.puedeVer('pedidos')) {
    const supabase = await createClient();
    const { count, error } = await supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente');
    pendientesPedidos = error ? 0 : count ?? 0;
    // Más los que hicieron los clientes desde el portal y esperan confirmación (sin la migración 0026, la consulta falla)
    const web = await supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('estado', 'a_confirmar');
    if (!web.error) pendientesPedidos += web.count ?? 0;
  }

  // Cuentas nuevas esperando que un administrador les asigne permisos
  const pendientesUsuarios = acceso.esAdmin ? await contarPendientes(await createClient()) : 0;

  return (
    <>
      <header className="top">
        <div className="in">
          <div className="wordmark">NOR <b>MOV</b></div>
          <div className="user">
            <span>{acceso.nombre || acceso.email} · {etiquetaRol(acceso)}</span>
            <form action="/nueva-clave" method="get"><button type="submit" title="Cambiar mi contraseña">Contraseña</button></form>
            <form action="/auth/signout" method="post"><button type="submit">Salir</button></form>
          </div>
          {acceso.activo && <MenuButton />}
        </div>
      </header>
      {!acceso.activo ? (
        <CuentaPendiente email={acceso.email} nombre={acceso.nombre} />
      ) : (
        <ShellClient pendientesCert={pendientesCert} pendientesPedidos={pendientesPedidos} pendientesUsuarios={pendientesUsuarios} visibles={rutasVisibles(acceso)}>{children}</ShellClient>
      )}
    </>
  );
}
