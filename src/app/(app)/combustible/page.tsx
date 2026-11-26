import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/fetch-all';
import { periodoDe, type PeriodoParams } from '@/lib/periodo';
import { money, num1 } from '@/lib/format';
import { PeriodoSwitcher } from '@/components/periodo-switcher';
import { Donut } from '@/components/donut';
import { PrecioForm } from './precio-form';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { TablaFiltrable } from '@/components/tabla-filtrable';

export const dynamic = 'force-dynamic';

interface Carga { id: string; remito: string | null; fecha: string | null; patente: string; es_camion: boolean; litros: number; tipo: string; estacion: string; chofer: string }

export default async function Combustible({ searchParams }: { searchParams: Promise<PeriodoParams> }) {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('combustible')) return <SinAcceso seccion="Combustible" />;
  const per = periodoDe(await searchParams);
  const supabase = await createClient();

  const [cargasRes, precioRes] = await Promise.all([
    fetchAll<Carga>((from, to) =>
      supabase.from('cargas_combustible').select('id,remito,fecha,patente,es_camion,litros,tipo,estacion,chofer')
        .gte('fecha', per.desde).lte('fecha', per.hasta).order('fecha', { ascending: false }).order('id').range(from, to),
    ).then((rows) => ({ rows, error: null as string | null })).catch((e) => ({ rows: [] as Carga[], error: e.message as string })),
    supabase.from('precios_combustible').select('precio').order('vigente_desde', { ascending: false }).limit(1).maybeSingle(),
  ]);

  const rows = cargasRes.rows;
  const precio = precioRes.data?.precio ?? 0;

  const porPatente = new Map<string, { es_camion: boolean; litros: number; cargas: number }>();
  for (const r of rows) {
    const o = porPatente.get(r.patente) ?? { es_camion: r.es_camion, litros: 0, cargas: 0 };
    o.litros += r.litros; o.cargas++;
    porPatente.set(r.patente, o);
  }
  const camiones = [...porPatente.entries()].filter(([, o]) => o.es_camion).sort((a, b) => b[1].litros - a[1].litros);
  const maquinas = [...porPatente.entries()].filter(([, o]) => !o.es_camion).sort((a, b) => b[1].litros - a[1].litros);
  const litrosCamiones = camiones.reduce((a, [, o]) => a + o.litros, 0);
  const litrosMaquinas = maquinas.reduce((a, [, o]) => a + o.litros, 0);
  const totalLitros = litrosCamiones + litrosMaquinas;

  return (
    <>
      <h1>Combustible</h1>
      <p className="lede">Cargas de {per.etiqueta}, separadas en camiones (patente) y máquinas o equipos.</p>
      <PeriodoSwitcher per={per} />

      <p style={{ margin: '0 0 12px' }}><a className="btn" href={`/api/exportar?tipo=combustible&desde=${per.desde}&hasta=${per.hasta}`}>Descargar Excel del período</a></p>

      {acceso.puedeEscribir('combustible')
        ? <PrecioForm precio={precio} />
        : <p className="note">Precio por litro: {precio ? money(precio) : 'sin cargar'}</p>}

      {cargasRes.error && <div className="banner err">{cargasRes.error}</div>}

      <div className="kpis">
        <div className="kpi accent"><div className="l">Litros totales</div><div className="v">{num1(totalLitros)}</div></div>
        <div className="kpi"><div className="l">Camiones</div><div className="v">{num1(litrosCamiones)}</div></div>
        <div className="kpi"><div className="l">Máquinas / equipos</div><div className="v">{num1(litrosMaquinas)}</div></div>
        <div className="kpi"><div className="l">Costo estimado</div><div className="v">{precio ? money(totalLitros * precio) : '—'}</div>
          {!precio && <div className="s">Cargá el precio por litro arriba</div>}</div>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <h2 style={{ marginBottom: 12 }}>Litros por patente</h2>
        <Donut slices={[...porPatente.entries()].map(([label, o]) => ({ label, value: o.litros }))} fmt={num1} centro="litros" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,460px),1fr))', gap: 16 }}>
        {[['Camiones', camiones], ['Máquinas y equipos', maquinas]].map(([titulo, lista]) => (
          <div className="panel" key={titulo as string}>
            <h2 style={{ marginBottom: 12 }}>{titulo as string}</h2>
            <table>
              <thead><tr><th>Patente</th><th className="r">Cargas</th><th className="r">Litros</th>{precio ? <th className="r">Costo</th> : null}</tr></thead>
              <tbody>
                {(lista as [string, { litros: number; cargas: number }][]).map(([pat, o]) => (
                  <tr key={pat}>
                    <td>{pat}</td><td className="r">{o.cargas}</td><td className="r">{num1(o.litros)}</td>
                    {precio ? <td className="r">{money(o.litros * precio)}</td> : null}
                  </tr>
                ))}
                {!lista.length && <tr><td colSpan={precio ? 4 : 3} className="muted">Sin cargas en el período.</td></tr>}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <div className="panel">
        <h2 style={{ marginBottom: 12 }}>Cargas del período</h2>
        <TablaFiltrable
          nombre="cargas" vacio="Sin cargas en el período."
          columnas={[
            { key: 'fecha', titulo: 'Fecha', tipo: 'fecha' }, { key: 'remito', titulo: 'Remito' }, { key: 'patente', titulo: 'Patente' }, { key: 'clase', titulo: 'Camión / máquina' },
            { key: 'tipo', titulo: 'Tipo' }, { key: 'estacion', titulo: 'Estación' }, { key: 'chofer', titulo: 'Chofer' }, { key: 'litros', titulo: 'Litros', tipo: 'numero', sumar: true },
          ]}
          filas={rows.map((r) => ({
            id: r.id,
            v: { fecha: r.fecha, remito: r.remito, patente: r.patente, clase: r.es_camion ? 'Camión' : 'Máquina / equipo', tipo: r.tipo, estacion: r.estacion, chofer: r.chofer, litros: r.litros },
          }))}
        />
      </div>
    </>
  );
}
