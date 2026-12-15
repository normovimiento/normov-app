'use client';
import { fd, idealTxt, money, nf0, norm, pc, unitName, type Frente } from '@/lib/frentes';
import { Usd } from './resumen';

export function Estado({ p }: { p: Frente }) {
  const r = p.cobros;
  const ct = p.montoCI, fact = r.facturado, cob = r.cobrado + r.ret, aCob = r.aCobrar;
  const falta = ct != null ? Math.max(0, ct - fact) : null;
  let debe = 0, favor = 0;
  for (const x of r.prov) { const s = x.pagado - x.devengado; if (s < 0) debe -= s; else favor += s; }
  const pagado = r.prov.reduce((a, x) => a + x.pagado, 0);
  const term = norm(p.estado) === 'terminado';
  const it = idealTxt(p);
  let sub = '';
  if (term) sub = aCob > 0 ? `Falta cobrar ${money(aCob)}` : debe > 0 ? 'Falta pagar a proveedores' : 'Cerrada: cobrada y pagada';
  else if (p.paradaAbierta) sub = `Parada: ${p.paradaAbierta.motivo}`;
  else sub = it?.[1] ? it[1][1] : p.fFin ? `Fin previsto ${fd(p.fFin)}` : '';
  const av = p.pct != null ? Math.max(0, Math.min(1, p.pct)) : ct ? Math.min(1, r.cert / ct) : null;

  const Bar = ({ v, c }: { v: number; c: string }) => <div className="fr-bar"><i style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%`, background: c }} /></div>;
  const Tile = ({ l, v, s, cls, raw }: { l: string; v: string; s?: string; cls?: string; raw?: number | null }) => (
    <div className={`fr-eo-t${cls ? ` ${cls}` : ''}`}><span>{l}</span><b>{v}</b>{raw != null && <Usd p={p} n={raw} />}{s && <small>{s}</small>}</div>
  );
  const L = ({ l, v, raw, cls, s, tot }: { l: string; v: string; raw?: number | null; cls?: string; s?: string; tot?: boolean }) => (
    <div className={`fr-eo-l${tot ? ' tot' : ''}`}><span>{l}{s && <small>{s}</small>}</span><b className={cls}>{v}{raw != null && <Usd p={p} n={raw} />}</b></div>
  );
  const row = (l: string, s: string, v: number | null, cls?: string) => (
    <div className={`fr-wf-row${cls ? ` ${cls}` : ''}`}><span className="l">{l}{s && <small>{s}</small>}</span><span /><span className="v">{v == null ? '—' : money(v)}</span></div>
  );

  const costos = ([['Alquiler de equipos', p.alq], ['Proveedores y materiales', p.prov], ['Otros costos', p.otros], ['Choferes (camiones propios)', p.chofEst], ['Combustible (camiones propios)', p.combEst]] as [string, number | null][])
    .filter((c): c is [string, number] => !!c[1]);
  const G = r.M.filter((m) => norm(m.tipo) === 'gasto');
  const gt = G.reduce((a, m) => a + (m.imp ?? 0), 0);

  return (
    <>
      <div className="fr-sec">
        <h3>Estado de la obra</h3>
        <div className="fr-panel fr-pad">
          {p.tc && <p className="fr-note" style={{ margin: '0 0 10px' }}>Tipo de cambio: $ {p.tc.toLocaleString('es-AR')} por US$ · los montos en dólares son de referencia</p>}
          <div className="fr-eo-tiles">
            <Tile l="Estado" v={p.estado || 'Sin estado'} s={sub} cls={term && aCob > 0 ? 'wa' : ''} />
            <Tile l="Avance" v={av != null ? pc(av) : '—'} s={p.hecho != null && p.cant ? `${nf0.format(p.hecho)} de ${nf0.format(p.cant)} ${unitName(p.unidad || 'viaje', 2)}` : ct && r.cert ? 'según lo certificado' : ''} />
            <Tile l="A cobrar" v={money(aCob)} s={falta ? `y ${money(falta)} sin facturar` : ''} cls={aCob > 0 ? 'wa' : ''} raw={aCob} />
            <Tile l="A pagar" v={money(debe)} s={favor ? `${money(favor)} adelantado a favor` : ''} cls={debe > 0 ? 'cr' : ''} raw={debe} />
            <Tile l="Resultado estimado" v={money(p.res)} s={p.sinIVA && p.res != null ? `${pc(p.res / p.sinIVA)} sobre la venta sin IVA` : ''} cls={p.res != null && p.res < 0 ? 'cr' : 'ok'} raw={p.res} />
          </div>
          <div className="fr-eo-grid">
            <div className="fr-eo-blk">
              <h4>Cobros · {p.cliente || 'cliente'}</h4>
              {ct != null && <L l="Contrato" v={money(ct)} raw={ct} />}
              <L l="Facturado" v={money(fact)} raw={fact} />{ct ? <Bar v={fact / ct} c="var(--gold)" /> : null}
              <L l={`Cobrado${r.ret ? ` (incluye ${money(r.ret)} de retenciones)` : ''}`} v={money(cob)} raw={cob} />{fact ? <Bar v={cob / fact} c="var(--good)" /> : null}
              <L tot l="Falta cobrar de lo facturado" v={money(aCob)} raw={aCob} />
              {falta ? <L l="Falta facturar" v={money(falta)} raw={falta} /> : null}
            </div>
            <div className="fr-eo-blk">
              <h4>Pagos a proveedores</h4>
              {r.prov.length ? (
                <>
                  {r.prov.map((x) => {
                    const s = x.pagado - x.devengado;
                    return <L key={x.nombre} l={x.nombre} s={`${x.devengado ? `debía ${money(x.devengado)} · ` : ''}pagado ${money(x.pagado)}`} v={s < 0 ? `Le debemos ${money(-s)}` : s > 0 ? `${money(s)} a favor` : 'Al día'} cls={s < 0 ? 'neg' : ''} />;
                  })}
                  <L tot l="Total pagado" v={money(pagado)} raw={pagado} />
                </>
              ) : <p className="fr-note" style={{ margin: '4px 0' }}>Sin facturas ni pagos a proveedores cargados.</p>}
            </div>
            <div className="fr-eo-blk">
              <h4>Resultado de la obra</h4>
              <L l="Venta sin IVA" v={money(p.sinIVA)} raw={p.sinIVA} />
              <L l={`− Impuestos y retenciones (${pc(p.imp)})`} v={money(p.impM != null ? -p.impM : null)} raw={p.impM != null ? -p.impM : null} />
              {costos.map(([n, v]) => <L key={n} l={`− ${n === 'Otros costos' && G.length ? 'Gastos de obra (detalle al lado)' : n}`} v={money(-v)} raw={-v} />)}
              <L tot l="Resultado estimado" v={money(p.res)} raw={p.res} cls={(p.res ?? 0) < 0 ? 'neg' : 'pos'} />
            </div>
            {G.length > 0 && (
              <div className="fr-eo-blk">
                <h4>En qué se gastó · {money(gt)}</h4>
                {[...G].sort((a, b) => (b.imp ?? 0) - (a.imp ?? 0)).map((m, i) => {
                  const c = m.notas || m.cp, part = gt ? (m.imp ?? 0) / gt : 0;
                  return (
                    <div key={i}>
                      <L l={c} s={[fd(m.fecha), m.cp && norm(m.cp) !== norm(c) ? m.cp : '', m.comp].filter(Boolean).join(' · ')} v={`${money(m.imp)} · ${pc(part)}`} />
                      <div className="fr-bar" style={{ height: 4 }}><i style={{ width: `${part * 100}%`, background: 'var(--ink-3)' }} /></div>
                    </div>
                  );
                })}
                <L tot l="Total gastos" v={money(gt)} raw={gt} />
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="fr-sec">
        <h3>Detalle del cliente: {p.cliente}</h3>
        <div className="fr-panel fr-pad">
          <div className="fr-wf">
            {r.antCli ? (
              <>
                {row('Anticipo facturado', r.antPct ? `${pc(r.antPct)} del contrato` : '', r.antCli)}
                {row('Anticipo ya descontado en certificados', r.cert ? `${pc(r.antPct)} de ${money(r.cert)} certificados` : 'todavía no hay certificados', r.descontado)}
                {row('Anticipo que falta descontar', '', r.antPend, 'tot')}
              </>
            ) : null}
            {r.precioCI != null && row('Viajes hechos a precio de contrato', `${p.viajes.length} viajes × ${money(r.precioCI)} con IVA`, r.ejec)}
            {row('Certificado hasta hoy', '', r.cert)}
            {r.sinCert != null && row('Hecho sin certificar', r.antCli ? `al certificar se cobra el ${pc(1 - (r.antPct || 0))} (se descuenta el anticipo)` : '', r.sinCert, 'tot')}
            {row('Cobrado', '', r.cobrado)}
            {row('Retenciones', '', r.ret)}
            {row('Saldo a cobrar de lo facturado', '', r.aCobrar, 'tot res')}
          </div>
        </div>
      </div>
      <div className="fr-sec">
        <h3>Proveedores</h3>
        <div className="fr-panel fr-pad">
          {r.prov.length ? r.prov.map((x) => {
            const sal = x.pagado - x.devengado;
            return (
              <div className="fr-wf" style={{ marginBottom: 10 }} key={x.nombre}>
                <div className="fr-wf-row"><span className="l"><b>{x.nombre}</b></span><span /><span /></div>
                {row('Adelantado / pagado', '', x.pagado)}
                {x.facturado ? row('Facturas recibidas', '', x.facturado) : null}
                {x.viajes ? row('Viajes hechos', `${x.viajes} ${x.viajes === 1 ? 'viaje' : 'viajes'}${x.tarifa ? ` × ${money(x.tarifa)} con IVA` : ''}`, x.devengado - x.facturado) : null}
                <div className="fr-wf-row tot res">
                  <span className="l">{sal >= 0 ? 'Saldo a nuestro favor' : 'Le debemos'}{x.tarifa && sal > 0 && <small>cubre {nf0.format(Math.floor(sal / x.tarifa))} viajes más</small>}</span>
                  <span /><span className={`v ${sal >= 0 ? 'pos' : 'neg'}`}>{money(Math.abs(sal))}</span>
                </div>
              </div>
            );
          }) : <div className="empty" style={{ padding: 8 }}>Sin pagos a proveedores.</div>}
        </div>
      </div>
      {r.cheques.length > 0 && (
        <div className="fr-sec">
          <h3>Cheques pendientes de débito</h3>
          <div className="fr-panel">
            <table className="fr-tbl">
              <thead><tr><th>Para</th><th>Comprobante</th><th>Vence</th><th className="n">Importe</th><th>Estado</th></tr></thead>
              <tbody>{r.cheques.map((m, i) => <tr key={i}><td>{m.cp}</td><td>{m.comp || '—'}</td><td>{m.vto ? fd(m.vto) : <span className="fr-flag wa">sin fecha</span>}</td><td className="n">{money(m.imp)}</td><td>{m.estado}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
      {r.M.length > 0 && (
        <div className="fr-sec">
          <h3>Movimientos</h3>
          <div className="fr-panel">
            <table className="fr-tbl">
              <thead><tr><th>Fecha</th><th>Tipo</th><th>Cliente / proveedor</th><th>Medio</th><th className="n">Importe</th><th>Estado</th></tr></thead>
              <tbody>{[...r.M].reverse().map((m, i) => <tr key={i}><td>{fd(m.fecha)}</td><td>{m.tipo}</td><td>{m.cp}</td><td>{m.medio}</td><td className="n">{money(m.imp)}</td><td>{m.estado}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="fr-note" style={{ margin: '6px 2px 0' }}>Los cobros y pagos se cargan en la hoja Movimientos de la planilla Proyectos NORMOV y llegan acá solos.</p>
        </div>
      )}
    </>
  );
}
