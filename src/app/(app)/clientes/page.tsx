import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { money } from '@/lib/format';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { TablaFiltrable } from '@/components/tabla-filtrable';
import { CuentaCorriente, type CuentaFila, type CertPend, type CobranzaFila, type EstadoCliente } from './cuenta';
import { sinCertificarPorCliente } from '@/lib/pendientes';

export const dynamic = 'force-dynamic';

interface Saldo { nombre: string; ventas: number; cobranzas: number; saldo: number }

async function tabla(fuente: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from('saldos_clientes_planilla').select('nombre,ventas,cobranzas,saldo').eq('fuente', fuente).order('saldo', { ascending: false }).limit(1000);
  return { rows: (data ?? []) as Saldo[], error: error?.message ?? null };
}

function Cuenta({ titulo, rows, error }: { titulo: string; rows: Saldo[]; error: string | null }) {
  const saldo = rows.reduce((a, r) => a + r.saldo, 0);
  return (
    <div className="panel">
      <h2 style={{ marginTop: 0 }}>{titulo}</h2>
      {error && <div className="banner err">{error}</div>}
      <div className="kpis" style={{ marginBottom: 12 }}>
        <div className="kpi accent"><div className="l">Saldo</div><div className="v">{money(saldo)}</div></div>
      </div>
      <TablaFiltrable
        nombre="clientes" vacio="Sin datos. ¿Ya se importó esta planilla?"
        columnas={[
          { key: 'nombre', titulo: 'Cliente' }, { key: 'ventas', titulo: 'Facturado', tipo: 'plata', sumar: true },
          { key: 'cobranzas', titulo: 'Cobrado', tipo: 'plata', sumar: true }, { key: 'saldo', titulo: 'Saldo', tipo: 'plata', sumar: true },
        ]}
        filas={rows.map((r) => ({ id: r.nombre, v: { nombre: r.nombre, ventas: r.ventas, cobranzas: r.cobranzas, saldo: r.saldo } }))}
      />
    </div>
  );
}

const hoyAR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const num = (v: unknown) => Number(v ?? 0);

async function cuentaCorriente(verViajes: boolean) {
  const supabase = await createClient();
  const [cc, cert, cob, cli, ctaP, diegoP, pendAprob, sinCert] = await Promise.all([
    supabase.from('v_cuenta_cliente').select('cliente_id,razon_social,saldo_inicial,al,facturado,cobrado').order('razon_social').limit(2000),
    supabase.from('v_cert_cobro').select('certificado_id,numero,cliente_id,emision,total,pendiente').gt('pendiente', 0.004).limit(3000),
    supabase.from('cobranzas').select('id,numero,fecha,monto,anulada,observaciones,clientes(razon_social),cobranza_items(monto)').order('numero', { ascending: false }).limit(40),
    supabase.from('clientes').select('id,razon_social').eq('activo', true).order('razon_social').limit(2000),
    supabase.from('saldos_clientes_planilla').select('nombre,saldo').eq('fuente', 'cta_clientes').limit(2000),
    supabase.from('saldos_clientes_planilla').select('nombre,saldo').eq('fuente', 'clientes_diego').limit(2000),
    supabase.from('certificados').select('cliente_id,total').eq('estado', 'pendiente').limit(3000),
    // Mismo criterio que Cobros y pagos: viajes sin certificar que no se liberaron. Necesita ver Viajes y Certificados.
    verViajes ? sinCertificarPorCliente(supabase).catch(() => null) : Promise.resolve(null),
  ]);
  if (cc.error) return { listo: false as const, error: cc.error.message };

  const cuentas: CuentaFila[] = (cc.data ?? [])
    .map((r) => ({ clienteId: r.cliente_id as string, nombre: r.razon_social as string, saldoInicial: num(r.saldo_inicial), al: (r.al as string | null) ?? null, facturado: num(r.facturado), cobrado: num(r.cobrado) }))
    .filter((c) => c.saldoInicial !== 0 || c.facturado !== 0 || c.cobrado !== 0 || c.al);
  const estado: Record<string, EstadoCliente> = {};
  const de = (id: string) => (estado[id] ??= { sinCert: 0, sinCertViajes: 0, sinCertDesde: null, pendAprob: 0, faltaCobrar: 0 });
  for (const [id, p] of sinCert ?? []) Object.assign(de(id), { sinCert: p.importe, sinCertViajes: p.viajes, sinCertDesde: p.desde });
  for (const r of pendAprob.data ?? []) de(r.cliente_id as string).pendAprob += num(r.total);
  for (const r of cert.data ?? []) de(r.cliente_id as string).faltaCobrar += num(r.pendiente);
  // Clientes que todavía no tienen movimientos en la cuenta pero sí viajes o certificados pendientes
  const nombres = new Map((cli.data ?? []).map((c) => [c.id as string, c.razon_social as string]));
  for (const id of Object.keys(estado)) {
    if (!cuentas.some((c) => c.clienteId === id) && nombres.has(id)) cuentas.push({ clienteId: id, nombre: nombres.get(id)!, saldoInicial: 0, al: null, facturado: 0, cobrado: 0 });
  }
  cuentas.sort((a, b) => a.nombre.localeCompare(b.nombre));
  const certs: CertPend[] = (cert.data ?? []).map((r) => ({ id: r.certificado_id as string, clienteId: r.cliente_id as string, numero: r.numero as number, emision: r.emision as string, total: num(r.total), pendiente: num(r.pendiente) }));
  const cobranzas: CobranzaFila[] = (cob.data ?? []).map((r) => {
    const cl = r.clientes as unknown as { razon_social: string } | { razon_social: string }[] | null;
    const items = (r.cobranza_items ?? []) as { monto: number }[];
    return { id: r.id as string, numero: Number(r.numero), fecha: r.fecha as string, cliente: (Array.isArray(cl) ? cl[0]?.razon_social : cl?.razon_social) ?? '—', monto: num(r.monto), imputado: items.reduce((a, i) => a + num(i.monto), 0), anulada: !!r.anulada, observaciones: (r.observaciones as string | null) ?? null };
  });
  const planilla = (d: { nombre: string; saldo: number }[] | null) => (d ?? []).map((x) => ({ nombre: x.nombre, saldo: num(x.saldo) }));
  return {
    listo: true as const, cuentas, certs, cobranzas, estado, conViajes: !!sinCert,
    clientes: (cli.data ?? []).map((c) => ({ id: c.id as string, nombre: c.razon_social as string })),
    planillas: { cta: planilla(ctaP.data), diego: planilla(diegoP.data) },
  };
}

export default async function Clientes({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('clientes')) return <SinAcceso seccion="Saldos de clientes" />;
  const { vista } = await searchParams;
  const planilla = vista === 'planilla';

  const datos = planilla ? null : await cuentaCorriente(acceso.puedeVer('viajes') && acceso.puedeVer('certificados'));
  const verPlanillas = planilla || (datos && !datos.listo);
  const [cta, diego] = verPlanillas ? await Promise.all([tabla('cta_clientes'), tabla('clientes_diego')]) : [null, null];

  return (
    <>
      <h1>Saldos de clientes</h1>
      <div className="seg" style={{ marginBottom: 14 }}>
        <Link href="/clientes" aria-pressed={!planilla}>Cuenta corriente</Link>
        <Link href="/clientes?vista=planilla" aria-pressed={planilla}>Planillas (puente)</Link>
      </div>

      {datos && !datos.listo && (
        <div className="banner err">
          Falta correr las migraciones <strong>0015_modulo_caja.sql</strong> y <strong>0016_cobranzas_caja.sql</strong> en Supabase para usar la cuenta corriente. Mientras tanto se muestran las planillas. ({datos.error})
        </div>
      )}

      {datos?.listo && (
        <>
          <p className="lede">Deuda de cada cliente = saldo inicial + certificados aprobados − cobranzas. El estado sale de lo mismo que Cobros y pagos: viajes sin certificar, certificados esperando aprobación y lo que falta cobrar. Cada cobranza en efectivo entra sola en la caja diaria.</p>
          <CuentaCorriente cuentas={datos.cuentas} estado={datos.estado} conViajes={datos.conViajes} certs={datos.certs} cobranzas={datos.cobranzas} clientes={datos.clientes} planillas={datos.planillas}
            puedeEscribir={acceso.puedeEscribir('clientes')} hoy={hoyAR()} />
        </>
      )}

      {cta && diego && (
        <>
          <p className="lede">
            Dos cuentas distintas, tal como las calculan hoy las planillas: no se suman entre sí. Sirven como referencia y para tomar los saldos iniciales.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,460px),1fr))', gap: 16 }}>
            <Cuenta titulo="Cta Clientes (Planilla NORMOV)" rows={cta.rows} error={cta.error} />
            <Cuenta titulo="Clientes (NORMOV Diego)" rows={diego.rows} error={diego.error} />
          </div>
        </>
      )}
    </>
  );
}
