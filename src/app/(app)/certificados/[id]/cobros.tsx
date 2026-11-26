'use client';
import { useState, useTransition } from 'react';
import { Modal } from '@/components/modal';
import { certNo, fecha as fmtFecha, money } from '@/lib/format';
import { cobrarCertificado } from '../actions';
import { anularCobranza } from '../../clientes/actions';

export interface Cobro { cobranzaId: string; numero: number; fecha: string; medio: string; monto: number; observaciones: string | null }
const FORMAS = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['cheque', 'Cheque'], ['especie', 'Especie']] as const;
type Forma = (typeof FORMAS)[number][0];

export function Cobros({ certId, numero, saldo, cobros, puedeCobrar, deLaPlanilla, hoy }: {
  certId: string; numero: number; saldo: number | null; cobros: Cobro[]; puedeCobrar: boolean; deLaPlanilla: boolean; hoy: string;
}) {
  const [modo, setModo] = useState<'total' | 'parcial' | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const abierto = puedeCobrar && saldo !== null && saldo > 0;
  if (!abierto && !cobros.length && !aviso) return null;

  function anular(c: Cobro) {
    const extra = deLaPlanilla ? ' OJO: la fila del cobro en Cta Cte Clientes de la planilla no se borra sola; borrala a mano.' : '';
    if (!confirm(`¿Anular el cobro de ${money(c.monto)} del ${fmtFecha(c.fecha)}? Si fue en efectivo, también se anula su ingreso en la caja.${extra}`)) return;
    setError(null);
    start(async () => { const r = await anularCobranza(c.cobranzaId); if (r.error) setError(r.error); });
  }

  return (
    <div style={{ marginTop: 14 }}>
      {abierto && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn sm primary" onClick={() => setModo('total')}>Registrar cobro total ({money(saldo)})</button>
          <button type="button" className="btn sm" onClick={() => setModo('parcial')}>Registrar cobro parcial</button>
        </div>
      )}
      {aviso && <div className="banner">{aviso}</div>}
      {error && <div className="banner err">{error}</div>}
      {cobros.length > 0 && (
        <>
          <h3 style={{ margin: '14px 0 4px' }}>Cobros cargados en la app</h3>
          <table>
            <thead><tr><th>Fecha</th><th>Forma</th><th>Nota</th><th className="r">Monto</th><th /></tr></thead>
            <tbody>
              {cobros.map((c) => (
                <tr key={c.cobranzaId}>
                  <td>{fmtFecha(c.fecha)}</td><td style={{ textTransform: 'capitalize' }}>{c.medio}</td><td className="muted">{c.observaciones ?? ''}</td><td className="r">{money(c.monto)}</td>
                  <td className="r">{puedeCobrar && <button type="button" className="btn sm danger" disabled={pending} onClick={() => anular(c)}>Anular cobro</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {modo && saldo !== null && (
        <ModalCobro certId={certId} numero={numero} saldo={saldo} total={modo === 'total'} deLaPlanilla={deLaPlanilla} hoy={hoy}
          onCerrar={() => setModo(null)} onListo={(a) => { setAviso(a); setModo(null); }} />
      )}
    </div>
  );
}

function ModalCobro({ certId, numero, saldo, total, deLaPlanilla, hoy, onCerrar, onListo }: {
  certId: string; numero: number; saldo: number; total: boolean; deLaPlanilla: boolean; hoy: string; onCerrar: () => void; onListo: (aviso: string | null) => void;
}) {
  const [monto, setMonto] = useState(total ? String(saldo) : '');
  const [fecha, setFecha] = useState(hoy);
  const [forma, setForma] = useState<Forma>('efectivo');
  const [cheque, setCheque] = useState('');
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const m = total ? saldo : Number(monto.replace(',', '.'));

  function guardar() {
    setError(null);
    if (!(m > 0)) return setError('Poné cuánto se cobró, sin puntos de miles.');
    if (m > saldo + 0.005) return setError(`Solo faltan cobrar ${money(saldo)}.`);
    start(async () => {
      const r = await cobrarCertificado({ certificadoId: certId, monto: m, fecha, forma, cheque: forma === 'cheque' ? cheque : '', nota });
      if (r.error) setError(r.error); else onListo(r.aviso ?? null);
    });
  }

  return (
    <Modal titulo={`${total ? 'Cobro total' : 'Cobro parcial'} · certificado N° ${certNo(numero)}`} onCerrar={onCerrar}>
      <p className="muted" style={{ marginTop: 0 }}>Falta cobrar <strong>{money(saldo)}</strong>.{forma === 'efectivo' ? ' El efectivo entra solo a la caja del día elegido.' : ' No entra a la caja diaria (solo el efectivo).'}</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <label className="fld">Monto cobrado
          <input inputMode="decimal" value={monto} disabled={total} autoFocus={!total} placeholder="0" onChange={(e) => setMonto(e.target.value)} />
        </label>
        <label className="fld">Fecha
          <input type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} />
        </label>
        <label className="fld">Forma de pago
          <select value={forma} onChange={(e) => setForma(e.target.value as Forma)}>{FORMAS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </label>
        {forma === 'cheque' && <label className="fld">N° de cheque<input value={cheque} onChange={(e) => setCheque(e.target.value)} /></label>}
      </div>
      <label className="fld">Nota (opcional)<input value={nota} onChange={(e) => setNota(e.target.value)} /></label>
      {!total && m > 0 && m <= saldo && <p style={{ margin: '10px 0 0' }}>Después de este cobro quedan <strong>{money(saldo - m)}</strong>.</p>}
      {forma === 'cheque' && <p className="muted" style={{ fontSize: 13 }}>El cheque no se agrega solo a la lista de Cheques: cargalo en “Cargar datos”.</p>}
      {deLaPlanilla && <p className="muted" style={{ fontSize: 13 }}>Se copia como Haber en Cta Cte Clientes. Cuando los cobros cubren el certificado, la planilla lo marca Pagado.</p>}
      {error && <div className="banner err">{error}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
        <button type="button" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="primary" disabled={pending || !(m > 0)} onClick={guardar}>{pending ? 'Guardando…' : 'Registrar cobro'}</button>
      </div>
    </Modal>
  );
}
