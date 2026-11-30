import { createClient } from '@/lib/supabase/server';
import { money } from '@/lib/format';
import { hoyAR } from '@/lib/periodo';
import { getAcceso } from '@/lib/permisos';
import { DIAS_AVISO, estadoPresupuesto, type RenglonCalculado, type Resultado } from '@/lib/presupuestos';
import { SinAcceso } from '@/components/sin-acceso';
import { Presupuestos as Vista, type Presu } from './vista';

export const dynamic = 'force-dynamic';

const CAMPOS = 'id,numero,cliente,obra,fecha,vence,monto,con_iva,items,condiciones,observaciones,resultado,resultado_fecha,archivo_path,autor,creado';
const RENGLONES = 'presupuesto_items(orden,concepto,cantidad,unidad,precio,iva_incluido,neto,iva,total)';

type FilaBase = Record<string, unknown> & { presupuesto_items?: Record<string, unknown>[] };

export default async function Presupuestos() {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('presupuestos')) return <SinAcceso seccion="Presupuestos" />;
  const hoy = hoyAR();
  const supabase = await createClient();
  const consulta = (campos: string) => supabase.from('presupuestos').select(campos)
    .order('fecha', { ascending: false }).order('numero', { ascending: false }).limit(2000);

  const [conRenglones, cliRes] = await Promise.all([
    consulta(`${CAMPOS},neto,iva,${RENGLONES}`),
    supabase.from('clientes').select('razon_social').order('razon_social').limit(2000),
  ]);
  // Sin la migración 0024 no existen los renglones: se muestra lo que haya y se avisa.
  const falta0024 = !!conRenglones.error && /presupuesto_items|neto|relationship|schema cache/i.test(conRenglones.error.message);
  const res = falta0024 ? await consulta(CAMPOS) : conRenglones;
  const error = res.error?.message ?? null;
  const faltaMigracion = !!error && /presupuestos|schema cache|does not exist/.test(error);

  const lista: Presu[] = ((res.data ?? []) as unknown as FilaBase[]).map((p) => ({
    id: p.id as string, numero: Number(p.numero), cliente: p.cliente as string, obra: (p.obra as string | null) ?? null,
    fecha: p.fecha as string, vence: p.vence as string, monto: Number(p.monto), con_iva: !!p.con_iva,
    neto: p.neto == null ? null : Number(p.neto), iva: p.iva == null ? null : Number(p.iva),
    items: (p.items as string | null) ?? null, condiciones: (p.condiciones as string | null) ?? null, observaciones: (p.observaciones as string | null) ?? null,
    resultado: p.resultado as Resultado, resultado_fecha: (p.resultado_fecha as string | null) ?? null,
    archivo_path: (p.archivo_path as string | null) ?? null, autor: (p.autor as string | null) ?? null, creado: p.creado as string,
    renglones: [...(p.presupuesto_items ?? [])].sort((a, b) => Number(a.orden) - Number(b.orden)).map((r): RenglonCalculado => ({
      concepto: r.concepto as string, cantidad: Number(r.cantidad), unidad: (r.unidad as string | null) ?? null, precio: Number(r.precio),
      iva_incluido: !!r.iva_incluido, neto: Number(r.neto), iva: Number(r.iva), total: Number(r.total),
    })),
  }));

  const con = (e: string) => lista.filter((p) => estadoPresupuesto(p, hoy) === e);
  const kpi = (e: string) => { const l = con(e); return { n: l.length, monto: l.reduce((a, p) => a + p.monto, 0) }; };
  const vig = kpi('vigente'), porVencer = kpi('por_vencer'), vencidos = kpi('vencido'), aceptados = kpi('aceptado');
  const cant = (n: number) => `${n} presupuesto${n === 1 ? '' : 's'}`;

  return (
    <>
      <h1>Presupuestos</h1>
      <p className="lede">
        Presupuestos para clientes, desglosados como una factura. Se descargan en PDF o se comparten por WhatsApp o mail.
        «Por vencer» son los que vencen en los próximos {DIAS_AVISO} días; los aceptados o rechazados ya no vencen.
      </p>

      {faltaMigracion && <div className="banner err">Falta correr las migraciones <strong>0021_modulo_presupuestos.sql</strong> y <strong>0022_presupuestos.sql</strong> en Supabase. ({error})</div>}
      {!faltaMigracion && error && <div className="banner err">{error}</div>}
      {falta0024 && !faltaMigracion && <div className="banner err">Falta correr la migración <strong>0024_presupuesto_items.sql</strong> en Supabase: hasta entonces no se pueden guardar presupuestos desglosados.</div>}

      <div className="kpis">
        <div className="kpi"><div className="l">Vigentes</div><div className="v">{money(vig.monto)}</div><div className="s">{cant(vig.n)}</div></div>
        <div className="kpi accent"><div className="l">Por vencer ({DIAS_AVISO} días)</div><div className="v" style={{ color: porVencer.n ? 'var(--warn)' : undefined }}>{money(porVencer.monto)}</div><div className="s">{cant(porVencer.n)}</div></div>
        <div className="kpi"><div className="l">Vencidos sin respuesta</div><div className="v" style={{ color: vencidos.n ? 'var(--bad)' : undefined }}>{money(vencidos.monto)}</div><div className="s">{cant(vencidos.n)}</div></div>
        <div className="kpi"><div className="l">Aceptados</div><div className="v">{money(aceptados.monto)}</div><div className="s">{cant(aceptados.n)}</div></div>
      </div>

      <Vista
        lista={lista} hoy={hoy}
        clientes={(cliRes.data ?? []).map((c) => c.razon_social as string)}
        puedeEscribir={acceso.puedeEscribir('presupuestos') && !faltaMigracion && !falta0024}
      />
    </>
  );
}
