'use client';
import Link from 'next/link';
import { Fragment, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { certNo, fecha as fmtFecha, money, num2, remito as fmtRemito, UNIDAD } from '@/lib/format';
import { ETIQUETA_ESTADO, PILL_ESTADO, type EstadoVisto } from '@/lib/cert-estado';
import { guardarCertificado } from '../certificados/actions';

export interface ViajeCobro {
  id: string; numero: string; fecha: string; clienteId: string; cliente: string; obra: string | null; material: string | null;
  unidad: 'm3' | 't' | 'h'; cantidad: number; precio: number; atrasado: boolean; semana: string;
}
export interface CertSemana { id: string; numero: number; cliente: string; desde: string; hasta: string; total: number; estado: EstadoVisto; cobrado: number; saldo: number | null }

const r2 = (n: number) => Math.round(n * 100) / 100;
const importe = (v: ViajeCobro) => r2(v.cantidad * v.precio);

/** 0 = viajó esta semana · 1 = le quedan viajes sin certificar de la semana anterior · 2 = solo atrasados más viejos · 3 = nada pendiente */
type Prioridad = 0 | 1 | 2 | 3;
interface ClienteFila {
  id: string; nombre: string; viajes: ViajeCobro[]; enSemana: number; prioridad: Prioridad;
  cantidades: Partial<Record<ViajeCobro['unidad'], number>>; importe: number;
}
const MOTIVO: Record<Prioridad, { texto: string; pill: string } | null> = {
  0: { texto: 'Esta semana', pill: 'good' }, 1: { texto: 'Semana anterior', pill: 'warn' }, 2: { texto: 'Atrasados viejos', pill: 'bad' }, 3: null,
};
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const cantidades = (c: ClienteFila['cantidades']) =>
  (Object.entries(c) as [ViajeCobro['unidad'], number][]).filter(([, n]) => n > 0).map(([u, n]) => `${num2(n)} ${UNIDAD[u]}`).join(' · ') || '—';

export function Cobrar({ viajes, certificados, semana, hoy, puedeCertificar, sinCliente, semanaPorCliente }: {
  viajes: ViajeCobro[]; certificados: CertSemana[]; semana: { desde: string; hasta: string; anterior: string }; hoy: string; puedeCertificar: boolean; sinCliente: number;
  semanaPorCliente: Record<string, { nombre: string; n: number }>;
}) {
  // Por defecto quedan marcados los viajes de la semana; los anotados tarde se agregan a mano.
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(viajes.filter((v) => !v.atrasado).map((v) => v.id)));
  const [emision, setEmision] = useState(hoy);
  // Los errores de un cliente se muestran al lado de su botón (clienteId); los avisos generales, arriba.
  const [msg, setMsg] = useState<{ ok: boolean; texto: string; clienteId?: string } | null>(null);
  const [busca, setBusca] = useState('');
  const [verTodos, setVerTodos] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const router = useRouter();
  const [pending, start] = useTransition();

  // Un cliente por fila: primero los que viajaron esta semana, después los que deben viajes de la semana anterior
  // (2 semanas), y al final los que solo tienen atrasados más viejos. Dentro de cada grupo, por importe sin certificar.
  const clientes = useMemo(() => {
    const m = new Map<string, ClienteFila>();
    const fila = (id: string, nombre: string) => {
      if (!m.has(id)) m.set(id, { id, nombre, viajes: [], enSemana: semanaPorCliente[id]?.n ?? 0, prioridad: 3, cantidades: {}, importe: 0 });
      return m.get(id)!;
    };
    for (const [id, c] of Object.entries(semanaPorCliente)) fila(id, c.nombre);
    for (const v of viajes) {
      const c = fila(v.clienteId, v.cliente);
      c.viajes.push(v);
      c.cantidades[v.unidad] = (c.cantidades[v.unidad] ?? 0) + v.cantidad;
      c.importe += importe(v);
    }
    for (const c of m.values()) {
      c.prioridad = c.enSemana > 0 ? 0
        : c.viajes.some((v) => v.fecha >= semana.anterior) ? 1
        : c.viajes.length ? 2 : 3;
    }
    return [...m.values()].sort((a, b) => a.prioridad - b.prioridad || b.importe - a.importe || a.nombre.localeCompare(b.nombre));
  }, [viajes, semanaPorCliente, semana.anterior]);

  const q = sinTildes(busca.trim());
  const sugeridos = clientes.filter((c) => c.prioridad <= 1);
  const visibles = q ? clientes.filter((c) => sinTildes(c.nombre).includes(q)) : verTodos ? clientes : sugeridos;
  const ocultos = clientes.length - sugeridos.length;

  const toggle = (ids: string[], on: boolean) => setMarcados((prev) => {
    const s = new Set(prev);
    for (const id of ids) if (on) s.add(id); else s.delete(id);
    return s;
  });

  function certificar(cliente: ClienteFila) {
    const sel = cliente.viajes.filter((v) => marcados.has(v.id));
    if (!sel.length) { setMsg({ ok: false, texto: `Marcá al menos un viaje de ${cliente.nombre}.`, clienteId: cliente.id }); return; }
    const sinPrecio = sel.filter((v) => !(v.precio > 0));
    if (sinPrecio.length && !confirm(`${sinPrecio.length} viaje(s) de ${cliente.nombre} no tienen precio y van a entrar en $0. ¿Seguir igual?`)) return;
    // Un certificado tiene una sola unidad: si hay m³ y toneladas, se arma uno por unidad.
    const porUnidad = new Map<ViajeCobro['unidad'], ViajeCobro[]>();
    for (const v of sel) porUnidad.set(v.unidad, [...(porUnidad.get(v.unidad) ?? []), v]);
    setMsg(null);
    start(async () => {
      const hechos: string[] = [];
      for (const [unidad, vs] of porUnidad) {
        const desde = vs.reduce((d, v) => (v.fecha < d ? v.fecha : d), semana.desde);
        let res: Awaited<ReturnType<typeof guardarCertificado>>;
        try {
          res = await guardarCertificado({
            clienteId: cliente.id, desde, hasta: semana.hasta, unidad, emision,
            items: vs.map((v) => ({ remito_id: v.id, remito_numero: v.numero, fecha: v.fecha, cantidad: v.cantidad, precio: v.precio, total: importe(v), origen: 'planilla' as const })),
          });
        } catch (e) {
          res = { error: `No se pudo comunicar con el servidor (${e instanceof Error ? e.message : 'error desconocido'}). Probá de nuevo.`, numero: null };
        }
        const { error, numero } = res;
        if (error) {
          setMsg({ ok: false, texto: `${error}${hechos.length ? ` (ya se guardó ${hechos.join(', ')})` : ''}`, clienteId: cliente.id });
          if (hechos.length) router.refresh();
          return;
        }
        hechos.push(`N° ${certNo(numero)}`);
      }
      setMsg({ ok: true, texto: `${cliente.nombre}: certificado ${hechos.join(' y ')} guardado como pendiente de aprobación.` });
      setAbierto(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      router.refresh();
    });
  }

  return (
    <>
      {msg && !msg.clienteId && <div className={`banner ${msg.ok ? 'ok' : 'err'}`}>{msg.texto}</div>}

      <div className="panel">
        <div className="panel-h">
          <h2 style={{ margin: 0 }}>Viajes sin certificar</h2>
          {puedeCertificar && (
            <label className="row" style={{ gap: 6, fontSize: 13.5 }}>
              <span className="muted">Fecha de emisión</span>
              <input type="date" value={emision} onChange={(e) => setEmision(e.target.value)} />
            </label>
          )}
        </div>
        {sinCliente > 0 && <p className="muted" style={{ marginTop: 0 }}>{sinCliente} viaje(s) del período no tienen cliente asignado: corregilos en Viajes para poder certificarlos.</p>}

        <div className="row" style={{ marginBottom: 10 }}>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente…" aria-label="Buscar cliente" style={{ minWidth: 260 }} />
          {!q && (
            <span className="muted" style={{ fontSize: 13.5 }}>
              {verTodos ? `Mostrando los ${clientes.length} clientes.` : `Sugeridos: ${sugeridos.length} clientes que viajaron esta semana o tienen viajes sin certificar de la anterior.`}
              {ocultos > 0 && <> <button type="button" className="btn sm ghost" onClick={() => setVerTodos(!verTodos)}>{verTodos ? 'Ver solo sugeridos' : `Ver ${ocultos} más`}</button></>}
            </span>
          )}
        </div>

        <table>
          <thead>
            <tr><th>Cliente</th><th className="r" title="Importe de los viajes sin certificar">A certificar</th><th /><th className="r" title="Viajes sin certificar (entre paréntesis, los anotados tarde)">Viajes pend.</th><th className="r" title="Viajes de esta semana, certificados o no">Esta semana</th><th className="r">Cantidad</th><th className="tf-pegada" /></tr>
          </thead>
          <tbody>
            {visibles.map((c) => {
              const motivo = MOTIVO[c.prioridad];
              const tarde = c.viajes.filter((v) => v.atrasado).length;
              const open = abierto === c.id;
              return (
                <Fragment key={c.id}>
                  <tr onClick={() => c.viajes.length && setAbierto(open ? null : c.id)} style={{ cursor: c.viajes.length ? 'pointer' : 'default', background: open ? 'var(--surface-2, rgba(0,0,0,.03))' : undefined }}>
                    <td><strong>{c.nombre}</strong></td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}><strong>{c.viajes.length ? money(c.importe) : '—'}</strong></td>
                    <td>{motivo && <span className={`pill ${motivo.pill}`} style={{ whiteSpace: 'nowrap' }}>{motivo.texto}</span>}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>{c.viajes.length || '—'}{tarde > 0 && <span className="muted" style={{ fontSize: 12 }}> ({tarde} tarde)</span>}</td>
                    <td className="r">{c.enSemana || '—'}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>{cantidades(c.cantidades)}</td>
                    <td className="r tf-pegada">
                      {c.viajes.length > 0
                        ? <button type="button" className={`btn sm${open ? '' : ' primary'}`} onClick={(e) => { e.stopPropagation(); setAbierto(open ? null : c.id); }}>{open ? 'Cerrar' : 'Ver viajes'}</button>
                        : <span className="muted" style={{ fontSize: 12.5 }}>Todo certificado</span>}
                    </td>
                  </tr>
                  {open && (
                    <tr><td colSpan={7} style={{ padding: '4px 0 14px 12px', borderLeft: '3px solid var(--accent, var(--ink))' }}>
                      <DetalleCliente c={c} marcados={marcados} toggle={toggle} puedeCertificar={puedeCertificar} pending={pending} onCertificar={() => certificar(c)}
                        error={msg && !msg.ok && msg.clienteId === c.id ? msg.texto : null} />
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
            {!visibles.length && (
              <tr><td colSpan={7} className="muted">{q ? `Ningún cliente coincide con "${busca}".` : 'No hay viajes sin certificar en la semana ni de la semana anterior.'}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2 style={{ marginTop: 0 }}>Certificados de la semana</h2>
        <p className="muted" style={{ marginTop: 0 }}>Los que cubren alguna fecha de esta semana. El cobro (efectivo, transferencia, cheque o especie) se carga en el certificado.</p>
        <table>
          <thead><tr><th>N°</th><th>Cliente</th><th>Período</th><th>Estado</th><th className="r">Total</th><th className="r">Cobrado</th><th className="r">Falta cobrar</th><th /></tr></thead>
          <tbody>
            {certificados.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/certificados/${c.id}`}><strong>{certNo(c.numero)}</strong></Link></td>
                <td>{c.cliente}</td><td>{fmtFecha(c.desde)} al {fmtFecha(c.hasta)}</td>
                <td><span className={`pill ${PILL_ESTADO[c.estado]}`}>{ETIQUETA_ESTADO[c.estado]}</span></td>
                <td className="r">{money(c.total)}</td><td className="r">{c.saldo === null ? '—' : money(c.cobrado)}</td>
                <td className="r">{c.saldo === null ? '—' : money(c.saldo)}</td>
                <td className="r">
                  <Link className={`btn sm${(c.saldo ?? 0) > 0 ? ' primary' : ''}`} href={`/certificados/${c.id}`}>
                    {(c.saldo ?? 0) > 0 ? 'Cobrar' : c.estado === 'pendiente' ? 'Aprobar' : 'Ver'}
                  </Link>
                </td>
              </tr>
            ))}
            {!certificados.length && <tr><td colSpan={8} className="muted">Todavía no hay certificados para esta semana.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DetalleCliente({ c, marcados, toggle, puedeCertificar, pending, onCertificar, error }: {
  c: ClienteFila; marcados: Set<string>; toggle: (ids: string[], on: boolean) => void; puedeCertificar: boolean; pending: boolean; onCertificar: () => void; error: string | null;
}) {
  const semanaV = c.viajes.filter((v) => !v.atrasado), tarde = c.viajes.filter((v) => v.atrasado);
  const sel = c.viajes.filter((v) => marcados.has(v.id));
  const total = sel.reduce((s, v) => s + importe(v), 0);
  return (
    <>
      <TablaViajes titulo="De la semana" viajes={semanaV} marcados={marcados} toggle={toggle} />
      {tarde.length > 0 && <TablaViajes titulo="Anotados tarde (semanas anteriores, sin certificar)" viajes={tarde} marcados={marcados} toggle={toggle} conSemana />}
      {puedeCertificar && (
        <button type="button" className="btn sm primary" style={{ marginTop: 8 }} disabled={pending || !sel.length} onClick={onCertificar}>
          {pending ? 'Guardando…' : `Armar certificado con ${sel.length} viaje${sel.length === 1 ? '' : 's'} (${money(total)})`}
        </button>
      )}
      {error && <div className="banner err" role="alert" style={{ marginTop: 8 }}>No se guardó el certificado: {error}</div>}
    </>
  );
}

function TablaViajes({ titulo, viajes, marcados, toggle, conSemana }: {
  titulo: string; viajes: ViajeCobro[]; marcados: Set<string>; toggle: (ids: string[], on: boolean) => void; conSemana?: boolean;
}) {
  if (!viajes.length) return null;
  const todos = viajes.every((v) => marcados.has(v.id));
  return (
    <div style={{ marginTop: 8 }}>
      <h3 style={{ fontSize: 12.5, textTransform: 'uppercase', margin: '4px 0', color: conSemana ? 'var(--warn, inherit)' : undefined }}>{titulo}</h3>
      <table>
        <thead>
          <tr>
            <th style={{ width: 28 }}><input type="checkbox" checked={todos} onChange={(e) => toggle(viajes.map((v) => v.id), e.target.checked)} aria-label={`Marcar todos: ${titulo}`} style={{ minHeight: 'auto' }} /></th>
            <th>Fecha</th>{conSemana && <th>Semana</th>}<th>Remito</th><th>Obra</th><th>Material</th><th className="r">Cantidad</th><th className="r">Precio</th><th className="r">Importe</th>
          </tr>
        </thead>
        <tbody>
          {viajes.map((v) => (
            <tr key={v.id} style={marcados.has(v.id) ? undefined : { opacity: 0.6 }}>
              <td><input type="checkbox" checked={marcados.has(v.id)} onChange={(e) => toggle([v.id], e.target.checked)} aria-label={`Marcar remito ${fmtRemito(v.numero)} del ${fmtFecha(v.fecha)}`} style={{ minHeight: 'auto' }} /></td>
              <td>{fmtFecha(v.fecha)}</td>{conSemana && <td className="muted">{v.semana}</td>}
              <td>{fmtRemito(v.numero)}</td><td>{v.obra ?? '—'}</td><td>{v.material ?? '—'}</td>
              <td className="r">{num2(v.cantidad)} {UNIDAD[v.unidad]}</td>
              <td className="r">{v.precio > 0 ? money(v.precio) : <span className="pill warn">sin precio</span>}</td>
              <td className="r">{money(importe(v))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
