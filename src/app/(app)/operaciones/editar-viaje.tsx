'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/modal';
import { money } from '@/lib/format';
import type { CatalogoViaje } from '../cargar/datos';
import { catalogoEditor, editarViaje, borrarViaje, type Valores } from './actions';

/** Lo que el botón de cada fila le pasa al editor. */
export interface ViajeEditable { id: string; idViaje: string; valores: Valores }

const EVENTO = 'editar-viaje';
const n = (s: string | undefined) => { const x = Number(String(s ?? '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };

/** Botón de la fila: avisa al editor (uno solo por página, que tiene los menús cargados). */
export function BotonEditarViaje({ viaje }: { viaje: ViajeEditable }) {
  return (
    <button type="button" className="btn sm ghost" title={`Editar o borrar el viaje ${viaje.idViaje}`}
      onClick={() => window.dispatchEvent(new CustomEvent<ViajeEditable>(EVENTO, { detail: viaje }))}>
      Editar
    </button>
  );
}

interface Campo { k: string; label: string; tipo: 'text' | 'date' | 'number' | 'combo' | 'check'; req?: boolean; ayuda?: string }
const CAMPOS: Campo[] = [
  { k: 'fecha', label: 'Fecha', tipo: 'date', req: true },
  { k: 'remito', label: 'N° remito', tipo: 'text', ayuda: 'Vacío = viaje sin número de remito.' },
  { k: 'razon', label: 'Razón social', tipo: 'combo' },
  { k: 'cliente', label: 'Cliente / obra', tipo: 'combo', req: true },
  { k: 'material', label: 'Material', tipo: 'combo', req: true },
  { k: 'cantidad', label: 'Cantidad (m³, t u horas)', tipo: 'number', req: true },
  { k: 'precio', label: 'Precio de venta unitario', tipo: 'number', req: true },
  { k: 'cantera', label: 'Cantera', tipo: 'combo', req: true },
  { k: 'camion', label: 'Camión', tipo: 'combo', req: true },
  { k: 'chofer', label: 'Chofer', tipo: 'combo', req: true },
  { k: 'costoUnit', label: 'Costo del material (unitario)', tipo: 'number' },
  { k: 'iva', label: 'Sumar IVA 21% al total', tipo: 'check' },
];

/** Editor de viajes de la lista: se abre con el botón de cada fila. Permite cambiar todos los datos (menos el ID) o borrar el viaje. */
export function EditorViajes() {
  const router = useRouter();
  const [viaje, setViaje] = useState<ViajeEditable | null>(null);
  const [v, setV] = useState<Valores>({});
  const [cat, setCat] = useState<CatalogoViaje | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [borrando, setBorrando] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const abrir = (e: Event) => {
      const d = (e as CustomEvent<ViajeEditable>).detail;
      setViaje(d); setV(d.valores); setMsg(null); setConfirmar(null); setBorrando(false);
    };
    window.addEventListener(EVENTO, abrir);
    return () => window.removeEventListener(EVENTO, abrir);
  }, []);
  useEffect(() => {
    if (viaje && !cat) void catalogoEditor().then((c) => c && setCat(c)).catch(() => {});
  }, [viaje, cat]);

  if (!viaje) return null;
  const cerrar = () => { if (!pending) setViaje(null); };

  const opciones = (k: string): string[] => {
    if (!cat) return [];
    if (k === 'razon') return cat.razones;
    if (k === 'material') return cat.materiales.map((m) => m.nombre);
    if (k === 'cantera') return cat.canteras;
    if (k === 'camion') return cat.camiones;
    if (k === 'chofer') return cat.choferes;
    if (k === 'cliente') {
      const r = (v.razon ?? '').trim().toUpperCase();
      const de = r ? cat.obras.filter((o) => o.razon.toUpperCase() === r) : cat.obras;
      return [...new Set(de.map((o) => o.nombre))];
    }
    return [];
  };
  const cambiar = (k: string, nuevo: string) => { setConfirmar(null); setMsg(null); setV((p) => ({ ...p, [k]: nuevo })); };

  const terminar = (r: { error: string | null; mensaje?: string; aviso?: string }) => {
    if (r.error) { setMsg({ ok: false, texto: r.error }); return false; }
    router.refresh();
    if (r.aviso) { setMsg({ ok: false, texto: r.aviso }); return false; }
    setViaje(null);
    return true;
  };

  function guardar(ev: React.FormEvent, igual = false) {
    ev.preventDefault();
    if (!viaje) return;
    const faltan = CAMPOS.filter((c) => c.req && !(v[c.k] ?? '').trim()).map((c) => c.label.toLowerCase());
    if (faltan.length) { setMsg({ ok: false, texto: `Falta completar: ${faltan.join(', ')}.` }); return; }
    start(async () => {
      const r = await editarViaje(viaje.id, v, igual);
      if (r.confirmar) { setConfirmar(r.confirmar); return; }
      terminar(r);
    });
  }
  function borrar() {
    if (!viaje) return;
    start(async () => { terminar(await borrarViaje(viaje.id)); });
  }

  const neto = Math.round(n(v.cantidad) * n(v.precio) * 100) / 100;
  const total = v.iva === '1' ? Math.round(neto * 1.21 * 100) / 100 : neto;

  return (
    <Modal titulo={`Editar viaje · ID ${viaje.idViaje}`} onCerrar={cerrar}>
      <form onSubmit={(e) => guardar(e)} className="cform-wrap">
        <div className="cform">
          {CAMPOS.map((c) => {
            const id = `ev-${c.k}`, val = v[c.k] ?? '';
            if (c.tipo === 'check') {
              return (
                <label key={c.k} className="campo check row" style={{ gap: 8 }}>
                  <input type="checkbox" checked={val === '1'} onChange={(e) => cambiar(c.k, e.target.checked ? '1' : '')} style={{ minHeight: 'auto' }} /> {c.label}
                </label>
              );
            }
            const ops = c.tipo === 'combo' ? opciones(c.k) : [];
            return (
              <div key={c.k} className="campo">
                <label htmlFor={id}>{c.label}{c.req && <span className="req"> *</span>}</label>
                <input id={id} type={c.tipo === 'combo' ? 'text' : c.tipo} value={val} autoComplete="off"
                  step={c.tipo === 'number' ? 'any' : undefined} min={c.tipo === 'number' ? 0 : undefined} inputMode={c.tipo === 'number' ? 'decimal' : undefined}
                  list={c.tipo === 'combo' ? `dl-ev-${c.k}` : undefined} onChange={(e) => cambiar(c.k, e.target.value)} />
                {c.tipo === 'combo' && <datalist id={`dl-ev-${c.k}`}>{ops.slice(0, 2000).map((o) => <option key={o} value={o} />)}</datalist>}
                {c.ayuda && <span className="ayuda">{c.ayuda}</span>}
              </div>
            );
          })}
        </div>

        <div className="cresumen">Neto {money(neto)} · Total {money(total)}{n(v.costoUnit) > 0 ? ` · Costo material ${money(Math.round(n(v.costoUnit) * n(v.cantidad) * 100) / 100)}` : ''}</div>
        <p className="note" style={{ margin: 0 }}>El ID del viaje no cambia. Lo que guardes acá se copia a la planilla PRINCIPAL en unos minutos.</p>
        {msg && <div className={`banner ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.texto}</div>}
        {confirmar && (
          <div className="banner" role="alert">
            <strong>Atención:</strong> {confirmar}
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="primary" onClick={(e) => guardar(e, true)} disabled={pending}>{pending ? 'Guardando…' : 'Guardar igual'}</button>
              <button type="button" onClick={() => setConfirmar(null)} disabled={pending}>Cancelar</button>
            </div>
          </div>
        )}
        {borrando && (
          <div className="banner err" role="alert">
            ¿Borrar el viaje {viaje.idViaje} completo? Se borra de la app, de la planilla y su foto adjunta. No se puede deshacer.
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="danger" onClick={borrar} disabled={pending}>{pending ? 'Borrando…' : 'Sí, borrar el viaje'}</button>
              <button type="button" onClick={() => setBorrando(false)} disabled={pending}>Cancelar</button>
            </div>
          </div>
        )}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row">
            <button type="submit" className="primary" disabled={pending || !!confirmar || borrando}>{pending && !borrando ? 'Guardando…' : 'Guardar cambios'}</button>
            <button type="button" onClick={cerrar} disabled={pending}>Cancelar</button>
          </div>
          <button type="button" className="danger" onClick={() => { setConfirmar(null); setBorrando(true); }} disabled={pending || borrando}>Borrar viaje</button>
        </div>
      </form>
    </Modal>
  );
}
