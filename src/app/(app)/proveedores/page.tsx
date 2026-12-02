import { createClient } from '@/lib/supabase/server';
import { money } from '@/lib/format';
import { getAcceso } from '@/lib/permisos';
import { hoyAR } from '@/lib/periodo';
import { SinAcceso } from '@/components/sin-acceso';
import { sinLiquidarPorCantera, normNombre, type Pendiente } from '@/lib/pendientes';
import { CuentasProveedores, type FilaProveedor, type LiqPendiente } from './cuentas';

export const dynamic = 'force-dynamic';

interface Saldo { id: string; nombre: string; debe: number; haber: number; saldo: number; movimientos: number }

/** Proveedor que corresponde a una cantera: el de igual nombre, o el único cuyo nombre contiene al otro.
 *  Si hay varios posibles (ej. MOYANO → "Moyano Maquinas" y "Moyano-Moyano") no se adivina: la cantera queda sin asignar. */
function proveedorDeCantera(cantera: string, provs: { id: string; nombre: string }[]) {
  const c = normNombre(cantera);
  if (c.length < 3) return null;
  const igual = provs.find((p) => normNombre(p.nombre) === c);
  if (igual) return igual;
  const parecidos = provs.filter((p) => { const n = normNombre(p.nombre); return n.length >= 3 && (n.includes(c) || c.includes(n)); });
  return parecidos.length === 1 ? parecidos[0] : null;
}

export default async function Proveedores() {
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('proveedores')) return <SinAcceso seccion="Saldos de proveedores" />;
  const supabase = await createClient();
  const conViajes = acceso.puedeVer('viajes');

  const [saldosRes, provsRes, liqRes, sinLiq] = await Promise.all([
    supabase.from('v_saldo_proveedores').select('*').order('saldo', { ascending: false }).limit(2000),
    supabase.from('proveedores').select('id,nombre').order('nombre').limit(3000),
    supabase.from('v_liquidaciones').select('id,numero,proveedor_id,fecha,desde,hasta,total,pagado,pendiente').eq('anulada', false).gt('pendiente', 0.004).order('fecha').limit(3000),
    conViajes ? sinLiquidarPorCantera(supabase).catch(() => null) : Promise.resolve(null),
  ]);
  const error = saldosRes.error?.message ?? null;
  const saldos = (saldosRes.data ?? []) as Saldo[];
  const provs = (provsRes.data ?? []) as { id: string; nombre: string }[];

  const filas = new Map<string, FilaProveedor>();
  const fila = (id: string, nombre: string, esCantera = false) => {
    if (!filas.has(id)) filas.set(id, { id, nombre, esCantera, debe: 0, haber: 0, saldo: 0, movimientos: 0, faltaPagar: 0, liqs: [], sinLiq: 0, sinLiqViajes: 0, sinLiqDesde: null, canteras: [] });
    return filas.get(id)!;
  };
  for (const s of saldos) Object.assign(fila(s.id, s.nombre), { debe: Number(s.debe), haber: Number(s.haber), saldo: Number(s.saldo), movimientos: Number(s.movimientos) });

  for (const l of liqRes.data ?? []) {
    const p = provs.find((x) => x.id === l.proveedor_id);
    if (!p) continue;
    const f = fila(p.id, p.nombre);
    const liq: LiqPendiente = { id: l.id as string, numero: l.numero as number, fecha: l.fecha as string, desde: l.desde as string, hasta: l.hasta as string, total: Number(l.total), pagado: Number(l.pagado), pendiente: Number(l.pendiente) };
    f.liqs.push(liq);
    f.faltaPagar += liq.pendiente;
  }

  // Viajes sin liquidar: se cargan al proveedor de esa cantera; si no hay uno que coincida, la cantera queda como fila propia.
  const sumarPend = (f: FilaProveedor, cantera: string, p: Pendiente) => {
    f.sinLiq += p.importe; f.sinLiqViajes += p.viajes; f.canteras.push(cantera);
    if (p.desde && (!f.sinLiqDesde || p.desde < f.sinLiqDesde)) f.sinLiqDesde = p.desde;
  };
  for (const [cantera, p] of sinLiq ?? []) {
    const prov = proveedorDeCantera(cantera, provs);
    sumarPend(prov ? fila(prov.id, prov.nombre) : fila(`cantera:${cantera}`, cantera, true), cantera, p);
  }

  const lista = [...filas.values()].sort((a, b) => b.faltaPagar - a.faltaPagar || b.saldo - a.saldo || a.nombre.localeCompare(b.nombre));
  const tot = lista.reduce((a, f) => ({ saldo: a.saldo + f.saldo, falta: a.falta + f.faltaPagar, sinLiq: a.sinLiq + f.sinLiq, viajes: a.viajes + f.sinLiqViajes }), { saldo: 0, falta: 0, sinLiq: 0, viajes: 0 });

  return (
    <>
      <h1>Saldos de proveedores</h1>
      <p className="lede">
        Saldo = compras y gastos (Debe) menos pagos (Haber), de toda la cuenta corriente. El estado sale de lo mismo que Cobros y pagos:
        liquidaciones sin pagar y viajes con costo que todavía no se liquidaron (sin lo liberado).
      </p>

      {error && <div className="banner err">{error}</div>}

      <div className="kpis">
        <div className="kpi accent"><div className="l">Saldo a pagar</div><div className="v">{money(tot.saldo)}</div></div>
        <div className="kpi"><div className="l">Falta pagar de liquidaciones</div><div className="v">{money(tot.falta)}</div></div>
        {sinLiq && <div className="kpi"><div className="l">Material sin liquidar</div><div className="v">{money(tot.sinLiq)}</div><div className="s">{tot.viajes} viajes · sin lo liberado</div></div>}
      </div>

      <CuentasProveedores filas={lista} conViajes={!!sinLiq} puedePagar={acceso.puedeEscribir('proveedores')} hoy={hoyAR()} />
    </>
  );
}
