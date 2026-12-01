'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { contiene, filtrarFilas, mostrar, opcionesDe, ordenarFilas, type Columna, type Dato, type Filtros } from '@/lib/tabla';

export interface Fila { id: string; v: Record<string, Dato>; /** celdas con contenido propio (links, etiquetas, botones) */ celdas?: Record<string, ReactNode> }

const PASO = 300;
const esNum = (c: Columna) => c.tipo === 'numero' || c.tipo === 'plata';

/** Tabla con filtros y orden por columna, como en una planilla. La fila de totales suma lo que queda filtrado. */
export function TablaFiltrable({ columnas, filas, vacio = 'No hay filas para mostrar.', nombre = 'filas' }: { columnas: Columna[]; filas: Fila[]; vacio?: string; nombre?: string }) {
  const [filtros, setFiltros] = useState<Filtros>({});
  const [buscar, setBuscar] = useState('');
  const [orden, setOrden] = useState<{ key: string; asc: boolean } | null>(null);
  const [abierto, setAbierto] = useState<{ key: string; x: number; y: number } | null>(null);
  const [buscarOpcion, setBuscarOpcion] = useState('');
  const [limite, setLimite] = useState(PASO);

  const visibles = useMemo(() => {
    const f = filtrarFilas(filas, columnas, filtros, buscar);
    const col = orden && columnas.find((c) => c.key === orden.key);
    return col ? ordenarFilas(f, col, orden.asc) : f;
  }, [filas, columnas, filtros, buscar, orden]);

  const colAbierta = abierto ? columnas.find((c) => c.key === abierto.key) : undefined;
  // Como en una planilla: la lista de una columna muestra lo que dejan pasar los filtros de las demás.
  const opciones = useMemo(() => (colAbierta ? opcionesDe(filtrarFilas(filas, columnas, filtros, buscar, colAbierta.key), colAbierta) : []), [colAbierta, filas, columnas, filtros, buscar]);
  const opcionesVistas = opciones.filter((o) => !buscarOpcion || contiene(o, buscarOpcion));
  const elegidas = colAbierta ? filtros[colAbierta.key] : undefined;
  const marcada = (o: string) => !elegidas || elegidas.includes(o);

  useEffect(() => {
    if (!abierto) return;
    const cerrar = () => setAbierto(null);
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(); };
    const fuera = (e: MouseEvent) => { if (!(e.target as Element).closest('.tf-pop, .tf-btn')) cerrar(); };
    const scroll = (e: Event) => { if (!(e.target instanceof Element && e.target.closest('.tf-pop'))) cerrar(); };
    document.addEventListener('keydown', tecla); document.addEventListener('mousedown', fuera);
    window.addEventListener('scroll', scroll, true); window.addEventListener('resize', cerrar);
    return () => { document.removeEventListener('keydown', tecla); document.removeEventListener('mousedown', fuera); window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', cerrar); };
  }, [abierto]);

  function aplicar(key: string, valores: string[] | null) {
    setFiltros((f) => { const n = { ...f }; if (valores === null) delete n[key]; else n[key] = valores; return n; });
    setLimite(PASO);
  }
  function alternar(o: string) {
    if (!colAbierta) return;
    const actual = new Set(elegidas ?? opciones);
    if (actual.has(o)) actual.delete(o); else actual.add(o);
    aplicar(colAbierta.key, opciones.every((x) => actual.has(x)) ? null : [...actual]);
  }
  function abrir(key: string, boton: HTMLElement) {
    if (abierto?.key === key) { setAbierto(null); return; }
    const r = boton.getBoundingClientRect();
    setBuscarOpcion('');
    setAbierto({ key, x: Math.max(8, Math.min(r.left, window.innerWidth - 288)), y: Math.min(r.bottom + 4, Math.max(8, window.innerHeight - 400)) });
  }

  const hayFiltros = Object.keys(filtros).length > 0 || buscar !== '';
  const sumas = columnas.filter((c) => c.sumar);
  // La última columna, si es de botones (fija), queda pegada a la derecha: se ve aunque la tabla sea más ancha que la pantalla.
  const ultima = columnas[columnas.length - 1];
  const pegada = ultima?.fija ? ultima.key : null;
  const clase = (c: Columna) => [esNum(c) ? 'r' : '', c.key === pegada ? 'tf-pegada' : ''].filter(Boolean).join(' ') || undefined;

  return (
    <div>
      <div className="row" style={{ gap: 10, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="search" value={buscar} onChange={(e) => { setBuscar(e.target.value); setLimite(PASO); }} placeholder="Buscar en toda la tabla…" aria-label="Buscar en la tabla" style={{ maxWidth: 280 }} />
        <span className="muted" style={{ fontSize: 13 }}>{visibles.length === filas.length ? `${filas.length} ${nombre}` : `${visibles.length} de ${filas.length} ${nombre}`}</span>
        {hayFiltros && <button type="button" className="btn sm ghost" onClick={() => { setFiltros({}); setBuscar(''); }}>Quitar filtros de la tabla</button>}
      </div>
      <div className="tbl-wrap">
        <table>
          <thead>
            <tr>{columnas.map((c) => (
              <th key={c.key} className={clase(c)}>
                {c.fija ? c.titulo : (
                  <button type="button" className={`tf-btn${filtros[c.key] ? ' on' : ''}`} onClick={(e) => abrir(c.key, e.currentTarget)} aria-expanded={abierto?.key === c.key} title={`Filtrar u ordenar por ${c.titulo}`}>
                    {c.titulo} <span aria-hidden="true">{orden?.key === c.key ? (orden.asc ? '↑' : '↓') : filtros[c.key] ? '●' : '▾'}</span>
                  </button>
                )}
              </th>
            ))}</tr>
          </thead>
          <tbody>
            {visibles.slice(0, limite).map((f) => (
              <tr key={f.id}>{columnas.map((c) => {
                const v = f.v[c.key] ?? null;
                return <td key={c.key} className={clase(c)}>{f.celdas?.[c.key] ?? (v === null || v === '' ? '—' : mostrar(v, c.tipo))}</td>;
              })}</tr>
            ))}
            {visibles.length === 0 && <tr><td colSpan={columnas.length} className="muted">{filas.length ? 'Ninguna fila cumple los filtros.' : vacio}</td></tr>}
            {sumas.length > 0 && visibles.length > 0 && (
              <tr className="tf-total">{columnas.map((c, i) => (
                <td key={c.key} className={clase(c)}>
                  {c.sumar ? mostrar(Math.round(visibles.reduce((a, f) => a + (Number(f.v[c.key]) || 0), 0) * 100) / 100, c.tipo) : i === 0 ? 'Total' : ''}
                </td>
              ))}</tr>
            )}
          </tbody>
        </table>
      </div>
      {visibles.length > limite && (
        <p className="muted">Se muestran {limite} de {visibles.length} (los totales incluyen todas). <button type="button" className="btn sm ghost" onClick={() => setLimite((n) => n + PASO)}>Mostrar más</button></p>
      )}
      {abierto && colAbierta && (
        <div className="tf-pop" style={{ left: abierto.x, top: abierto.y }} role="dialog" aria-label={`Filtro de ${colAbierta.titulo}`}>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn sm ghost" onClick={() => { setOrden({ key: colAbierta.key, asc: true }); setAbierto(null); }}>{esNum(colAbierta) ? 'Menor a mayor' : colAbierta.tipo === 'fecha' ? 'Más vieja primero' : 'A → Z'}</button>
            <button type="button" className="btn sm ghost" onClick={() => { setOrden({ key: colAbierta.key, asc: false }); setAbierto(null); }}>{esNum(colAbierta) ? 'Mayor a menor' : colAbierta.tipo === 'fecha' ? 'Más nueva primero' : 'Z → A'}</button>
          </div>
          <input type="search" autoFocus value={buscarOpcion} onChange={(e) => setBuscarOpcion(e.target.value)} placeholder="Buscar valor…" aria-label="Buscar valor" />
          <div className="row" style={{ gap: 6 }}>
            {/* con una búsqueda escrita, "Solo estos" deja tildado únicamente lo que se ve */}
            {buscarOpcion
              ? <button type="button" className="btn sm" disabled={!opcionesVistas.length} onClick={() => aplicar(colAbierta.key, opcionesVistas)}>Solo estos ({opcionesVistas.length})</button>
              : <><button type="button" className="btn sm ghost" onClick={() => aplicar(colAbierta.key, null)}>Todos</button><button type="button" className="btn sm ghost" onClick={() => aplicar(colAbierta.key, [])}>Ninguno</button></>}
          </div>
          <div className="tf-lista">
            {opcionesVistas.slice(0, 400).map((o) => <label key={o}><input type="checkbox" checked={marcada(o)} onChange={() => alternar(o)} /><span>{o}</span></label>)}
            {opcionesVistas.length > 400 && <span className="muted">Hay más valores: escribí para encontrarlos.</span>}
            {!opcionesVistas.length && <span className="muted">Sin coincidencias.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
