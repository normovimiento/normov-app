'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { VerAdjunto } from '@/components/ver-adjunto';
import { subirArchivoFrente } from '@/lib/adjuntos';
import { DOC_TIPOS, aFecha, fd, nf0, norm, slugFrente, unitName, urlSegura, type DocumentoRaw, type Frente } from '@/lib/frentes';
import { agregarArchivo, quitarArchivo } from '../actions';

export interface Archivo { id: string; tipo: string; nombre: string; path: string; notas: string | null; autor: string | null; creado: string }

const esCamion = (n: string) => /cami|batea|volcador|carret|tolva/i.test(n || '');

function Plan({ p }: { p: Frente }) {
  const E = p.equipos;
  if (!E.length) return <div className="empty">Todavía no hay plan cargado. Cargá cada equipo en la hoja Equipos con el ID {p.id}, la cantidad y la producción diaria prevista.</div>;
  const cam = { pr: 0, al: 0 }, maq = { pr: 0, al: 0 };
  let prod = 0, hayProd = false;
  for (const e of E) {
    const q = e.cantidad || 1, k = norm(e.tipo) === 'alquilado' ? 'al' : 'pr';
    (esCamion(e.equipo) ? cam : maq)[k] += q;
    if (e.prodDia != null) { prod += e.prodDia; hayProd = true; }
  }
  const f = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  const u = unitName(p.unidad || 'viaje', 2);
  return (
    <>
      <div className="fr-plan">
        <div><b>{cam.pr + cam.al}</b><span>{cam.pr + cam.al === 1 ? 'camión' : 'camiones'} · {cam.pr} {cam.pr === 1 ? 'propio' : 'propios'}, {cam.al} {cam.al === 1 ? 'alquilado' : 'alquilados'}</span></div>
        <div><b>{maq.pr + maq.al}</b><span>{maq.pr + maq.al === 1 ? 'máquina' : 'máquinas'} · {maq.pr} {maq.pr === 1 ? 'propia' : 'propias'}, {maq.al} {maq.al === 1 ? 'alquilada' : 'alquiladas'}</span></div>
        <div><b>{hayProd ? f(prod) : '—'}</b><span>{hayProd ? `${u} por día previstos` : 'producción diaria sin cargar'}</span></div>
        <div><b>{p.idealDia ? f(p.idealDia) : '—'}</b><span>{u} por día para cumplir el plazo</span></div>
      </div>
      {hayProd && p.idealDia && prod < p.idealDia && <p className="fr-note" style={{ margin: '8px 16px', color: 'var(--warn)' }}>Con lo previsto no se llega al plazo: faltan {f(p.idealDia - prod)} {u} por día.</p>}
      {p.vjPropPlan != null && p.vjAlqPlan > 0 && <p className="fr-note" style={{ margin: '8px 16px' }}>Según los costos cargados: {nf0.format(Math.round(p.vjAlqPlan))} viajes con camiones alquilados y {nf0.format(p.vjPropPlan)} con propios.</p>}
    </>
  );
}

export function Documentos({ p, archivos, docsPlanilla, puedeEscribir }: { p: Frente; archivos: Archivo[]; docsPlanilla: DocumentoRaw[]; puedeEscribir: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Record<string, { t: string; ok: boolean }>>({});
  const [subiendo, setSubiendo] = useState<string | null>(null);
  const conocido = (t: string) => DOC_TIPOS.some(([x]) => norm(x) === norm(t));
  const decir = (tipo: string, t: string, ok = false) => setMsg((m) => ({ ...m, [tipo]: { t, ok } }));

  async function subir(tipo: string, file: File) {
    setSubiendo(tipo);
    decir(tipo, `Subiendo ${file.name}…`);
    try {
      const path = await subirArchivoFrente(file, slugFrente(p.id));
      const r = await agregarArchivo({ frenteId: p.id, tipo, nombre: file.name, path });
      if (r.error) throw new Error(r.error);
      decir(tipo, `Listo: ${file.name} adjuntado.`, true);
      router.refresh();
    } catch (e) {
      decir(tipo, e instanceof Error ? e.message : 'No se pudo subir el archivo.');
    } finally {
      setSubiendo(null);
    }
  }
  async function quitar(a: Archivo) {
    if (!confirm(`¿Quitar «${a.nombre}»? No se puede deshacer.`)) return;
    const r = await quitarArchivo(a.id);
    if (r.error) decir(a.tipo, r.error);
    else router.refresh();
  }

  return (
    <>
      <div className="fr-sec">
        <h3>Documentos de la obra</h3>
        <div className="fr-panel">
          {DOC_TIPOS.map(([tipo, desc]) => {
            const mios = archivos.filter((a) => (tipo === 'Otro' ? !conocido(a.tipo) || a.tipo === 'Otro' : a.tipo === tipo));
            const pl = docsPlanilla.filter((d) => (tipo === 'Otro' ? !conocido(d.tipo) : norm(d.tipo) === norm(tipo)));
            const m = msg[tipo];
            return (
              <div className="fr-doc-slot" key={tipo}>
                <div><h4>{tipo}</h4><span className="fr-note">{desc}</span></div>
                {puedeEscribir && (
                  <label className="btn fr-up" style={subiendo ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
                    {mios.length + pl.length ? 'Agregar otro' : 'Adjuntar'}
                    <input type="file" disabled={!!subiendo} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void subir(tipo, f); }} />
                  </label>
                )}
                <div className="files">
                  {mios.map((a) => (
                    <span key={a.id}>
                      <VerAdjunto path={a.path} etiqueta={a.nombre} />
                      <span className="fr-note">{[new Date(a.creado).toLocaleDateString('es-AR'), a.autor].filter(Boolean).join(' · ')}</span>
                      {puedeEscribir && <button type="button" className="btn sm" onClick={() => quitar(a)} title="Quitar este archivo">Quitar</button>}
                    </span>
                  ))}
                  {pl.map((d, i) => {
                    const u = urlSegura(d.link);
                    return (
                      <span key={`p${i}`}>
                        {u ? <a href={u} target="_blank" rel="noopener noreferrer">{d.nombre || 'Abrir archivo'} ↗</a> : d.nombre}
                        <span className="fr-note">{[d.fecha ? fd(aFecha(d.fecha)) : '', 'de la planilla'].filter(Boolean).join(' · ')}</span>
                      </span>
                    );
                  })}
                  {!mios.length && !pl.length && <span className="fr-note">Sin archivo</span>}
                </div>
                {m && <div className={`fr-msg ${m.ok ? 'ok' : 'err'}`} style={{ gridColumn: '1 / -1' }} role="status">{m.t}</div>}
              </div>
            );
          })}
        </div>
        <p className="fr-note" style={{ margin: '6px 2px 0' }}>
          Los archivos que adjuntás acá se guardan en la app (hasta 20 MB cada uno). Los de la planilla (hoja Documentos) son links a Drive.
          {!puedeEscribir && ' Tu usuario solo puede verlos.'}
        </p>
      </div>
      <div className="fr-sec"><h3>Plan de trabajo</h3><div className="fr-panel"><Plan p={p} /></div></div>
    </>
  );
}
