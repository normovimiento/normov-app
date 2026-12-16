import { getAcceso } from '@/lib/permisos';
import { hoyAR } from '@/lib/periodo';
import { SinAcceso } from '@/components/sin-acceso';
import { viernesDePago } from '@/lib/personal';
import { cargarViernes, ATRAS } from './datos';
import { Viernes } from './viernes';

export const dynamic = 'force-dynamic';

export default async function PaginaViernes({ searchParams }: { searchParams: Promise<{ viernes?: string; atras?: string }> }) {
  const acceso = await getAcceso();
  if (!acceso?.esAdmin) return <SinAcceso seccion="Viernes" />;
  const { viernes: pedido, atras: a } = await searchParams;
  const atras = ATRAS.includes(Number(a)) ? Number(a) : ATRAS[0];
  const viernes = viernesDePago(pedido && /^\d{4}-\d{2}-\d{2}$/.test(pedido) ? pedido : hoyAR());
  const datos = await cargarViernes(viernes, atras);
  return (
    <>
      <h1>Viernes</h1>
      <p className="lede">Lo que se puede cobrar y lo que hay que pagar: certificados, empleados, canteras y otros.</p>
      {datos.error && <div className="banner err">{/viernes_items/.test(datos.error) && <>Falta correr la migración <b>0040_viernes.sql</b> en Supabase. </>}{datos.error}</div>}
      <Viernes viernes={viernes} atras={atras} opcionesAtras={ATRAS} {...datos} />
    </>
  );
}
