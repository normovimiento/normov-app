'use client';
import { Fragment, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/modal';
import { fecha as fmtFecha, money, num2, remito as fmtRemito, UNIDAD } from '@/lib/format';
import { liquidar, pagarLiquidacion, anularLiquidacion, anularPago } from './actions';

export interface ViajePago {
  id: string; numero: string; fecha: string; cantera: string; cliente: string | null; material: string | null; unidad: string;
  cantidad: number; costo: number; camion: string | null; atrasado: boolean; semana: string;
}
export interface PagoLiq { id: string; fecha: string; monto: number; forma: string; cheque: string; fechaPago: string | null; obs: string | null; deLaApp: boolean }
export interface Liquidacion {
  id: string; numero: number; proveedor: string; desde: string; hasta: string; fecha: string; total: number; viajes: number;
  pagado: number; pendiente: number; sinMovimiento: boolean; pagos: PagoLiq[];
}

const FORMAS = ['Efectivo', 'Transferencia', 'Cheque', 'Banco'];
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** 0 = trajo material esta semana · 1 = le quedan viajes sin liquidar de la semana anterior · 2 = solo atrasados más viejos · 3 = nada pendiente */
type Prioridad = 0 | 1 | 2 | 3;
interface CanteraFila { nombre: string; viajes: ViajePago[]; enSemana: number; prioridad: Prioridad; cantidades: Record<string, number>; costo: number }
const MOTIVO: Record<Prioridad, { texto: string; pill: string } | null> = {
  0: { texto: 'Esta semana', pill: 'good' }, 1: { texto: 'Semana anterior', pill: 'warn' }, 2: { texto: 'Atrasados viejos', pill: 'bad' }, 3: null,
};
const cantidades = (c: Record<string, number>) => Object.entries(c).filter(([, n]) => n > 0).map(([u, n]) => `${num2(n)} ${UNIDAD[u] ?? u}`).join(' · ') || '—';

export function Pagar({ viajes, liquidaciones, proveedores, semana, hoy, puedeCargar, sinCosto, semanaPorCantera }: {
  viajes: ViajePago[]; liquidaciones: Liquidacion[]; proveedores: string[]; semana: { desde: string; hasta: string; anterior: string }; hoy: string; puedeCargar: boolean; sinCosto: number;
  semanaPorCantera: Record<string, number>;
}) {
  const router = useRouter();
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(viajes.filter((v) => !v.atrasado).map((v) => v.id)));
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pagando, setPagando] = useState<Liquidacion | null>(null);
  const [busca, setBusca] = useState('');
  const [verTodos, setVerTodos] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Una fila por cantera: primero las que trajeron material esta semana, después las que tienen viajes sin liquidar
  // de la semana anterior, y al final las que solo tienen atrasados más viejos. Dentro de cada grupo, por costo a pagar.
  const canteras = useMemo(() => {
    const m = new Map<string, CanteraFila>();
    const fila = (nombre: string) => {
      if (!m.has(nombre)) m.set(nombre, { nombre, viajes: [], enSemana: semanaPorCantera[nombre] ?? 0, prioridad: 3, cantidades: {}, costo: 0 });
      return m.get(nombre)!;
    };
    for (const nombre of Object.keys(semanaPorCantera)) fila(nombre);
    for (const v of viajes) {
      const c = fila(v.cantera);
      c.viajes.push(v);
      c.cantidades[v.unidad] = (c.cantidades[v.unidad] ?? 0) + v.cantidad;
      c.costo += v.costo;
    }
    for (const c of m.values()) {
      c.prioridad = c.enSemana > 0 ? 0 : c.viajes.some((v) => v.fecha >= semana.anterior) ? 1 : c.viajes.length ? 2 : 3;
    }
    return [...m.values()].sort((a, b) => a.prioridad - b.prioridad || b.costo - a.costo || a.nombre.localeCompare(b.nombre));
  }, [viajes, semanaPorCantera, semana.anterior]);

  const q = norm(busca);
  const sugeridas = canteras.filter((c) => c.prioridad <= 1);
  const visibles = q ? canteras.filter((c) => norm(c.nombre).includes(q)) : verTodos ? canteras : sugeridas;
  const ocultas = canteras.length - sugeridas.length;

  const toggle = (ids: string[], on: boolean) => setMarcados((prev) => {
    const s = new Set(prev);
    for (const id of ids) if (on) s.add(id); else s.delete(id);
    return s;
  });

  function anularLiq(l: Liquidacion) {
    const extra = l.sinMovimiento ? '' : ' Se borra la compra cargada en la app; si ya se copió a la planilla de Diego, borrá esa fila a mano.';
    if (!confirm(`¿Anular la liquidación N° ${l.numero} de ${l.proveedor} (${money(l.total)})? Sus viajes vuelven a quedar sin liquidar.${extra}`)) return;
    start(async () => { const r = await anularLiquidacion(l.id); setMsg(r.error ? { ok: false, texto: r.error } : { ok: true, texto: `Liquidación N° ${l.numero} anulada.` }); router.refresh(); });
  }
  function anularP(l: Liquidacion, p: PagoLiq) {
    if (!confirm(`¿Anular el pago de ${money(p.monto)} del ${fmtFecha(p.fecha)}? Si ya se copió a la planilla de Diego, borrá esa fila a mano.`)) return;
    start(async () => { const r = await anularPago(p.id); setMsg(r.error ? { ok: false, texto: r.error } : { ok: true, texto: `Pago anulado (liquidación N° ${l.numero}).` }); router.refresh(); });
  }

  return (
    <>
      {msg && <div className={`banner ${msg.ok ? 'ok' : 'err'}`}>{msg.texto}</div>}

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Viajes sin liquidar, por cantera</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Se paga el costo de material de cada viaje (columna Costo de Viajes). Liquidar carga una compra (Debe) en la cuenta del proveedor y la copia a Cta Cte Proveedores de la planilla de Diego.
          {sinCosto > 0 && <> {sinCosto} viaje(s) de la semana no tienen costo cargado y no aparecen acá: corregilos en Viajes o en Precios.</>}
        </p>
        <div className="row" style={{ marginBottom: 10 }}>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cantera…" aria-label="Buscar cantera" style={{ minWidth: 260 }} />
          {!q && (
            <span className="muted" style={{ fontSize: 13.5 }}>
              {verTodos ? `Mostrando las ${canteras.length} canteras.` : `Sugeridas: ${sugeridas.length} canteras con viajes esta semana o sin liquidar de la anterior.`}
              {ocultas > 0 && <> <button type="button" className="btn sm ghost" onClick={() => setVerTodos(!verTodos)}>{verTodos ? 'Ver solo sugeridas' : `Ver ${ocultas} más`}</button></>}
            </span>
          )}
        </div>

        <table>
          <thead>
            <tr><th>Cantera</th><th className="r" title="Costo de material de los viajes sin liquidar">A pagar</th><th /><th className="r" title="Viajes sin liquidar (entre paréntesis, los anotados tarde)">Viajes pend.</th><th className="r" title="Viajes de esta semana con costo, liquidados o no">Esta semana</th><th className="r">Cantidad</th><th className="tf-pegada" /></tr>
          </thead>
          <tbody>
            {visibles.map((c) => {
              const motivo = MOTIVO[c.prioridad];
              const tarde = c.viajes.filter((v) => v.atrasado).length;
              const open = abierto === c.nombre;
              const abrir = () => c.viajes.length && setAbierto(open ? null : c.nombre);
              return (
                <Fragment key={c.nombre}>
                  <tr onClick={abrir} style={{ cursor: c.viajes.length ? 'pointer' : 'default', background: open ? 'var(--surface-2, rgba(0,0,0,.03))' : undefined }}>
                    <td><strong>{c.nombre}</strong></td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}><strong>{c.viajes.length ? money(c.costo) : '—'}</strong></td>
                    <td>{motivo && <span className={`pill ${motivo.pill}`} style={{ whiteSpace: 'nowrap' }}>{motivo.texto}</span>}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>{c.viajes.length || '—'}{tarde > 0 && <span className="muted" style={{ fontSize: 12 }}> ({tarde} tarde)</span>}</td>
                    <td className="r">{c.enSemana || '—'}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>{cantidades(c.cantidades)}</td>
                    <td className="r tf-pegada">
                      {c.viajes.length > 0
                        ? <button type="button" className={`btn sm${open ? '' : ' primary'}`} onClick={(e) => { e.stopPropagation(); abrir(); }}>{open ? 'Cerrar' : 'Ver viajes'}</button>
                        : <span className="muted" style={{ fontSize: 12.5 }}>Todo liquidado</span>}
                    </td>
                  </tr>
                  {open && (
                    <tr><td colSpan={7} style={{ padding: '4px 0 14px 12px', borderLeft: '3px solid var(--accent, var(--ink))' }}>
                      <DetalleCantera cantera={c.nombre} viajes={c.viajes} marcados={marcados} toggle={toggle} proveedores={proveedores} semana={semana} hoy={hoy}
                        puedeCargar={puedeCargar} onListo={(m) => { setMsg(m); setAbierto(null); router.refresh(); }} />
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
            {!visibles.length && (
              <tr><td colSpan={7} className="muted">{q ? `Ninguna cantera coincide con "${busca}".` : 'No hay viajes con costo sin liquidar en la semana ni de la semana anterior.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Liquidaciones de la semana</h2>
        <table>
          <thead><tr><th>N°</th><th>Proveedor</th><th>Viajes</th><th>Fecha</th><th className="r">Total</th><th className="r">Pagado</th><th className="r">Falta pagar</th><th /></tr></thead>
          <tbody>
            {liquidaciones.map((l) => (
              <FilaLiq key={l.id} l={l} puedeCargar={puedeCargar} pending={pending} onPagar={() => setPagando(l)} onAnular={() => anularLiq(l)} onAnularPago={(p) => anularP(l, p)} />
            ))}
            {!liquidaciones.length && <tr><td colSpan={8} className="muted">Todavía no hay liquidaciones para esta semana.</td></tr>}
          </tbody>
        </table>
      </div>

      {pagando && <ModalPago l={pagando} hoy={hoy} onCerrar={() => setPagando(null)} onListo={(m) => { setPagando(null); setMsg(m); router.refresh(); }} />}
    </>
  );
}

function DetalleCantera({ cantera, viajes, marcados, toggle, proveedores, semana, hoy, puedeCargar, onListo }: {
  cantera: string; viajes: ViajePago[]; marcados: Set<string>; toggle: (ids: string[], on: boolean) => void; proveedores: string[];
  semana: { desde: string; hasta: string }; hoy: string; puedeCargar: boolean; onListo: (m: { ok: boolean; texto: string }) => void;
}) {
  const sugerido = proveedores.find((p) => norm(p) === norm(cantera)) ?? proveedores.find((p) => norm(p).includes(norm(cantera)) || norm(cantera).includes(norm(p))) ?? cantera;
  const [proveedor, setProveedor] = useState(cantera === '(sin cantera)' ? '' : sugerido);
  const [fecha, setFecha] = useState(hoy);
  const [factura, setFactura] = useState('');
  const [obs, setObs] = useState('');
  const [yaEnPlanilla, setYaEnPlanilla] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const semanaV = viajes.filter((v) => !v.atrasado), tarde = viajes.filter((v) => v.atrasado);
  const sel = viajes.filter((v) => marcados.has(v.id));
  const total = sel.reduce((s, v) => s + v.costo, 0);

  function guardar() {
    setError(null);
    if (!proveedor.trim()) return setError('Elegí o escribí el proveedor al que se le paga.');
    if (!sel.length) return setError('Marcá al menos un viaje.');
    start(async () => {
      const r = await liquidar({ proveedor, desde: semana.desde, hasta: semana.hasta, fecha, remitos: sel.map((v) => v.id), factura, obs, yaEnPlanilla });
      if (r.error) return setError(r.error);
      onListo({ ok: true, texto: [r.mensaje, r.aviso].filter(Boolean).join(' ') });
    });
  }

  return (
    <>
      <TablaViajes titulo="De la semana" viajes={semanaV} marcados={marcados} toggle={toggle} />
      {tarde.length > 0 && <TablaViajes titulo="Anotados tarde (semanas anteriores, sin liquidar)" viajes={tarde} marcados={marcados} toggle={toggle} conSemana />}
      {puedeCargar && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginTop: 10, maxWidth: 900 }}>
          <label>
            <span className="muted" style={{ fontSize: 12 }}>Proveedor</span><br />
            <input list="proveedores-lista" value={proveedor} onChange={(e) => setProveedor(e.target.value)} style={{ width: '100%' }} />
          </label>
          <label><span className="muted" style={{ fontSize: 12 }}>Fecha de la compra</span><br /><input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} style={{ width: '100%' }} /></label>
          <label><span className="muted" style={{ fontSize: 12 }}>N° factura (opcional)</span><br /><input value={factura} onChange={(e) => setFactura(e.target.value)} style={{ width: '100%' }} /></label>
          <label><span className="muted" style={{ fontSize: 12 }}>Observaciones</span><br /><input value={obs} onChange={(e) => setObs(e.target.value)} style={{ width: '100%' }} /></label>
          <datalist id="proveedores-lista">{proveedores.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
      )}
      {puedeCargar && (
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" className="btn sm primary" disabled={pending || !sel.length} onClick={guardar}>
            {pending ? 'Guardando…' : `Liquidar ${sel.length} viaje${sel.length === 1 ? '' : 's'} (${money(total)})`}
          </button>
          <label className="row" style={{ gap: 6, fontSize: 13.5, cursor: 'pointer' }}>
            <input type="checkbox" checked={yaEnPlanilla} onChange={(e) => setYaEnPlanilla(e.target.checked)} style={{ minHeight: 'auto' }} />
            Ya está cargado en la planilla de Diego: solo marcar los viajes
          </label>
        </div>
      )}
      {error && <div className="banner err" style={{ marginTop: 8 }}>{error}</div>}
    </>
  );
}

function TablaViajes({ titulo, viajes, marcados, toggle, conSemana }: {
  titulo: string; viajes: ViajePago[]; marcados: Set<string>; toggle: (ids: string[], on: boolean) => void; conSemana?: boolean;
}) {
  if (!viajes.length) return null;
  const todos = viajes.every((v) => marcados.has(v.id));
  return (
    <div style={{ marginTop: 8 }}>
      <h3 style={{ fontSize: 12.5, textTransform: 'uppercase', margin: '4px 0' }}>{titulo}</h3>
      <table>
        <thead>
          <tr>
            <th style={{ width: 28 }}><input type="checkbox" checked={todos} onChange={(e) => toggle(viajes.map((v) => v.id), e.target.checked)} aria-label={`Marcar todos: ${titulo}`} style={{ minHeight: 'auto' }} /></th>
            <th>Fecha</th>{conSemana && <th>Semana</th>}<th>Remito</th><th>Cliente</th><th>Material</th><th>Camión</th><th className="r">Cantidad</th><th className="r">Costo</th>
          </tr>
        </thead>
        <tbody>
          {viajes.map((v) => (
            <tr key={v.id} style={marcados.has(v.id) ? undefined : { opacity: 0.6 }}>
              <td><input type="checkbox" checked={marcados.has(v.id)} onChange={(e) => toggle([v.id], e.target.checked)} aria-label={`Marcar remito ${fmtRemito(v.numero)} del ${fmtFecha(v.fecha)}`} style={{ minHeight: 'auto' }} /></td>
              <td>{fmtFecha(v.fecha)}</td>{conSemana && <td className="muted">{v.semana}</td>}
              <td>{fmtRemito(v.numero)}</td><td>{v.cliente ?? '—'}</td><td>{v.material ?? '—'}</td><td>{v.camion ?? '—'}</td>
              <td className="r">{num2(v.cantidad)} {UNIDAD[v.unidad] ?? v.unidad}</td><td className="r">{money(v.costo)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilaLiq({ l, puedeCargar, pending, onPagar, onAnular, onAnularPago }: {
  l: Liquidacion; puedeCargar: boolean; pending: boolean; onPagar: () => void; onAnular: () => void; onAnularPago: (p: PagoLiq) => void;
}) {
  return (
    <>
      <tr>
        <td><strong>{l.numero}</strong></td>
        <td>{l.proveedor} {l.sinMovimiento && <span className="pill info">ya en la planilla</span>}</td>
        <td>{l.viajes} · {fmtFecha(l.desde).slice(0, 5)} al {fmtFecha(l.hasta).slice(0, 5)}</td>
        <td>{fmtFecha(l.fecha)}</td>
        <td className="r">{money(l.total)}</td>
        <td className="r">{l.sinMovimiento ? '—' : money(l.pagado)}</td>
        <td className="r">{l.sinMovimiento ? '—' : l.pendiente > 0.5 ? money(l.pendiente) : <span className="pill good">Pagada</span>}</td>
        <td className="r" style={{ whiteSpace: 'nowrap' }}>
          {puedeCargar && !l.sinMovimiento && l.pendiente > 0.5 && <button type="button" className="btn sm primary" disabled={pending} onClick={onPagar}>Registrar pago</button>}{' '}
          {puedeCargar && !l.pagos.length && <button type="button" className="btn sm danger" disabled={pending} onClick={onAnular}>Anular</button>}
        </td>
      </tr>
      {l.pagos.map((p) => (
        <tr key={p.id} className="muted" style={{ fontSize: 13 }}>
          <td /><td colSpan={3}>↳ Pago {fmtFecha(p.fecha)} · {p.forma || '—'}{p.cheque ? ` N° ${p.cheque}` : ''}{p.fechaPago && p.fechaPago !== p.fecha ? ` · sale el ${fmtFecha(p.fechaPago)}` : ''}{p.obs ? ` · ${p.obs}` : ''}</td>
          <td /><td className="r">{money(p.monto)}</td><td />
          <td className="r">{puedeCargar && p.deLaApp && <button type="button" className="btn sm" disabled={pending} onClick={() => onAnularPago(p)}>Anular pago</button>}</td>
        </tr>
      ))}
    </>
  );
}

function ModalPago({ l, hoy, onCerrar, onListo }: { l: Liquidacion; hoy: string; onCerrar: () => void; onListo: (m: { ok: boolean; texto: string }) => void }) {
  const [monto, setMonto] = useState(String(l.pendiente));
  const [fecha, setFecha] = useState(hoy);
  const [forma, setForma] = useState('Transferencia');
  const [cheque, setCheque] = useState('');
  const [fechaPago, setFechaPago] = useState('');
  const [obs, setObs] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const m = Number(monto.replace(',', '.'));

  function guardar() {
    setError(null);
    if (!(m > 0)) return setError('Poné cuánto se pagó, sin puntos de miles.');
    if (m > l.pendiente + 0.005) return setError(`Solo faltan pagar ${money(l.pendiente)}.`);
    if (forma === 'Cheque' && !cheque.trim()) return setError('Poné el número de cheque.');
    start(async () => {
      const r = await pagarLiquidacion({ liquidacionId: l.id, monto: m, fecha, forma, cheque, fechaPago, obs });
      if (r.error) return setError(r.error);
      onListo({ ok: true, texto: `Pago de ${money(m)} a ${l.proveedor} cargado.${r.aviso ? ` ${r.aviso}` : ''}` });
    });
  }

  return (
    <Modal titulo={`Pago · liquidación N° ${l.numero} · ${l.proveedor}`} onCerrar={onCerrar} ancho={520}>
      <p className="muted" style={{ marginTop: 0 }}>Total {money(l.total)} · pagado {money(l.pagado)} · falta {money(l.pendiente)}</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label><span className="muted" style={{ fontSize: 12 }}>Monto</span><br /><input inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} style={{ width: '100%' }} /></label>
        <label><span className="muted" style={{ fontSize: 12 }}>Fecha</span><br /><input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} style={{ width: '100%' }} /></label>
        <label>
          <span className="muted" style={{ fontSize: 12 }}>Forma de pago</span><br />
          <select value={forma} onChange={(e) => setForma(e.target.value)} style={{ width: '100%' }}>{FORMAS.map((f) => <option key={f}>{f}</option>)}</select>
        </label>
        {forma === 'Cheque'
          ? <label><span className="muted" style={{ fontSize: 12 }}>N° de cheque</span><br /><input value={cheque} onChange={(e) => setCheque(e.target.value)} style={{ width: '100%' }} /></label>
          : <div />}
        <label>
          <span className="muted" style={{ fontSize: 12 }}>{forma === 'Cheque' ? 'Fecha de cobro del cheque' : 'Fecha en que sale la plata'}</span><br />
          <input type="date" value={fechaPago} onChange={(e) => setFechaPago(e.target.value)} style={{ width: '100%' }} />
        </label>
        <label><span className="muted" style={{ fontSize: 12 }}>Observaciones</span><br /><input value={obs} onChange={(e) => setObs(e.target.value)} style={{ width: '100%' }} /></label>
      </div>
      {error && <div className="banner err" style={{ marginTop: 10 }}>{error}</div>}
      <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="btn primary" disabled={pending} onClick={guardar}>{pending ? 'Guardando…' : 'Guardar pago'}</button>
      </div>
    </Modal>
  );
}
