'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  ACTIVE, CLOSED, ESTADOS, RUBROS, cerrada, contratoTxt, enriquecer, estadoCls, idealTxt, moneyC, norm, nf0, pace, pc, respList, rubroKey, unitName, fd, dias,
  type DatosFrentes, type Frente,
} from '@/lib/frentes';

type Vista = 'frentes' | 'crono' | 'equipos';
const OTRO: [string, string] = ['Otro', 'otro'];
const rc = (r: string) => `var(--r-${rubroKey(r)})`;

export function ListaFrentes({ datos }: { datos: DatosFrentes }) {
  const hoy = useMemo(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }, []);
  const { frentes, choques } = useMemo(() => enriquecer(datos, hoy), [datos, hoy]);
  const [vista, setVista] = useState<Vista>('frentes');
  const [rubros, setRubros] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState('');
  const [grupo, setGrupo] = useState<'estado' | 'rubro'>('estado');
  const [cerradas, setCerradas] = useState(false);

  const visibles = useMemo(() => {
    const alguno = Object.values(rubros).some(Boolean), b = norm(q);
    return frentes.filter((p) => {
      if (!cerradas && cerrada(p)) return false;
      if (alguno && !rubros[rubroKey(p.rubro)]) return false;
      if (b && !norm([p.nombre, p.titulo, p.cliente, p.ubic, p.resp, p.socio, p.id].join(' ')).includes(b)) return false;
      return true;
    });
  }, [frentes, rubros, q, cerradas]);

  return (
    <div className="fr">
      <Kpis frentes={frentes} hoy={hoy} nChoques={choques.length} />
      <div className="fr-filters">
        <div className="fr-tabs" role="tablist">
          {([['frentes', 'Frentes'], ['crono', 'Cronograma'], ['equipos', 'Equipos']] as [Vista, string][]).map(([k, t]) => (
            <button key={k} role="tab" aria-selected={vista === k} onClick={() => setVista(k)}>{t}</button>
          ))}
        </div>
        <Chips frentes={frentes} cerradas={cerradas} rubros={rubros} onToggle={(k) => setRubros((r) => ({ ...r, [k]: !r[k] }))} />
        <input className="fr-search" type="search" placeholder="Buscar obra, cliente o lugar…" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
        {vista === 'frentes' && (
          <div className="fr-seg" aria-label="Agrupar">
            <button aria-pressed={grupo === 'estado'} onClick={() => setGrupo('estado')}>Por estado</button>
            <button aria-pressed={grupo === 'rubro'} onClick={() => setGrupo('rubro')}>Por rubro</button>
          </div>
        )}
        <label className="fr-chk"><input type="checkbox" checked={cerradas} onChange={(e) => setCerradas(e.target.checked)} /> Ver terminadas y canceladas</label>
      </div>
      {vista === 'frentes' && <Tarjetas lista={visibles} grupo={grupo} hoy={hoy} />}
      {vista === 'crono' && <Crono lista={visibles} hoy={hoy} />}
      {vista === 'equipos' && <Equipos lista={visibles} frentes={frentes} choques={choques} hoy={hoy} />}
    </div>
  );
}

function Kpis({ frentes, hoy, nChoques }: { frentes: Frente[]; hoy: Date; nChoques: number }) {
  const L = frentes.filter((p) => !CLOSED[p.estado]);
  const act = L.filter((p) => ACTIVE[p.estado]);
  const sum = (a: Frente[], f: (p: Frente) => number) => a.reduce((s, p) => s + f(p), 0);
  const cart = sum(act, (p) => p.sinIVA ?? 0), res = sum(act, (p) => p.res ?? 0);
  const falta = sum(act, (p) => (p.sinIVA ?? 0) * (1 - Math.min(1, p.pct ?? 0)));
  const P = act.map((p) => pace(p, hoy)).filter((x): x is [string, string] => !!x);
  const atr = P.filter((x) => x[0] === 'cr').length, alg = P.filter((x) => x[0] === 'wa').length, ok = P.filter((x) => x[0] === 'ok').length;
  const exe = L.filter((p) => p.estado === 'En ejecución').length;
  const alertas = sum(L, (p) => p.flags.filter((f) => f[0] === 'cr').length);
  const mix = [...RUBROS, OTRO].map((r) => [r, act.filter((p) => rubroKey(p.rubro) === r[1]).reduce((s, p) => s + (p.sinIVA ?? 0), 0)] as const).filter((x) => x[1] > 0);
  return (
    <section className="fr-kpis" aria-label="Resumen de cartera">
      <div className="fr-kpi lead"><span className="k">Frentes activos</span><span className="v num">{act.length}</span><span className="d">{exe} en ejecución · {act.length - exe} por arrancar</span></div>
      <div className="fr-kpi"><span className="k">Cartera comprometida</span><span className="v num">{moneyC(cart)}</span><span className="d">sin IVA, obras aprobadas en adelante</span>
        {cart > 0 && <div className="fr-mix">{mix.map(([r, v]) => <span key={r[1]} style={{ width: `${(v / cart) * 100}%`, background: `var(--r-${r[1]})` }} title={`${r[0]}: ${moneyC(v)}`} />)}</div>}</div>
      <div className="fr-kpi"><span className="k">Falta ejecutar</span><span className="v num">{moneyC(falta)}</span><span className="d">{cart ? `${pc(falta / cart)} de la cartera, según el avance cargado` : '—'}</span>
        {cart > 0 && <div className="fr-mix"><span style={{ width: `${(1 - falta / cart) * 100}%`, background: 'var(--gold)' }} /></div>}</div>
      <div className="fr-kpi"><span className="k">Ritmo de obra</span><span className={`v${atr ? ' neg' : ''}`}>{P.length ? (atr ? `${atr} ${atr > 1 ? 'atrasadas' : 'atrasada'}` : 'Todo al día') : '—'}</span>
        <span className="d">{P.length ? [ok ? `${ok} al día o adelantadas` : '', alg ? `${alg} algo atrasadas` : ''].filter(Boolean).join(' · ') : 'Sin obras en ejecución con avance'}</span></div>
      <div className="fr-kpi"><span className="k">Resultado estimado</span><span className="v num">{moneyC(res)}</span><span className="d">{cart ? `margen ${pc(res / cart)} sobre sin IVA, con impuestos descontados` : '—'}</span></div>
      <div className="fr-kpi"><span className="k">Alertas críticas</span><span className="v num">{alertas}</span><span className="d">{nChoques ? `${nChoques} choque${nChoques > 1 ? 's' : ''} de equipos` : 'sin choques de equipos'}</span></div>
    </section>
  );
}

function Chips({ frentes, cerradas, rubros, onToggle }: { frentes: Frente[]; cerradas: boolean; rubros: Record<string, boolean>; onToggle: (k: string) => void }) {
  const base = frentes.filter((p) => cerradas || !cerrada(p));
  const usados = [...RUBROS, OTRO].filter((r) => base.some((p) => rubroKey(p.rubro) === r[1]));
  return (
    <div className="fr-chips" aria-label="Filtrar por rubro">
      {usados.map((r) => (
        <button key={r[1]} className="fr-fchip" aria-pressed={!!rubros[r[1]]} onClick={() => onToggle(r[1])}>
          <span className="sw" style={{ background: `var(--r-${r[1]})` }} />{r[0]} <span className="c">{base.filter((p) => rubroKey(p.rubro) === r[1]).length}</span>
        </button>
      ))}
    </div>
  );
}

function Tarjetas({ lista, grupo, hoy }: { lista: Frente[]; grupo: 'estado' | 'rubro'; hoy: Date }) {
  if (!lista.length) return <div className="empty">Ninguna obra coincide con los filtros.</div>;
  const grupos: [string, Frente[], string][] = [];
  if (grupo === 'estado') {
    const orden = [...ESTADOS];
    for (const p of lista) if (!orden.includes(p.estado)) orden.push(p.estado);
    for (const e of orden) { const it = lista.filter((p) => p.estado === e); if (it.length) grupos.push([e, it, '']); }
  } else {
    for (const r of [...RUBROS, OTRO]) { const it = lista.filter((p) => rubroKey(p.rubro) === r[1]); if (it.length) grupos.push([r[0], it, `var(--r-${r[1]})`]); }
  }
  const crit = (p: Frente) => p.flags.filter((f) => f[0] === 'cr').length;
  return (
    <>
      {grupos.map(([nombre, items, color]) => {
        const it = [...items].sort((a, b) => crit(b) - crit(a) || (a.fIni?.getTime() ?? Infinity) - (b.fIni?.getTime() ?? Infinity));
        const tot = it.reduce((s, p) => s + (p.sinIVA ?? 0), 0);
        return (
          <div className="fr-group" key={nombre}>
            <div className="fr-group-hd">
              {color && <span style={{ width: 10, height: 10, borderRadius: 2, background: color }} />}
              <h2>{nombre}</h2><span className="c">{it.length} · {moneyC(tot)} sin IVA</span>
            </div>
            <div className="fr-grid">{it.map((p) => <Tarjeta key={p.id} p={p} hoy={hoy} />)}</div>
          </div>
        );
      })}
    </>
  );
}

function Tarjeta({ p, hoy }: { p: Frente; hoy: Date }) {
  const pc_ = pace(p, hoy), quien = respList(p);
  const fl = p.flags.find((f) => !f[1].startsWith('Atrasada') && !f[1].startsWith('Plazo vencido'));
  const falta = p.cant && p.hecho != null ? `Faltan ${nf0.format(Math.max(0, p.cant - p.hecho))} ${unitName(p.unidad, 2)}` : p.pct != null ? `Falta ${pc(Math.max(0, 1 - p.pct))}` : '';
  const cuando = p.fFin && !CLOSED[p.estado] ? (p.fFin >= hoy ? `${dias(hoy, p.fFin)} d para terminar` : `plazo vencido hace ${dias(p.fFin, hoy)} d`) : p.fIni && p.fIni > hoy ? `arranca en ${dias(hoy, p.fIni)} d` : '';
  const cabeza = p.hecho != null && p.cant ? `${nf0.format(p.hecho)} de ${nf0.format(p.cant)} ${unitName(p.unidad, p.cant)}` : p.pct != null ? '' : 'Sin avance cargado';
  const it = idealTxt(p);
  return (
    <Link className="fr-card" href={`/frentes/${encodeURIComponent(p.id)}`} style={{ ['--rc' as string]: rc(p.rubro) }}>
      <div className="fr-top">
        <div style={{ minWidth: 0 }}>
          <div className="fr-rub">{p.rubro || 'Sin rubro'}</div>
          <h3>{p.titulo || p.nombre}</h3>
          {p.titulo && <div className="fr-note" style={{ marginTop: 2 }}>{p.nombre}</div>}
        </div>
        <span className={`fr-pill ${estadoCls(p.estado)}`}>{p.estado}</span>
      </div>
      <div className="fr-meta"><span>{p.cliente || 'Sin cliente'}</span>{quien.length > 0 && <span>· {quien.join(', ')}</span>}</div>
      <div className="fr-prog">
        <div className="row"><span>{cabeza}</span><b style={{ fontSize: 15 }}>{p.pct != null ? pc(p.pct) : ''}</b></div>
        <div className="fr-track">
          {p.pct != null && <div className="fill" style={{ width: `${Math.min(100, p.pct * 100)}%` }} />}
          {p.exp != null && p.run && <div className="exp" style={{ left: `calc(${p.exp * 100}% - 1px)` }} title={`Dónde debería estar según el plazo: ${pc(p.exp)}`} />}
        </div>
        <div className="row"><span>{[falta, cuando].filter(Boolean).join(' · ')}</span>{pc_ && <span className={`fr-flag ${pc_[0]}`}>{pc_[1]}</span>}</div>
        {it && <div className="row"><span>{it[0]}</span>{it[1] && <span className={`fr-flag ${it[1][0]}`}>{it[1][1]}</span>}</div>}
      </div>
      {fl && <div className="fr-flags"><span className={`fr-flag ${fl[0]}`}>{fl[1]}</span></div>}
      <dl className="fr-terms"><dt>Contrato</dt><dd>{contratoTxt(p)}</dd></dl>
    </Link>
  );
}

// ───────────── cronograma y equipos ─────────────
interface Barra { id?: string; a: Date | null; b: Date | null; c: string; done?: number | null; lab?: string; t: string; conf?: boolean }
interface Fila { id?: string; label: string; sub: string; bars: Barra[] }

function Linea({ rows, lab, hoy }: { rows: Fila[]; lab: number; hoy: Date }) {
  const fechas: Date[] = [];
  for (const r of rows) for (const b of r.bars) { if (b.a) fechas.push(b.a); if (b.b) fechas.push(b.b); }
  if (!fechas.length) return <div className="empty">Cargá fecha de inicio y fin en las obras para verlas acá.</div>;
  const t = (d: Date) => d.getTime();
  const min0 = new Date(Math.min(...fechas.map(t), t(hoy))), max0 = new Date(Math.max(...fechas.map(t), t(hoy)));
  const min = new Date(min0.getFullYear(), min0.getMonth(), 1), max = new Date(max0.getFullYear(), max0.getMonth() + 1, 1);
  const span = t(max) - t(min), x = (d: Date) => ((t(d) - t(min)) / span) * 100;
  const ticks: Date[] = [];
  for (let m = new Date(min); m <= max; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) ticks.push(m);
  const paso = ticks.length > 14 ? 3 : ticks.length > 8 ? 2 : 1;
  return (
    <div style={{ overflowX: 'auto' }}>
      <div className="fr-gantt" style={{ ['--lab' as string]: `${lab}px` }}>
        <div className="fr-g-axis">{ticks.filter((_, i) => i % paso === 0).map((d) => <span key={t(d)} style={{ left: `${x(d)}%` }}>{d.toLocaleDateString('es-AR', { month: 'short', year: '2-digit' }).replace('.', '')}</span>)}</div>
        {rows.map((r, ri) => (
          <div className="fr-g-row" key={`${r.label}-${ri}`}>
            {r.id ? <Link className="fr-g-lab" href={`/frentes/${encodeURIComponent(r.id)}`}><b>{r.label}</b><span>{r.sub}</span></Link> : <div className="fr-g-lab"><b>{r.label}</b><span>{r.sub}</span></div>}
            <div className="fr-g-lane" style={{ position: 'relative' }}>
              {ticks.map((d) => <i key={t(d)} className="fr-g-grid" style={{ left: `${x(d)}%` }} />)}
              <i className={`fr-g-today${ri === 0 ? '' : ' n'}`} style={{ left: `${x(hoy)}%`, ...(ri === 0 ? {} : { top: 0 }) }} />
              {r.bars.filter((b) => b.a && b.b).map((b, i) => {
                const l = x(b.a as Date), w = Math.max(0.8, x(b.b as Date) - l);
                const estilo = { left: `${l}%`, width: `${w}%`, ['--rc' as string]: b.c };
                const cuerpo = <>{b.done != null && <div className="done" style={{ width: `${Math.min(100, b.done * 100)}%` }} />}<span>{b.lab}</span></>;
                return b.id ? <Link key={i} className={`fr-g-bar${b.conf ? ' conf' : ''}`} href={`/frentes/${encodeURIComponent(b.id)}`} style={estilo} title={b.t}>{cuerpo}</Link>
                  : <div key={i} className={`fr-g-bar${b.conf ? ' conf' : ''}`} style={estilo} title={b.t}>{cuerpo}</div>;
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Crono({ lista, hoy }: { lista: Frente[]; hoy: Date }) {
  const L = [...lista].sort((a, b) => (a.fIni?.getTime() ?? Infinity) - (b.fIni?.getTime() ?? Infinity));
  const rows: Fila[] = L.map((p) => ({ id: p.id, label: p.nombre, sub: `${p.cliente || ''} · ${p.estado}`, bars: [{ id: p.id, a: p.fIni, b: p.fFin, c: rc(p.rubro), done: p.pct, lab: p.pct != null ? pc(p.pct) : '', t: `${p.nombre}: ${fd(p.fIni)} a ${fd(p.fFin)}` }] }));
  const sin = L.filter((p) => !p.fIni || !p.fFin);
  return (
    <div className="fr-panel fr-pad">
      <h2 style={{ fontSize: 17 }}>Cronograma de frentes</h2>
      <p className="fr-note" style={{ margin: '2px 0 6px' }}>La parte sólida de cada barra es el avance físico cargado. La línea roja es hoy.</p>
      <Linea rows={rows} lab={220} hoy={hoy} />
      {sin.length > 0 && <p className="fr-note">Sin fechas, no aparecen arriba: {sin.map((p) => p.nombre).join(', ')}</p>}
    </div>
  );
}

function Equipos({ lista, frentes, choques, hoy }: { lista: Frente[]; frentes: Frente[]; choques: ReturnType<typeof enriquecer>['choques']; hoy: Date }) {
  const por = new Map<string, { e: Frente['equipos'][number]; p: Frente }[]>();
  for (const p of lista) for (const e of p.equipos) { const l = por.get(e.equipo) ?? []; l.push({ e, p }); por.set(e.equipo, l); }
  const rows: Fila[] = [...por.keys()].sort((a, b) => a.localeCompare(b, 'es')).map((n) => {
    const L = por.get(n) ?? [], alq = L.some((x) => norm(x.e.tipo) === 'alquilado');
    return { label: n, sub: `${alq ? 'Alquilado' : 'Propio'} · ${L.length} ${L.length > 1 ? 'obras' : 'obra'}`, bars: L.map((x) => ({ id: x.p.id, a: x.e.desde ?? x.p.fIni, b: x.e.hasta ?? x.p.fFin, c: rc(x.p.rubro), conf: x.e.conf, lab: x.p.nombre, t: `${n} en ${x.p.nombre}` })) };
  });
  // equipos propios libres: los que figuran en alguna obra pero no en una activa y vigente
  const ocupados = new Set<string>();
  for (const p of frentes) if (ACTIVE[p.estado]) for (const e of p.equipos) { const h = e.hasta ?? p.fFin; if (!h || h >= hoy) ocupados.add(norm(e.equipo)); }
  const propios = new Map<string, string>();
  for (const p of frentes) for (const e of p.equipos) if (norm(e.tipo) !== 'alquilado') propios.set(norm(e.equipo), e.equipo);
  const libres = [...propios].filter(([k]) => !ocupados.has(k)).map(([, v]) => v).sort((a, b) => a.localeCompare(b, 'es'));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fr-panel">
        <div className="fr-pad" style={{ paddingBottom: choques.length ? 0 : undefined }}>
          <h2 style={{ fontSize: 17 }}>Choques de equipos</h2>
          <p className="fr-note" style={{ margin: '2px 0 6px', color: choques.length ? undefined : 'var(--good)' }}>{choques.length ? 'El mismo equipo asignado a dos obras en fechas que se pisan' : 'Ningún equipo está en dos obras a la vez.'}</p>
        </div>
        {choques.map((c, i) => <div className="fr-conf-it" key={i}><span className="fr-flag cr">{c.equipo}</span><span><b>{c.a.nombre}</b> y <b>{c.b.nombre}</b></span><span className="fr-note">del {fd(c.desde)} al {fd(c.hasta)}</span></div>)}
      </div>
      <div className="fr-panel fr-pad">
        <h2 style={{ fontSize: 17 }}>Ocupación por equipo</h2>
        <p className="fr-note" style={{ margin: '2px 0 6px' }}>Tocá una barra para abrir la obra</p>
        {rows.length ? <Linea rows={rows} lab={200} hoy={hoy} /> : <div className="empty">Todavía no hay equipos asignados. Cargalos en la hoja Equipos con el ID de la obra.</div>}
      </div>
      <div className="fr-panel fr-pad">
        <h2 style={{ fontSize: 17 }}>Equipos propios libres hoy</h2>
        <p className="fr-note" style={{ margin: '2px 0 8px' }}>No asignados a obras activas</p>
        <div className="fr-flags">{libres.length ? libres.map((n) => <span key={n} className="fr-flag nt">{n}</span>) : <span className="fr-note">Todos los equipos propios están asignados.</span>}</div>
      </div>
    </div>
  );
}
