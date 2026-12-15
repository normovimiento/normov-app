import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { cargarFrentes } from './datos';
import { ListaFrentes } from './lista';

export const dynamic = 'force-dynamic';

export default async function Frentes() {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('frentes')) return <SinAcceso seccion="Frentes de obra" />;
  const { datos, error } = await cargarFrentes();
  const falta = !!error && /frentes|frente_filas|schema cache|does not exist/.test(error);
  return (
    <>
      <h1>Frentes de obra</h1>
      <p className="lede">
        Las obras en curso y por arrancar: avance contra el plazo, equipos, cobros y pagos y los archivos de cada una.
        Los datos vienen de la planilla Proyectos NORMOV y se actualizan solos; los archivos se adjuntan desde acá.
      </p>
      {falta && <div className="banner err">Falta correr las migraciones <strong>0032_modulo_frentes.sql</strong> y <strong>0033_frentes.sql</strong> en Supabase. ({error})</div>}
      {error && !falta && <div className="banner err">No se pudieron leer los frentes: {error}</div>}
      {!error && !datos.frentes.length && (
        <div className="banner">Todavía no llegó ninguna obra. Instalá el script <strong>sync-frentes.gs.js</strong> en la planilla Proyectos NORMOV y ejecutá <strong>sincronizarFrentes</strong> (ver README).</div>
      )}
      {datos.frentes.length > 0 && <ListaFrentes datos={datos} />}
    </>
  );
}
