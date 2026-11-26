/* Filtros y orden de las tablas tipo planilla. Sin dependencias: se usa en el navegador y se prueba solo. */
export type TipoColumna = 'texto' | 'fecha' | 'numero' | 'plata';
export type Dato = string | number | null;
export interface Columna { key: string; titulo: string; tipo?: TipoColumna; /** suma en la fila de totales */ sumar?: boolean; /** sin filtro ni orden (botones, adjuntos) */ fija?: boolean }

const fmtPlata = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const fmtNum = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
export const VACIO = '(vacío)';

/** Cómo se ve un dato: es también lo que se ofrece en la lista del filtro. */
export function mostrar(v: Dato, tipo: TipoColumna = 'texto'): string {
  if (v === null || v === '') return VACIO;
  if (tipo === 'plata') return fmtPlata.format(Number(v));
  if (tipo === 'numero') return fmtNum.format(Number(v));
  if (tipo === 'fecha') { const s = String(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s; }
  return String(v);
}

const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
export const contiene = (texto: string, buscado: string) => plano(texto).includes(plano(buscado.trim()));

export interface FilaDatos { v: Record<string, Dato> }
/** Por columna, los valores (ya formateados) que quedan tildados. Una columna sin entrada no filtra. */
export type Filtros = Record<string, string[]>;

export function filtrarFilas<T extends FilaDatos>(filas: T[], columnas: Columna[], filtros: Filtros, buscar = '', salvo?: string): T[] {
  const tipo = new Map(columnas.map((c) => [c.key, c.tipo]));
  const activos = Object.entries(filtros).filter(([k]) => k !== salvo).map(([k, v]) => [k, new Set(v)] as const);
  const texto = buscar.trim();
  return filas.filter((f) =>
    activos.every(([k, set]) => set.has(mostrar(f.v[k] ?? null, tipo.get(k))))
    && (!texto || columnas.some((c) => !c.fija && contiene(mostrar(f.v[c.key] ?? null, c.tipo), texto))));
}

/** Valores distintos de una columna, ordenados como se ordenaría la columna (los vacíos al final). */
export function opcionesDe<T extends FilaDatos>(filas: T[], columna: Columna): string[] {
  const vistos = new Map<string, Dato>();
  for (const f of filas) { const v = f.v[columna.key] ?? null; const t = mostrar(v, columna.tipo); if (!vistos.has(t)) vistos.set(t, v); }
  return [...vistos].sort((a, b) => comparar(a[1], b[1], columna.tipo)).map((e) => e[0]);
}

export function comparar(a: Dato, b: Dato, tipo: TipoColumna = 'texto'): number {
  const va = a === null || a === '', vb = b === null || b === '';
  if (va || vb) return va && vb ? 0 : va ? 1 : -1;
  if (tipo === 'numero' || tipo === 'plata') return Number(a) - Number(b);
  return String(a).localeCompare(String(b), 'es', { numeric: true });
}

export function ordenarFilas<T extends FilaDatos>(filas: T[], columna: Columna, asc: boolean): T[] {
  return [...filas].sort((a, b) => {
    const x = a.v[columna.key] ?? null, y = b.v[columna.key] ?? null;
    const vx = x === null || x === '', vy = y === null || y === '';
    if (vx !== vy) return vx ? 1 : -1; // los vacíos siempre al final, en los dos sentidos
    return (asc ? 1 : -1) * comparar(x, y, columna.tipo);
  });
}
