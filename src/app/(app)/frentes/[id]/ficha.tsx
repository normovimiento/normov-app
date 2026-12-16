'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { enriquecer, esMaq, estadoCls, rubroKey, type DatosFrentes, type DocumentoRaw, type Frente } from '@/lib/frentes';
import { Resumen } from './resumen';
import { Documentos, type Archivo } from './documentos';
import { Estado } from './estado';
import { Horas } from './horas';
import { Viajes } from './viajes';

export type { Archivo };
type Tab = 'res' | 'hs' | 'vj' | 'doc' | 'mov';

export function Ficha({ datos, id, archivos, puedeEscribir, puedeCargarViaje }: { datos: DatosFrentes; id: string; archivos: Archivo[]; puedeEscribir: boolean; puedeCargarViaje: boolean }) {
  const hoy = useMemo(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }, []);
  const { frentes } = useMemo(() => enriquecer(datos, hoy), [datos, hoy]);
  const p = frentes.find((f) => f.id === id) as Frente;
  const [tab, setTab] = useState<Tab>('res');
  const docsPlanilla = useMemo(() => datos.filas.filter((f) => f.frente_id === id && f.hoja === 'documentos').map((f) => f.datos as DocumentoRaw), [datos, id]);
  const rc = `var(--r-${rubroKey(p.rubro)})`;
  const quien = [p.titulo ? p.nombre : '', p.cliente, p.ubic, p.resp ? `Responsable: ${p.resp}` : '', p.socio && p.socio !== '-' ? `Con ${p.socio}` : ''].filter(Boolean).join(' · ');
  return (
    <div className="fr">
      <Link className="fr-back" href="/frentes">← Frentes de obra</Link>
      <div className="fr-hd" style={{ ['--rc' as string]: rc }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="fr-rub" style={{ ['--rc' as string]: rc }}>{p.rubro || 'Sin rubro'}</span>
          <span className={`fr-pill ${estadoCls(p.estado)}`}>{p.estado}</span>
          {p.prioridad && <span className="fr-note">Prioridad {p.prioridad.toLowerCase()}</span>}
          <span className="fr-note num">{p.id}</span>
        </div>
        <h1>{p.titulo || p.nombre}</h1>
        <div className="fr-note">{quien}</div>
        {p.desc && <p>{p.desc}</p>}
        <div className="fr-tabs" role="tablist" style={{ alignSelf: 'flex-start', marginTop: 8 }}>
          {([['res', 'Resumen'], ...(esMaq(p) || p.horas.length ? [['hs', 'Horas máquina']] : []), ...(puedeEscribir && puedeCargarViaje && !esMaq(p) ? [['vj', 'Cargar viajes']] : []), ['doc', 'Documentos y plan'], ['mov', 'Estado, cobros y pagos']] as [Tab, string][]).map(([k, t]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t}</button>
          ))}
        </div>
      </div>
      <div className="fr-body">
        {tab === 'res' && <Resumen p={p} hoy={hoy} />}
        {tab === 'hs' && <Horas p={p} puedeEscribir={puedeEscribir} />}
        {tab === 'vj' && <Viajes p={p} />}
        {tab === 'doc' && <Documentos p={p} archivos={archivos} docsPlanilla={docsPlanilla} puedeEscribir={puedeEscribir} />}
        {tab === 'mov' && <Estado p={p} />}
      </div>
    </div>
  );
}
