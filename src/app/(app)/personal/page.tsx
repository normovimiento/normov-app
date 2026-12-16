import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { fetchAll } from '@/lib/fetch-all';
import { hoyAR } from '@/lib/periodo';
import { SinAcceso } from '@/components/sin-acceso';
import { viernesDePago, type Adelanto, type Empleado, type Liquidacion, type Tarifa } from '@/lib/personal';
import { Personal } from './personal';

export const dynamic = 'force-dynamic';

export default async function PaginaPersonal({ searchParams }: { searchParams: Promise<{ viernes?: string }> }) {
  const acceso = await getAcceso();
  if (!acceso?.esAdmin) return <SinAcceso seccion="Personal" />;
  const { viernes: pedido } = await searchParams;
  const viernes = viernesDePago(pedido && /^\d{4}-\d{2}-\d{2}$/.test(pedido) ? pedido : hoyAR());
  const db = await createClient();

  let empleados: Empleado[] = [], liqs: Liquidacion[] = [], adelantos: Adelanto[] = [], error: string | null = null;
  try {
    [empleados, liqs, adelantos] = await Promise.all([
      fetchAll<Empleado>((a, b) => db.from('empleados').select('*').order('orden').order('nombre').range(a, b)),
      fetchAll<Liquidacion>((a, b) => db.from('liquidaciones').select('*').order('viernes', { ascending: false }).order('id').range(a, b)),
      fetchAll<Adelanto>((a, b) => db.from('adelantos').select('*').order('fecha', { ascending: false }).order('id').range(a, b)),
    ]);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const tar = await db.from('tarifas').select('*, precios:tarifa_precios(desde,precio)').order('orden').order('nombre');
  const tarifas = ((tar.data ?? []) as Tarifa[]).map((t) => ({ ...t, precios: t.precios.map((p) => ({ desde: p.desde, precio: Number(p.precio) })) }));
  // Los numeric pueden llegar como texto: se normalizan acá
  empleados = empleados.map((e) => ({ ...e, semanal: Number(e.semanal) }));
  liqs = liqs.map((l) => ({ ...l, total: Number(l.total), adelanto_desc: Number(l.adelanto_desc), pagado: Number(l.pagado) }));
  adelantos = adelantos.map((a) => ({ ...a, importe: Number(a.importe) }));

  return (
    <>
      <h1>Personal</h1>
      <p className="lede">Lo que le corresponde a cada uno cada viernes, lo que ya se pagó y los adelantos. Solo lo ven los administradores.</p>
      {error
        ? <div className="banner err">{/empleados|liquidaciones|adelantos|schema cache|does not exist/.test(error) && <>Falta correr la migración <b>0037_personal.sql</b> en Supabase. </>}{error}</div>
        : (
          <>
            {tar.error && <div className="banner">Para usar las unidades de pago falta correr la migración <b>0038_personal_unidades.sql</b> en Supabase.</div>}
            <Personal viernes={viernes} hoy={hoyAR()} empleados={empleados} liqs={liqs} adelantos={adelantos} tarifas={tarifas} />
          </>
        )}
    </>
  );
}
