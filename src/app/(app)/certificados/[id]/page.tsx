import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { certNo, fecha, money, num2, remito, UNIDAD } from '@/lib/format';
import { PrintButton } from './print-button';
import { Cobros, type Cobro } from './cobros';
import { EstadoBotones, PublicarBoton } from '../estado-botones';
import { estadoCert, ETIQUETA_ESTADO, PILL_ESTADO, type EstadoBase } from '@/lib/cert-estado';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';

export const dynamic = 'force-dynamic';

interface Item { id: string; remito_numero: string; fecha: string; cantidad: number; precio: number; total: number; origen: string; remitos?: { materiales: { nombre: string } | null } | null }
interface Cert {
  numero: number; desde: string; hasta: string; emision: string; unidad: string; estado: EstadoBase; total: number;
  clientes: { razon_social: string } | null; certificado_items: Item[];
  // columnas de la migración 0020
  origen?: string; obra?: string | null; iva?: number | null; adicionales?: number | null;
  fecha_aprobacion?: string | null; fecha_pago?: string | null; forma_pago?: string | null; observaciones?: string | null;
}
interface ItemCobro { monto: number; cobranzas: { id: string; numero: number; fecha: string; medio: string; observaciones: string | null; anulada: boolean } | null }

export default async function VerCertificado({ params }: { params: Promise<{ id: string }> }) {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('certificados')) return <SinAcceso seccion="Certificados" />;
  const { id } = await params;
  const supabase = await createClient();
  const base = 'numero,desde,hasta,emision,unidad,estado,total,clientes(razon_social),certificado_items(id,remito_numero,fecha,cantidad,precio,total,origen,remitos(materiales(nombre)))';
  const leer = (columnas: string) => supabase.from('certificados').select(columnas).eq('id', id).maybeSingle();
  let res = await leer(`${base},origen,obra,iva,adicionales,fecha_aprobacion,fecha_pago,forma_pago,observaciones`);
  const falta0020 = !!res.error && /column/.test(res.error.message);
  if (falta0020) res = await leer(base);
  if (!res.data) return notFound();
  const c = res.data as unknown as Cert;
  // migración 0042: certificado de la app que todavía se está publicando en la planilla
  const pub = await supabase.from('certificados').select('planilla_pendiente').eq('id', id).maybeSingle();
  const publicando = !pub.error && !!(pub.data as { planilla_pendiente?: boolean } | null)?.planilla_pendiente;
  const [cobradoRes, itemsCobro] = await Promise.all([
    supabase.from('v_cert_cobrado').select('cobrado').eq('certificado_id', id).maybeSingle(),
    supabase.from('cobranza_items').select('monto,cobranzas(id,numero,fecha,medio,observaciones,anulada)').eq('certificado_id', id),
  ]);
  // El detalle de cada cobro solo lo ve quien tiene Saldos de clientes; el total cobrado, también quien ve Certificados.
  const cobros: Cobro[] = ((itemsCobro.data ?? []) as unknown as ItemCobro[])
    .flatMap((x) => (x.cobranzas && !x.cobranzas.anulada
      ? [{ cobranzaId: x.cobranzas.id, numero: x.cobranzas.numero, fecha: x.cobranzas.fecha, medio: x.cobranzas.medio, observaciones: x.cobranzas.observaciones, monto: x.monto }]
      : []))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const est = estadoCert(c, Number(cobradoRes.data?.cobrado ?? 0));
  const deLaPlanilla = c.origen === 'planilla';
  const puedeCargar = acceso.puedeEscribir('certificados');
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Tucuman' });
  const items = [...c.certificado_items].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.remito_numero.localeCompare(b.remito_numero, undefined, { numeric: true }));
  const cant = items.reduce((a, i) => a + i.cantidad, 0);
  const sumaItems = items.reduce((a, i) => a + i.total, 0);
  const iva = c.iva ?? 0, adicionales = c.adicionales ?? 0;

  return (
    <div className="wrap">
      <div className="no-print" style={{ margin: '16px 0' }}>
        <Link href="/certificados">← Volver a certificados</Link>
      </div>
      <div className="panel no-print" style={{ maxWidth: 900, margin: '0 auto 16px' }}>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className={`pill ${PILL_ESTADO[est.visto]}`}>{ETIQUETA_ESTADO[est.visto]}</span>
          {est.saldo !== null && <span>Cobrado <strong>{money(est.cobrado)}</strong> · Falta cobrar <strong>{money(est.saldo)}</strong></span>}
          {c.fecha_aprobacion && <span className="muted">Aprobado el {fecha(c.fecha_aprobacion)}</span>}
          {c.fecha_pago && <span className="muted">Pagado el {fecha(c.fecha_pago)}{c.forma_pago ? ` · ${c.forma_pago}` : ''}</span>}
          <div style={{ marginLeft: 'auto' }}>
            {puedeCargar && !publicando && <EstadoBotones id={id} numero={c.numero} estado={est.visto} deLaPlanilla={deLaPlanilla} esAdmin={acceso.esAdmin} />}
          </div>
        </div>
        <Cobros certId={id} numero={c.numero} saldo={est.saldo} cobros={cobros} puedeCobrar={!falta0020 && acceso.puedeEscribir('clientes')} deLaPlanilla={deLaPlanilla} hoy={hoy} />
        {publicando && <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Publicándose en la Planilla NORMOV 2026: en unos minutos toma su N° de la planilla. Hasta entonces no se puede aprobar ni anular.</p>}
        {!deLaPlanilla && !publicando && !falta0020 && !pub.error && puedeCargar && est.visto === 'pendiente' && (
          <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Armado en la app y todavía no está en la planilla. <PublicarBoton id={id} /></p>
        )}
        {deLaPlanilla && <p className="muted" style={{ fontSize: 13, marginBottom: 0 }}>Viene del registro de la planilla. Lo que cambies acá se copia allá en unos minutos.{c.observaciones ? ` Observaciones: ${c.observaciones}` : ''}</p>}
        {falta0020 && <div className="banner err">Falta correr la migración 0020_registro_certificados.sql en Supabase para registrar cobros y ver el registro de la planilla.</div>}
      </div>
      <div className="panel" style={{ maxWidth: 900, margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '3px solid var(--bronze)', paddingBottom: 14, flexWrap: 'wrap', gap: 16 }}>
          <div className="wordmark">NOR <b>MOV</b></div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 700, fontSize: 20 }}>CERTIFICADO DE VIAJES</div>
            <div style={{ color: 'var(--bronze-ink)', fontSize: 17 }}>N° {certNo(c.numero)}</div>
            {c.estado === 'anulado' && <span className="pill bad">ANULADO</span>}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px 18px', padding: '14px 0' }}>
          <div><span className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Cliente</span><br /><strong>{c.clientes?.razon_social ?? '—'}</strong>{c.obra ? <div>{c.obra}</div> : null}</div>
          <div><span className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Emisión</span><br /><strong>{fecha(c.emision)}</strong></div>
          <div><span className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Período</span><br /><strong>{fecha(c.desde)} al {fecha(c.hasta)}</strong></div>
          <div><span className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Unidad</span><br /><strong>{UNIDAD[c.unidad]}</strong></div>
        </div>
        <table>
          <thead><tr><th>Fecha</th><th>N° remito</th><th>Material</th><th className="r">Cantidad ({UNIDAD[c.unidad] ?? c.unidad})</th><th className="r">Precio unitario</th><th className="r">Total</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}><td>{fecha(i.fecha)}</td><td>{remito(i.remito_numero)}</td><td>{i.remitos?.materiales?.nombre ?? '—'}</td><td className="r">{num2(i.cantidad)} {UNIDAD[c.unidad] ?? ''}</td><td className="r">{money(i.precio)}</td><td className="r">{money(i.total)}</td></tr>
            ))}
            <tr style={{ fontWeight: 700, borderTop: '2px solid var(--ink)' }}><td colSpan={3}>{items.length} remitos</td><td className="r">{num2(cant)} {UNIDAD[c.unidad] ?? ''}</td><td /><td className="r">{money(sumaItems)}</td></tr>
            {/* los certificados de la planilla pueden llevar IVA y conceptos adicionales: manda el total del certificado */}
            {adicionales !== 0 && <tr><td colSpan={5} className="r">Adicionales</td><td className="r">{money(adicionales)}</td></tr>}
            {iva !== 0 && <tr><td colSpan={5} className="r">IVA</td><td className="r">{money(iva)}</td></tr>}
            {Math.abs(c.total - sumaItems) > 0.5 && <tr style={{ fontWeight: 700 }}><td colSpan={5} className="r">Total del certificado</td><td className="r">{money(c.total)}</td></tr>}
          </tbody>
        </table>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 40, marginTop: 40 }}>
          <div style={{ borderTop: '1px solid var(--ink)', paddingTop: 6, textAlign: 'center', fontSize: 12 }} className="muted">Conformidad del cliente</div>
          <div style={{ borderTop: '1px solid var(--ink)', paddingTop: 6, textAlign: 'center', fontSize: 12 }} className="muted">Nor Movimiento SAS</div>
        </div>
        <p className="no-print" style={{ marginTop: 20, display: 'flex', gap: 8 }}>
          <PrintButton />
          <a href={`/api/certificados/${id}/excel`}><button type="button">Exportar Excel</button></a>
        </p>
      </div>
    </div>
  );
}
