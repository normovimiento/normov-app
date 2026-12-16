'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { money, fecha as fmt, certNo } from '@/lib/format';
import { sumarDias } from '@/lib/personal';
import { balance, clave, type Cantera, type CertCobrable, type ItemViernes, type Sueldo } from '@/lib/viernes';
import { anotar, marcarHecho, type Res } from './actions';

const num = (s: string) => { const n = Number(s.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : 0; };
const txt = (n: number) => (n ? String(n).replace('.', ',') : '');

export function Viernes({ viernes, desde, hasta, atras, opcionesAtras, items, cobrables, canteras, sueldos, sinCargar }: {
  viernes: string; desde: string; hasta: string; atras: number; opcionesAtras: number[]; items: ItemViernes[]; cobrables: CertCobrable[]; canteras: Cantera[]; sueldos: Sueldo[]; sinCargar: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [concepto, setConcepto] = useState('');
  const [monto, setMonto] = useState('');
  const [verTodos, setVerTodos] = useState(false);
  const [verAnterior, setVerAnterior] = useState(false);
  const correr = (fn: () => Promise<Res>) => { setError(null); start(async () => { const r = await fn(); if (r.error) setError(r.error); }); };
  const b = balance(items, sueldos);
  const de = (tipo: ItemViernes['tipo']) => items.filter((i) => i.tipo === tipo);
  const cobro = new Map(de('cobro').map((i) => [i.clave, i]));
  // a la vista, los emitidos desde el viernes anterior y los ya marcados; el resto, con el botón
  const reciente = (c: CertCobrable) => (c.emision >= sumarDias(viernes, -7) && c.emision <= viernes) || cobro.has(c.id);
  const anteriores = cobrables.filter((c) => !reciente(c));
  const visibles = verTodos ? cobrables : cobrables.filter(reciente);
  const sinControlar = sueldos.filter((s) => !s.controlado).length;
  // canteras con deuda, más las anotadas que no figuran en la deuda
  const anotadas = de('cantera');
  const todasCanteras = [
    ...canteras.map((c) => ({ c, item: anotadas.find((i) => clave(i.clave) === clave(c.nombre)) })),
    ...anotadas.filter((i) => !canteras.some((c) => clave(c.nombre) === clave(i.clave))).map((i) => ({ c: { nombre: i.clave, semana: 0, viajesSemana: 0, anterior: 0, viajesAnterior: 0 }, item: i })),
  ];
  // sin pedir la deuda anterior, solo las canteras con gasto esta semana (o ya anotadas)
  const filasCantera = todasCanteras.filter((x) => verAnterior || x.c.semana > 0 || x.item);
  const suma = (xs: number[]) => xs.reduce((t, n) => t + n, 0);
  const sueldoSemana = suma(sueldos.map((x) => x.semana)), sueldoAtrasado = suma(sueldos.map((x) => x.atrasado));
  const canteraSemana = suma(canteras.map((c) => c.semana)), canteraAnterior = suma(canteras.map((c) => c.anterior));
  const otrosSemana = suma(de('otro').filter((i) => !i.hecho).map((i) => i.importe));

  const pagado = (i?: ItemViernes) => i && (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
      <input type="checkbox" checked={i.hecho} disabled={pending} style={{ minHeight: 'auto', width: 16, height: 16, margin: 0 }} onChange={(x) => correr(() => marcarHecho(i.id, x.target.checked))} /> Pagado
    </label>
  );
  const importe = (tipo: 'cantera' | 'otro', nombre: string, i?: ItemViernes) => (
    <input key={`${viernes}|${nombre}|${i?.importe ?? 0}`} type="text" inputMode="decimal" defaultValue={txt(i?.importe ?? 0)} placeholder="0" aria-label={`A pagar a ${nombre}`} style={{ width: 130, textAlign: 'right' }}
      onBlur={(x) => { const n = num(x.target.value); if (n !== (i?.importe ?? 0)) correr(() => anotar({ viernes, tipo, clave: i?.clave ?? nombre, importe: n })); }}
      onKeyDown={(x) => { if (x.key === 'Enter') x.currentTarget.blur(); }} />
  );

  return (
    <>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <Link className="btn sm" href={`/viernes?viernes=${sumarDias(viernes, -7)}`} aria-label="Viernes anterior">‹</Link>
        <strong>Viernes {fmt(viernes)}</strong>
        <Link className="btn sm" href={`/viernes?viernes=${sumarDias(viernes, 7)}`} aria-label="Viernes siguiente">›</Link>
        <span className="muted">Semana del viernes {fmt(desde)} al jueves {fmt(hasta)}</span>
        <Link className="btn sm primary" style={{ marginLeft: 'auto' }} href={`/viernes/imprimir?viernes=${viernes}`}>Hoja para imprimir (PDF)</Link>
      </div>
      <div className="kpis">
        <div className="kpi"><div className="l">A cobrar (marcado)</div><div className="v" style={{ color: 'var(--good)' }}>{money(b.cobros)}</div><div className="s">{de('cobro').length} certificados</div></div>
        <div className="kpi"><div className="l">A pagar</div><div className="v" style={{ color: 'var(--bad)' }}>{money(b.pagos)}</div><div className="s">Personal {money(b.personal)} · canteras {money(b.canteras)} · otros {money(b.otros)}</div></div>
        <div className="kpi accent"><div className="l">{b.neto >= 0 ? 'Sobra' : 'Falta'}</div><div className="v" style={{ color: b.neto >= 0 ? 'var(--good)' : 'var(--bad)' }}>{money(Math.abs(b.neto))}</div><div className="s">cobros marcados menos pagos</div></div>
      </div>
      <div className="kpis">
        <div className="kpi"><div className="l">Gasto de la semana</div><div className="v">{money(sueldoSemana + canteraSemana + otrosSemana)}</div><div className="s">Empleados {money(sueldoSemana)} · canteras {money(canteraSemana)} · otros {money(otrosSemana)}</div></div>
        <div className="kpi"><div className="l">Deuda anterior</div><div className="v">{money(sueldoAtrasado + canteraAnterior)}</div><div className="s">Empleados {money(sueldoAtrasado)} · canteras {money(canteraAnterior)} (últimas {atras} semanas)</div></div>
      </div>
      {error && <div className="banner err" role="alert">{error}</div>}

      <h2>Certificados a cobrar</h2>
      <div className="panel" style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Lo cobro</th><th>Certificado</th><th>Cliente</th><th>Emitido</th><th>Período</th><th className="r">Falta cobrar</th></tr></thead>
          <tbody>
            {visibles.map((c) => (
              <tr key={c.id} style={cobro.has(c.id) ? { background: 'var(--good-soft)' } : undefined}>
                <td><input type="checkbox" checked={cobro.has(c.id)} disabled={pending || (c.pendienteAprobacion && !cobro.has(c.id))} aria-label={`Cobrar certificado ${certNo(c.numero)} este viernes`} style={{ minHeight: 'auto', width: 18, height: 18, margin: 0 }}
                  onChange={(x) => correr(() => anotar({ viernes, tipo: 'cobro', clave: c.id, importe: x.target.checked ? c.saldo : 0 }))} /></td>
                <td><Link href={`/certificados/${c.id}`}>N° {certNo(c.numero)}</Link>{c.pendienteAprobacion && <> <span className="pill warn">Sin aprobar</span></>}</td>
                <td>{c.cliente}</td>
                <td>{fmt(c.emision)}</td>
                <td>{fmt(c.desde)} al {fmt(c.hasta)}</td>
                <td className="r"><strong>{money(c.saldo)}</strong></td>
              </tr>
            ))}
            {!visibles.length && <tr><td colSpan={6} className="muted">{anteriores.length ? 'No hay certificados hechos en la última semana.' : 'No hay certificados con saldo.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {anteriores.length > 0 && (
        <p>
          <button type="button" className="btn sm" aria-expanded={verTodos} onClick={() => setVerTodos(!verTodos)}>
            {verTodos ? 'Ver solo los de la última semana' : `Ver ${anteriores.length} certificados anteriores (${money(anteriores.reduce((x, c) => x + c.saldo, 0))})`}
          </button>
        </p>
      )}

      <h2>Empleados</h2>
      {sinCargar && <div className="banner">Todavía no cargaste los sueldos de este viernes.</div>}
      {sinControlar > 0 && <div className="banner err">Hay {sinControlar} sin controlar en Personal.</div>}
      <div className="panel" style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Empleado</th><th className="r">Esta semana</th><th className="r">Atrasado</th><th>Estado</th></tr></thead>
          <tbody>
            {sueldos.map((s) => (
              <tr key={s.nombre}>
                <td>{s.nombre}</td>
                <td className="r">{money(s.semana)}</td>
                <td className="r" style={s.atrasado > 0 ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{s.atrasado > 0 ? money(s.atrasado) : '—'}</td>
                <td>{s.semana + s.atrasado === 0 ? <span className="pill good">Pagado</span> : s.controlado ? <span className="pill good">Controlado</span> : <span className="pill warn">Sin controlar</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p><Link className="btn sm" href={`/personal?viernes=${viernes}`}>Ver o editar en Personal →</Link></p>

      <h2>Canteras</h2>
      <p className="note">Tildá las que vas a pagar: se anota lo de la semana, y podés corregir el importe. "Esta semana" son los viajes del viernes {fmt(desde)} al jueves {fmt(hasta)}.</p>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <button type="button" className="btn sm" aria-expanded={verAnterior} onClick={() => setVerAnterior(!verAnterior)}>
          {verAnterior ? 'Ocultar deuda anterior' : `Ver deuda anterior (${money(canteraAnterior)})`}
        </button>
        {verAnterior && (
          <>
            <span className="muted">buscar en las últimas</span>
            <div className="seg">{opcionesAtras.map((n) => <Link key={n} href={`/viernes?viernes=${viernes}&atras=${n}`} scroll={false} aria-pressed={atras === n}>{n}</Link>)}</div>
            <span className="muted">semanas</span>
          </>
        )}
      </div>
      <div className="panel" style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Lo pago</th><th>Cantera</th><th className="r">Esta semana</th>{verAnterior && <th className="r">Deuda anterior</th>}<th className="r">Pago este viernes</th><th /></tr></thead>
          <tbody>
            {filasCantera.map(({ c, item }) => (
              <tr key={c.nombre} style={item ? { background: 'var(--good-soft)' } : undefined}>
                <td><input type="checkbox" checked={!!item} disabled={pending || !!item?.hecho || (!item && !(c.semana || c.anterior))} aria-label={`Pagar a ${c.nombre} este viernes`} style={{ minHeight: 'auto', width: 18, height: 18, margin: 0 }}
                  onChange={(x) => correr(() => anotar({ viernes, tipo: 'cantera', clave: item?.clave ?? c.nombre, importe: x.target.checked ? c.semana || c.anterior : 0 }))} /></td>
                <td>{c.nombre}</td>
                <td className="r"><strong>{c.semana > 0 ? money(c.semana) : '—'}</strong>{c.viajesSemana > 0 && <div className="muted" style={{ fontSize: 12 }}>{c.viajesSemana} viajes</div>}</td>
                {verAnterior && <td className="r" style={c.anterior > 0 ? { color: 'var(--bad)' } : undefined}>{c.anterior > 0 ? money(c.anterior) : '—'}{c.viajesAnterior > 0 && <div className="muted" style={{ fontSize: 12 }}>{c.viajesAnterior} viajes sin liquidar</div>}</td>}
                <td className="r">{importe('cantera', c.nombre, item)}</td>
                <td>{pagado(item)}</td>
              </tr>
            ))}
            {!filasCantera.length && <tr><td colSpan={verAnterior ? 6 : 5} className="muted">{verAnterior ? 'No hay deuda con canteras.' : 'No hay viajes de canteras esta semana.'}</td></tr>}
          </tbody>
        </table>
      </div>

      <h2>Otros pagos</h2>
      <div className="panel" style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Concepto</th><th className="r">Importe</th><th /></tr></thead>
          <tbody>
            {de('otro').map((i) => (
              <tr key={i.id} style={i.hecho ? { background: 'var(--good-soft)' } : undefined}>
                <td>{i.clave}</td>
                <td className="r">{importe('otro', i.clave, i)}</td>
                <td>{pagado(i)} <button type="button" className="btn sm ghost" aria-label={`Quitar ${i.clave}`} disabled={pending} onClick={() => correr(() => anotar({ viernes, tipo: 'otro', clave: i.clave, importe: 0 }))}>✕</button></td>
              </tr>
            ))}
            <tr>
              <td><input type="text" value={concepto} placeholder="Ej.: Herramientas, camiones, llanta" aria-label="Concepto" onChange={(x) => setConcepto(x.target.value)} style={{ width: '100%' }} /></td>
              <td className="r"><input type="text" inputMode="decimal" value={monto} placeholder="0" aria-label="Importe" onChange={(x) => setMonto(x.target.value)} style={{ width: 130, textAlign: 'right' }} /></td>
              <td><button type="button" className="btn sm" disabled={pending || !concepto.trim() || !num(monto)} onClick={() => { correr(() => anotar({ viernes, tipo: 'otro', clave: concepto, importe: num(monto) })); setConcepto(''); setMonto(''); }}>Agregar</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
