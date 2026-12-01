/* Semanas de cobro y pago de NORMOV: de viernes a jueves. Sin dependencias: se usa en el servidor y en el navegador. */

export interface Semana { desde: string; hasta: string; anterior: string; siguiente: string; etiqueta: string }

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function sumar(iso: string, dias: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
const dd = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Viernes en que empieza la semana que contiene a `iso`. */
export function viernesDe(iso: string): string {
  const dow = new Date(iso + 'T12:00:00Z').getUTCDay(); // 0 domingo … 5 viernes
  return sumar(iso, -((dow + 2) % 7));
}

/** Semana a mostrar por defecto: la última que ya cerró (terminó el jueves anterior a hoy). Un viernes es la que terminó ayer. */
export function semanaPorDefecto(hoy: string): string {
  return sumar(viernesDe(hoy), -7);
}

/** Lee ?semana=YYYY-MM-DD (cualquier día de la semana); sin parámetro, la última semana cerrada. */
export function semanaDe(param: string | undefined, hoy: string): Semana {
  const desde = param && ISO.test(param) && !Number.isNaN(Date.parse(param)) ? viernesDe(param) : semanaPorDefecto(hoy);
  const hasta = sumar(desde, 6);
  return { desde, hasta, anterior: sumar(desde, -7), siguiente: sumar(desde, 7), etiqueta: `viernes ${dd(desde)} al jueves ${dd(hasta)}/${hasta.slice(0, 4)}` };
}

/** Desde qué fecha se buscan viajes anotados tarde (de semanas anteriores, todavía sin cobrar o sin pagar). */
export function inicioAtrasados(semana: Semana, semanasAtras: number): string {
  return sumar(semana.desde, -7 * Math.max(0, semanasAtras));
}

/** Etiqueta corta de la semana (viernes a jueves) a la que pertenece una fecha, para agrupar los atrasados. */
export function etiquetaSemana(iso: string): string {
  const v = viernesDe(iso);
  return `${dd(v)} al ${dd(sumar(v, 6))}`;
}
