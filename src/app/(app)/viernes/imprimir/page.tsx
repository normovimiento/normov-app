import Link from 'next/link';
import { getAcceso } from '@/lib/permisos';
import { hoyAR } from '@/lib/periodo';
import { money, fecha as fmt, certNo } from '@/lib/format';
import { SinAcceso } from '@/components/sin-acceso';
import { viernesDePago } from '@/lib/personal';
import { balance } from '@/lib/viernes';
import { cargarViernes } from '../datos';
import { ImprimirBoton } from '../../personal/imprimir/imprimir-boton';

export const dynamic = 'force-dynamic';

/** Hoja completa del viernes para llevar en papel, con casilleros para marcar a mano. */
export default async function ImprimirViernes({ searchParams }: { searchParams: Promise<{ viernes?: string }> }) {
  const acceso = await getAcceso();
  if (!acceso?.esAdmin) return <SinAcceso seccion="Viernes" />;
  const { viernes: pedido } = await searchParams;
  const viernes = viernesDePago(pedido && /^\d{4}-\d{2}-\d{2}$/.test(pedido) ? pedido : hoyAR());
  const { items, cobrables, sueldos, error } = await cargarViernes(viernes);
  const b = balance(items, sueldos);
  const sinControlar = sueldos.filter((s) => !s.controlado).length;
  const casillero = <span style={{ display: 'inline-block', width: 16, height: 16, border: '1.5px solid currentColor', borderRadius: 3 }} />;
  const cobros = items.filter((i) => i.tipo === 'cobro').map((i) => ({ ...i, cert: cobrables.find((c) => c.id === i.clave) }));
  const pagos = items.filter((i) => i.tipo !== 'cobro');

  return (
    <div>
      <div className="no-print" style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Link className="btn" href={`/viernes?viernes=${viernes}`}>← Volver</Link>
        <ImprimirBoton />
      </div>
      {error && <div className="banner err">{error}</div>}
      {sinControlar > 0 && <div className="banner err no-print">Ojo: hay {sinControlar} sueldos sin controlar.</div>}
      <h1>Viernes {fmt(viernes)}</h1>
      <p style={{ fontSize: 16 }}>Cobros <strong>{money(b.cobros)}</strong> · Pagos <strong>{money(b.pagos)}</strong> · {b.neto >= 0 ? 'Sobra' : 'Falta'} <strong>{money(Math.abs(b.neto))}</strong></p>

      <table style={{ marginBottom: 14 }}>
        <thead><tr><th style={{ width: 36 }}>Cobré</th><th>Certificados</th><th className="r">Importe</th><th style={{ width: '22%' }}>Cómo / notas</th></tr></thead>
        <tbody>
          {cobros.map((c) => <tr key={c.id}><td>{casillero}</td><td>{c.cert ? `N° ${certNo(c.cert.numero)} · ${c.cert.cliente}` : 'Certificado ya cobrado'}</td><td className="r">{money(c.importe)}</td><td /></tr>)}
          {!cobros.length && <tr><td /><td className="muted">Sin cobros marcados</td><td /><td /></tr>}
        </tbody>
      </table>

      <table style={{ marginBottom: 14 }}>
        <thead><tr><th style={{ width: 36 }}>Pago</th><th>Empleados</th><th>Alias</th><th className="r">Importe</th><th style={{ width: '22%' }}>Cómo / notas</th></tr></thead>
        <tbody>
          {sueldos.map((s) => (
            <tr key={s.nombre}>
              <td>{s.semana + s.atrasado === 0 ? '✓' : casillero}</td>
              <td><strong>{s.nombre}</strong>{s.atrasado > 0 && <span className="muted"> (incluye atrasado {money(s.atrasado)})</span>}</td>
              <td>{s.alias ?? ''}</td>
              <td className="r">{s.semana + s.atrasado === 0 ? 'ya pagado' : money(s.semana + s.atrasado)}</td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>

      <table>
        <thead><tr><th style={{ width: 36 }}>Pago</th><th>Canteras y otros</th><th className="r">Importe</th><th style={{ width: '22%' }}>Cómo / notas</th></tr></thead>
        <tbody>
          {pagos.map((p) => <tr key={p.id}><td>{p.hecho ? '✓' : casillero}</td><td>{p.clave}</td><td className="r">{money(p.importe)}</td><td /></tr>)}
          {Array.from({ length: 4 }, (_, i) => <tr key={i}><td style={{ height: 30 }}>{casillero}</td><td /><td /><td /></tr>)}
        </tbody>
      </table>
    </div>
  );
}
