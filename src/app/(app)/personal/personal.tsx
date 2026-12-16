'use client';
import { Fragment, useState, useTransition } from 'react';
import Link from 'next/link';
import { Modal } from '@/components/modal';
import { money, fecha as fmt } from '@/lib/format';
import { totalItems, neto, saldo, sumarDias, proponer, deudaAdelantos, historiaAdelantos, avisosRecargo, fechaDeLinea, diasDeSemana, DIAS, precioVigente, conPrecios, conRecargo, type Item, type Tarifa, type Empleado, type Liquidacion, type Adelanto } from '@/lib/personal';
import { guardarEmpleado, guardarLiquidacion, copiarSemana, registrarPago, cargarAdelanto, quitarAdelanto, guardarTarifa, marcarControlado, controlarTodos, dejarEnCero, precargarViajes, ceroVariables, type Res } from './actions';

const MEDIOS = ['Efectivo', 'Transferencia', 'Depósito', 'Cheque'];
const num = (s: string) => { const n = Number(s.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const txt = (n: number) => String(n).replace('.', ',');

type Ventana = { tipo: 'liq' | 'pago' | 'ficha' | 'adelanto'; emp: Empleado | null; liq?: Liquidacion } | null;

export function Personal({ viernes, hoy, empleados, liqs, adelantos, tarifas }: { viernes: string; hoy: string; empleados: Empleado[]; liqs: Liquidacion[]; adelantos: Adelanto[]; tarifas: Tarifa[] }) {
  const [vista, setVista] = useState<'viernes' | 'empleados' | 'unidades'>('viernes');
  const [ventana, setVentana] = useState<Ventana>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [pending, start] = useTransition();
  const porId = new Map(empleados.map((e) => [e.id, e]));
  const semana = liqs.filter((l) => l.viernes === viernes);
  const atrasadas = liqs.filter((l) => l.viernes < viernes && saldo(l) > 0).sort((a, b) => a.viernes.localeCompare(b.viernes));
  const filas = empleados.filter((e) => e.activo || semana.some((l) => l.empleado_id === e.id)).map((e) => ({ e, l: semana.find((l) => l.empleado_id === e.id) }));
  const aPagar = semana.reduce((s, l) => s + neto(l), 0), pagado = semana.reduce((s, l) => s + l.pagado, 0), falta = semana.reduce((s, l) => s + saldo(l), 0);

  const controlados = semana.filter((l) => l.controlado).length;
  const todoControlado = semana.length > 0 && controlados === semana.length;
  const sinCargar = filas.filter((x) => !x.l).length;
  const avisos = avisosRecargo(filas.flatMap((x) => (x.l && x.e.tipo === 'variable' ? [{ nombre: x.e.nombre, items: x.l.items }] : [])), viernes);

  const correr = (fn: () => Promise<Res>) => {
    setMsg(null);
    start(async () => { const r = await fn(); if (r.error) setMsg({ ok: false, t: r.error }); else if (r.mensaje) setMsg({ ok: true, t: r.mensaje }); });
  };
  async function copiarDato(t: string) {
    try { await navigator.clipboard.writeText(t); setMsg({ ok: true, t: `Copiado: ${t}` }); }
    catch { setMsg({ ok: false, t: 'No se pudo copiar.' }); }
  }
  const datosBanco = (e: Empleado) => (e.alias || e.cbu
    ? (
      <span style={{ display: 'inline-flex', gap: 6 }}>
        {e.alias && <button type="button" className="btn sm" title={e.titular ? `Titular: ${e.titular}` : 'Copiar alias'} onClick={() => copiarDato(e.alias as string)}>Alias</button>}
        {e.cbu && <button type="button" className="btn sm" title="Copiar CBU / CVU" onClick={() => copiarDato(e.cbu as string)}>CBU</button>}
      </span>
    )
    : <span className="muted">—</span>);

  const grupo = (tipo: 'fijo' | 'variable', titulo: string) => {
    const g = filas.filter((f) => f.e.tipo === tipo);
    if (!g.length) return null;
    return (
      <>
        <tr><th colSpan={6} style={{ textAlign: 'left' }}>{titulo} · {money(g.reduce((s, f) => s + (f.l ? neto(f.l) : 0), 0))}</th></tr>
        {g.map(({ e, l }) => {
          const h = historiaAdelantos(e.id, viernes, adelantos, liqs);
          return (
            <tr key={e.id} style={l?.controlado ? { background: 'var(--good-soft)' } : undefined}>
              <td><strong>{e.nombre}</strong>{e.puesto && <div className="muted" style={{ fontSize: 12 }}>{e.puesto}</div>}</td>
              <td style={{ fontSize: 13 }}>
                {l ? resumen(l.items, tarifas) || <span className="muted">en cero</span> : <span className="muted">sin cargar</span>}
                {h.descontado > 0 && (
                  <>
                    <div style={{ color: 'var(--bad)' }}>Debía de adelantos: {money(h.debia)}</div>
                    <div style={{ color: 'var(--good)' }}>Adelanto descontado: −{money(h.descontado)}</div>
                  </>
                )}
                {h.debe > 0 ? <div style={{ color: 'var(--bad)', fontWeight: 600 }}>Debe de adelantos: {money(h.debe)}</div>
                  : h.descontado > 0 && <div style={{ color: 'var(--good)', fontWeight: 600 }}>Adelantos saldados</div>}
                {l?.nota && <div className="muted">{l.nota}</div>}
              </td>
              <td className="r" style={{ whiteSpace: 'nowrap' }}>
                {l && l.adelanto_desc > 0 && (
                  <div style={{ fontSize: 12.5 }}>
                    <div className="muted">Total {money(l.total)}</div>
                    <div style={{ color: 'var(--good)' }}>Adelanto −{money(l.adelanto_desc)}</div>
                  </div>
                )}
                <strong>{l ? money(neto(l)) : '—'}</strong>
              </td>
              <td>
                {!l || neto(l) <= 0 ? null : saldo(l) === 0
                  ? <span className="pill good" title={l.pagado_el ? `Pagado el ${fmt(l.pagado_el)}` : undefined}>Pagado{l.medio ? ` · ${l.medio}` : ''}</span>
                  : l.pagado > 0 ? <span className="pill warn">Falta {money(saldo(l))}</span> : <span className="pill">Sin pagar</span>}
              </td>
              <td>{datosBanco(e)}</td>
              <td className="r" style={{ whiteSpace: 'nowrap' }}>
                {l && (
                  <button type="button" className="btn sm" disabled={pending} aria-pressed={!!l.controlado} title={l.controlado ? 'Quitar la marca de controlado' : 'Marcar como controlado: es el número final'}
                    style={l.controlado ? { background: 'var(--good)', borderColor: 'var(--good)', color: '#fff' } : undefined}
                    onClick={() => correr(() => marcarControlado(l.id, !l.controlado))}>✓ {l.controlado ? 'Controlado' : 'Controlar'}</button>
                )}{' '}
                <button type="button" className="btn sm" onClick={() => setVentana({ tipo: 'liq', emp: e, liq: l })}>{l ? 'Editar' : 'Cargar'}</button>{' '}
                {l && l.pagado === 0 && l.total > 0 && <><button type="button" className="btn sm ghost" disabled={pending} title="Dejar esta semana en cero, como sin llenar" onClick={() => { if (confirm(`¿Dejar en 0 lo de ${e.nombre} de este viernes?`)) correr(() => dejarEnCero(l.id)); }}>En 0</button>{' '}</>}
                {l && saldo(l) > 0 && <button type="button" className="btn sm primary" onClick={() => setVentana({ tipo: 'pago', emp: e, liq: l })}>Pagar</button>}
                {l && l.pagado > 0 && <button type="button" className="btn sm ghost" disabled={pending} onClick={() => { if (confirm(`¿Deshacer el pago registrado a ${e.nombre}?`)) correr(() => registrarPago(l.id, 'deshacer')); }}>Deshacer</button>}
              </td>
            </tr>
          );
        })}
      </>
    );
  };

  return (
    <>
      <div className="seg seg-tabs" role="tablist" style={{ marginBottom: 12 }}>
        {([['viernes', 'Pago del viernes'], ['empleados', 'Empleados'], ['unidades', 'Unidades y precios']] as const).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={vista === k} aria-pressed={vista === k} onClick={() => setVista(k)}>{t}</button>
        ))}
      </div>
      {msg && <div className={`banner ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.t}</div>}

      {vista === 'viernes' && (
        <>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
            <Link className="btn sm" href={`/personal?viernes=${sumarDias(viernes, -7)}`} aria-label="Viernes anterior">‹</Link>
            <strong>Viernes {fmt(viernes)}</strong>
            <Link className="btn sm" href={`/personal?viernes=${sumarDias(viernes, 7)}`} aria-label="Viernes siguiente">›</Link>
            <span className="note" style={{ margin: 0 }}>A pagar {money(aPagar)} · pagado {money(pagado)} · falta <b>{money(falta)}</b></span>
            <button type="button" className="btn primary" style={{ marginLeft: 'auto' }} disabled={pending || !empleados.length} onClick={() => correr(() => copiarSemana(viernes))}>Copiar semana anterior</button>
            <button type="button" className="btn" disabled={pending || !empleados.length} title="Trae de los remitos la cantidad de viajes de cada chofer, día por día"
              onClick={() => { if (confirm('Se reemplazan las líneas de viajes de este viernes con lo que dicen los remitos (lo controlado o pagado no se toca). ¿Seguir?')) correr(() => precargarViajes(viernes)); }}>Precargar viajes</button>
            <button type="button" className="btn" disabled={pending || !semana.length} title="Deja en 0 viajes, horas y extras de todos; el semanal queda"
              onClick={() => { if (confirm('¿Poner en 0 los viajes, horas y extras de todos este viernes? El semanal queda y lo controlado o pagado no se toca.')) correr(() => ceroVariables(viernes)); }}>Variables en 0</button>
          </div>
          {semana.length > 0 && (
            <div className={`banner${todoControlado ? ' ok' : ''}`} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span><b>{todoControlado ? 'Todo controlado: ya podés armar los pagos.' : `Controlados ${controlados} de ${semana.length}.`}</b>{sinCargar > 0 && ` Hay ${sinCargar} sin cargar este viernes.`}</span>
              {!todoControlado && (
                <button type="button" className="btn sm" style={{ marginLeft: 'auto' }} disabled={pending}
                  onClick={() => { if (confirm(`¿Marcar como controlados los ${semana.length - controlados} que faltan?`)) correr(() => controlarTodos(viernes)); }}>✓ Marcar todos como controlados</button>
              )}
              {todoControlado && <Link className="btn sm primary" style={{ marginLeft: 'auto' }} href={`/personal/imprimir?viernes=${viernes}`}>Hoja para imprimir (PDF)</Link>}
            </div>
          )}
          {avisos.length > 0 && (
            <div className="banner err" role="alert">
              <b>Antes de pagar, revisá sábados y feriados:</b> hay días que se pagan con recargo a unos y a otros no.
              {avisos.map((a) => (
                <div key={a.fecha} style={{ marginTop: 4 }}><b>{diaLargo(a.fecha)}</b> · con recargo: {a.con.join(', ')} · <b>sin recargo: {a.sin.join(', ')}</b></div>
              ))}
            </div>
          )}
          {atrasadas.length > 0 && (
            <div className="banner err">
              <b>Quedó sin pagar de semanas anteriores:</b>
              {atrasadas.map((l) => (
                <div key={l.id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                  <span>{porId.get(l.empleado_id)?.nombre} · viernes {fmt(l.viernes)} · {money(saldo(l))}{l.pagado > 0 ? ' (pagado en parte)' : ''}</span>
                  <button type="button" className="btn sm" onClick={() => setVentana({ tipo: 'pago', emp: porId.get(l.empleado_id) ?? null, liq: l })}>Pagar</button>
                </div>
              ))}
            </div>
          )}
          {!empleados.length ? <div className="banner">Todavía no hay empleados. Cargalos en la pestaña <b>Empleados</b> (o corré la carga inicial).</div> : (
            <div className="panel" style={{ overflowX: 'auto' }} aria-busy={pending}>
              <table>
                <thead><tr><th>Empleado</th><th>Detalle</th><th className="r">A pagar</th><th>Estado</th><th>Datos</th><th /></tr></thead>
                <tbody>{grupo('fijo', 'Fijos')}{grupo('variable', 'Variables')}</tbody>
              </table>
            </div>
          )}
        </>
      )}

      {vista === 'empleados' && (
        <>
          <p><button type="button" className="btn primary" onClick={() => setVentana({ tipo: 'ficha', emp: null })}>Agregar empleado</button></p>
          <div className="panel" style={{ overflowX: 'auto' }}>
            <table>
              <thead><tr><th>Empleado</th><th>Cómo cobra</th><th className="r">Debe de adelantos</th><th>Datos</th><th /></tr></thead>
              <tbody>
                {empleados.map((e) => (
                  <tr key={e.id} style={e.activo ? undefined : { opacity: 0.55 }}>
                    <td><strong>{e.nombre}</strong>{e.puesto && <div className="muted" style={{ fontSize: 12 }}>{e.puesto}</div>}{!e.activo && <span className="pill">Inactivo</span>}</td>
                    <td>{e.tipo === 'fijo' ? 'Fijo' : 'Variable'}{e.semanal > 0 ? ` · ${money(e.semanal)} por semana` : ''}</td>
                    <td className="r" style={deudaAdelantos(e.id, adelantos, liqs) > 0 ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{money(deudaAdelantos(e.id, adelantos, liqs))}</td>
                    <td>{datosBanco(e)}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn sm" onClick={() => setVentana({ tipo: 'ficha', emp: e })}>Ficha</button>{' '}
                      <button type="button" className="btn sm" onClick={() => setVentana({ tipo: 'adelanto', emp: e })}>Adelantos</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {vista === 'unidades' && <Unidades tarifas={tarifas} viernes={viernes} />}

      {ventana?.tipo === 'liq' && ventana.emp && <EditarSemana tarifas={tarifas} e={ventana.emp} l={ventana.liq} viernes={viernes} liqs={liqs} adelantos={adelantos} onCerrar={() => setVentana(null)} />}
      {ventana?.tipo === 'pago' && ventana.liq && <Pago e={ventana.emp} l={ventana.liq} onCerrar={() => setVentana(null)} />}
      {ventana?.tipo === 'ficha' && <Ficha tarifas={tarifas} viernes={viernes} e={ventana.emp} liqs={liqs} onCerrar={() => setVentana(null)} />}
      {ventana?.tipo === 'adelanto' && ventana.emp && <Adelantos e={ventana.emp} hoy={hoy} liqs={liqs} adelantos={adelantos} onCerrar={() => setVentana(null)} />}
    </>
  );
}

/** Guarda con una acción del servidor y cierra la ventana si salió bien. */
function useGuardar(onCerrar: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const guardar = (fn: () => Promise<Res>, cerrar = true) => {
    setError(null);
    start(async () => { const r = await fn(); if (r.error) setError(r.error); else if (cerrar) onCerrar(); });
  };
  return { error, pending, guardar };
}
function Pie({ onCerrar, pending, onGuardar, texto = 'Guardar' }: { onCerrar: () => void; pending: boolean; onGuardar: () => void; texto?: string }) {
  return (
    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
      <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
      <button type="button" className="btn primary" disabled={pending} onClick={onGuardar}>{pending ? 'Guardando…' : texto}</button>
    </div>
  );
}

const diaLargo = (iso: string) => `${DIAS[new Date(iso + 'T12:00:00Z').getUTCDay()]} ${fmt(iso)}`;
/** "Semanal · Hora oficial 57 · Viaje batea 22": las cantidades sumadas por unidad (o por detalle, si es precio libre). */
function resumen(items: Item[], tarifas: Tarifa[]): string {
  const m = new Map<string, number>();
  for (const i of items) {
    if (i.cantidad * i.precio === 0) continue;
    const k = tarifas.find((t) => t.id === i.tarifa)?.nombre ?? i.concepto;
    m.set(k, (m.get(k) ?? 0) + i.cantidad);
  }
  return [...m].map(([k, n]) => (k === 'Semanal' ? k : `${k} ${txt(n)}`)).join(' · ');
}

/** Semanal primero, después por fecha y al final lo que todavía no tiene fecha. */
const ordenar = (filas: Fila[]) => {
  const k = (f: Fila) => (f.concepto === 'Semanal' ? '0' : f.fecha ? `1${f.fecha}` : '2');
  return [...filas].sort((a, b) => k(a).localeCompare(k(b)));
};
/** Bloque al que pertenece una línea: semanal, un día o sin fecha. */
const bloque = (f: Fila) => (f.concepto === 'Semanal' ? 'Semanal' : f.fecha);
const finde = (iso: string) => !!iso && iso !== 'Semanal' && [0, 6].includes(new Date(iso + 'T12:00:00Z').getUTCDay());
let serie = 0; // identifica cada línea aunque cambie de lugar

interface Fila { id: number; concepto: string; cantidad: string; precio: string; tarifa: string; factor: number; fecha: string }
const aFila = (i: Item, viernes: string): Fila => ({ id: ++serie, concepto: i.concepto, cantidad: txt(i.cantidad), precio: txt(i.precio), tarifa: i.tarifa ?? '', factor: i.factor ?? 1, fecha: i.concepto === 'Semanal' ? '' : fechaDeLinea(i, viernes) ?? '' });

/** Unidad de pago de una línea. Al elegirla se pone el precio vigente (con el recargo que tenga marcado). */
function Unidad({ tarifas, fecha, valor, factor, onChange }: { tarifas: Tarifa[]; fecha: string; valor: string; factor: number; onChange: (c: { tarifa: string; precio?: string; nombre?: string }) => void }) {
  const poner = (id: string) => {
    const t = tarifas.find((x) => x.id === id);
    onChange({ tarifa: id, ...(t ? { precio: txt(Math.round(precioVigente(t, fecha) * factor * 100) / 100), nombre: t.nombre } : {}) });
  };
  return (
    <select value={valor} aria-label="Unidad de pago" onChange={(x) => poner(x.target.value)}>
        <option value="">Precio libre</option>
        {tarifas.filter((t) => t.activo || t.id === valor).map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
      </select>
  );
}

/** Botones de sábado / feriado: un clic suma 50 % o 100 % al precio; otro clic lo saca. */
function Recargo({ factor, onElegir }: { factor: number; onElegir: (f: number) => void }) {
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      {([[1.5, '+50%'], [2, '+100%']] as const).map(([f, t]) => (
        <button key={f} type="button" className={`btn sm${factor === f ? ' primary' : ''}`} aria-pressed={factor === f} title={factor === f ? 'Quitar el recargo' : `Sábado o feriado: ${t}`} onClick={() => onElegir(factor === f ? 1 : f)}>{t}</button>
      ))}
    </span>
  );
}

function EditarSemana({ e, l, viernes, liqs, adelantos, tarifas, onCerrar }: { tarifas: Tarifa[]; e: Empleado; l?: Liquidacion; viernes: string; liqs: Liquidacion[]; adelantos: Adelanto[]; onCerrar: () => void }) {
  const base: Item[] = l ? l.items : proponer(e, liqs.find((x) => x.empleado_id === e.id && x.viernes < viernes), tarifas, viernes);
  const [filas, setFilas] = useState<Fila[]>(() => ordenar(base.map((i) => aFila(i, viernes))));
  const [desc, setDesc] = useState(l?.adelanto_desc ? txt(l.adelanto_desc) : '');
  const [nota, setNota] = useState(l?.nota ?? '');
  const { error, pending, guardar } = useGuardar(onCerrar);
  const items = filas.map((f) => ({ concepto: f.concepto, cantidad: num(f.cantidad), precio: num(f.precio), tarifa: f.tarifa || null, factor: f.factor, fecha: f.fecha || null }));
  const desactualizados = conPrecios(items, tarifas, viernes).some((i, k) => i.precio !== items[k].precio);
  const total = totalItems(items);
  const debe = deudaAdelantos(e.id, adelantos, liqs) + (l?.adelanto_desc ?? 0);
  const cambiar = (i: number, c: Partial<Fila>) => {
    const nuevas = filas.map((f, k) => (k === i ? { ...f, ...c } : f));
    setFilas('fecha' in c ? ordenar(nuevas) : nuevas); // al elegir la fecha, la línea va a su lugar
  };
  return (
    <Modal titulo={`${e.nombre} · viernes ${fmt(viernes)}`} onCerrar={onCerrar} ancho={880}>
      <div style={{ display: 'grid', gap: 10 }}>
        <datalist id="dl-conceptos">{e.conceptos.map((c) => <option key={c.concepto} value={c.concepto} />)}</datalist>
        <table>
          <thead><tr><th>Fecha</th><th>Unidad</th><th className="r">Cantidad</th><th>Sáb. / feriado</th><th className="r">Precio</th><th className="r">Subtotal</th><th /></tr></thead>
          <tbody>
            {filas.map((f, i) => (
              <Fragment key={f.id}>
              {(i === 0 || bloque(filas[i - 1]) !== bloque(f)) && (
                <tr>
                  <td colSpan={7} style={{ background: finde(bloque(f)) ? 'var(--warn-soft)' : 'var(--surface-2)', borderTop: '2px solid var(--line)', fontWeight: 600, fontSize: 13 }}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span>{bloque(f) === 'Semanal' ? 'Semanal' : bloque(f) ? diaLargo(bloque(f)) : 'Sin fecha'}</span>
                      <span>{money(totalItems(items.filter((_, k) => bloque(filas[k]) === bloque(f))))}</span>
                    </span>
                  </td>
                </tr>
              )}
              <tr>
                <td>
                  {f.concepto !== 'Semanal' && (
                    <select value={f.fecha} aria-label="Fecha" onChange={(x) => cambiar(i, { fecha: x.target.value })}>
                      <option value="">Sin fecha</option>
                      {[...diasDeSemana(viernes), ...(f.fecha && !diasDeSemana(viernes).includes(f.fecha) ? [f.fecha] : [])].map((d) => <option key={d} value={d}>{diaLargo(d)}</option>)}
                    </select>
                  )}
                </td>
                <td>
                  {f.concepto === 'Semanal' && !f.tarifa ? 'Semanal' : (
                    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
                      <Unidad tarifas={tarifas} fecha={viernes} valor={f.tarifa} factor={f.factor} onChange={(c) => cambiar(i, { tarifa: c.tarifa, ...(c.precio ? { precio: c.precio } : {}), concepto: c.nombre ?? '' })} />
                      {!f.tarifa && <input type="text" list="dl-conceptos" value={f.concepto} placeholder="¿Qué es?" aria-label="Detalle" onChange={(x) => { const h = e.conceptos.find((c) => c.concepto === x.target.value); cambiar(i, { concepto: x.target.value, ...(h ? { precio: txt(h.precio), tarifa: h.tarifa ?? '', factor: h.factor ?? 1 } : {}) }); }} />}
                    </span>
                  )}
                </td>
                <td><input type="text" inputMode="decimal" value={f.cantidad} aria-label="Cantidad" style={{ width: 80, textAlign: 'right' }} onChange={(x) => cambiar(i, { cantidad: x.target.value })} /></td>
                <td>{f.concepto !== 'Semanal' && <Recargo factor={f.factor} onElegir={(n) => cambiar(i, { factor: n, precio: txt(conRecargo({ precio: num(f.precio), factor: f.factor }, n).precio) })} />}</td>
                <td><input type="text" inputMode="decimal" value={f.precio} aria-label="Precio" disabled={!!f.tarifa} style={{ width: 110, textAlign: 'right' }} onChange={(x) => cambiar(i, { precio: x.target.value })} /></td>
                <td className="r">{money(num(f.cantidad) * num(f.precio))}</td>
                <td><button type="button" className="btn sm ghost" aria-label="Quitar concepto" onClick={() => setFilas(filas.filter((_, k) => k !== i))}>✕</button></td>
              </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
        <div><button type="button" className="btn sm" onClick={() => setFilas([...filas, { id: ++serie, concepto: '', cantidad: '1', precio: '', tarifa: '', factor: 1, fecha: '' }])}>+ Agregar concepto</button>
          {desactualizados && <> <button type="button" className="btn sm" onClick={() => setFilas(ordenar(conPrecios(items, tarifas, viernes).map((i) => aFila(i, viernes))))}>Usar precios vigentes</button></>}
        </div>
        {debe > 0 && <label className="fld">Descontar de adelantos (debe {money(debe)})<input type="text" inputMode="decimal" value={desc} placeholder="0" onChange={(x) => setDesc(x.target.value)} /></label>}
        <label className="fld">Nota (opcional)<input type="text" value={nota} onChange={(x) => setNota(x.target.value)} /></label>
        <p style={{ margin: 0 }}>Total {money(total)}{num(desc) > 0 ? ` · adelanto −${money(num(desc))}` : ''} · <b>a pagar {money(total - num(desc))}</b></p>
        {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
        <Pie onCerrar={onCerrar} pending={pending} onGuardar={() => guardar(() => guardarLiquidacion({ empleadoId: e.id, viernes, items, adelantoDesc: num(desc), nota }))} />
      </div>
    </Modal>
  );
}

function Pago({ e, l, onCerrar }: { e: Empleado | null; l: Liquidacion; onCerrar: () => void }) {
  const [importe, setImporte] = useState(txt(saldo(l)));
  const [medio, setMedio] = useState(e?.alias || e?.cbu ? 'Transferencia' : 'Efectivo');
  const { error, pending, guardar } = useGuardar(onCerrar);
  return (
    <Modal titulo={`Pago a ${e?.nombre ?? ''} · viernes ${fmt(l.viernes)}`} onCerrar={onCerrar}>
      <div style={{ display: 'grid', gap: 10 }}>
        {(e?.alias || e?.cbu) && <p style={{ margin: 0 }}>{e.alias && <>Alias <b>{e.alias}</b><br /></>}{e.cbu && <>CBU / CVU <b>{e.cbu}</b><br /></>}{e.titular && <span className="muted">Titular: {e.titular}</span>}</p>}
        <label className="fld">Importe (falta {money(saldo(l))})<input type="text" inputMode="decimal" value={importe} onChange={(x) => setImporte(x.target.value)} /></label>
        <label className="fld">Medio<select value={medio} onChange={(x) => setMedio(x.target.value)}>{MEDIOS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Solo queda anotado: la app no hace la transferencia.</p>
        {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
        <Pie onCerrar={onCerrar} pending={pending} texto="Registrar pago" onGuardar={() => guardar(() => registrarPago(l.id, { importe: num(importe), medio }))} />
      </div>
    </Modal>
  );
}

function Ficha({ e, liqs, tarifas, viernes, onCerrar }: { tarifas: Tarifa[]; viernes: string; e: Empleado | null; liqs: Liquidacion[]; onCerrar: () => void }) {
  const [d, setD] = useState({
    nombre: e?.nombre ?? '', puesto: e?.puesto ?? '', tipo: (e?.tipo ?? 'fijo') as 'fijo' | 'variable', semanal: e?.semanal ? txt(e.semanal) : '',
    alias: e?.alias ?? '', cbu: e?.cbu ?? '', titular: e?.titular ?? '', notas: e?.notas ?? '', activo: e?.activo ?? true,
  });
  const [conc, setConc] = useState(conPrecios(e?.conceptos ?? [], tarifas, viernes).map((c) => ({ concepto: c.concepto, precio: txt(c.precio), tarifa: c.tarifa ?? '', factor: c.factor ?? 1 })));
  const { error, pending, guardar } = useGuardar(onCerrar);
  const campo = (k: 'nombre' | 'puesto' | 'semanal' | 'alias' | 'cbu' | 'titular' | 'notas', label: string) => (
    <label className="fld">{label}<input type="text" value={d[k]} autoComplete="off" onChange={(x) => setD({ ...d, [k]: x.target.value })} /></label>
  );
  const historial = e ? liqs.filter((l) => l.empleado_id === e.id).slice(0, 12) : [];
  return (
    <Modal titulo={e ? `Ficha de ${e.nombre}` : 'Agregar empleado'} onCerrar={onCerrar} ancho={720}>
      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {campo('nombre', 'Nombre')}{campo('puesto', 'Puesto')}
          <label className="fld">Cómo cobra
            <select value={d.tipo} onChange={(x) => setD({ ...d, tipo: x.target.value as 'fijo' | 'variable' })}>
              <option value="fijo">Fijo (puede tener extras)</option>
              <option value="variable">Variable (horas, viajes)</option>
            </select>
          </label>
          {campo('semanal', 'Importe fijo por semana')}
          {campo('alias', 'Alias')}{campo('cbu', 'CBU / CVU')}{campo('titular', 'Titular de la cuenta')}{campo('notas', 'Notas')}
        </div>
        <b style={{ fontSize: 13 }}>Precios habituales (horas, viajes, extras)</b>
        {conc.map((c, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 120px auto', gap: 8 }}>
            <Unidad tarifas={tarifas} fecha={viernes} valor={c.tarifa} factor={c.factor} onChange={(n) => setConc(conc.map((y, k) => (k === i ? { ...y, tarifa: n.tarifa, precio: n.precio ?? y.precio, concepto: y.concepto || n.nombre || '' } : y)))} />
            <input type="text" value={c.concepto} placeholder="Ej.: Viajes, Horas, Sábado extra" aria-label="Concepto" onChange={(x) => setConc(conc.map((y, k) => (k === i ? { ...y, concepto: x.target.value } : y)))} />
            <input type="text" inputMode="decimal" value={c.precio} placeholder="Precio" aria-label="Precio" disabled={!!c.tarifa} onChange={(x) => setConc(conc.map((y, k) => (k === i ? { ...y, precio: x.target.value } : y)))} />
            <button type="button" className="btn sm ghost" aria-label="Quitar" onClick={() => setConc(conc.filter((_, k) => k !== i))}>✕</button>
          </div>
        ))}
        <div><button type="button" className="btn sm" onClick={() => setConc([...conc, { concepto: '', precio: '', tarifa: '', factor: 1 }])}>+ Agregar precio</button></div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}><input type="checkbox" checked={d.activo} style={{ minHeight: 'auto', width: 16, height: 16, margin: 0, flex: 'none' }} onChange={(x) => setD({ ...d, activo: x.target.checked })} /> Activo (desmarcá si ya no trabaja: se conserva su historial)</label>
        {historial.length > 0 && (
          <details>
            <summary>Últimas semanas</summary>
            <table><tbody>{historial.map((l) => <tr key={l.id}><td>{fmt(l.viernes)}</td><td className="r">{money(neto(l))}</td><td>{saldo(l) === 0 ? 'Pagado' : `Falta ${money(saldo(l))}`}</td></tr>)}</tbody></table>
          </details>
        )}
        {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
        <Pie onCerrar={onCerrar} pending={pending} onGuardar={() => guardar(() => guardarEmpleado({ ...d, id: e?.id ?? null, semanal: num(d.semanal), conceptos: conc.map((c) => ({ concepto: c.concepto, precio: num(c.precio), tarifa: c.tarifa || null, factor: c.factor })) }))} />
      </div>
    </Modal>
  );
}

function Adelantos({ e, hoy, liqs, adelantos, onCerrar }: { e: Empleado; hoy: string; liqs: Liquidacion[]; adelantos: Adelanto[]; onCerrar: () => void }) {
  const [f, setF] = useState(hoy);
  const [importe, setImporte] = useState('');
  const [nota, setNota] = useState('');
  const { error, pending, guardar } = useGuardar(onCerrar);
  const suyos = adelantos.filter((a) => a.empleado_id === e.id);
  return (
    <Modal titulo={`Adelantos de ${e.nombre}`} onCerrar={onCerrar}>
      <div style={{ display: 'grid', gap: 10 }}>
        <p style={{ margin: 0 }}>Debe: <b>{money(deudaAdelantos(e.id, adelantos, liqs))}</b>. Cuánto descontar lo elegís al editar cada viernes.</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="fld">Fecha<input type="date" value={f} onChange={(x) => setF(x.target.value)} /></label>
          <label className="fld">Importe<input type="text" inputMode="decimal" value={importe} onChange={(x) => setImporte(x.target.value)} /></label>
        </div>
        <label className="fld">Nota (opcional)<input type="text" value={nota} onChange={(x) => setNota(x.target.value)} /></label>
        {suyos.length > 0 && (
          <table>
            <tbody>
              {suyos.slice(0, 15).map((a) => (
                <tr key={a.id}>
                  <td>{fmt(a.fecha)}</td><td className="r">{money(a.importe)}</td><td>{a.nota}</td>
                  <td className="r"><button type="button" className="btn sm ghost" aria-label="Borrar adelanto" disabled={pending} onClick={() => { if (confirm(`¿Borrar el adelanto de ${money(a.importe)}?`)) guardar(() => quitarAdelanto(a.id), false); }}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
        <Pie onCerrar={onCerrar} pending={pending} texto="Cargar adelanto" onGuardar={() => guardar(() => cargarAdelanto({ empleadoId: e.id, fecha: f, importe: num(importe), nota }))} />
      </div>
    </Modal>
  );
}

function Unidades({ tarifas, viernes }: { tarifas: Tarifa[]; viernes: string }) {
  const [editando, setEditando] = useState<Tarifa | 'nueva' | null>(null);
  return (
    <>
      <p><button type="button" className="btn primary" onClick={() => setEditando('nueva')}>Agregar unidad</button></p>
      <div className="panel" style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Unidad</th><th className="r">Precio para el viernes {fmt(viernes)}</th><th>Historial</th><th /></tr></thead>
          <tbody>
            {tarifas.map((t) => (
              <tr key={t.id} style={t.activo ? undefined : { opacity: 0.55 }}>
                <td><strong>{t.nombre}</strong>{!t.activo && <> <span className="pill">No se usa</span></>}</td>
                <td className="r"><strong>{money(precioVigente(t, viernes))}</strong></td>
                <td className="muted" style={{ fontSize: 12.5 }}>{[...t.precios].sort((a, b) => b.desde.localeCompare(a.desde)).map((p) => `desde ${fmt(p.desde)}: ${money(p.precio)}`).join(' · ')}</td>
                <td className="r"><button type="button" className="btn sm" onClick={() => setEditando(t)}>Cambiar precio</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">Un aumento rige desde la fecha que pongas. Lo que ya está cargado conserva su precio; para pasarlo al nuevo, abrí esa semana y tocá «Usar precios vigentes».</p>
      {editando && <EditarTarifa t={editando === 'nueva' ? null : editando} viernes={viernes} onCerrar={() => setEditando(null)} />}
    </>
  );
}

function EditarTarifa({ t, viernes, onCerrar }: { t: Tarifa | null; viernes: string; onCerrar: () => void }) {
  const [nombre, setNombre] = useState(t?.nombre ?? '');
  const [precio, setPrecio] = useState(t ? txt(precioVigente(t, viernes)) : '');
  const [desde, setDesde] = useState(viernes);
  const [activo, setActivo] = useState(t?.activo ?? true);
  const { error, pending, guardar } = useGuardar(onCerrar);
  return (
    <Modal titulo={t ? `Cambiar ${t.nombre}` : 'Agregar unidad'} onCerrar={onCerrar}>
      <div style={{ display: 'grid', gap: 10 }}>
        <label className="fld">Nombre<input type="text" value={nombre} onChange={(x) => setNombre(x.target.value)} autoComplete="off" /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="fld">Precio<input type="text" inputMode="decimal" value={precio} onChange={(x) => setPrecio(x.target.value)} /></label>
          <label className="fld">Rige desde (viernes de pago)<input type="date" value={desde} onChange={(x) => setDesde(x.target.value)} /></label>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}><input type="checkbox" checked={activo} style={{ minHeight: 'auto', width: 16, height: 16, margin: 0, flex: 'none' }} onChange={(x) => setActivo(x.target.checked)} /> Se usa (aparece para elegir)</label>
        {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
        <Pie onCerrar={onCerrar} pending={pending} onGuardar={() => guardar(() => guardarTarifa({ id: t?.id ?? null, nombre, precio: num(precio), desde, activo }))} />
      </div>
    </Modal>
  );
}
