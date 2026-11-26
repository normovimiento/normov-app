import { createClient } from '@/lib/supabase/server';
import { money } from '@/lib/format';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { TablaFiltrable } from '@/components/tabla-filtrable';

export const dynamic = 'force-dynamic';

interface Saldo { id: string; nombre: string; debe: number; haber: number; saldo: number; movimientos: number }

export default async function Proveedores() {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('proveedores')) return <SinAcceso seccion="Saldos de proveedores" />;
  const supabase = await createClient();

  const { data, error } = await supabase.from('v_saldo_proveedores').select('*').order('saldo', { ascending: false }).limit(1000);
  const rows = (data ?? []) as Saldo[];

  const debe = rows.reduce((a, r) => a + r.debe, 0);
  const haber = rows.reduce((a, r) => a + r.haber, 0);

  return (
    <>
      <h1>Saldos de proveedores</h1>
      <p className="lede">Saldo = compras y gastos (Debe) menos pagos (Haber), acumulado de toda la cuenta corriente.</p>

      {error && <div className="banner err">{error.message}</div>}

      <div className="kpis">
        <div className="kpi accent"><div className="l">Saldo a pagar</div><div className="v">{money(debe - haber)}</div></div>
        <div className="kpi"><div className="l">Compras y gastos</div><div className="v">{money(debe)}</div></div>
        <div className="kpi"><div className="l">Pagos</div><div className="v">{money(haber)}</div></div>
      </div>

      <div className="panel">
        <TablaFiltrable
          nombre="proveedores" vacio="Sin resultados."
          columnas={[
            { key: 'nombre', titulo: 'Proveedor' }, { key: 'debe', titulo: 'Debe', tipo: 'plata', sumar: true }, { key: 'haber', titulo: 'Haber', tipo: 'plata', sumar: true },
            { key: 'saldo', titulo: 'Saldo', tipo: 'plata', sumar: true }, { key: 'mov', titulo: 'Mov.', tipo: 'numero' },
          ]}
          filas={rows.map((r) => ({ id: r.id, v: { nombre: r.nombre, debe: r.debe, haber: r.haber, saldo: r.saldo, mov: r.movimientos } }))}
        />
      </div>
    </>
  );
}
