import { redirect } from 'next/navigation';
import { getAcceso } from '@/lib/permisos';

/** Portal de clientes: sin el menú del sistema interno. Solo para cuentas de tipo cliente. */
export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const acceso = await getAcceso();
  if (!acceso) redirect('/login');
  if (!acceso.esCliente) redirect('/operaciones');

  return (
    <>
      <header className="top">
        <div className="in">
          <div className="wordmark">NOR <b>MOV</b></div>
          <span className="muted" style={{ fontSize: 13 }}>Portal de clientes</span>
          <div className="user">
            <span>{acceso.nombre || acceso.email}</span>
            <form action="/nueva-clave" method="get"><button type="submit" title="Cambiar mi contraseña">Contraseña</button></form>
            <form action="/auth/signout" method="post"><button type="submit">Salir</button></form>
          </div>
        </div>
      </header>
      <main className="wrap" style={{ maxWidth: 980, margin: '0 auto' }}>{children}</main>
    </>
  );
}
