'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Modal } from '@/components/modal';
import { fecha as fmtFecha, money } from '@/lib/format';
import { addDays } from '@/lib/periodo';
import { liberarDeuda, deshacerCorte } from './actions';

export interface Corte { id: string; clave: string | null; nombre: string | null; hasta: string; viajes: number; importe: number; nota: string | null; autor: string | null; creado: string }
/** Un cliente (cobro) o una cantera (pago) con sus viajes pendientes cargados en pantalla. */
export interface OpcionCorte { clave: string; nombre: string; viajes: { fecha: string; importe: number }[] }

const TODOS = '__todos__';

export function LiberarDeuda({ tipo, opciones, cortes, hoy, semanaDesde, atras, puedeLiberar }: {
  tipo: 'cobro' | 'pago'; opciones: OpcionCorte[]; cortes: Corte[]; hoy: string; semanaDesde: string; atras: number; puedeLiberar: boolean;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [verLista, setVerLista] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pending, start] = useTransition();
  const quien = tipo === 'cobro' ? 'cliente' : 'cantera';
  const todos = tipo === 'cobro' ? 'Todos los clientes' : 'Todas las canteras';

  if (!puedeLiberar && !cortes.length) return null;

  function deshacer(c: Corte) {
    if (!confirm(`¿Deshacer la liberación de ${c.nombre ?? todos.toLowerCase()} hasta el ${fmtFecha(c.hasta)}? Sus viajes sin ${tipo === 'cobro' ? 'certificar' : 'liquidar'} vuelven a aparecer.`)) return;
    start(async () => {
      const r = await deshacerCorte(c.id);
      setMsg(r.error ? { ok: false, texto: r.error } : { ok: true, texto: 'Liberación deshecha.' });
      router.refresh();
    });
  }

  return (
    <div className="panel" style={{ padding: '10px 16px' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="row" style={{ fontSize: 13.5 }}>
          <strong>Deuda liberada</strong>
          <span className="muted">
            {cortes.length
              ? `${cortes.length} liberación${cortes.length === 1 ? '' : 'es'} vigente${cortes.length === 1 ? '' : 's'}: esos viajes no se muestran.`
              : `Si lo anterior a una fecha ya se ${tipo === 'cobro' ? 'cobró' : 'pagó'} por fuera, liberalo y deja de aparecer.`}
          </span>
          {cortes.length > 0 && <button type="button" className="btn sm ghost" onClick={() => setVerLista(!verLista)}>{verLista ? 'Ocultar' : 'Ver'}</button>}
        </div>
        {puedeLiberar && <button type="button" className="btn sm" onClick={() => { setMsg(null); setAbierto(true); }}>Liberar deuda anterior a una fecha…</button>}
      </div>
      {msg && <div className={`banner ${msg.ok ? 'ok' : 'err'}`} style={{ marginTop: 8, marginBottom: 0 }}>{msg.texto}</div>}
      {verLista && cortes.length > 0 && (
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>{tipo === 'cobro' ? 'Cliente' : 'Cantera'}</th><th>Hasta</th><th className="r">Viajes</th><th className="r">{tipo === 'cobro' ? 'Importe' : 'Costo'}</th><th>Nota</th><th>Quién</th><th /></tr></thead>
          <tbody>
            {cortes.map((c) => (
              <tr key={c.id}>
                <td>{c.nombre ?? <em>{todos}</em>}</td><td>{fmtFecha(c.hasta)}</td><td className="r">{c.viajes}</td><td className="r">{money(c.importe)}</td>
                <td className="muted">{c.nota ?? ''}</td><td className="muted">{c.autor ?? ''} · {fmtFecha(c.creado.slice(0, 10))}</td>
                <td className="r">{puedeLiberar && <button type="button" className="btn sm" disabled={pending} onClick={() => deshacer(c)}>Deshacer</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {abierto && (
        <ModalLiberar tipo={tipo} quien={quien} todos={todos} opciones={opciones} hoy={hoy} hastaInicial={addDays(semanaDesde, -1)} atras={atras}
          onCerrar={() => setAbierto(false)} onListo={(t) => { setAbierto(false); setMsg({ ok: true, texto: t }); router.refresh(); }} />
      )}
    </div>
  );
}

function ModalLiberar({ tipo, quien, todos, opciones, hoy, hastaInicial, atras, onCerrar, onListo }: {
  tipo: 'cobro' | 'pago'; quien: string; todos: string; opciones: OpcionCorte[]; hoy: string; hastaInicial: string; atras: number;
  onCerrar: () => void; onListo: (texto: string) => void;
}) {
  const [alcance, setAlcance] = useState(TODOS);
  const [hasta, setHasta] = useState(hastaInicial);
  const [nota, setNota] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const elegida = opciones.find((o) => o.clave === alcance) ?? null;
  // Vista previa: lo que hoy está en pantalla (las últimas semanas cargadas) y quedaría liberado.
  const afectado = useMemo(() => {
    const vs = (elegida ? [elegida] : opciones).flatMap((o) => o.viajes).filter((v) => v.fecha <= hasta);
    return { n: vs.length, importe: vs.reduce((s, v) => s + v.importe, 0) };
  }, [elegida, opciones, hasta]);

  function guardar() {
    setError(null);
    if (!hasta) return setError('Elegí la fecha.');
    if (hasta > hoy) return setError('La fecha no puede ser posterior a hoy.');
    const nombre = elegida?.nombre ?? null;
    const texto = `${nombre ?? todos}: se da por ${tipo === 'cobro' ? 'cobrado' : 'pagado'} todo lo anterior al ${fmtFecha(hasta)} inclusive (${afectado.n} viajes en pantalla, ${money(afectado.importe)}). Se puede deshacer. ¿Seguir?`;
    if (!confirm(texto)) return;
    start(async () => {
      const r = await liberarDeuda({ tipo, clave: elegida?.clave ?? null, nombre, hasta, nota, viajes: afectado.n, importe: afectado.importe });
      if (r.error) return setError(r.error);
      onListo(`Liberado: ${nombre ?? todos.toLowerCase()} hasta el ${fmtFecha(hasta)} (${afectado.n} viajes, ${money(afectado.importe)}).`);
    });
  }

  return (
    <Modal titulo="Liberar deuda anterior a una fecha" onCerrar={onCerrar} ancho={560}>
      <p className="muted" style={{ marginTop: 0 }}>
        Los viajes hasta esa fecha que todavía no se {tipo === 'cobro' ? 'certificaron' : 'liquidaron'} se dan por {tipo === 'cobro' ? 'cobrados' : 'pagados'} y dejan de aparecer acá.
        No se borra ni se cambia ningún viaje, certificado ni movimiento, y se puede deshacer.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
        <label>
          <span className="muted" style={{ fontSize: 12 }}>{quien === 'cliente' ? 'Cliente' : 'Cantera'}</span><br />
          <select value={alcance} onChange={(e) => setAlcance(e.target.value)} style={{ width: '100%' }}>
            <option value={TODOS}>{todos}</option>
            {opciones.map((o) => <option key={o.clave} value={o.clave}>{o.nombre} ({o.viajes.length} pendientes)</option>)}
          </select>
        </label>
        <label>
          <span className="muted" style={{ fontSize: 12 }}>Hasta (inclusive)</span><br />
          <input type="date" value={hasta} max={hoy} onChange={(e) => setHasta(e.target.value)} style={{ width: '100%' }} />
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          <span className="muted" style={{ fontSize: 12 }}>Nota (opcional)</span><br />
          <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder={tipo === 'cobro' ? 'Ej.: cobrado antes de usar la app' : 'Ej.: pagado según planilla de Diego'} style={{ width: '100%' }} />
        </label>
      </div>
      <div className="banner" style={{ marginTop: 12 }}>
        Se liberan <strong>{afectado.n} viajes</strong> por <strong>{money(afectado.importe)}</strong> de los que hoy se ven en pantalla
        (semana actual y {atras} anteriores). Los más viejos también quedan liberados.
      </div>
      {error && <div className="banner err">{error}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="btn primary" disabled={pending} onClick={guardar}>{pending ? 'Guardando…' : 'Liberar'}</button>
      </div>
    </Modal>
  );
}
