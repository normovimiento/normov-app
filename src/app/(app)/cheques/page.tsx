import { createClient } from '@/lib/supabase/server';
import { money } from '@/lib/format';
import { periodoDe, type PeriodoParams } from '@/lib/periodo';
import { PeriodoSwitcher } from '@/components/periodo-switcher';
import { TogglePeriodo } from '@/components/toggle-periodo';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { TablaFiltrable } from '@/components/tabla-filtrable';

export const dynamic = 'force-dynamic';

interface Cheque {
  id: string; tipo: string; contraparte: string | null; numero: string | null; banco: string | null;
  monto: number; vencimiento: string | null; estado: string; dias: number | null; semaforo: string;
}

const SEM: Record<string, [string, string]> = {
  vencido: ['bad', 'Vencido'], por_vencer: ['warn', 'Por vencer'], ok: ['good', 'En fecha'], sin_fecha: ['', 'Sin fecha'],
};

export default async function Cheques({ searchParams }: { searchParams: Promise<PeriodoParams & { conPeriodo?: string }> }) {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('cheques')) return <SinAcceso seccion="Cheques" />;
  const sp = await searchParams;
  const conPeriodo = sp.conPeriodo === '1';
  const per = periodoDe(sp);
  const supabase = await createClient();

  let query = supabase.from('v_cheques_panel').select('*').neq('semaforo', 'cerrado');
  if (conPeriodo) query = query.gte('vencimiento', per.desde).lte('vencimiento', per.hasta);
  const { data, error } = await query.order('vencimiento', { ascending: true, nullsFirst: false }).limit(1000);
  const rows = (data ?? []) as Cheque[];
  const suma = (s: string) => rows.filter((r) => r.semaforo === s).reduce((a, r) => a + r.monto, 0);

  return (
    <>
      <h1>Cheques</h1>
      <p className="lede">Semáforo por vencimiento contra la fecha de hoy. Los debitados y endosados no aparecen acá.</p>

      <div className="filters">
        <TogglePeriodo label="Filtrar por período (vencimiento)" />
        {conPeriodo && <PeriodoSwitcher per={per} />}
        <a className="btn" style={{ marginLeft: 'auto' }} href={conPeriodo ? `/api/exportar?tipo=cheques&desde=${per.desde}&hasta=${per.hasta}` : '/api/exportar?tipo=cheques'}>Descargar Excel</a>
      </div>

      {error && <div className="banner err">{error.message}</div>}

      <div className="kpis">
        <div className="kpi"><div className="l">Vencidos</div><div className="v">{money(suma('vencido'))}</div></div>
        <div className="kpi"><div className="l">Vencen en 7 días</div><div className="v">{money(suma('por_vencer'))}</div></div>
        <div className="kpi"><div className="l">En fecha</div><div className="v">{money(suma('ok'))}</div></div>
      </div>

      <div className="panel">
        <TablaFiltrable
          nombre="cheques" vacio={`No hay cheques activos${conPeriodo ? ' en el período.' : '.'}`}
          columnas={[
            { key: 'vence', titulo: 'Vence', tipo: 'fecha' }, { key: 'dias', titulo: 'Días', tipo: 'numero' }, { key: 'tipo', titulo: 'Tipo' },
            { key: 'contraparte', titulo: 'Cliente / proveedor' }, { key: 'numero', titulo: 'N°' }, { key: 'banco', titulo: 'Banco' },
            { key: 'estado', titulo: 'Estado' }, { key: 'monto', titulo: 'Monto', tipo: 'plata', sumar: true }, { key: 'semaforo', titulo: 'Semáforo' },
          ]}
          filas={rows.map((r) => {
            const [cls, txt] = SEM[r.semaforo] ?? ['', r.semaforo];
            return {
              id: r.id,
              v: { vence: r.vencimiento, dias: r.dias, tipo: r.tipo, contraparte: r.contraparte, numero: r.numero, banco: r.banco, estado: r.estado, monto: r.monto, semaforo: txt },
              celdas: { semaforo: <span className={`pill ${cls}`}>{txt}</span> },
            };
          })}
        />
      </div>
    </>
  );
}
