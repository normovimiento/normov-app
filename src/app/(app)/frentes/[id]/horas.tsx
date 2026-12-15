'use client';
import { useState, useTransition } from 'react';
import { fd, norm, type Frente } from '@/lib/frentes';
import { cargarHoras } from '../actions';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const f1 = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('es-AR', { maximumFractionDigits: 1 }));

/** Horas por máquina: lo contratado (hoja Equipos, "Horas contratadas") contra lo cargado en la hoja Horas. */
export function maquinas(p: Frente) {
  const lista = p.equipos.filter((e) => norm(e.unidad) === 'hora' || e.hsCont).map((e) => ({ nombre: e.equipo, cont: e.hsCont, prov: e.prov }));
  for (const h of p.horas) if (!lista.some((m) => norm(m.nombre) === norm(h.equipo))) lista.push({ nombre: h.equipo, cont: null, prov: '' });
  return lista.map((m) => {
    const R = p.horas.filter((h) => norm(h.equipo) === norm(m.nombre));
    const usadas = R.reduce((a, h) => a + (h.hs ?? 0), 0);
    const sinCert = R.filter((h) => !h.cert).reduce((a, h) => a + (h.hs ?? 0), 0);
    const dias = new Set(R.filter((h) => (h.hs ?? 0) > 0).map((h) => h.fecha.getTime())).size;
    const ult = R.reduce<Date | null>((a, h) => (!a || h.fecha > a ? h.fecha : a), null);
    return { ...m, usadas, sinCert, dias, prom: dias ? usadas / dias : null, ult };
  });
}

export function Horas({ p, puedeEscribir }: { p: Frente; puedeEscribir: boolean }) {
  const M = maquinas(p), H = p.horas;
  const tot = { cont: 0, usadas: 0, sinCert: 0, hayCont: false };
  for (const m of M) { if (m.cont) { tot.cont += m.cont; tot.hayCont = true; } tot.usadas += m.usadas; tot.sinCert += m.sinCert; }

  const porCert = new Map<string, { n: string; hs: Map<string, number>; tot: number; desde: Date; hasta: Date }>();
  for (const h of H) {
    const k = h.cert || 'Sin certificar';
    const c = porCert.get(k) ?? { n: k, hs: new Map(), tot: 0, desde: h.fecha, hasta: h.fecha };
    c.hs.set(norm(h.equipo), (c.hs.get(norm(h.equipo)) ?? 0) + (h.hs ?? 0));
    c.tot += h.hs ?? 0;
    if (h.fecha < c.desde) c.desde = h.fecha;
    if (h.fecha > c.hasta) c.hasta = h.fecha;
    porCert.set(k, c);
  }
  const certs = [...porCert.values()].sort((a, b) => Number(a.n === 'Sin certificar') - Number(b.n === 'Sin certificar') || a.desde.getTime() - b.desde.getTime());

  const porDia = new Map<number, { f: Date; hs: Map<string, number>; tot: number; cert: string }>();
  for (const h of H) {
    const d = porDia.get(h.fecha.getTime()) ?? { f: h.fecha, hs: new Map(), tot: 0, cert: h.cert };
    d.hs.set(norm(h.equipo), (d.hs.get(norm(h.equipo)) ?? 0) + (h.hs ?? 0));
    d.tot += h.hs ?? 0;
    porDia.set(h.fecha.getTime(), d);
  }
  const dias = [...porDia.values()].sort((a, b) => b.f.getTime() - a.f.getTime());

  return (
    <>
      <div className="fr-sec">
        <h3>Horas máquina</h3>
        <div className="fr-panel fr-pad">
          <div className="fr-hm-tot">
            <span className="fr-note">TOTAL DEL FRENTE</span>
            <b>{f1(tot.usadas)}{tot.hayCont ? ` de ${f1(tot.cont)} hs` : ' hs'}</b>
            {tot.hayCont && <span className="fr-note">quedan {f1(tot.cont - tot.usadas)} hs</span>}
            {tot.sinCert > 0 && <span className="fr-flag wa">{f1(tot.sinCert)} hs sin certificar</span>}
          </div>
          {M.length ? (
            <div className="fr-hm-grid">
              {M.map((m) => {
                const pct = m.cont ? Math.min(1, m.usadas / m.cont) : null, rest = m.cont != null ? m.cont - m.usadas : null;
                return (
                  <div className="fr-hm-card" key={m.nombre}>
                    <div className="fr-hm-h"><b>{m.nombre}</b>{m.prov && <span className="fr-note">{m.prov}</span>}</div>
                    <div className="fr-hm-big"><b>{f1(m.usadas)}</b><span>{m.cont ? ` de ${f1(m.cont)} hs` : ' hs'}</span></div>
                    {pct != null && <div className="fr-bar" style={{ height: 8 }}><i style={{ width: `${pct * 100}%`, background: pct >= 1 ? 'var(--good)' : 'var(--gold)' }} /></div>}
                    <div className="fr-hm-sub">
                      {rest != null && (rest > 0 ? <span>Quedan <b>{f1(rest)} hs</b></span> : rest < 0 ? <span className="neg">Pasada por {f1(-rest)} hs</span> : <span className="pos">Paquete completo</span>)}
                      {m.sinCert > 0 && <span className="fr-flag wa">{f1(m.sinCert)} hs sin certificar</span>}
                    </div>
                    <div className="fr-note">
                      {m.dias ? (m.prom != null && m.prom <= 24 ? `${m.dias} ${m.dias === 1 ? 'día' : 'días'} con parte · promedio ${f1(m.prom)} hs/día` : 'Cargado como total del período') : 'Sin horas cargadas'}
                      {m.ult ? ` · último parte ${fd(m.ult)}` : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : <div className="empty">No hay máquinas cargadas en Equipos para este frente.</div>}
          <p className="fr-note" style={{ margin: '10px 0 0' }}>Las horas se cargan en la hoja Horas de la planilla Proyectos NORMOV y vuelven acá con el próximo sync. Quedan «sin certificar» hasta que se anote el certificado en esa hoja.</p>
        </div>
      </div>
      {puedeEscribir && <ParteHoras p={p} M={M} />}
      {certs.length > 0 && (
        <div className="fr-sec">
          <h3>Por certificado</h3>
          <div className="fr-panel">
            <table className="fr-tbl">
              <thead><tr><th>Certificado</th><th>Período</th>{M.map((m) => <th className="n" key={m.nombre}>{m.nombre}</th>)}<th className="n">Total</th></tr></thead>
              <tbody>
                {certs.map((c) => (
                  <tr key={c.n} className={c.n === 'Sin certificar' ? 'fr-hm-pend' : undefined}>
                    <td><b>{c.n}</b></td>
                    <td>{fd(c.desde)}{c.hasta.getTime() !== c.desde.getTime() ? ` al ${fd(c.hasta)}` : ''}</td>
                    {M.map((m) => <td className="n" key={m.nombre}>{f1(c.hs.get(norm(m.nombre)) ?? 0)}</td>)}
                    <td className="n"><b>{f1(c.tot)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className="fr-sec">
        <h3>Partes diarios</h3>
        <div className="fr-panel" style={{ maxHeight: 420, overflowY: 'auto' }}>
          {dias.length ? (
            <table className="fr-tbl">
              <thead><tr><th>Fecha</th>{M.map((m) => <th className="n" key={m.nombre}>{m.nombre}</th>)}<th className="n">Total</th><th>Certificado</th></tr></thead>
              <tbody>
                {dias.map((d) => (
                  <tr key={d.f.getTime()}>
                    <td>{fd(d.f)}</td>
                    {M.map((m) => { const v = d.hs.get(norm(m.nombre)); return <td className="n" key={m.nombre}>{v == null ? '—' : f1(v)}</td>; })}
                    <td className="n"><b>{f1(d.tot)}</b></td>
                    <td>{d.cert || <span className="fr-flag wa">sin certificar</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="empty">Todavía no hay partes de horas.</div>}
        </div>
      </div>
    </>
  );
}

function ParteHoras({ p, M }: { p: Frente; M: ReturnType<typeof maquinas> }) {
  const [fecha, setFecha] = useState(ymd(new Date()));
  const [operador, setOperador] = useState('');
  const [obs, setObs] = useState('');
  const [hs, setHs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [aviso, setAviso] = useState(false);
  const [pending, start] = useTransition();
  const num = (v: string) => parseFloat((v ?? '').replace(',', '.'));
  const filas = M.map((m) => ({ equipo: m.nombre, hs: num(hs[m.nombre] ?? '') })).filter((x) => x.hs > 0);
  // Ya hay horas ese día para alguna de esas máquinas: se confirma guardando de nuevo
  const repetidas = filas.filter((x) => p.horas.some((h) => ymd(h.fecha) === fecha && norm(h.equipo) === norm(x.equipo))).map((x) => x.equipo);

  function guardar() {
    setMsg(null);
    if (repetidas.length && !aviso) { setAviso(true); return; }
    start(async () => {
      const r = await cargarHoras({ frenteId: p.id, fecha, operador, observaciones: obs, horas: filas });
      if (r.error) { setMsg({ ok: false, t: r.error }); return; }
      setMsg({ ok: true, t: 'Parte enviado: se escribe en la hoja Horas en unos minutos y acá aparece con el próximo sync.' });
      setHs({}); setObs(''); setAviso(false);
    });
  }
  if (!M.length) return null;
  return (
    <div className="fr-sec">
      <h3>Cargar parte de horas</h3>
      <div className="fr-panel fr-pad">
        <div className="fr-hm-form">
          <label className="fld">Fecha<input type="date" value={fecha} onChange={(e) => { setFecha(e.target.value); setAviso(false); }} /></label>
          <label className="fld">Operador (opcional)<input type="text" value={operador} onChange={(e) => setOperador(e.target.value)} autoComplete="off" /></label>
          {M.map((m) => (
            <label className="fld" key={m.nombre}>{m.nombre} (hs)
              <input type="text" inputMode="decimal" value={hs[m.nombre] ?? ''} placeholder="0" onChange={(e) => { setHs({ ...hs, [m.nombre]: e.target.value }); setAviso(false); }} />
            </label>
          ))}
        </div>
        <label className="fld" style={{ marginTop: 8 }}>Observaciones<input type="text" value={obs} onChange={(e) => setObs(e.target.value)} autoComplete="off" /></label>
        {aviso && <div className="banner" style={{ marginTop: 8 }}>Ya hay horas cargadas ese día para {repetidas.join(', ')}. Si guardás de nuevo se suman como un parte más.</div>}
        {msg && <div className={`banner ${msg.ok ? 'ok' : 'err'}`} style={{ marginTop: 8 }} role="status">{msg.t}</div>}
        <div style={{ marginTop: 10 }}>
          <button type="button" className="btn primary" disabled={pending || !filas.length || !fecha} onClick={guardar}>{pending ? 'Enviando…' : aviso ? 'Guardar igual' : 'Guardar parte'}</button>
        </div>
        <p className="fr-note" style={{ margin: '8px 0 0' }}>Las horas quedan «sin certificar» hasta que las incluyas en un certificado.</p>
      </div>
    </div>
  );
}
