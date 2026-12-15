'use client';
import {
  CLOSED, fd, idealTxt, money, nf0, norm, pace, pc, ritmoDe, unitName, urlSegura, usd, type Frente,
} from '@/lib/frentes';

const Item = ({ k, v }: { k: string; v: string | null | undefined }) => { const nil = !v; return <div><dt>{k}</dt><dd className={nil ? 'nil' : undefined}>{nil ? 'Sin cargar' : v}</dd></div>; };
export const Usd = ({ p, n }: { p: Frente; n: number | null | undefined }) => { const t = usd(p.tc, n); return t ? <small className="fr-usd">{t}</small> : null; };

function Cascada({ p }: { p: Frente }) {
  if (p.montoCI == null) return <div className="empty">Cargá el monto contratado con IVA para ver la cascada.</div>;
  const M = p.montoCI, w = (v: number) => Math.max(0, (v / M) * 100);
  let run = M;
  const filas: React.ReactNode[] = [];
  const tot = (l: string, s: string, v: number | null, cls?: string) => {
    if (v == null) return;
    filas.push(
      <div key={l} className={`fr-wf-row tot${cls ? ` ${cls}` : ''}`}>
        <span className="l">{l}{s && <small>{s}</small>}</span>
        <span className="b"><i className={cls === 'res' ? (v < 0 ? 'rn' : 'r') : 't'} style={{ left: 0, width: `${w(Math.abs(v))}%` }} /></span>
        <span className={`v${cls === 'res' ? (v < 0 ? ' neg' : ' pos') : ''}`}>{money(v)}<Usd p={p} n={v} /></span>
      </div>,
    );
  };
  const sub = (l: string, s: string, v: number | null) => {
    if (!v) return;
    const a = run - v;
    filas.push(
      <div key={l} className="fr-wf-row">
        <span className="l">− {l}{s && <small>{s}</small>}</span>
        <span className="b"><i className="s" style={{ left: `${w(Math.max(0, a))}%`, width: `${w(Math.min(v, run))}%` }} /></span>
        <span className="v">{money(-v)}<Usd p={p} n={-v} /></span>
      </div>,
    );
    run = a;
  };
  tot('Monto contratado', 'con IVA', M);
  sub('IVA', pc(p.iva, 1), p.ivaM);
  tot('Monto sin IVA', '', p.sinIVA);
  sub('Impuestos y retenciones', `${pc(p.imp)} sobre sin IVA`, p.impM);
  tot('Neto disponible', '', p.neto);
  sub('Equipos alquilados', p.equipos.some((e) => norm(e.tipo) === 'alquilado') ? 'desde la hoja Equipos' : '', p.alq);
  sub('Proveedores y materiales', '', p.prov);
  sub('Otros costos', '', p.otros);
  sub('Choferes camiones propios', p.chofEst ? `estimado: ${nf0.format(p.vjPropPlan ?? 0)} viajes × ${money(p.pagoChofer)}` : '', p.chofEst);
  sub('Combustible camiones propios', p.combEst ? `estimado: ${nf0.format(p.vjPropPlan ?? 0)} viajes × ${money(p.combViaje)}` : '', p.combEst);
  tot('Te queda', p.margen != null ? `${pc(p.margen, 1)} del monto sin IVA` : '', p.res, 'res');
  return (
    <>
      <div className="fr-wf">{filas}</div>
      {p.tc && <p className="fr-note" style={{ margin: '8px 0 0' }}>Tipo de cambio: $ {p.tc.toLocaleString('es-AR')} por US$</p>}
      <p className="fr-note" style={{ margin: '8px 0 0' }}>
        {p.chofEst ? 'Choferes estimados sin recargos (sábado ×1,5; domingo y feriado ×2). ' : ''}
        {p.combViaje ? '' : 'Combustible de camiones propios todavía sin cargar (columna Combustible por viaje en Proyectos). '}
        No incluye desgaste de equipos propios.
      </p>
    </>
  );
}

function Torta({ p }: { p: Frente }) {
  if (!p.cant || p.hecho == null) return null;
  const f = Math.max(0, Math.min(1, p.hecho / p.cant)), R = 54, C = 60;
  const pt = (x: number): [string, string] => { const a = x * 2 * Math.PI - Math.PI / 2; return [(C + R * Math.cos(a)).toFixed(2), (C + R * Math.sin(a)).toFixed(2)]; };
  let pedazo: React.ReactNode = null;
  if (f >= 1) pedazo = <circle cx={C} cy={C} r={R} fill="var(--gold)" />;
  else if (f > 0) { const e = pt(f); pedazo = <path d={`M${C} ${C} L${C} ${C - R} A${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${e[0]} ${e[1]} Z`} fill="var(--gold)" />; }
  const q = p.exp != null && p.run && p.exp > 0 && p.exp < 1 ? pt(p.exp) : null;
  const falta = Math.max(0, p.cant - p.hecho);
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', padding: '6px 0' }}>
      <svg viewBox="0 0 120 120" width="132" height="132" role="img" aria-label={`Entregado ${nf0.format(p.hecho)} de ${nf0.format(p.cant)}`} style={{ flex: 'none' }}>
        <circle cx={C} cy={C} r={R} fill="var(--surf-3)" />{pedazo}
        {q && <line x1={C} y1={C} x2={q[0]} y2={q[1]} stroke="var(--ink)" strokeWidth={2} strokeDasharray="4 3" />}
        <circle cx={C} cy={C} r={R} fill="none" stroke="var(--surface)" strokeWidth={2} />
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13, minWidth: 0 }}>
        <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: 'var(--gold)', marginRight: 6 }} /><b className="num">{nf0.format(p.hecho)}</b> entregados de <b className="num">{nf0.format(p.cant)}</b> {unitName(p.unidad, p.cant)} · <b className="num">{pc(f, 1)}</b></span>
        <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: 'var(--surf-3)', border: '1px solid var(--line-2)', marginRight: 6 }} />Faltan <b className="num">{nf0.format(falta)}</b> {unitName(p.unidad, falta)}</span>
        {q && p.ideal != null && <span><i style={{ display: 'inline-block', width: 14, borderTop: '2px dashed var(--ink)', marginRight: 6, verticalAlign: 'middle' }} />Ideal a hoy: <b className="num">{nf0.format(Math.round(p.ideal))}</b> {unitName(p.unidad, 2)}</span>}
      </div>
    </div>
  );
}

function Evolucion({ p }: { p: Frente }) {
  const pts = (p.hecho != null && p.cant)
    ? p.avance.filter((a) => a.acum != null && a.fecha).map((a) => ({ fecha: a.fecha as Date, pct: Math.min(1, (a.acum as number) / (p.cant as number)) }))
    : p.avance.filter((a) => a.pct != null && a.fecha).map((a) => ({ fecha: a.fecha as Date, pct: a.pct as number }));
  if (pts.length < 2) return null;
  const W = 600, H = 90, m = 6, t0 = pts[0].fecha.getTime(), t1 = pts[pts.length - 1].fecha.getTime(), sp = t1 - t0 || 1;
  const X = (d: Date) => m + ((d.getTime() - t0) / sp) * (W - 2 * m), Y = (v: number) => H - m - v * (H - 2 * m);
  const linea = pts.map((a, i) => `${i ? 'L' : 'M'}${X(a.fecha).toFixed(1)} ${Y(a.pct).toFixed(1)}`).join(' ');
  const ult = pts[pts.length - 1];
  return (
    <svg className="fr-spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Evolución del avance físico">
      {[0.25, 0.5, 0.75, 1].map((v) => <line key={v} x1={m} x2={W - m} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeWidth={1} />)}
      <path d={`${linea} L${X(ult.fecha).toFixed(1)} ${H - m} L${X(pts[0].fecha).toFixed(1)} ${H - m} Z`} fill="var(--gold-soft)" />
      <path d={linea} fill="none" stroke="var(--gold)" strokeWidth={2.2} strokeLinejoin="round" />
      <circle cx={X(ult.fecha)} cy={Y(ult.pct)} r={4.5} fill="var(--gold)" stroke="var(--surface)" strokeWidth={2} />
    </svg>
  );
}

export function Resumen({ p, hoy }: { p: Frente; hoy: Date }) {
  const pa = pace(p, hoy), it = idealTxt(p), ritmo = ritmoDe(p, hoy);
  const precio = p.precioU != null ? `${money(p.precioU)}${p.unidad ? ` por ${p.unidad}` : ''}` : p.unidad;
  const lc = urlSegura(p.linkContrato), lf = urlSegura(p.linkCarpeta);
  const tareas = [...p.tareas].sort((a, b) => {
    const da = norm(a.estado) === 'hecho', db = norm(b.estado) === 'hecho';
    if (da !== db) return da ? 1 : -1;
    return (a.limite?.getTime() ?? Infinity) - (b.limite?.getTime() ?? Infinity);
  });
  return (
    <>
      {p.flags.length > 0 && <div className="fr-flags">{p.flags.map((f, i) => <span key={i} className={`fr-flag ${f[0]}`}>{f[1]}</span>)}</div>}
      <div className="fr-sec fr-panel fr-pad"><h3>Cuánto nos queda</h3><Cascada p={p} /></div>
      <div className="fr-sec">
        <h3>Avance</h3>
        <div className="fr-panel fr-pad">
          <div className="fr-prog">
            <div className="row"><span>Avance</span><b>{p.hecho != null && p.cant ? `${nf0.format(p.hecho)} de ${nf0.format(p.cant)} ${unitName(p.unidad, p.cant)} · ` : ''}{p.pct != null ? pc(p.pct) : 'sin cargar'}</b></div>
            <div className="fr-track" style={{ height: 10 }}>
              {p.pct != null && <div className="fill" style={{ width: `${Math.min(100, p.pct * 100)}%` }} />}
              {p.exp != null && !CLOSED[p.estado] && <div className="exp" style={{ left: `calc(${p.exp * 100}% - 1px)` }} title={`Ideal a hoy: ${pc(p.exp)}`} />}
            </div>
            <div className="row"><span>{p.exp != null && !CLOSED[p.estado] ? `Según el plazo debería ir en ${pc(p.exp)}` : ''}</span><span>{fd(p.fIni)} → {fd(p.fFin)}</span></div>
            {(ritmo || pa) && <div className="row"><span>{ritmo}</span>{pa && <span className={`fr-flag ${pa[0]}`}>{pa[1]}</span>}</div>}
            {it && <div className="row"><span>{it[0]}</span>{it[1] && <span className={`fr-flag ${it[1][0]}`}>{it[1][1]}</span>}</div>}
          </div>
          <Torta p={p} />
          {p.desdeViajes && <p className="fr-note" style={{ margin: '4px 0 0' }}>El avance se cuenta con los viajes cargados en la hoja Viajes.</p>}
          {p.desdeHoras && <p className="fr-note" style={{ margin: '4px 0 0' }}>El avance se cuenta con las horas cargadas en la hoja Horas.</p>}
          <Evolucion p={p} />
          {p.avance.length ? (
            <div style={{ marginTop: 6 }}>
              {[...p.avance].reverse().slice(0, 40).map((a, i) => (
                <div className="fr-log-it" key={i}>
                  <span className="d">{fd(a.fecha)}</span>
                  <span className="p">{a.cant != null ? `+${nf0.format(a.cant)}` : a.pct != null ? pc(a.pct) : ''}</span>
                  <span className="c">
                    {a.com}{a.por && <span className="fr-note"> · {a.por}</span>}
                    {a.prob && <small>Problema: {a.prob}</small>}
                    {a.prox && <span className="fr-note" style={{ display: 'block' }}>Próximo: {a.prox}</span>}
                  </span>
                </div>
              ))}
              {p.avance.length > 40 && <p className="fr-note">Se muestran los últimos 40 registros.</p>}
            </div>
          ) : <p className="fr-note" style={{ margin: '8px 0 0' }}>Sin registros. Cargá el avance en la hoja Avance con el ID {p.id}.</p>}
        </div>
      </div>
      <div className="fr-sec">
        <h3>Condiciones pactadas</h3>
        <dl className="fr-dl">
          <Item k="Precio" v={precio} />
          <Item k="Cantidad contratada" v={p.cant != null ? `${nf0.format(p.cant)}${p.unidad ? ` ${p.unidad}` : ''}` : ''} />
          <Item k="Anticipo" v={p.anticipo != null ? pc(p.anticipo) : ''} />
          <Item k="Forma de pago" v={p.formaPago} />
          <Item k="Plazo de cobro" v={p.plazoCobro != null ? `${nf0.format(p.plazoCobro)} días` : ''} />
          <Item k="Certificación" v={p.freqCert} />
          <Item k="Cómo se certifica" v={p.comoCert} />
          <Item k="Fondo de reparo" v={p.fondoReparo != null ? pc(p.fondoReparo) : ''} />
          <Item k="Redeterminación de precios" v={p.redet} />
          <Item k="Material lo provee" v={p.material} />
          <Item k="Garantías y pólizas" v={p.garantias} />
          <Item k="Multas y penalidades" v={p.multas} />
          <Item k="Pago chofer por viaje (propios)" v={p.pagoChofer != null ? `${money(p.pagoChofer)} · sábado ×1,5, domingo y feriado ×2` : ''} />
          <Item k="Combustible por viaje (propios)" v={p.combViaje != null ? money(p.combViaje) : ''} />
          <Item k="Horario y condiciones" v={p.horario} />
          <Item k="Adjudicación" v={p.fAdj ? fd(p.fAdj) : ''} />
          <Item k="Plazo de obra" v={p.plazo != null ? `${nf0.format(p.plazo)} días` : p.fIni && p.fFin ? `${Math.round((p.fFin.getTime() - p.fIni.getTime()) / 864e5)} días` : ''} />
        </dl>
      </div>
      <div className="fr-sec">
        <h3>Equipos asignados</h3>
        <div className="fr-panel">
          {p.equipos.length ? (
            <table className="fr-tbl">
              <thead><tr><th>Equipo</th><th className="n">Cant.</th><th>Tipo</th><th>Patente / proveedor</th><th>Período</th><th>Chofer</th><th className="n">Tarifa</th><th className="n">Costo est.</th></tr></thead>
              <tbody>{p.equipos.map((e, i) => (
                <tr key={i}>
                  <td>{e.equipo}{e.conf && <> <span className="fr-flag cr">choque</span></>}</td>
                  <td className="n">{e.cantidad != null ? nf0.format(e.cantidad) : '1'}</td>
                  <td><span className={`fr-tag ${norm(e.tipo) === 'alquilado' ? 'al' : 'pr'}`}>{e.tipo || '—'}</span></td>
                  <td>{e.patente || e.prov}</td>
                  <td>{fd(e.desde ?? p.fIni)} → {fd(e.hasta ?? p.fFin)}</td>
                  <td>{e.chofer}</td>
                  <td className="n">{e.tarifa != null ? `${money(e.tarifa)}${e.unidad ? ` / ${e.unidad}` : ''}` : ''}</td>
                  <td className="n">{e.costo != null ? money(e.costo) : ''}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <div className="empty">Sin equipos asignados. Cargalos en la hoja Equipos con el ID {p.id}.</div>}
        </div>
      </div>
      <div className="fr-sec">
        <h3>Pendientes</h3>
        <div className="fr-panel" style={{ padding: '4px 16px' }}>
          {tareas.length ? tareas.map((t, i) => {
            const hecho = norm(t.estado) === 'hecho', tarde = !hecho && !!t.limite && t.limite < hoy;
            return (
              <div className="fr-todo" key={i}>
                <span className={`st${hecho ? ' done' : tarde ? ' late' : ''}`} />
                <span style={{ flex: 1, minWidth: 0, ...(hecho ? { textDecoration: 'line-through', color: 'var(--ink-3)' } : {}) }}>
                  {t.tarea}<small>{[t.resp, t.limite ? `vence ${fd(t.limite)}` : '', t.estado].filter(Boolean).join(' · ')}</small>
                </span>
              </div>
            );
          }) : <p className="fr-note">Sin pendientes cargados.</p>}
        </div>
      </div>
      <div className="fr-sec">
        <h3>Contacto y riesgos</h3>
        <dl className="fr-dl"><Item k="Contacto del cliente" v={p.contacto} /><Item k="Teléfono" v={p.tel} /><Item k="Riesgos y observaciones" v={p.riesgos} /></dl>
        {(lc || lf) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {lc && <a className="btn" href={lc} target="_blank" rel="noopener noreferrer">Contrato / presupuesto ↗</a>}
            {lf && <a className="btn" href={lf} target="_blank" rel="noopener noreferrer">Carpeta del proyecto ↗</a>}
          </div>
        )}
      </div>
    </>
  );
}
