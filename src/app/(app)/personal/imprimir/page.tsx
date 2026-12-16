import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { hoyAR } from '@/lib/periodo';
import { money, fecha as fmt } from '@/lib/format';
import { SinAcceso } from '@/components/sin-acceso';
import { viernesDePago, neto, saldo, type Empleado, type Liquidacion } from '@/lib/personal';
import { ImprimirBoton } from './imprimir-boton';

export const dynamic = 'force-dynamic';

/** Hoja para llevar en papel: a quién y cuánto pagar ese viernes, con casilleros para marcar a mano. */
export default async function ImprimirViernes({ searchParams }: { searchParams: Promise<{ viernes?: string }> }) {
  const acceso = await getAcceso();
  if (!acceso?.esAdmin) return <SinAcceso seccion="Personal" />;
  const { viernes: pedido } = await searchParams;
  const viernes = viernesDePago(pedido && /^\d{4}-\d{2}-\d{2}$/.test(pedido) ? pedido : hoyAR());
  const db = await createClient();
  const [emp, liq] = await Promise.all([
    db.from('empleados').select('*').order('orden').order('nombre'),
    db.from('liquidaciones').select('*').eq('viernes', viernes),
  ]);
  const error = emp.error?.message ?? liq.error?.message;
  const liqs = ((liq.data ?? []) as Liquidacion[]).map((l) => ({ ...l, total: Number(l.total), adelanto_desc: Number(l.adelanto_desc), pagado: Number(l.pagado) }));
  const filas = ((emp.data ?? []) as Empleado[])
    .map((e) => ({ e, l: liqs.find((l) => l.empleado_id === e.id) }))
    .filter((f): f is { e: Empleado; l: Liquidacion } => !!f.l && neto(f.l) > 0);
  const sinControlar = liqs.filter((l) => !l.controlado).length;
  const total = filas.reduce((s, f) => s + saldo(f.l), 0);
  const casillero = <span style={{ display: 'inline-block', width: 16, height: 16, border: '1.5px solid currentColor', borderRadius: 3 }} />;

  return (
    <div className="hoja-pago">
      <div className="no-print" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Link className="btn" href={`/personal?viernes=${viernes}`}>← Volver</Link>
        <ImprimirBoton />
      </div>
      {error && <div className="banner err">{error}</div>}
      {sinControlar > 0 && <div className="banner err no-print">Ojo: todavía hay {sinControlar} sin controlar. Los importes pueden cambiar.</div>}
      <h1>Pagos del viernes {fmt(viernes)}</h1>
      {(['fijo', 'variable'] as const).map((tipo) => {
        const g = filas.filter((f) => f.e.tipo === tipo);
        if (!g.length) return null;
        return (
          <table key={tipo} style={{ marginBottom: 14 }}>
            <thead>
              <tr><th style={{ width: 36 }}>Pago</th><th>{tipo === 'fijo' ? 'Fijos' : 'Variables'}</th><th>Alias</th><th className="r">Importe</th><th style={{ width: '22%' }}>Cómo / notas</th></tr>
            </thead>
            <tbody>
              {g.map(({ e, l }) => (
                <tr key={e.id}>
                  <td>{saldo(l) === 0 ? '✓' : casillero}</td>
                  <td><strong>{e.nombre}</strong></td>
                  <td>{e.alias ?? ''}</td>
                  <td className="r">{saldo(l) === 0 ? <span className="muted">ya pagado</span> : <strong>{money(saldo(l))}</strong>}</td>
                  <td>{l.nota ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      })}
      <p style={{ fontSize: 17 }}>Total a pagar a empleados: <strong>{money(total)}</strong></p>
      <table>
        <thead><tr><th style={{ width: 36 }}>Pago</th><th>Canteras y otros pagos</th><th style={{ width: '22%' }}>Importe</th><th style={{ width: '22%' }}>Cómo / notas</th></tr></thead>
        <tbody>
          {Array.from({ length: 8 }, (_, i) => <tr key={i}><td style={{ height: 30 }}>{casillero}</td><td /><td /><td /></tr>)}
        </tbody>
      </table>
    </div>
  );
}
