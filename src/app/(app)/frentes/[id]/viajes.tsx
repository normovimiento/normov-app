'use client';
import { useState, useTransition } from 'react';
import { fd, norm, type Frente } from '@/lib/frentes';
import { subirAdjunto, descartarAdjunto } from '@/lib/adjuntos';
import { guardarViaje } from '../../cargar/actions';

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sinDato = (s: string) => !s || /^(pendiente|según el día|segun el dia|-)$/i.test(s.trim());

/** Equipos que hacen viajes (camiones, bateas…): los que no se cobran por hora. */
export function camiones(p: Frente) { return p.equipos.filter((e) => norm(e.unidad) !== 'hora'); }

export function Viajes({ p }: { p: Frente }) {
  const C = camiones(p);
  const ultimo = p.viajes.reduce<Frente['viajes'][number] | null>((a, v) => (!a || v.fecha > a.fecha ? v : a), null);
  const [fecha, setFecha] = useState(ymd(new Date()));
  const [remito, setRemito] = useState('');
  const [eq, setEq] = useState(C.length === 1 ? '0' : '');
  const [chofer, setChofer] = useState(C.length === 1 && !sinDato(C[0].chofer) ? C[0].chofer : '');
  const [cantera, setCantera] = useState('');
  const [m3, setM3] = useState(ultimo?.m3 ? String(ultimo.m3) : '');
  const [foto, setFoto] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const equipo = eq === '' ? null : C[Number(eq)];
  const n = parseFloat(m3.replace(',', '.'));
  // El precio de venta por m³ sale del contrato: si se cobra por viaje, el precio del viaje dividido los m³
  const unidad = norm(p.unidad);
  const precio = p.precioU == null ? 0 : unidad === 'viaje' ? (n > 0 ? Math.round((p.precioU / n) * 100) / 100 : 0) : p.precioU;

  function elegir(i: string) {
    setEq(i);
    const e = i === '' ? null : C[Number(i)];
    if (e && !sinDato(e.chofer)) setChofer(e.chofer);
  }
  function guardar(repetido: boolean) {
    setMsg(null);
    if (!equipo) { setMsg({ ok: false, t: 'Elegí el camión.' }); return; }
    start(async () => {
      let ruta: string | null = null;
      try { if (foto) ruta = await subirAdjunto(foto, 'viajes'); }
      catch (x) { setMsg({ ok: false, t: x instanceof Error ? x.message : 'No se pudo subir la foto.' }); return; }
      const alquilado = norm(equipo.tipo) === 'alquilado';
      const r = await guardarViaje({
        fotoPath: ruta, confirmarRepetido: repetido,
        valores: {
          fecha, remito, razon: p.cliente, cliente: p.nombre, material: p.material || 'VIAJE', cantidad: m3, precio: String(precio), cantera,
          camion: alquilado ? (equipo.prov || equipo.equipo) : (equipo.patente && equipo.patente !== '-' ? equipo.patente : equipo.equipo), chofer: chofer || (alquilado ? equipo.prov : ''),
          frenteId: p.id, tipoEquipo: alquilado ? 'ALQUILADO' : 'PROPIO', proveedor: equipo.prov,
        },
      });
      if (r.confirmar) { if (ruta) await descartarAdjunto(ruta); setConfirmar(r.confirmar); return; }
      if (r.error) { if (ruta) await descartarAdjunto(ruta); setMsg({ ok: false, t: r.error }); return; }
      setConfirmar(null);
      setMsg({ ok: true, t: `${r.mensaje ?? 'Viaje cargado.'} Se anota en la planilla en unos minutos y acá aparece con el próximo sync.` });
      setRemito(''); setFoto(null);
    });
  }

  const ult = [...p.viajes].sort((a, b) => b.fecha.getTime() - a.fecha.getTime()).slice(0, 12);
  return (
    <>
      <div className="fr-sec">
        <h3>Cargar viaje</h3>
        <div className="fr-panel fr-pad">
          {!C.length ? <div className="empty">Este frente no tiene equipos cargados en la hoja Equipos: cargá los camiones ahí para poder elegirlos.</div> : (
            <>
              <div className="fr-hm-form">
                <label className="fld">Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
                <label className="fld">N° remito<input type="text" value={remito} onChange={(e) => { setRemito(e.target.value); setConfirmar(null); }} autoComplete="off" /></label>
                <label className="fld">Camión
                  <select value={eq} onChange={(e) => elegir(e.target.value)}>
                    <option value="">Elegí…</option>
                    {C.map((e, i) => <option key={i} value={i}>{e.equipo} · {e.tipo.toLowerCase()}{e.prov ? ` · ${e.prov}` : ''}</option>)}
                  </select>
                </label>
                <label className="fld">Chofer<input type="text" value={chofer} onChange={(e) => setChofer(e.target.value)} autoComplete="off" /></label>
                <label className="fld">m³<input type="text" inputMode="decimal" value={m3} onChange={(e) => setM3(e.target.value)} /></label>
                <label className="fld">Desde (cantera o planta)<input type="text" value={cantera} onChange={(e) => setCantera(e.target.value)} autoComplete="off" /></label>
                <label className="fld">Foto del remito (opcional)<input type="file" accept="image/*,application/pdf" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} /></label>
              </div>
              <p className="fr-note" style={{ margin: '8px 0 0' }}>
                {p.material ? `Material: ${p.material}. ` : ''}Precio de venta: {p.precioU == null ? 'sin precio en el contrato (se carga en 0)' : `${precio.toLocaleString('es-AR', { maximumFractionDigits: 2 })} por m³, neto`}.
              </p>
              {confirmar && <div className="banner" style={{ marginTop: 8 }}>{confirmar}</div>}
              {msg && <div className={`banner ${msg.ok ? 'ok' : 'err'}`} style={{ marginTop: 8 }} role="status">{msg.t}</div>}
              <div style={{ marginTop: 10 }}>
                <button type="button" className="btn primary" disabled={pending || !fecha || !(n > 0)} onClick={() => guardar(!!confirmar)}>{pending ? 'Guardando…' : confirmar ? 'Cargar igual' : 'Guardar viaje'}</button>
              </div>
              <p className="fr-note" style={{ margin: '8px 0 0' }}>El viaje queda en la hoja PRINCIPAL y en la hoja Viajes de este frente, con el mismo ID.</p>
            </>
          )}
        </div>
      </div>
      <div className="fr-sec">
        <h3>Últimos viajes</h3>
        <div className="fr-panel">
          {ult.length ? (
            <table className="fr-tbl">
              <thead><tr><th>Fecha</th><th>Remito</th><th>Camión</th><th>Tipo</th><th className="n">m³</th></tr></thead>
              <tbody>{ult.map((v, i) => <tr key={i}><td>{fd(v.fecha)}</td><td>{v.remito}</td><td>{v.camion}</td><td>{v.tipo.toLowerCase()}</td><td className="n">{v.m3 ?? '—'}</td></tr>)}</tbody>
            </table>
          ) : <div className="empty">Todavía no hay viajes cargados en este frente.</div>}
        </div>
      </div>
    </>
  );
}
