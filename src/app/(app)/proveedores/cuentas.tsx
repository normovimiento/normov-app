'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Modal } from '@/components/modal';
import { TablaFiltrable } from '@/components/tabla-filtrable';
import { fecha as fmtFecha, money } from '@/lib/format';
import { pagarProveedor } from './actions';

export interface LiqPendiente { id: string; numero: number; fecha: string; desde: string; hasta: string; total: number; pagado: number; pendiente: number }
export interface FilaProveedor {
  id: string; nombre: string; esCantera: boolean; debe: number; haber: number; saldo: number; movimientos: number;
  faltaPagar: number; liqs: LiqPendiente[]; sinLiq: number; sinLiqViajes: number; sinLiqDesde: string | null; canteras: string[];
}

const FORMAS = ['Efectivo', 'Transferencia', 'Cheque', 'Banco'];
const r2 = (n: number) => Math.round(n * 100) / 100;
const aNum = (s: string) => { const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? n : 0; };

function etiqueta(f: FilaProveedor): { texto: string; pill: string } {
  if (f.faltaPagar > 0.5) return { texto: 'Debe liquidaciones', pill: 'bad' };
  if (f.sinLiqViajes > 0) return { texto: 'Para liquidar', pill: 'info' };
  if (f.saldo > 0.5) return { texto: 'Saldo a pagar', pill: 'warn' };
  if (f.saldo < -0.5) return { texto: 'Pagado de más', pill: 'info' };
  return { texto: 'Al día', pill: 'good' };
}

export function CuentasProveedores({ filas, conViajes, puedePagar, hoy }: { filas: FilaProveedor[]; conViajes: boolean; puedePagar: boolean; hoy: string }) {
  const router = useRouter();
  const [pagando, setPagando] = useState<FilaProveedor | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  return (
    <div className="panel">
      {msg && <div className={`banner ${msg.ok ? 'ok' : 'err'}`}>{msg.texto}</div>}
      <TablaFiltrable
        nombre="proveedores" vacio="Sin resultados."
        columnas={[
          { key: 'nombre', titulo: 'Proveedor' }, { key: 'estado', titulo: 'Estado' },
          { key: 'saldo', titulo: 'Saldo', tipo: 'plata', sumar: true }, { key: 'falta', titulo: 'Falta pagar (liq.)', tipo: 'plata', sumar: true },
          ...(conViajes ? [{ key: 'sinliq', titulo: 'Sin liquidar', tipo: 'plata' as const, sumar: true }, { key: 'sinliqv', titulo: 'Viajes sin liq.', tipo: 'numero' as const, sumar: true }] : []),
          { key: 'debe', titulo: 'Debe', tipo: 'plata', sumar: true }, { key: 'haber', titulo: 'Haber', tipo: 'plata', sumar: true },
          { key: 'mov', titulo: 'Mov.', tipo: 'numero' }, { key: 'accion', titulo: '', fija: true },
        ]}
        filas={filas.map((f) => {
          const et = etiqueta(f);
          return {
            id: f.id,
            v: { nombre: f.nombre, estado: et.texto, saldo: f.saldo, falta: f.faltaPagar || null, sinliq: f.sinLiq || null, sinliqv: f.sinLiqViajes || null, debe: f.debe, haber: f.haber, mov: f.movimientos },
            celdas: {
              nombre: f.esCantera
                ? <>{f.nombre}<div className="muted" style={{ fontSize: 12 }}>cantera sin proveedor claro: se asigna al liquidar</div></>
                : <>{f.nombre}{f.canteras.length > 0 && normalizarDistinto(f) && <div className="muted" style={{ fontSize: 12 }}>cantera {f.canteras.join(', ')}</div>}</>,
              estado: <span className={`pill ${et.pill}`} style={{ whiteSpace: 'nowrap' }}>{et.texto}</span>,
              ...(f.sinLiqViajes ? { sinliqv: <span style={{ whiteSpace: 'nowrap' }}>{f.sinLiqViajes}{f.sinLiqDesde && <span className="muted" style={{ fontSize: 12 }}> desde {fmtFecha(f.sinLiqDesde).slice(0, 5)}</span>}</span> } : {}),
              accion: (
                <div style={{ display: 'flex', gap: 6, whiteSpace: 'nowrap' }}>
                  {f.sinLiqViajes > 0 && <Link className="btn sm" href="/cobros-pagos?tab=pagar&atras=12">Liquidar</Link>}
                  {puedePagar && !f.esCantera && <button type="button" className="btn sm primary" onClick={() => { setMsg(null); setPagando(f); }}>Pagar</button>}
                </div>
              ),
            },
          };
        })}
      />
      {pagando && (
        <ModalPago f={pagando} hoy={hoy} onCerrar={() => setPagando(null)}
          onListo={(t) => { setPagando(null); setMsg({ ok: true, texto: t }); router.refresh(); }} />
      )}
    </div>
  );
}

/** Muestra la cantera debajo del proveedor solo si el nombre no es el mismo (para que se vea con qué se emparejó). */
function normalizarDistinto(f: FilaProveedor) {
  const n = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  return f.canteras.some((c) => n(c) !== n(f.nombre));
}

function ModalPago({ f, hoy, onCerrar, onListo }: { f: FilaProveedor; hoy: string; onCerrar: () => void; onListo: (texto: string) => void }) {
  const liqs = useMemo(() => [...f.liqs].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.numero - b.numero), [f.liqs]);
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [forma, setForma] = useState('Transferencia');
  const [cheque, setCheque] = useState('');
  const [fechaPago, setFechaPago] = useState('');
  const [obs, setObs] = useState('');
  const [imp, setImp] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  /** Reparte lo pagado entre las liquidaciones, de la más vieja a la más nueva. */
  function repartir(m: number) {
    let resto = m;
    const nuevo: Record<string, string> = {};
    for (const l of liqs) {
      const x = Math.min(resto, l.pendiente);
      if (x > 0) { nuevo[l.id] = String(r2(x)); resto = r2(resto - x); }
    }
    setImp(nuevo);
  }
  const m = aNum(monto);
  const imputado = r2(liqs.reduce((a, l) => a + aNum(imp[l.id] ?? ''), 0));
  const aCuenta = r2(m - imputado);
  const pasada = liqs.find((l) => aNum(imp[l.id] ?? '') > l.pendiente + 0.005);

  function guardar() {
    setError(null);
    if (!(m > 0)) return setError('Poné cuánto se pagó, sin puntos de miles.');
    if (imputado > m + 0.005) return setError('Lo imputado a liquidaciones supera lo pagado.');
    if (pasada) return setError(`A la liquidación N° ${pasada.numero} solo le faltan pagar ${money(pasada.pendiente)}.`);
    if (forma === 'Cheque' && !cheque.trim()) return setError('Poné el número de cheque.');
    start(async () => {
      const r = await pagarProveedor({
        proveedorId: f.id, monto: m, fecha, forma, cheque, fechaPago, obs,
        imputaciones: liqs.filter((l) => aNum(imp[l.id] ?? '') > 0).map((l) => ({ liquidacionId: l.id, monto: aNum(imp[l.id]) })),
      });
      if (r.error) return setError(r.error);
      onListo([r.mensaje, r.aviso].filter(Boolean).join(' '));
    });
  }

  return (
    <Modal titulo={`Pagar a ${f.nombre}`} onCerrar={onCerrar} ancho={620}>
      <p className="muted" style={{ marginTop: 0 }}>
        Saldo en la cuenta: <strong>{money(f.saldo)}</strong>{f.faltaPagar > 0 && <> · falta pagar de liquidaciones: <strong>{money(f.faltaPagar)}</strong></>}.
        Puede ser parcial: se imputa a las liquidaciones más viejas primero y lo que sobra queda a cuenta. Se copia a la planilla de Diego.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label className="fld">Monto pagado
          <input inputMode="decimal" value={monto} autoFocus placeholder="0" onChange={(e) => { setMonto(e.target.value); repartir(aNum(e.target.value)); }} />
        </label>
        <label className="fld">Fecha<input type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} /></label>
        <label className="fld">Forma de pago
          <select value={forma} onChange={(e) => setForma(e.target.value)}>{FORMAS.map((x) => <option key={x}>{x}</option>)}</select>
        </label>
        {forma === 'Cheque' ? <label className="fld">N° de cheque<input value={cheque} onChange={(e) => setCheque(e.target.value)} /></label> : <div />}
        <label className="fld">{forma === 'Cheque' ? 'Fecha de cobro del cheque' : 'Fecha en que sale la plata'}
          <input type="date" value={fechaPago} onChange={(e) => setFechaPago(e.target.value)} />
        </label>
        <label className="fld">Observaciones<input value={obs} onChange={(e) => setObs(e.target.value)} /></label>
      </div>

      <h3 style={{ marginBottom: 4 }}>Imputar a liquidaciones</h3>
      {liqs.length ? (
        <table>
          <thead><tr><th>Liquidación</th><th>Viajes</th><th className="r">Falta pagar</th><th className="r">Imputar</th></tr></thead>
          <tbody>
            {liqs.map((l) => (
              <tr key={l.id}>
                <td>N° {l.numero} · {fmtFecha(l.fecha)}</td><td className="muted">{fmtFecha(l.desde).slice(0, 5)} al {fmtFecha(l.hasta).slice(0, 5)}</td>
                <td className="r">{money(l.pendiente)}</td>
                <td className="r"><input inputMode="decimal" style={{ width: 110, textAlign: 'right' }} value={imp[l.id] ?? ''} placeholder="0" onChange={(e) => setImp({ ...imp, [l.id]: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">No tiene liquidaciones sin pagar: todo el pago queda a cuenta.</p>}
      {m > 0 && <p style={{ marginBottom: 0 }}>A liquidaciones: <strong>{money(imputado)}</strong> · a cuenta: <strong style={aCuenta < -0.004 ? { color: 'var(--bad)' } : undefined}>{money(aCuenta)}</strong></p>}

      {error && <div className="banner err" style={{ marginTop: 10 }}>{error}</div>}
      <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="btn primary" disabled={pending} onClick={guardar}>{pending ? 'Guardando…' : 'Guardar pago'}</button>
      </div>
    </Modal>
  );
}
