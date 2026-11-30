'use client';
import { useState, useTransition } from 'react';
import { Modal } from '@/components/modal';
import { fecha as fmtFecha, num2, UNIDAD } from '@/lib/format';
import { guardarPedidoCliente, cancelarPedidoCliente } from './actions';

export interface PedidoPortal {
  id: string; numero: number; obraId: string | null; obra: string | null; fechaEntrega: string | null;
  estado: 'a_confirmar' | 'pendiente' | 'realizado' | 'remitado' | 'completado' | 'cancelado';
  nota: string | null; respuesta: string | null;
  /** Cuándo se pidió y cuándo se confirmó, ya formateados (fecha y hora). */
  creado: string; confirmado: string | null;
  /** Quién de la empresa hizo el pedido (y si fue el usuario conectado). */
  autor: string | null; esMio: boolean;
  items: { materialId: string; material: string; unidad: string; pedido: number; entregado: number }[];
  /** Lo pedido como "Otro" (todavía sin un material asignado; se define al confirmar). */
  otros: { descripcion: string; cantidad: number }[];
}
const OTRO = '__otro';
export interface CatalogoPortal {
  obras: { id: string; nombre: string }[];
  materiales: { id: string; nombre: string; unidad: string }[];
}

/** Cómo ve el cliente cada estado interno. */
const ESTADO: Record<PedidoPortal['estado'], { texto: string; clase: string }> = {
  a_confirmar: { texto: 'A confirmar', clase: 'warn' },
  pendiente: { texto: 'Confirmado', clase: 'info' },
  realizado: { texto: 'Entregado en parte', clase: 'bronze' },
  remitado: { texto: 'Entregado', clase: 'good' },
  completado: { texto: 'Completado', clase: 'good' },
  cancelado: { texto: 'Cancelado', clase: 'bad' },
};
const unidadTxt = (u: string) => UNIDAD[u] ?? u;
const ABIERTO = (e: PedidoPortal['estado']) => e !== 'completado' && e !== 'cancelado';

export function MisPedidos({ pedidos, cat, hoy }: { pedidos: PedidoPortal[]; cat: CatalogoPortal; hoy: string }) {
  const [editando, setEditando] = useState<PedidoPortal | 'nuevo' | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);
  const [pending, start] = useTransition();
  const abiertos = pedidos.filter((p) => ABIERTO(p.estado));
  const cerrados = pedidos.filter((p) => !ABIERTO(p.estado));

  function cancelar(p: PedidoPortal) {
    if (!confirm(`¿Cancelar el pedido #${p.numero}?`)) return;
    setMsg(null);
    start(async () => {
      const r = await cancelarPedidoCliente(p.id);
      setMsg(r.error ? { tipo: 'err', texto: r.error } : { tipo: 'ok', texto: `Pedido #${p.numero} cancelado.` });
    });
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="primary" onClick={() => { setMsg(null); setEditando('nuevo'); }}>Nuevo pedido</button>
        <span className="note" style={{ margin: 0 }}>{abiertos.length} {abiertos.length === 1 ? 'pedido en curso' : 'pedidos en curso'}</span>
      </div>
      {msg && <div className={`banner ${msg.tipo}`}>{msg.texto}</div>}

      {!abiertos.length && <div className="panel"><p className="muted" style={{ margin: 0 }}>No tenés pedidos en curso. Tocá &quot;Nuevo pedido&quot; para hacer uno.</p></div>}
      {abiertos.map((p) => (
        <Tarjeta key={p.id} p={p} pending={pending} onEditar={() => { setMsg(null); setEditando(p); }} onCancelar={() => cancelar(p)} />
      ))}

      {cerrados.length > 0 && (
        <>
          <h2 style={{ marginTop: 24 }}>Últimos pedidos cerrados</h2>
          {cerrados.map((p) => <Tarjeta key={p.id} p={p} pending={pending} />)}
        </>
      )}

      {editando && (
        <Formulario pedido={editando === 'nuevo' ? null : editando} cat={cat} hoy={hoy}
          onCerrar={() => setEditando(null)}
          onGuardado={(nuevo) => { setEditando(null); setMsg({ tipo: 'ok', texto: nuevo ? 'Recibimos tu pedido. Te lo confirmamos a la brevedad.' : 'Pedido modificado.' }); }} />
      )}
    </>
  );
}

function Tarjeta({ p, pending, onEditar, onCancelar }: { p: PedidoPortal; pending: boolean; onEditar?: () => void; onCancelar?: () => void }) {
  const e = ESTADO[p.estado];
  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <strong>Pedido #{p.numero}</strong>
          <span className={`pill ${e.clase}`}>{e.texto}</span>
        </div>
        <span className="muted" style={{ fontSize: 13 }}>
          {p.obra ?? 'Sin obra específica'} · entrega estimada {fmtFecha(p.fechaEntrega)}
        </span>
      </div>
      <p className="muted" style={{ fontSize: 12.5, margin: '4px 0 0' }}>
        Pedido por <b>{p.esMio ? 'vos' : p.autor ?? 'tu empresa'}</b> el {p.creado}
        {p.confirmado && <> · Confirmado el {p.confirmado}</>}
      </p>
      <table style={{ width: '100%', marginTop: 10, fontSize: 14 }}>
        <thead>
          <tr><th style={{ textAlign: 'left' }}>Material</th><th className="r">Pedido</th><th className="r">Entregado</th><th className="r">Falta</th></tr>
        </thead>
        <tbody>
          {p.items.map((i) => (
            <tr key={i.materialId}>
              <td>{i.material}</td>
              <td className="r">{num2(i.pedido)} {unidadTxt(i.unidad)}</td>
              <td className="r">{num2(i.entregado)} {unidadTxt(i.unidad)}</td>
              <td className="r">{num2(Math.max(0, i.pedido - i.entregado))} {unidadTxt(i.unidad)}</td>
            </tr>
          ))}
          {p.otros.map((o, n) => (
            <tr key={`otro-${n}`}>
              <td>{o.descripcion} <span className="muted" style={{ fontSize: 12 }}>(otro, a definir)</span></td>
              <td className="r">{num2(o.cantidad)} m³</td><td className="r">—</td><td className="r">—</td>
            </tr>
          ))}
        </tbody>
      </table>
      {p.nota && <p className="note" style={{ marginTop: 8 }}><b>Tu nota:</b> {p.nota}</p>}
      {p.respuesta && <div className="banner" style={{ margin: '8px 0 0' }}><b>Respuesta de NORMOV:</b> {p.respuesta}</div>}
      {p.estado === 'a_confirmar' && onEditar && onCancelar && (
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="btn sm" onClick={onEditar} disabled={pending}>Modificar</button>
          <button type="button" className="btn sm danger" onClick={onCancelar} disabled={pending}>Cancelar pedido</button>
          <span className="muted" style={{ fontSize: 12.5 }}>Una vez confirmado, para cambiarlo comunicate con nosotros.</span>
        </div>
      )}
    </div>
  );
}

function Formulario({ pedido, cat, hoy, onCerrar, onGuardado }: { pedido: PedidoPortal | null; cat: CatalogoPortal; hoy: string; onCerrar: () => void; onGuardado: (nuevo: boolean) => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [obraId, setObraId] = useState(pedido?.obraId ?? '');
  const [obraNueva, setObraNueva] = useState('');
  const [otraObra, setOtraObra] = useState(false);
  const [fechaEntrega, setFechaEntrega] = useState(pedido?.fechaEntrega ?? '');
  const [nota, setNota] = useState(pedido?.nota ?? '');
  // Cada renglón es un material del menú, o "Otro" (materialId = OTRO) con lo que escribió el cliente
  type Renglon = { materialId: string; cantidad: string; descripcion: string };
  const vacio: Renglon = { materialId: '', cantidad: '', descripcion: '' };
  const [items, setItems] = useState<Renglon[]>(() => {
    const r: Renglon[] = [
      ...(pedido?.items ?? []).map((i) => ({ materialId: i.materialId, cantidad: String(i.pedido), descripcion: '' })),
      ...(pedido?.otros ?? []).map((o) => ({ materialId: OTRO, cantidad: String(o.cantidad), descripcion: o.descripcion })),
    ];
    return r.length ? r : [vacio];
  });
  const cambiar = (n: number, cambio: Partial<Renglon>) => setItems(items.map((x, k) => (k === n ? { ...x, ...cambio } : x)));
  const unidad = (id: string) => (id === OTRO ? 'm³' : unidadTxt(cat.materiales.find((m) => m.id === id)?.unidad ?? ''));
  // Un material que ya estaba en el pedido pero no está en el menú (lo agregamos nosotros): se sigue mostrando
  const opciones = [...cat.materiales];
  for (const i of pedido?.items ?? []) if (!opciones.some((m) => m.id === i.materialId)) opciones.push({ id: i.materialId, nombre: i.material, unidad: i.unidad });

  function guardar() {
    setError(null);
    if (otraObra && !obraNueva.trim()) { setError('Escribí el nombre o la dirección de la obra nueva.'); return; }
    if (!fechaEntrega) { setError('Elegí la fecha estimada de entrega.'); return; }
    const usados = items.filter((i) => i.materialId || i.cantidad);
    if (usados.some((i) => !i.materialId)) { setError('Elegí el material de cada renglón.'); return; }
    if (usados.some((i) => i.materialId === OTRO && !i.descripcion.trim())) { setError('Escribí qué material necesitás en "Otro".'); return; }
    const num = (s: string) => parseFloat(s.replace(',', '.'));
    const lista = usados.filter((i) => i.materialId !== OTRO).map((i) => ({ materialId: i.materialId, cantidad: num(i.cantidad) }));
    const otros = usados.filter((i) => i.materialId === OTRO).map((i) => ({ descripcion: i.descripcion, cantidad: num(i.cantidad) }));
    start(async () => {
      const r = await guardarPedidoCliente({ id: pedido?.id ?? null, obraId: otraObra ? null : obraId || null, obraNueva: otraObra ? obraNueva : '', fechaEntrega, items: lista, otros, nota });
      if (r.error) setError(r.error); else onGuardado(!pedido);
    });
  }

  return (
    <Modal titulo={pedido ? `Modificar pedido #${pedido.numero}` : 'Nuevo pedido'} onCerrar={onCerrar}>
      <div style={{ display: 'grid', gap: 10 }}>
        <label className="fld">Obra
          <select value={otraObra ? '__nueva' : obraId} onChange={(e) => {
            if (e.target.value === '__nueva') { setOtraObra(true); setObraId(''); } else { setOtraObra(false); setObraId(e.target.value); }
          }}>
            <option value="">Sin obra específica</option>
            {cat.obras.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
            <option value="__nueva">+ Otra obra (nueva)…</option>
          </select>
        </label>
        {otraObra && (
          <label className="fld">Nombre o dirección de la obra nueva
            <input type="text" value={obraNueva} onChange={(e) => setObraNueva(e.target.value)} maxLength={120} placeholder="Ej.: Barrio Las Lomas, lote 14" />
          </label>
        )}
        <label className="fld">Fecha estimada de entrega
          <input type="date" value={fechaEntrega} min={hoy} onChange={(e) => setFechaEntrega(e.target.value)} />
        </label>
        <div className="fld">Materiales y cantidades
          {items.map((it, n) => (
            <div key={n} style={{ display: 'grid', gap: 6, marginTop: 6 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <select value={it.materialId} onChange={(e) => cambiar(n, { materialId: e.target.value })} style={{ flex: 1 }} aria-label="Material">
                  <option value="">Material…</option>
                  {opciones.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
                  <option value={OTRO}>Otro…</option>
                </select>
                <input type="text" inputMode="decimal" placeholder={unidad(it.materialId) || 'Cantidad'} value={it.cantidad} style={{ width: 110 }} aria-label="Cantidad"
                  onChange={(e) => cambiar(n, { cantidad: e.target.value })} />
                <button type="button" className="btn sm" onClick={() => setItems(items.length > 1 ? items.filter((_, k) => k !== n) : [vacio])} aria-label="Quitar material">✕</button>
              </div>
              {it.materialId === OTRO && (
                <input type="text" value={it.descripcion} onChange={(e) => cambiar(n, { descripcion: e.target.value })} maxLength={120}
                  placeholder="¿Qué material necesitás? (ej.: granza, arena lavada)" aria-label="Material que necesitás" />
              )}
            </div>
          ))}
          <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setItems([...items, vacio])}>+ Agregar material</button>
          <span className="muted" style={{ fontSize: 12 }}>Si no encontrás el material en la lista, elegí &quot;Otro…&quot; y escribí cuál necesitás.</span>
        </div>
        <label className="fld">Nota (opcional)
          <textarea value={nota} onChange={(e) => setNota(e.target.value)} maxLength={1000} rows={3} placeholder="Horario de recepción, acceso a la obra, persona de contacto…" />
        </label>
        {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCerrar}>Volver</button>
          <button type="button" className="primary" onClick={guardar} disabled={pending}>{pending ? 'Enviando…' : pedido ? 'Guardar cambios' : 'Enviar pedido'}</button>
        </div>
      </div>
    </Modal>
  );
}
