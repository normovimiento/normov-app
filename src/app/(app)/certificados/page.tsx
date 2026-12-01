import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/fetch-all';
import { certNo, money, UNIDAD } from '@/lib/format';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { TablaFiltrable, type Fila } from '@/components/tabla-filtrable';
import type { Columna } from '@/lib/tabla';
import { estadoCert, ETIQUETA_ESTADO, PILL_ESTADO, type EstadoBase, type EstadoVisto } from '@/lib/cert-estado';
import { ArmarCertificado } from './armar';
import { EstadoBotones } from './estado-botones';

export const dynamic = 'force-dynamic';

interface CertRow {
  id: string; numero: number; desde: string; hasta: string; emision: string; unidad: string;
  estado: EstadoBase; cantidad: number; total: number;
  clientes: { razon_social: string } | null;
  origen?: string; obra?: string | null; fecha_aprobacion?: string | null; fecha_pago?: string | null; forma_pago?: string | null; unidad_negocio?: string | null;
}

const COLUMNAS: Columna[] = [
  { key: 'numero', titulo: 'N°' }, { key: 'estado', titulo: 'Estado' }, { key: 'cliente', titulo: 'Razón social' }, { key: 'obra', titulo: 'Obra' },
  { key: 'emision', titulo: 'Emisión', tipo: 'fecha' }, { key: 'desde', titulo: 'Desde', tipo: 'fecha' }, { key: 'hasta', titulo: 'Hasta', tipo: 'fecha' },
  { key: 'cantidad', titulo: 'Cantidad', tipo: 'numero' }, { key: 'unidad', titulo: 'Unidad' },
  { key: 'total', titulo: 'Total', tipo: 'plata', sumar: true }, { key: 'cobrado', titulo: 'Cobrado', tipo: 'plata', sumar: true }, { key: 'saldo', titulo: 'Falta cobrar', tipo: 'plata', sumar: true },
  { key: 'aprobado', titulo: 'Aprobado', tipo: 'fecha' }, { key: 'pago', titulo: 'Pagado', tipo: 'fecha' }, { key: 'forma', titulo: 'Forma de pago' },
  { key: 'negocio', titulo: 'Unidad de negocio' }, { key: 'origen', titulo: 'Origen' },
  { key: 'acciones', titulo: '', fija: true },
];

export default async function Certificados() {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('certificados')) return <SinAcceso seccion="Certificados" />;
  const puedeCargar = acceso.puedeEscribir('certificados');
  const esAdmin = acceso.esAdmin;

  const supabase = await createClient();
  const base = 'id,numero,desde,hasta,emision,unidad,estado,cantidad,total,clientes(razon_social)';
  const leer = (columnas: string) => fetchAll<CertRow>((from, to) => supabase.from('certificados').select(columnas).order('numero', { ascending: false }).range(from, to));
  let rows: CertRow[] = [];
  let error: string | null = null;
  let falta0020 = false;
  try {
    // Antes de la migración 0020 no existen las columnas nuevas: se muestra lo de siempre y se avisa.
    rows = await leer(`${base},origen,obra,fecha_aprobacion,fecha_pago,forma_pago,unidad_negocio`).catch((e: Error) => {
      if (!/column/.test(e.message)) throw e;
      falta0020 = true;
      return leer(base);
    });
  } catch (e) {
    error = e instanceof Error ? e.message : 'No se pudieron leer los certificados';
  }
  const [{ data: clientes }, cobradoRes] = await Promise.all([
    supabase.from('clientes').select('id,razon_social').eq('activo', true).order('razon_social'),
    supabase.from('v_cert_cobrado').select('certificado_id,cobrado').limit(5000),
  ]);
  const cobrados = new Map((cobradoRes.data ?? []).map((r) => [r.certificado_id as string, Number(r.cobrado)]));

  const resumen: Record<EstadoVisto, { n: number; monto: number }> = { pendiente: { n: 0, monto: 0 }, aprobado: { n: 0, monto: 0 }, parcial: { n: 0, monto: 0 }, pagado: { n: 0, monto: 0 }, anulado: { n: 0, monto: 0 } };
  const filas: Fila[] = rows.map((c) => {
    const est = estadoCert(c, cobrados.get(c.id) ?? 0);
    resumen[est.visto].n++;
    resumen[est.visto].monto += est.visto === 'parcial' ? est.saldo ?? 0 : c.total;
    const anulado = est.visto === 'anulado';
    return {
      id: c.id,
      v: {
        numero: certNo(c.numero), estado: ETIQUETA_ESTADO[est.visto], cliente: c.clientes?.razon_social ?? null, obra: c.obra ?? null,
        emision: c.emision, desde: c.desde, hasta: c.hasta, cantidad: c.cantidad, unidad: UNIDAD[c.unidad],
        // los anulados no suman en la fila de totales
        total: anulado ? null : c.total, cobrado: est.saldo === null ? null : est.cobrado, saldo: est.saldo,
        aprobado: c.fecha_aprobacion ?? null, pago: c.fecha_pago ?? null, forma: c.forma_pago ?? null, negocio: c.unidad_negocio ?? null,
        origen: c.origen === 'planilla' ? 'Planilla' : 'App',
      },
      celdas: {
        numero: <Link href={`/certificados/${c.id}`}><strong>{certNo(c.numero)}</strong></Link>,
        estado: <span className={`pill ${PILL_ESTADO[est.visto]}`} style={{ whiteSpace: 'nowrap' }}>{ETIQUETA_ESTADO[est.visto]}</span>,
        ...(anulado ? { total: <s className="muted">{money(c.total)}</s> } : {}),
        acciones: (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
            <Link href={`/certificados/${c.id}`} className="btn sm">Ver</Link>
            {puedeCargar && <EstadoBotones id={c.id} numero={c.numero} estado={est.visto} deLaPlanilla={c.origen === 'planilla'} esAdmin={esAdmin} />}
          </div>
        ),
      },
    };
  });

  return (
    <>
      <h1>Certificados</h1>
      <p className="lede">
        Registro de certificados y su estado. Los de la planilla entran con el sync y conservan su número; los que armes acá se numeran desde 9001.
        Un viaje certificado (pendiente o aprobado) no se puede volver a certificar.
      </p>

      {falta0020 && <div className="banner err">Falta correr la migración <strong>0020_registro_certificados.sql</strong> en Supabase para ver el registro de la planilla y los cobros.</div>}

      <div className="kpis">
        <div className="kpi"><div className="l">Pendientes de aprobación</div><div className="v">{money(resumen.pendiente.monto)}</div><div className="s">{resumen.pendiente.n} certificados</div></div>
        <div className="kpi accent"><div className="l">Aprobados sin cobrar</div><div className="v">{money(resumen.aprobado.monto + resumen.parcial.monto)}</div><div className="s">{resumen.aprobado.n + resumen.parcial.n} certificados{resumen.parcial.n ? ` · ${resumen.parcial.n} con cobro parcial` : ''}</div></div>
        <div className="kpi"><div className="l">Pagados</div><div className="v">{money(resumen.pagado.monto)}</div><div className="s">{resumen.pagado.n} certificados</div></div>
        <div className="kpi"><div className="l">Anulados</div><div className="v">{resumen.anulado.n}</div></div>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Registro</h2>
        {error && <div className="banner err">{error}</div>}
        <TablaFiltrable columnas={COLUMNAS} filas={filas} nombre="certificados" vacio="Todavía no hay certificados. Los de la planilla aparecen cuando corre el sync." />
        {puedeCargar && !esAdmin && <p className="muted">Solo un administrador puede aprobar certificados.</p>}
      </div>

      {puedeCargar && <ArmarCertificado clientes={clientes ?? []} />}
    </>
  );
}
