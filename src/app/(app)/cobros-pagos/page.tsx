import Link from 'next/link';
import { sinPagoACantera } from '@/lib/viernes';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/fetch-all';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { money } from '@/lib/format';
import { hoyAR } from '@/lib/periodo';
import { conParams } from '@/lib/query';
import { semanaDe, inicioAtrasados, etiquetaSemana } from '@/lib/semana';
import { estadoCert, type EstadoBase } from '@/lib/cert-estado';
import { Cobrar, type ViajeCobro, type CertSemana } from './cobrar';
import { Pagar, type ViajePago, type Liquidacion } from './pagar';
import { LiberarDeuda, type Corte, type OpcionCorte } from './liberar';

export const dynamic = 'force-dynamic';

type Params = { semana?: string; tab?: string; atras?: string };
interface Remito {
  id: string; numero: string; fecha: string; cantera: string | null; camion: string | null; cantidad: number; precio: number; costo: number;
  clientes: { id: string; razon_social: string } | null; obras: { nombre: string } | null; materiales: { nombre: string; unidad: string } | null;
}
const ATRAS = [2, 4, 8, 12];

/** Trae en tandas las filas cuyo `col` está entre `ids` (PostgREST no acepta listas enormes en la URL). */
async function enTandas<T>(ids: string[], q: (tanda: string[]) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await q(ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
  }
  return out;
}

export default async function CobrosPagos({ searchParams }: { searchParams: Promise<Params> }) {
  const acceso = await getAcceso();
  const verCobros = !!acceso?.puedeVer('viajes') && acceso.puedeVer('certificados');
  const verPagos = !!acceso?.puedeVer('viajes') && acceso.puedeVer('proveedores');
  if (!acceso || (!verCobros && !verPagos)) return <SinAcceso seccion="Cobros y pagos" />;

  const sp = await searchParams;
  const hoy = hoyAR();
  const sem = semanaDe(sp.semana, hoy);
  const atras = ATRAS.includes(Number(sp.atras)) ? Number(sp.atras) : 4;
  const tab: 'cobrar' | 'pagar' = (sp.tab === 'pagar' && verPagos) || !verCobros ? 'pagar' : 'cobrar';
  const desdeAtrasados = inicioAtrasados(sem, atras);
  const supabase = await createClient();

  let error: string | null = null;
  let falta0029 = false;
  let viajes: Remito[] = [];
  try {
    viajes = await fetchAll<Remito>((from, to) => supabase.from('remitos')
      .select('id,numero,fecha,cantera,camion,cantidad,precio,costo,clientes(id,razon_social),obras(nombre),materiales(nombre,unidad)')
      .gte('fecha', desdeAtrasados).lte('fecha', sem.hasta).order('fecha').order('numero').order('id').range(from, to));
  } catch (e) {
    error = e instanceof Error ? e.message : 'No se pudieron leer los viajes';
  }
  const ids = viajes.map((v) => v.id);
  const enSemana = (f: string) => f >= sem.desde && f <= sem.hasta;

  // Cortes de deuda vigentes de esta pestaña: lo anterior a su fecha ya está saldado y no se muestra.
  let cortes: Corte[] = [];
  let falta0031 = false;
  {
    const { data, error: e } = await supabase.from('cortes_deuda').select('id,clave,nombre,hasta,viajes,importe,nota,autor,creado')
      .eq('tipo', tab === 'cobrar' ? 'cobro' : 'pago').eq('anulado', false).order('creado', { ascending: false });
    if (e) falta0031 = /cortes_deuda|schema cache|does not exist|Could not find/i.test(e.message);
    cortes = (data ?? []).map((c) => ({ id: c.id as string, clave: c.clave as string | null, nombre: c.nombre as string | null, hasta: c.hasta as string,
      viajes: Number(c.viajes ?? 0), importe: Number(c.importe ?? 0), nota: c.nota as string | null, autor: c.autor as string | null, creado: c.creado as string }));
  }
  const corteHasta = new Map<string | null, string>();
  for (const c of cortes) if (!corteHasta.has(c.clave) || c.hasta > corteHasta.get(c.clave)!) corteHasta.set(c.clave, c.hasta);
  const liberado = (clave: string, fecha: string) => {
    const h = [corteHasta.get(null), corteHasta.get(clave)].filter(Boolean) as string[];
    return h.some((x) => fecha <= x);
  };
  let opcionesCorte: OpcionCorte[] = [];

  let contenido: React.ReactNode = null;
  const kpis: { l: string; v: string; s: string; accent?: boolean }[] = [];

  if (tab === 'cobrar') {
    // Viajes ya certificados (en un certificado pendiente o aprobado)
    const certificados = new Map<string, number>();
    try {
      const items = await enTandas<{ remito_id: string; certificados: { numero: number } | null }>(ids, (t) =>
        supabase.from('certificado_items').select('remito_id,certificados(numero)').eq('cert_activo', true).in('remito_id', t));
      for (const i of items) certificados.set(i.remito_id, i.certificados?.numero ?? 0);
    } catch (e) { error = e instanceof Error ? e.message : String(e); }

    const filas: ViajeCobro[] = viajes.filter((v) => !certificados.has(v.id) && v.clientes && !liberado(v.clientes.id, v.fecha)).map((v) => ({
      id: v.id, numero: v.numero, fecha: v.fecha, clienteId: v.clientes!.id, cliente: v.clientes!.razon_social, obra: v.obras?.nombre ?? null,
      material: v.materiales?.nombre ?? null, unidad: (v.materiales?.unidad ?? 'm3') as ViajeCobro['unidad'], cantidad: Number(v.cantidad), precio: Number(v.precio),
      atrasado: !enSemana(v.fecha), semana: etiquetaSemana(v.fecha),
    }));
    const sinCliente = viajes.filter((v) => !certificados.has(v.id) && !v.clientes).length;
    // Todos los viajes de la semana por cliente (certificados o no), para la vista previa de la lista
    const semanaPorCliente: Record<string, { nombre: string; n: number }> = {};
    for (const v of viajes) {
      if (!v.clientes || !enSemana(v.fecha)) continue;
      const c = (semanaPorCliente[v.clientes.id] ??= { nombre: v.clientes.razon_social, n: 0 });
      c.n++;
    }

    // Certificados que cubren la semana: lo que hay que cobrar
    const { data: certs } = await supabase.from('certificados')
      .select('id,numero,estado,total,emision,desde,hasta,fecha_pago,clientes(razon_social)')
      .lte('desde', sem.hasta).gte('hasta', sem.desde).neq('estado', 'anulado').order('numero');
    const certIds = (certs ?? []).map((c) => c.id as string);
    const cobrado = new Map<string, number>();
    if (certIds.length) {
      const { data } = await supabase.from('v_cert_cobrado').select('certificado_id,cobrado').in('certificado_id', certIds);
      for (const r of data ?? []) cobrado.set(r.certificado_id as string, Number(r.cobrado));
    }
    const certsSemana: CertSemana[] = (certs ?? []).map((c) => {
      const est = estadoCert({ estado: c.estado as EstadoBase, total: Number(c.total), fecha_pago: c.fecha_pago as string | null }, cobrado.get(c.id as string) ?? 0);
      return {
        id: c.id as string, numero: c.numero as number, cliente: (c.clientes as unknown as { razon_social: string } | null)?.razon_social ?? '—',
        desde: c.desde as string, hasta: c.hasta as string, total: Number(c.total), estado: est.visto, cobrado: est.cobrado ?? 0, saldo: est.saldo,
      };
    });

    const deSemana = filas.filter((f) => !f.atrasado), tarde = filas.filter((f) => f.atrasado);
    const imp = (xs: ViajeCobro[]) => xs.reduce((s, f) => s + f.cantidad * f.precio, 0);
    const porCli = new Map<string, OpcionCorte>();
    for (const f of filas) {
      const o = porCli.get(f.clienteId) ?? { clave: f.clienteId, nombre: f.cliente, viajes: [] };
      o.viajes.push({ fecha: f.fecha, importe: f.cantidad * f.precio });
      porCli.set(f.clienteId, o);
    }
    opcionesCorte = [...porCli.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
    const porCobrar = certsSemana.reduce((s, c) => s + (c.saldo ?? 0), 0);
    kpis.push(
      { l: 'Viajes de la semana sin certificar', v: money(imp(deSemana)), s: `${deSemana.length} viajes`, accent: true },
      { l: 'Anotados tarde sin certificar', v: money(imp(tarde)), s: `${tarde.length} viajes de las ${atras} semanas anteriores` },
      { l: 'Certificados de la semana', v: money(certsSemana.reduce((s, c) => s + c.total, 0)), s: `${certsSemana.length} certificados` },
      { l: 'Falta cobrar de esos certificados', v: money(porCobrar), s: `${certsSemana.filter((c) => (c.saldo ?? 0) > 0).length} con saldo` },
    );
    contenido = (
      <Cobrar viajes={filas} certificados={certsSemana} semana={{ desde: sem.desde, hasta: sem.hasta, anterior: sem.anterior }} hoy={hoy}
        puedeCertificar={acceso.puedeEscribir('certificados')} sinCliente={sinCliente} semanaPorCliente={semanaPorCliente} />
    );
  } else {
    // Viajes ya liquidados al proveedor
    const liquidados = new Map<string, number>();
    try {
      const items = await enTandas<{ remito_id: string; liquidaciones_proveedor: { numero: number } | null }>(ids, (t) =>
        supabase.from('liquidacion_items').select('remito_id,liquidaciones_proveedor(numero)').eq('activo', true).in('remito_id', t));
      for (const i of items) liquidados.set(i.remito_id, i.liquidaciones_proveedor?.numero ?? 0);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (/liquidacion|schema cache|does not exist/i.test(m)) falta0029 = true; else error = m;
    }

    const libres = viajes.filter((v) => !sinPagoACantera(v.cantera, v.materiales?.nombre) && !liquidados.has(v.id) && !liberado(v.cantera || '(sin cantera)', v.fecha));
    const filas: ViajePago[] = libres.filter((v) => Number(v.costo) > 0).map((v) => ({
      id: v.id, numero: v.numero, fecha: v.fecha, cantera: v.cantera || '(sin cantera)', cliente: v.clientes?.razon_social ?? null,
      material: v.materiales?.nombre ?? null, unidad: v.materiales?.unidad ?? 'm3', cantidad: Number(v.cantidad), costo: Number(v.costo), camion: v.camion,
      atrasado: !enSemana(v.fecha), semana: etiquetaSemana(v.fecha),
    }));
    const sinCosto = libres.filter((v) => !(Number(v.costo) > 0) && enSemana(v.fecha)).length;
    // Viajes de la semana con costo por cantera (liquidados o no), para la vista previa de la lista
    const semanaPorCantera: Record<string, number> = {};
    for (const v of viajes) {
      if (!enSemana(v.fecha) || !(Number(v.costo) > 0) || sinPagoACantera(v.cantera, v.materiales?.nombre)) continue;
      const k = v.cantera || '(sin cantera)';
      semanaPorCantera[k] = (semanaPorCantera[k] ?? 0) + 1;
    }

    let liqs: Liquidacion[] = [];
    if (!falta0029) {
      const { data, error: e2 } = await supabase.from('v_liquidaciones')
        .select('id,numero,proveedor,desde,hasta,fecha,total,viajes,pagado,pendiente,sin_movimiento,anulada')
        .lte('desde', sem.hasta).gte('hasta', sem.desde).eq('anulada', false).order('numero');
      if (e2) error = e2.message;
      const liqIds = (data ?? []).map((l) => l.id as string);
      const pagos = liqIds.length
        ? (await supabase.from('movimientos_proveedor').select('id,liquidacion_id,fecha,haber,forma_pago,nro_cheque,fecha_pago,observaciones,origen')
          .in('liquidacion_id', liqIds).gt('haber', 0).order('fecha')).data ?? []
        : [];
      liqs = (data ?? []).map((l) => ({
        id: l.id as string, numero: l.numero as number, proveedor: l.proveedor as string, desde: l.desde as string, hasta: l.hasta as string,
        fecha: l.fecha as string, total: Number(l.total), viajes: l.viajes as number, pagado: Number(l.pagado), pendiente: Number(l.pendiente),
        sinMovimiento: l.sin_movimiento as boolean,
        pagos: pagos.filter((p) => p.liquidacion_id === l.id).map((p) => ({
          id: p.id as string, fecha: p.fecha as string, monto: Number(p.haber), forma: (p.forma_pago as string | null) ?? '', cheque: (p.nro_cheque as string | null) ?? '',
          fechaPago: p.fecha_pago as string | null, obs: p.observaciones as string | null, deLaApp: p.origen === 'app',
        })),
      }));
    }
    const { data: provs } = await supabase.from('proveedores').select('nombre').order('nombre').limit(2000);

    const deSemana = filas.filter((f) => !f.atrasado), tarde = filas.filter((f) => f.atrasado);
    const imp = (xs: ViajePago[]) => xs.reduce((s, f) => s + f.costo, 0);
    const porCant = new Map<string, OpcionCorte>();
    for (const f of filas) {
      const o = porCant.get(f.cantera) ?? { clave: f.cantera, nombre: f.cantera, viajes: [] };
      o.viajes.push({ fecha: f.fecha, importe: f.costo });
      porCant.set(f.cantera, o);
    }
    opcionesCorte = [...porCant.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
    kpis.push(
      { l: 'Material de la semana sin liquidar', v: money(imp(deSemana)), s: `${deSemana.length} viajes`, accent: true },
      { l: 'Anotados tarde sin liquidar', v: money(imp(tarde)), s: `${tarde.length} viajes de las ${atras} semanas anteriores` },
      { l: 'Liquidado en la semana', v: money(liqs.reduce((s, l) => s + l.total, 0)), s: `${liqs.length} liquidaciones` },
      { l: 'Falta pagar de esas liquidaciones', v: money(liqs.reduce((s, l) => s + l.pendiente, 0)), s: `${liqs.filter((l) => l.pendiente > 0).length} con saldo` },
    );
    contenido = (
      <Pagar viajes={filas} liquidaciones={liqs} proveedores={(provs ?? []).map((p) => p.nombre as string)} semana={{ desde: sem.desde, hasta: sem.hasta, anterior: sem.anterior }}
        hoy={hoy} puedeCargar={acceso.puedeEscribir('proveedores')} sinCosto={sinCosto} semanaPorCantera={semanaPorCantera} />
    );
  }

  const link = (c: Record<string, string | null>) => `/cobros-pagos${conParams(sp, c)}`;
  return (
    <>
      <h1>Cobros y pagos</h1>
      <p className="lede">
        Semana de <strong>{sem.etiqueta}</strong>. Marcá los viajes de la semana para certificarlos al cliente o liquidarlos al proveedor.
        Abajo de cada uno aparecen los <strong>anotados tarde</strong>: viajes de semanas anteriores que todavía no se cobraron o pagaron.
      </p>

      <div className="row" style={{ marginBottom: 14, justifyContent: 'space-between' }}>
        <div className="row">
          <Link className="btn sm" href={link({ semana: sem.anterior })}>← Semana anterior</Link>
          <form action="/cobros-pagos" className="row" style={{ gap: 6 }}>
            <input type="hidden" name="tab" value={tab} />
            <input type="date" name="semana" defaultValue={hoy >= sem.desde && hoy <= sem.hasta ? hoy : sem.desde} aria-label="Ir a la semana de esta fecha" />
            <button type="submit" className="btn sm">Ir</button>
          </form>
          <Link className="btn sm" href={link({ semana: sem.siguiente })}>Semana siguiente →</Link>
        </div>
        <div className="row" style={{ fontSize: 13.5 }}>
          <span className="muted">Buscar anotados tarde de las últimas</span>
          <div className="seg">
            {ATRAS.map((n) => <Link key={n} href={link({ atras: String(n) })} aria-pressed={atras === n}>{n}</Link>)}
          </div>
          <span className="muted">semanas</span>
        </div>
      </div>

      {verCobros && verPagos && (
        <div className="seg seg-tabs" style={{ marginBottom: 14 }}>
          <Link href={link({ tab: 'cobrar' })} aria-pressed={tab === 'cobrar'}>Cobrar a clientes</Link>
          <Link href={link({ tab: 'pagar' })} aria-pressed={tab === 'pagar'}>Pagar a proveedores</Link>
        </div>
      )}

      {error && <div className="banner err">{error}</div>}
      {falta0029 && <div className="banner err">Falta correr la migración <strong>0029_liquidaciones_proveedor.sql</strong> en Supabase para liquidar y pagar a proveedores.</div>}

      {falta0031 && <div className="banner err">Falta correr la migración <strong>0031_cortes_deuda.sql</strong> en Supabase para poder liberar deuda.</div>}

      <div className="kpis">
        {kpis.map((k) => <div key={k.l} className={`kpi${k.accent ? ' accent' : ''}`}><div className="l">{k.l}</div><div className="v">{k.v}</div><div className="s">{k.s}</div></div>)}
      </div>

      {!falta0031 && (
        <LiberarDeuda tipo={tab === 'cobrar' ? 'cobro' : 'pago'} opciones={opcionesCorte} cortes={cortes} hoy={hoy} semanaDesde={sem.desde} atras={atras}
          puedeLiberar={acceso.puedeEscribir(tab === 'cobrar' ? 'certificados' : 'proveedores')} />
      )}

      {contenido}
    </>
  );
}
