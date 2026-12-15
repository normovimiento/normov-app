'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { money, num2, fecha as fmtFecha } from '@/lib/format';
import { subirAdjunto, descartarAdjunto } from '@/lib/adjuntos';
import { DATOS_FISCALES } from '@/lib/empresa';
import {
  ALICUOTA_IVA, UNIDADES, calcularTotales, diasHasta, estadoPresupuesto, importeRenglon, leerMonto, resumenVisible, sumarDias, textoDias, ETIQUETA_ESTADO, PILL_ESTADO,
  type Renglon, type RenglonCalculado, type Resultado, type Totales,
} from '@/lib/presupuestos';
import { TablaFiltrable } from '@/components/tabla-filtrable';
import { Modal } from '@/components/modal';
import { VerAdjunto } from '@/components/ver-adjunto';
import { borrarPresupuesto, crearPresupuesto, editarPresupuesto, marcarResultado, type DatosPresupuesto } from './actions';

export interface Presu {
  id: string; numero: number; cliente: string; obra: string | null; fecha: string; vence: string; monto: number; con_iva: boolean;
  neto: number | null; iva: number | null;
  items: string | null; condiciones: string | null; observaciones: string | null;
  resultado: Resultado; resultado_fecha: string | null; archivo_path: string | null; autor: string | null; creado: string;
  renglones: RenglonCalculado[];
}

const VALIDEZ_DEFECTO = 15;
const PCT_IVA = `${Math.round(ALICUOTA_IVA * 100)}%`;
const nro = (n: number) => String(n).padStart(4, '0');

/** Los presupuestos cargados antes del desglose no tienen renglones: se arma uno con el monto total. */
function renglonesDe(p: Presu): { renglones: RenglonCalculado[]; totales: Totales } {
  if (p.renglones.length) return { renglones: p.renglones, totales: { neto: p.neto ?? 0, iva: p.iva ?? 0, total: p.monto } };
  return calcularTotales([{ concepto: p.items?.trim() || 'Según detalle adjunto', cantidad: 1, unidad: null, precio: p.monto, iva_incluido: p.con_iva }]);
}

// ───────────── PDF: descargar y compartir ─────────────
async function armarPdf(p: Presu): Promise<File> {
  const { generarPresupuestoPdf, nombreArchivo } = await import('@/lib/presupuesto-pdf'); // pdf-lib se baja solo cuando hace falta
  const { renglones } = renglonesDe(p);
  const bytes = await generarPresupuestoPdf({
    numero: p.numero, fecha: p.fecha, vence: p.vence, cliente: p.cliente, obra: p.obra, renglones,
    condiciones: p.condiciones, observaciones: p.observaciones,
  }, DATOS_FISCALES);
  return new File([new Uint8Array(bytes)], nombreArchivo(p), { type: 'application/pdf' });
}
function descargar(f: File) {
  const url = URL.createObjectURL(f);
  const a = document.createElement('a');
  a.href = url; a.download = f.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const puedeCompartirArchivos = () =>
  typeof navigator !== 'undefined' && typeof navigator.canShare === 'function'
  && navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.pdf', { type: 'application/pdf' })] });

function BotonesPdf({ p, chico = false }: { p: Presu; chico?: boolean }) {
  const [ocupado, setOcupado] = useState<'pdf' | 'share' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Depende de `navigator`: se mira recién al montar para que el HTML del servidor y el primer render coincidan.
  const [compartible, setCompartible] = useState(false);
  useEffect(() => setCompartible(puedeCompartirArchivos()), []);

  async function bajar() {
    setOcupado('pdf'); setError(null);
    try { descargar(await armarPdf(p)); } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo armar el PDF.'); }
    setOcupado(null);
  }
  async function compartir() {
    setOcupado('share'); setError(null);
    try {
      const f = await armarPdf(p);
      await navigator.share({ files: [f], title: `Presupuesto N° ${nro(p.numero)}`, text: `Presupuesto N° ${nro(p.numero)} de ${DATOS_FISCALES.razonSocial} para ${p.cliente}: ${money(p.monto)}, válido hasta el ${fmtFecha(p.vence)}.` });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : 'No se pudo compartir.');
    }
    setOcupado(null);
  }
  return (
    <>
      <button type="button" className="btn sm" onClick={bajar} disabled={!!ocupado} title="Descargar el presupuesto en PDF para mandarlo al cliente">
        ⤓ {ocupado === 'pdf' ? 'Armando…' : chico ? 'PDF' : 'Descargar PDF'}
      </button>
      {compartible && (
        <button type="button" className="btn sm" onClick={compartir} disabled={!!ocupado} title="Mandar el PDF por WhatsApp, mail, etc.">
          ↗ {ocupado === 'share' ? 'Abriendo…' : 'Compartir'}
        </button>
      )}
      {error && <span className="muted" style={{ color: 'var(--bad)', fontSize: 12 }}>{error}</span>}
    </>
  );
}

// ───────────── listado ─────────────
export function Presupuestos({ lista, hoy, clientes, puedeEscribir }: { lista: Presu[]; hoy: string; clientes: string[]; puedeEscribir: boolean }) {
  const [verId, setVerId] = useState<string | null>(null);
  const [editando, setEditando] = useState<Presu | 'nuevo' | null>(null);
  const ver = verId ? lista.find((p) => p.id === verId) ?? null : null;

  return (
    <>
      {puedeEscribir && (
        <div className="filters">
          <button type="button" className="primary" onClick={() => setEditando('nuevo')}>+ Nuevo presupuesto</button>
        </div>
      )}
      <div className="panel">
        <TablaFiltrable
          nombre="presupuestos" vacio={puedeEscribir ? 'Todavía no hay presupuestos. Cargá el primero con «Nuevo presupuesto».' : 'Todavía no hay presupuestos.'}
          columnas={[
            { key: 'numero', titulo: 'N°' }, { key: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
            { key: 'cliente', titulo: 'Cliente' }, { key: 'obra', titulo: 'Obra' }, { key: 'resumen', titulo: 'Resumen' },
            { key: 'monto', titulo: 'Total', tipo: 'plata', sumar: true }, { key: 'vence', titulo: 'Vence', tipo: 'fecha' },
            { key: 'dias', titulo: 'Días', tipo: 'numero' }, { key: 'estado', titulo: 'Estado' }, { key: 'acc', titulo: '', fija: true },
          ]}
          filas={lista.map((p) => {
            const est = estadoPresupuesto(p, hoy);
            const d = diasHasta(p.vence, hoy);
            const pendiente = p.resultado === 'pendiente';
            return {
              id: p.id,
              v: {
                numero: nro(p.numero), fecha: p.fecha, cliente: p.cliente, obra: p.obra, resumen: p.items, monto: p.monto, vence: p.vence,
                dias: pendiente ? d : null, estado: ETIQUETA_ESTADO[est],
              },
              celdas: {
                numero: <button type="button" className="btn sm ghost" onClick={() => setVerId(p.id)} title="Ver el detalle">{nro(p.numero)}</button>,
                resumen: p.items ? <span className="presu-resumen" title={p.items}>{p.items}</span> : <span className="muted">—</span>,
                dias: pendiente ? <span className="muted" style={{ whiteSpace: 'nowrap' }}>{textoDias(d)}</span> : <span className="muted">—</span>,
                estado: <span className={`pill ${PILL_ESTADO[est]}`}>{ETIQUETA_ESTADO[est]}</span>,
                acc: (
                  <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                    <button type="button" className="btn sm" onClick={() => setVerId(p.id)}>Ver</button>
                    <BotonesPdf p={p} chico />
                  </span>
                ),
              },
            };
          })}
        />
      </div>

      {ver && !editando && (
        <Detalle p={ver} hoy={hoy} puedeEscribir={puedeEscribir} onCerrar={() => setVerId(null)} onEditar={() => setEditando(ver)} />
      )}
      {editando && (
        <Formulario p={editando === 'nuevo' ? null : editando} hoy={hoy} clientes={clientes} onCerrar={() => setEditando(null)} />
      )}
    </>
  );
}

/** Igual que en el PDF: importe = cantidad × precio; el IVA se detalla aparte solo si hay renglones "+ IVA". */
function TablaRenglones({ renglones }: { renglones: RenglonCalculado[] }) {
  const v = resumenVisible(renglones);
  const cols = v.hayIva ? 5 : 4;
  return (
    <div className="tbl-wrap">
      <table>
        <thead><tr><th className="r">Cant.</th><th>Unidad</th><th>Concepto</th><th className="r">P. unitario</th>{v.hayIva && <th>IVA</th>}<th className="r">Importe</th></tr></thead>
        <tbody>
          {renglones.map((r, i) => (
            <tr key={i}>
              <td className="r">{num2(r.cantidad)}</td><td>{r.unidad ?? ''}</td><td style={{ whiteSpace: 'pre-line' }}>{r.concepto}</td>
              <td className="r">{money(r.precio)}</td>{v.hayIva && <td className="muted">{r.iva_incluido ? '' : `+ IVA ${PCT_IVA}`}</td>}<td className="r">{money(importeRenglon(r))}</td>
            </tr>
          ))}
          {v.hayIva && <>
            <tr className="tf-total"><td colSpan={cols} className="r">Subtotal</td><td className="r">{money(v.subtotal)}</td></tr>
            <tr className="tf-total"><td colSpan={cols} className="r">IVA {PCT_IVA}</td><td className="r">{money(v.ivaAparte)}</td></tr>
          </>}
          <tr className="tf-total"><td colSpan={cols} className="r"><strong>Total</strong></td><td className="r"><strong>{money(v.total)}</strong></td></tr>
        </tbody>
      </table>
    </div>
  );
}

// ───────────── detalle ─────────────
function Detalle({ p, hoy, puedeEscribir, onCerrar, onEditar }: { p: Presu; hoy: string; puedeEscribir: boolean; onCerrar: () => void; onEditar: () => void }) {
  const est = estadoPresupuesto(p, hoy);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fechaRes, setFechaRes] = useState(hoy);
  const { renglones } = renglonesDe(p);

  function resultado(r: Resultado) {
    setError(null);
    start(async () => { const x = await marcarResultado(p.id, r, r === 'pendiente' ? null : fechaRes); setError(x.error); });
  }
  function borrar() {
    if (!confirm(`¿Borrar el presupuesto N° ${nro(p.numero)} de ${p.cliente}? También se borra el archivo adjunto. No se puede deshacer.`)) return;
    setError(null);
    start(async () => { const x = await borrarPresupuesto(p.id); if (x.error) setError(x.error); else onCerrar(); });
  }

  return (
    <Modal titulo={`Presupuesto N° ${nro(p.numero)}`} onCerrar={onCerrar} ancho={860}>
      <div className="row" style={{ marginBottom: 6 }}>
        <span className={`pill ${PILL_ESTADO[est]}`}>{ETIQUETA_ESTADO[est]}</span>
        {p.resultado === 'pendiente'
          ? <span className="muted">{textoDias(diasHasta(p.vence, hoy))}</span>
          : p.resultado_fecha && <span className="muted">el {fmtFecha(p.resultado_fecha)}</span>}
        <span className="row" style={{ marginLeft: 'auto', gap: 6 }}>
          <BotonesPdf p={p} />
          {p.archivo_path && <VerAdjunto path={p.archivo_path} etiqueta="Archivo adjunto" />}
        </span>
      </div>
      <dl className="presu-det" style={{ margin: 0 }}>
        <dt>Cliente</dt><dd><strong>{p.cliente}</strong>{p.obra && <> — {p.obra}</>}</dd>
        <dt>Fecha / vence</dt><dd>{fmtFecha(p.fecha)} → {fmtFecha(p.vence)} <span className="muted">({diasHasta(p.vence, p.fecha)} días de validez)</span></dd>
      </dl>
      <div style={{ margin: '12px 0' }}><TablaRenglones renglones={renglones} /></div>
      <dl className="presu-det" style={{ margin: 0 }}>
        <dt>Condiciones</dt><dd>{p.condiciones || <span className="muted">—</span>}</dd>
        {p.observaciones && <><dt>Observaciones</dt><dd>{p.observaciones}</dd></>}
        <dt>Cargó</dt><dd className="muted">{p.autor ?? '—'} · {fmtFecha(p.creado.slice(0, 10))}</dd>
      </dl>

      {puedeEscribir && (
        <div style={{ display: 'grid', gap: 10, marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div className="row">
            {p.resultado === 'pendiente' ? (
              <>
                <label className="row" style={{ gap: 6, fontSize: 13 }}>Fecha
                  <input type="date" value={fechaRes} max={hoy} onChange={(e) => setFechaRes(e.target.value)} aria-label="Fecha de la respuesta del cliente" />
                </label>
                <button type="button" className="btn sm" disabled={pending} onClick={() => resultado('aceptado')}>✓ Aceptado</button>
                <button type="button" className="btn sm" disabled={pending} onClick={() => resultado('rechazado')}>✕ Rechazado</button>
              </>
            ) : (
              <button type="button" className="btn sm" disabled={pending} onClick={() => resultado('pendiente')}>Volver a pendiente</button>
            )}
          </div>
          <div className="row">
            <button type="button" className="btn sm" disabled={pending} onClick={onEditar}>Editar</button>
            <button type="button" className="btn sm danger" disabled={pending} onClick={borrar} style={{ marginLeft: 'auto' }}>Borrar</button>
          </div>
          {error && <div className="banner err">{error}</div>}
        </div>
      )}
    </Modal>
  );
}

// ───────────── alta / edición ─────────────
interface FilaForm { key: number; concepto: string; cantidad: string; unidad: string; precio: string; iva_incluido: boolean }
let siguienteKey = 1;
const filaVacia = (iva_incluido = true, unidad: string = UNIDADES[0]): FilaForm => ({ key: siguienteKey++, concepto: '', cantidad: '1', unidad, precio: '', iva_incluido });
const aTexto = (n: number) => String(n).replace('.', ',');
const leerFila = (f: FilaForm): Renglon => ({ concepto: f.concepto, cantidad: leerMonto(f.cantidad), unidad: f.unidad.trim() || null, precio: leerMonto(f.precio), iva_incluido: f.iva_incluido });
const filaEnBlanco = (f: FilaForm) => !f.concepto.trim() && !f.precio.trim();

function Formulario({ p, hoy, clientes, onCerrar }: { p: Presu | null; hoy: string; clientes: string[]; onCerrar: () => void }) {
  const [cliente, setCliente] = useState(p?.cliente ?? '');
  const [obra, setObra] = useState(p?.obra ?? '');
  const [fecha, setFecha] = useState(p?.fecha ?? hoy);
  const [vence, setVence] = useState(p?.vence ?? sumarDias(hoy, VALIDEZ_DEFECTO));
  const [filas, setFilas] = useState<FilaForm[]>(() => p
    ? renglonesDe(p).renglones.map((r) => ({ key: siguienteKey++, concepto: r.concepto, cantidad: aTexto(r.cantidad), unidad: r.unidad ?? '', precio: aTexto(r.precio), iva_incluido: r.iva_incluido }))
    : [filaVacia()]);
  const [condiciones, setCondiciones] = useState(p?.condiciones ?? '');
  const [observaciones, setObservaciones] = useState(p?.observaciones ?? '');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [quitarArchivo, setQuitarArchivo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const fechaOk = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && /^\d{4}-\d{2}-\d{2}$/.test(vence);
  const validez = fechaOk ? diasHasta(vence, fecha) : NaN;
  // filas totalmente en blanco no cuentan; las que tienen algo mal escrito se muestran sin importe
  const calculo = useMemo(() => {
    const leidas = filas.map((f) => (filaEnBlanco(f) ? null : leerFila(f)));
    const ok = (r: Renglon | null): r is Renglon => !!r && Number.isFinite(r.cantidad) && r.cantidad > 0 && Number.isFinite(r.precio) && r.precio >= 0;
    return { resumen: resumenVisible(leidas.filter(ok)), importeFila: leidas.map((r) => (ok(r) ? importeRenglon(r) : null)) };
  }, [filas]);

  function cambiarFecha(f: string) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(f) && Number.isFinite(validez)) setVence(sumarDias(f, Math.max(0, validez)));
    setFecha(f);
  }
  function cambiarValidez(v: string) {
    const n = parseInt(v, 10);
    if (Number.isFinite(n) && n >= 0 && n <= 3650 && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) setVence(sumarDias(fecha, n));
  }
  const cambiar = (key: number, cambio: Partial<FilaForm>) => setFilas((fs) => fs.map((f) => (f.key === key ? { ...f, ...cambio } : f)));
  // el renglón nuevo copia el IVA y la unidad del anterior
  const agregar = () => setFilas((fs) => [...fs, filaVacia(fs.at(-1)?.iva_incluido ?? true, fs.at(-1)?.unidad || UNIDADES[0])]);
  const quitar = (key: number) => setFilas((fs) => (fs.length > 1 ? fs.filter((f) => f.key !== key) : [filaVacia(fs[0].iva_incluido)]));
  const mover = (i: number, d: -1 | 1) => setFilas((fs) => {
    const j = i + d; if (j < 0 || j >= fs.length) return fs;
    const n = [...fs]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const usadas = filas.filter((f) => !filaEnBlanco(f));
    if (!usadas.length) { setError('Agregá al menos un renglón con concepto y precio.'); return; }
    for (let i = 0; i < usadas.length; i++) {
      const r = leerFila(usadas[i]);
      if (!r.concepto.trim()) { setError(`Renglón ${i + 1}: falta el concepto.`); return; }
      if (!Number.isFinite(r.cantidad) || r.cantidad <= 0) { setError(`Renglón ${i + 1}: la cantidad no se entiende (ej: 6 o 6,5).`); return; }
      if (!usadas[i].precio.trim() || !Number.isFinite(r.precio)) { setError(`Renglón ${i + 1}: el precio unitario no se entiende (ej: 18000 o 18.000,50).`); return; }
    }
    start(async () => {
      let subido: string | null = null;
      try {
        if (archivo) subido = await subirAdjunto(archivo, 'presupuestos');
      } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo subir el archivo.'); return; }
      const datos: DatosPresupuesto = {
        cliente, obra, fecha, vence, condiciones, observaciones, renglones: usadas.map(leerFila),
        archivo_path: subido ?? (quitarArchivo ? null : p?.archivo_path ?? null),
      };
      const r = p ? await editarPresupuesto(p.id, datos) : await crearPresupuesto(datos);
      if (r.error) { if (subido) await descartarAdjunto(subido); setError(r.error); return; }
      onCerrar();
    });
  }

  return (
    <Modal titulo={p ? `Editar presupuesto N° ${nro(p.numero)}` : 'Nuevo presupuesto'} onCerrar={onCerrar} ancho={980}>
      <form onSubmit={guardar} style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <label className="fld" style={{ gridColumn: 'span 2' }}>Cliente *
            <input value={cliente} onChange={(e) => setCliente(e.target.value)} list="presu-clientes" placeholder="Razón social o nombre" required autoFocus={!p} />
          </label>
          <label className="fld" style={{ gridColumn: 'span 2' }}>Obra
            <input value={obra} onChange={(e) => setObra(e.target.value)} placeholder="Opcional" />
          </label>
          <label className="fld">Fecha *
            <input type="date" value={fecha} onChange={(e) => cambiarFecha(e.target.value)} required />
          </label>
          <label className="fld">Validez (días)
            <input type="number" min={0} max={3650} value={Number.isFinite(validez) ? validez : ''} onChange={(e) => cambiarValidez(e.target.value)} />
          </label>
          <label className="fld">Vence *
            <input type="date" value={vence} min={fecha} onChange={(e) => setVence(e.target.value)} required />
          </label>
        </div>
        <datalist id="presu-clientes">{clientes.map((c) => <option key={c} value={c} />)}</datalist>

        <div>
          <div className="tbl-wrap">
            <table className="presu-renglones">
              <thead>
                <tr>
                  <th style={{ minWidth: 220 }}>Concepto</th><th className="r" style={{ width: 80 }}>Cant.</th><th style={{ width: 90 }}>Unidad</th>
                  <th className="r" style={{ width: 130 }}>P. unitario</th><th style={{ width: 120 }}>IVA</th><th className="r" style={{ width: 120 }}>Importe</th><th style={{ width: 84 }} />
                </tr>
              </thead>
              <tbody>
                {filas.map((f, i) => {
                  const importe = calculo.importeFila[i];
                  return (
                    <tr key={f.key}>
                      <td><input value={f.concepto} onChange={(e) => cambiar(f.key, { concepto: e.target.value })} placeholder={i === 0 ? 'Ej: Base granular puesta en obra' : ''} aria-label={`Concepto del renglón ${i + 1}`} /></td>
                      <td><input className="r" inputMode="decimal" value={f.cantidad} onChange={(e) => cambiar(f.key, { cantidad: e.target.value })} aria-label={`Cantidad del renglón ${i + 1}`} /></td>
                      <td>
                        <select value={f.unidad} onChange={(e) => cambiar(f.key, { unidad: e.target.value })} aria-label={`Unidad del renglón ${i + 1}`}>
                          {/* un presupuesto viejo puede traer otra unidad: se conserva */}
                          {f.unidad && !(UNIDADES as readonly string[]).includes(f.unidad) && <option value={f.unidad}>{f.unidad}</option>}
                          {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
                        </select>
                      </td>
                      <td><input className="r" inputMode="decimal" value={f.precio} onChange={(e) => cambiar(f.key, { precio: e.target.value })} placeholder="0" aria-label={`Precio unitario del renglón ${i + 1}`} /></td>
                      <td>
                        <button type="button" className={`btn sm presu-iva${f.iva_incluido ? '' : ' on'}`} aria-pressed={!f.iva_incluido}
                          onClick={() => cambiar(f.key, { iva_incluido: !f.iva_incluido })}
                          title={f.iva_incluido ? 'El precio ya incluye IVA. Tocá para sumarle el IVA aparte.' : `Se le suma el IVA ${PCT_IVA} aparte. Tocá para que el precio lo incluya.`}>
                          {f.iva_incluido ? 'IVA incluido' : `+ IVA ${PCT_IVA}`}
                        </button>
                      </td>
                      <td className="r" style={{ whiteSpace: 'nowrap' }}>{importe === null ? <span className="muted">—</span> : money(importe)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="btn sm ghost" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir renglón" title="Subir">↑</button>
                        <button type="button" className="btn sm ghost" onClick={() => mover(i, 1)} disabled={i === filas.length - 1} aria-label="Bajar renglón" title="Bajar">↓</button>
                        <button type="button" className="btn sm ghost danger" onClick={() => quitar(f.key)} aria-label="Quitar renglón" title="Quitar">✕</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 8 }}>
            <button type="button" className="btn sm" onClick={agregar}>+ Agregar renglón</button>
            <table className="presu-totales">
              <tbody>
                {calculo.resumen.hayIva && <>
                  <tr><td>Subtotal</td><td className="r">{money(calculo.resumen.subtotal)}</td></tr>
                  <tr><td>IVA {PCT_IVA}</td><td className="r">{money(calculo.resumen.ivaAparte)}</td></tr>
                </>}
                <tr className="t"><td>Total</td><td className="r">{money(calculo.resumen.total)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
          <label className="fld">Condiciones
            <textarea value={condiciones} onChange={(e) => setCondiciones(e.target.value)} rows={3} placeholder="Ej: 50% anticipo, saldo a 30 días. Entrega en 48 h." />
          </label>
          <label className="fld">Observaciones
            <textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)} rows={3} placeholder="Opcional" />
          </label>
        </div>

        <div className="fld">Archivo adjunto (PDF o foto, opcional)
          {p?.archivo_path && !archivo && !quitarArchivo ? (
            <div className="row">
              <VerAdjunto path={p.archivo_path} etiqueta="Ver el actual" />
              <label className="btn sm">Reemplazar<input type="file" accept="application/pdf,image/*" hidden onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></label>
              <button type="button" className="btn sm danger" onClick={() => setQuitarArchivo(true)}>Quitar</button>
            </div>
          ) : (
            <div className="row">
              <input type="file" accept="application/pdf,image/*" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
              {archivo && <span className="muted">{archivo.name}</span>}
              {(quitarArchivo || archivo) && p?.archivo_path && (
                <button type="button" className="btn sm ghost" onClick={() => { setQuitarArchivo(false); setArchivo(null); }}>Dejar el archivo actual</button>
              )}
            </div>
          )}
        </div>

        {error && <div className="banner err">{error}</div>}
        <div className="row">
          <button type="submit" className="primary" disabled={pending}>{pending ? 'Guardando…' : p ? 'Guardar cambios' : 'Guardar presupuesto'}</button>
          <button type="button" className="btn ghost" onClick={onCerrar} disabled={pending}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}
