import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/fetch-all';
import { periodoDe, rangoGrafico, hoyAR, type PeriodoParams } from '@/lib/periodo';
import { chartBuckets } from '@/lib/chart-buckets';
import { agrupar } from '@/lib/agrupar';
import { money, num1, remito, UNIDAD } from '@/lib/format';
import { conParams } from '@/lib/query';
import { PeriodoSwitcher } from '@/components/periodo-switcher';
import { FiltroMulti } from '@/components/filtro-multi';
import { filtrar } from '@/lib/filtrar';
import { BarChart, type Serie } from '@/components/bar-chart';
import { GroupTable } from '@/components/group-table';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { VerAdjunto } from '@/components/ver-adjunto';
import { TablaFiltrable } from '@/components/tabla-filtrable';
import { BotonEditarViaje, EditorViajes } from './editar-viaje';

export const dynamic = 'force-dynamic';

interface Remito {
  id: string; id_viaje?: string | null; numero: string; fecha: string; camion: string | null; chofer: string | null; cantera: string | null;
  cantidad: number; precio: number; total: number; costo: number; neto: number; foto_path: string | null;
  clientes: { razon_social: string } | null;
  obras: { nombre: string } | null;
  materiales: { nombre: string; unidad: string } | null;
}
type Agrupacion = 'razon' | 'cliente';
type Params = PeriodoParams & { agrupar?: string; cliente?: string; material?: string; camion?: string; chofer?: string; cantera?: string };

const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();

export default async function Operaciones({ searchParams }: { searchParams: Promise<Params> }) {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('viajes')) return <SinAcceso seccion="Operaciones" />;
  const sp = await searchParams;
  const per = periodoDe(sp);
  const agrupacion: Agrupacion = sp.agrupar === 'cliente' ? 'cliente' : 'razon';
  const campoCliente = (r: Remito) => (agrupacion === 'razon' ? r.clientes?.razon_social ?? null : r.obras?.nombre ?? null);
  const rango = rangoGrafico(per);
  const supabase = await createClient();

  let outer: Remito[] = [];
  let error: string | null = null;
  // El número de remito y la fecha pueden repetirse: el último criterio de orden es el id, para que la paginación sea estable.
  const columnas = (conIdViaje: boolean): string =>
    `id,${conIdViaje ? 'id_viaje,' : ''}numero,fecha,camion,chofer,cantera,cantidad,precio,total,costo,neto,foto_path,clientes(razon_social),obras(nombre),materiales(nombre,unidad)`;
  const leer = (conIdViaje: boolean) => fetchAll<Remito>((from, to) =>
    supabase.from('remitos').select(columnas(conIdViaje))
      .gte('fecha', rango.desde).lte('fecha', rango.hasta)
      .order('fecha', { ascending: false }).order('numero', { ascending: false }).order('id')
      .range(from, to),
  );
  try {
    // Antes de la migración 0007 la columna id_viaje no existe: se muestra igual, sin ID.
    outer = await leer(true).catch((e: Error) => (/id_viaje/.test(e.message) ? leer(false) : Promise.reject(e)));
  } catch (e) {
    error = e instanceof Error ? e.message : 'Error al consultar los remitos';
  }

  // Viajes que comparten número de remito y fecha con otro: se marcan para poder revisarlos (no es necesariamente un error).
  const veces = new Map<string, number>();
  for (const r of outer) if (!r.numero.startsWith('SR-')) veces.set(`${r.numero}|${r.fecha}`, (veces.get(`${r.numero}|${r.fecha}`) ?? 0) + 1);
  const esRepetido = (r: Remito) => (veces.get(`${r.numero}|${r.fecha}`) ?? 0) > 1;

  const enPeriodo = outer.filter((r) => r.fecha >= per.desde && r.fecha <= per.hasta);
  const filtrados = filtrar(enPeriodo, sp, {
    cliente: campoCliente, material: (r) => r.materiales?.nombre ?? null, camion: (r) => r.camion, chofer: (r) => r.chofer, cantera: (r) => r.cantera,
  });
  const paraGrafico = filtrar(outer, sp, {
    cliente: campoCliente, material: (r) => r.materiales?.nombre ?? null, camion: (r) => r.camion, chofer: (r) => r.chofer, cantera: (r) => r.cantera,
  });
  const hayFiltros = ['cliente', 'material', 'camion', 'chofer', 'cantera'].some((k) => sp[k as keyof Params]);

  // ───── tarjetas ─────
  const tot = filtrados.reduce((a, r) => {
    a.n++;
    const u = r.materiales?.unidad ?? 'm3';
    if (u === 't') a.t += r.cantidad; else if (u === 'h') a.h += r.cantidad; else a.m3 += r.cantidad;
    a.neto += r.neto; a.costo += r.costo;
    return a;
  }, { n: 0, m3: 0, t: 0, h: 0, neto: 0, costo: 0 });
  const mg = tot.neto - tot.costo, pct = tot.neto ? (mg / tot.neto) * 100 : 0;

  // ───── gráficos ─────
  const B = chartBuckets(per, hoyAR());
  const clave = (r: Remito) => (B.byMonth ? r.fecha.slice(0, 7) : r.fecha);
  const enVentana = (r: Remito) => (B.byMonth ? B.keys.includes(r.fecha.slice(0, 7)) : B.keys.includes(r.fecha));
  const hasT = paraGrafico.some((r) => r.materiales?.unidad === 't' && enVentana(r));
  const hasM = paraGrafico.some((r) => (r.materiales?.unidad ?? 'm3') === 'm3' && enVentana(r));
  const volSeries: Serie<Remito>[] = [];
  if (hasM || !hasT) volSeries.push({ nombre: 'm³', color: 'var(--bronze)', valor: (r) => ((r.materiales?.unidad ?? 'm3') === 'm3' ? r.cantidad : 0) });
  if (hasT) volSeries.push({ nombre: 'toneladas (cenizas)', color: 'var(--ink-2)', valor: (r) => (r.materiales?.unidad === 't' ? r.cantidad : 0) });
  const viajesSeries: Serie<Remito>[] = [{ nombre: 'viajes', color: 'var(--orange)', valor: () => 1 }];
  const chartSub = per.modo === 'dia' ? 'últimos 14 días, resaltado el elegido' : per.modo === 'anio' || B.byMonth ? 'por mes' : 'por día';

  // ───── tablas agrupadas ─────
  const paraAgg = filtrados.map((r) => ({ ...r, unidad: r.materiales?.unidad ?? 'm3', neto: r.neto, costo: r.costo, cantidad: r.cantidad }));
  const porMaterial = agrupar(paraAgg, (r) => r.materiales?.nombre ?? '(sin dato)');
  const porCliente = agrupar(paraAgg, (r) => campoCliente(r) ?? '(sin dato)');
  const porChofer = agrupar(paraAgg, (r) => r.chofer ?? '(sin dato)');
  const porCamion = agrupar(paraAgg, (r) => r.camion ?? '(sin dato)');
  const porCantera = agrupar(paraAgg, (r) => r.cantera ?? '(sin dato)');

  const esTipas = (sp.cantera ?? '') === 'TIPAS';
  const puedeEditar = acceso.puedeEscribir('viajes');
  const r2 = (x: number) => Math.round(x * 100) / 100;

  return (
    <>
      <h1>Operaciones</h1>
      <p className="lede">Viajes de {per.etiqueta}, una fila por remito. Los filtros se aplican a los indicadores, los gráficos y las tablas.</p>
      <PeriodoSwitcher per={per} />

      <div className="row" style={{ marginBottom: 16 }}>
        <span className="muted" style={{ fontSize: 12.5 }}>Agrupar clientes por</span>
        <div className="seg">
          <a href={conParams(sp, { agrupar: null })} aria-pressed={agrupacion === 'razon'}>Razón social</a>
          <a href={conParams(sp, { agrupar: 'cliente' })} aria-pressed={agrupacion === 'cliente'}>Cliente / obra</a>
        </div>
      </div>

      <div className="filters">
        <a href={conParams(sp, { cantera: esTipas ? null : 'TIPAS' })} className="chip" aria-pressed={esTipas}>Nuestra cantera · TIPAS</a>
        <FiltroMulti name="cantera" label="Cantera" opciones={uniq(enPeriodo.map((r) => r.cantera))} />
        <FiltroMulti name="material" label="Material" opciones={uniq(enPeriodo.map((r) => r.materiales?.nombre ?? null))} />
        <FiltroMulti name="cliente" label={agrupacion === 'razon' ? 'Cliente' : 'Cliente / obra'} opciones={uniq(enPeriodo.map(campoCliente))} />
        <FiltroMulti name="camion" label="Camión" opciones={uniq(enPeriodo.map((r) => r.camion))} />
        <FiltroMulti name="chofer" label="Chofer" opciones={uniq(enPeriodo.map((r) => r.chofer))} />
        <a href="#viajes" className="chip">Ir a la lista de viajes ↓</a>
        {hayFiltros && <a href="?" className="pill bad" style={{ textDecoration: 'none' }}>Quitar filtros</a>}
        <a className="btn" style={{ marginLeft: 'auto' }} href={`/api/exportar?tipo=viajes&desde=${per.desde}&hasta=${per.hasta}`} title="Descarga los viajes del período, con las columnas de la planilla">Descargar Excel del período</a>
      </div>

      {error && <div className="banner err">{error}</div>}

      <div className="kpis">
        <div className="kpi accent"><div className="l">Viajes · {per.etiqueta}</div><div className="v">{num1(tot.n)}</div><div className="s">remitos</div></div>
        <div className="kpi"><div className="l">Metros cúbicos</div><div className="v">{num1(tot.m3)}</div><div className="s">{tot.h ? `${num1(tot.h)} horas de máquina` : 'áridos y tierra'}</div></div>
        <div className="kpi"><div className="l">Toneladas</div><div className="v">{num1(tot.t)}</div><div className="s">cenizas del ingenio</div></div>
        <div className="kpi"><div className="l">Venta neta</div><div className="v">{money(tot.neto)}</div><div className="s">sin IVA · costo material {money(tot.costo)}</div></div>
        <div className="kpi"><div className="l">Margen</div><div className="v" style={{ color: mg < 0 ? 'var(--bad)' : undefined }}>{money(mg)}</div><div className="s">{num1(pct)}% sobre venta neta</div></div>
      </div>

      <div className="panel">
        <div className="panel-h">
          <h3>Volumen</h3>
          <div className="row" style={{ gap: 10 }}>
            {volSeries.map((s) => <span className="lg" key={s.nombre}><i style={{ background: s.color }} />{s.nombre}</span>)}
          </div>
        </div>
        <p className="note">{chartSub}</p>
        <div className="chart"><BarChart buckets={B} series={volSeries} rows={paraGrafico} clave={clave} fmt={num1} aria="Volumen transportado" /></div>
      </div>

      <div className="panel">
        <div className="panel-h"><h3>Cantidad de viajes</h3><span className="lg"><i style={{ background: 'var(--orange)' }} />viajes</span></div>
        <p className="note">{chartSub}</p>
        <div className="chart"><BarChart buckets={B} series={viajesSeries} rows={paraGrafico} clave={clave} fmt={num1} aria="Cantidad de viajes" /></div>
      </div>

      <div className="panel">
        <h3 style={{ marginBottom: 4 }}>Por material · margen</h3>
        <p className="note">Margen = venta neta − costo de material de cada remito. Cenizas en toneladas.</p>
        <GroupTable titulo="Material" rows={porMaterial} showMargin />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,460px),1fr))', gap: 16 }}>
        <div className="panel"><h3 style={{ marginBottom: 10 }}>Por {agrupacion === 'razon' ? 'razón social' : 'cliente / obra'}</h3><GroupTable titulo={agrupacion === 'razon' ? 'Razón social' : 'Cliente / obra'} rows={porCliente} /></div>
        <div className="panel"><h3 style={{ marginBottom: 10 }}>Por chofer</h3><GroupTable titulo="Chofer" rows={porChofer} /></div>
        <div className="panel"><h3 style={{ marginBottom: 10 }}>Por camión</h3><GroupTable titulo="Camión" rows={porCamion} /></div>
        <div className="panel"><h3 style={{ marginBottom: 10 }}>Por cantera</h3><GroupTable titulo="Cantera" rows={porCantera} /></div>
      </div>

      <div className="panel" id="viajes">
        <h3 style={{ marginBottom: 4 }}>Lista de viajes</h3>
        <p className="note">Tocá el título de una columna para filtrarla u ordenarla, como en la planilla. Estos filtros actúan sobre la lista y su fila de totales; los de arriba, sobre toda la pantalla.{puedeEditar && ' Con «Editar» se puede corregir cualquier dato de un viaje (menos el ID) o borrarlo: el cambio se copia a la planilla.'}</p>
        {puedeEditar && <EditorViajes />}
        <TablaFiltrable
          nombre="viajes" vacio="Sin viajes en el período."
          columnas={[
            { key: 'fecha', titulo: 'Fecha', tipo: 'fecha' }, { key: 'idv', titulo: 'ID' }, { key: 'remito', titulo: 'Remito' },
            { key: 'razon', titulo: 'Razón social' }, { key: 'obra', titulo: 'Cliente / obra' }, { key: 'cantera', titulo: 'Cantera' },
            { key: 'material', titulo: 'Material' }, { key: 'camion', titulo: 'Camión' }, { key: 'chofer', titulo: 'Chofer' },
            { key: 'cantidad', titulo: 'Cant.', tipo: 'numero', sumar: true }, { key: 'unidad', titulo: 'Unidad' },
            { key: 'precio', titulo: 'Precio', tipo: 'plata' }, { key: 'total', titulo: 'Total', tipo: 'plata', sumar: true },
            { key: 'foto', titulo: '', fija: true },
            ...(puedeEditar ? [{ key: 'editar', titulo: '', fija: true }] : []),
          ]}
          filas={filtrados.map((r) => ({
            id: r.id,
            v: {
              fecha: r.fecha, idv: r.id_viaje ?? null, remito: remito(r.numero), razon: r.clientes?.razon_social ?? null, obra: r.obras?.nombre ?? null,
              cantera: r.cantera, material: r.materiales?.nombre ?? null, camion: r.camion, chofer: r.chofer,
              cantidad: r.cantidad, unidad: UNIDAD[r.materiales?.unidad ?? 'm3'] ?? null, precio: r.precio, total: r.total,
            },
            celdas: {
              ...(esRepetido(r) ? { remito: <span style={{ whiteSpace: 'nowrap' }}>{remito(r.numero)} <span className="pill warn" title="Hay otro viaje con este mismo número de remito y la misma fecha. Puede ser correcto (un remito para dos viajes) o una carga repetida.">repetido</span></span> } : {}),
              ...(r.foto_path ? { foto: <VerAdjunto path={r.foto_path} etiqueta="Foto" /> } : {}),
              ...(puedeEditar && r.id_viaje ? {
                editar: <BotonEditarViaje viaje={{
                  id: r.id, idViaje: r.id_viaje,
                  valores: {
                    fecha: r.fecha, remito: r.numero.startsWith('SR-') ? '' : r.numero, razon: r.clientes?.razon_social ?? '', cliente: r.obras?.nombre ?? '',
                    material: r.materiales?.nombre ?? '', cantidad: String(r.cantidad), precio: String(r.precio), cantera: r.cantera ?? '',
                    camion: r.camion ?? '', chofer: r.chofer ?? '', costoUnit: r.costo > 0 && r.cantidad > 0 ? String(r2(r.costo / r.cantidad)) : '',
                    iva: r.total > r.neto + 0.01 ? '1' : '',
                  },
                }} />,
              } : {}),
            },
          }))}
        />
      </div>
    </>
  );
}
