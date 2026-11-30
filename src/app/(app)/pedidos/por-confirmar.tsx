'use client';
import { useState, useTransition } from 'react';
import { Modal } from '@/components/modal';
import { fecha as fmtFecha, haceTiempo, num2, UNIDAD } from '@/lib/format';
import { confirmarPedido, rechazarPedido, type Prioridad } from './actions';

/** Pedido hecho por un cliente desde el portal, esperando que alguien lo revise. */
export interface PedidoAConfirmar {
  id: string; numero: number; cliente: string; obra: string | null; fechaEntrega: string | null;
  nota: string | null; autor: string | null; creado: string;
  items: { material: string; unidad: string; cantidad: number }[];
  /** Lo que pidió como "Otro": al confirmar hay que decir qué material es. */
  otros: { descripcion: string; cantidad: number }[];
}
type Material = { id: string; nombre: string; unidad: string };

const PRIORIDADES: { key: Prioridad; label: string }[] = [
  { key: 'urgente', label: 'Urgente' }, { key: 'alta', label: 'Alta' }, { key: 'normal', label: 'Normal' }, { key: 'baja', label: 'Baja' },
];

export function PorConfirmar({ pedidos, puedeCargar, materiales }: { pedidos: PedidoAConfirmar[]; puedeCargar: boolean; materiales: Material[] }) {
  const [abierto, setAbierto] = useState<{ p: PedidoAConfirmar; modo: 'confirmar' | 'rechazar' } | null>(null);
  if (!pedidos.length) return null;
  return (
    <section className="panel" style={{ borderColor: 'var(--bronze)' }} aria-label="Pedidos a confirmar">
      <div className="panel-h">
        <h2 style={{ margin: 0 }}>A confirmar <span className="pill warn">{pedidos.length}</span></h2>
        <span className="note" style={{ margin: 0 }}>Pedidos que hicieron los clientes desde el portal. No aparecen en el tablero ni en Planeación hasta que los confirmes.</span>
      </div>
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
        {pedidos.map((p) => (
          <article key={p.id} className="kcard" style={{ cursor: 'default' }}>
            <div className="kcard-top">
              <span className="muted">#{p.numero}</span>
              <span className="pill info">Pedido web</span>
              <span className="pill" style={{ marginLeft: 'auto' }}>Lo pide para el {fmtFecha(p.fechaEntrega)}</span>
            </div>
            <div className="kcard-cli">{p.cliente}</div>
            {p.obra && <div className="muted" style={{ fontSize: 13 }}>{p.obra}</div>}
            <table className="kitems">
              <tbody>
                {p.items.map((i) => (
                  <tr key={i.material}><td>{i.material}</td><td className="r">{num2(i.cantidad)} {UNIDAD[i.unidad] ?? i.unidad}</td></tr>
                ))}
                {p.otros.map((o, n) => (
                  <tr key={`otro-${n}`}><td>{o.descripcion} <span className="pill warn" title="El cliente lo pidió como Otro: al confirmar elegí qué material es">Otro</span></td><td className="r">{num2(o.cantidad)} m³</td></tr>
                ))}
              </tbody>
            </table>
            {p.nota && <p className="note" style={{ margin: '6px 0 0' }}><b>Nota:</b> {p.nota}</p>}
            <p className="muted" style={{ fontSize: 12, margin: '6px 0 0' }}>Lo pidió {p.autor ?? 'el cliente'} · {haceTiempo(p.creado)}</p>
            {puedeCargar && (
              <div className="row" style={{ marginTop: 8 }}>
                <button type="button" className="btn sm primary" onClick={() => setAbierto({ p, modo: 'confirmar' })}>Confirmar</button>
                <button type="button" className="btn sm danger" onClick={() => setAbierto({ p, modo: 'rechazar' })}>Rechazar</button>
              </div>
            )}
          </article>
        ))}
      </div>
      {abierto?.modo === 'confirmar' && <Confirmar p={abierto.p} materiales={materiales} onCerrar={() => setAbierto(null)} />}
      {abierto?.modo === 'rechazar' && <Rechazar p={abierto.p} onCerrar={() => setAbierto(null)} />}
    </section>
  );
}

function Confirmar({ p, materiales, onCerrar }: { p: PedidoAConfirmar; materiales: Material[]; onCerrar: () => void }) {
  // Un material real por cada "Otro" (se sugiere el que tenga el mismo nombre, si existe)
  const [reemplazos, setReemplazos] = useState(p.otros.map((o) => ({
    materialId: materiales.find((m) => m.nombre.toUpperCase() === o.descripcion.trim().toUpperCase())?.id ?? '', cantidad: String(o.cantidad),
  })));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fechaEntrega, setFechaEntrega] = useState(p.fechaEntrega ?? '');
  const [prioridad, setPrioridad] = useState<Prioridad>('normal');
  // Sugerencia: más de 12 m³ de algún material = mayorista
  const [segmento, setSegmento] = useState<'minorista' | 'mayorista'>([...p.items, ...p.otros].some((i) => i.cantidad > 12) ? 'mayorista' : 'minorista');
  const [respuesta, setRespuesta] = useState('');
  const cambioFecha = !!p.fechaEntrega && fechaEntrega !== p.fechaEntrega;

  function confirmar() {
    setError(null);
    if (reemplazos.some((r) => !r.materialId)) { setError('Elegí qué material corresponde a cada "Otro".'); return; }
    const lista = reemplazos.map((r) => ({ materialId: r.materialId, cantidad: parseFloat(r.cantidad.replace(',', '.')) }));
    if (lista.some((r) => !(r.cantidad > 0))) { setError('Cada material necesita una cantidad mayor a cero.'); return; }
    start(async () => {
      const r = await confirmarPedido({ id: p.id, fechaEntrega: fechaEntrega || null, prioridad, segmento, respuesta, reemplazos: lista });
      if (r.error) setError(r.error); else onCerrar();
    });
  }
  return (
    <Modal titulo={`Confirmar pedido #${p.numero} · ${p.cliente}`} onCerrar={onCerrar}>
      <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label className="fld">Fecha de entrega
            <input type="date" value={fechaEntrega} onChange={(e) => setFechaEntrega(e.target.value)} />
          </label>
          <label className="fld">Prioridad
            <select value={prioridad} onChange={(e) => setPrioridad(e.target.value as Prioridad)}>
              {PRIORIDADES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </label>
        </div>
        <label className="fld">Tipo de pedido
          <select value={segmento} onChange={(e) => setSegmento(e.target.value as 'minorista' | 'mayorista')}>
            <option value="minorista">Minorista (viajes de hasta 12 m³)</option>
            <option value="mayorista">Mayorista (viajes de más de 12 m³)</option>
          </select>
        </label>
        {p.otros.length > 0 && (
          <div className="fld">Materiales que pidió como &quot;Otro&quot;: elegí cuál es cada uno
            {p.otros.map((o, n) => (
              <div key={n} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
                <span style={{ flex: '0 0 34%', fontSize: 13 }}>&quot;{o.descripcion}&quot;</span>
                <select value={reemplazos[n].materialId} style={{ flex: 1 }} aria-label={`Material para ${o.descripcion}`}
                  onChange={(e) => setReemplazos(reemplazos.map((x, k) => (k === n ? { ...x, materialId: e.target.value } : x)))}>
                  <option value="">Material…</option>
                  {materiales.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                </select>
                <input type="text" inputMode="decimal" value={reemplazos[n].cantidad} style={{ width: 90 }} aria-label="Cantidad"
                  onChange={(e) => setReemplazos(reemplazos.map((x, k) => (k === n ? { ...x, cantidad: e.target.value } : x)))} />
              </div>
            ))}
            <span className="muted" style={{ fontSize: 12 }}>Si no está en la lista, elegí el más parecido y aclaráselo al cliente en el mensaje.</span>
          </div>
        )}
        <label className="fld">Mensaje para el cliente (opcional)
          <textarea value={respuesta} onChange={(e) => setRespuesta(e.target.value)} rows={2} maxLength={1000}
            placeholder={cambioFecha ? 'Ej.: Para esa fecha no llegamos; lo entregamos el …' : 'Ej.: Sale el jueves a primera hora.'} />
        </label>
        {cambioFecha && <p className="note" style={{ margin: 0 }}>Cambiaste la fecha que pidió el cliente ({fmtFecha(p.fechaEntrega)}): conviene explicarle por qué en el mensaje.</p>}
        <p className="note" style={{ margin: 0 }}>Para cambiar materiales o cantidades, confirmalo y editalo en el tablero.</p>
        {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCerrar}>Volver</button>
          <button type="button" className="btn primary" onClick={confirmar} disabled={pending}>{pending ? 'Confirmando…' : 'Confirmar pedido'}</button>
        </div>
      </div>
    </Modal>
  );
}

function Rechazar({ p, onCerrar }: { p: PedidoAConfirmar; onCerrar: () => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  function rechazar() {
    setError(null);
    start(async () => {
      const r = await rechazarPedido(p.id, motivo);
      if (r.error) setError(r.error); else onCerrar();
    });
  }
  return (
    <Modal titulo={`Rechazar pedido #${p.numero} · ${p.cliente}`} onCerrar={onCerrar}>
      <div style={{ display: 'grid', gap: 10 }}>
        <label className="fld">Motivo (lo ve el cliente)
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={1000} placeholder="Ej.: No tenemos ese material hasta fin de mes." />
        </label>
        {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCerrar}>Volver</button>
          <button type="button" className="btn danger" onClick={rechazar} disabled={pending || !motivo.trim()}>{pending ? 'Rechazando…' : 'Rechazar pedido'}</button>
        </div>
      </div>
    </Modal>
  );
}
