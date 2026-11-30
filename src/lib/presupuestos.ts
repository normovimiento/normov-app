/* Vigencia de los presupuestos. Sin dependencias: se usa en el servidor, en el navegador y se prueba sola.
   La vigencia no se guarda en la base: sale de la fecha de vencimiento contra la fecha de hoy (hora de Argentina). */

export type Resultado = 'pendiente' | 'aceptado' | 'rechazado';
export type Vigencia = 'vigente' | 'por_vencer' | 'vencido';
/** Lo que se muestra: un presupuesto aceptado o rechazado ya no "vence". */
export type EstadoPresupuesto = Vigencia | 'aceptado' | 'rechazado';

/** Cuántos días antes del vencimiento se avisa "por vencer". */
export const DIAS_AVISO = 7;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const dia = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

/** Días entre hoy y el vencimiento: 0 = vence hoy, negativo = ya venció. Fechas "AAAA-MM-DD". */
export function diasHasta(vence: string, hoy: string): number {
  if (!ISO.test(vence) || !ISO.test(hoy)) throw new Error(`Fecha inválida: ${vence} / ${hoy}`);
  return Math.round(dia(vence) - dia(hoy));
}

/** Vigente hasta el día del vencimiento inclusive; "por vencer" los últimos DIAS_AVISO días (incluido hoy). */
export function vigencia(vence: string, hoy: string, aviso = DIAS_AVISO): Vigencia {
  const d = diasHasta(vence, hoy);
  if (d < 0) return 'vencido';
  if (d <= aviso) return 'por_vencer';
  return 'vigente';
}

export function estadoPresupuesto(p: { vence: string; resultado: Resultado }, hoy: string, aviso = DIAS_AVISO): EstadoPresupuesto {
  return p.resultado === 'pendiente' ? vigencia(p.vence, hoy, aviso) : p.resultado;
}

/** Suma días a una fecha "AAAA-MM-DD" (para pasar de "validez en días" a fecha de vencimiento). */
export function sumarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ───────────── renglones (como en una factura) ─────────────

/** IVA fijo de los presupuestos. */
export const ALICUOTA_IVA = 0.21;

export interface Renglon { concepto: string; cantidad: number; unidad: string | null; precio: number; iva_incluido: boolean }
export interface RenglonCalculado extends Renglon { neto: number; iva: number; total: number }
export interface Totales { neto: number; iva: number; total: number }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Precio con IVA incluido: el importe es el total y se le saca el IVA. Sin IVA: el importe es el neto y se le suma. */
export function calcularRenglon(r: Renglon): RenglonCalculado {
  const importe = r2(r.cantidad * r.precio);
  if (r.iva_incluido) {
    const neto = r2(importe / (1 + ALICUOTA_IVA));
    return { ...r, neto, iva: r2(importe - neto), total: importe };
  }
  const iva = r2(importe * ALICUOTA_IVA);
  return { ...r, neto: importe, iva, total: r2(importe + iva) };
}

export function calcularTotales(renglones: Renglon[]): { renglones: RenglonCalculado[]; totales: Totales } {
  const calc = renglones.map(calcularRenglon);
  const suma = (k: keyof Totales) => r2(calc.reduce((a, x) => a + x[k], 0));
  return { renglones: calc, totales: { neto: suma('neto'), iva: suma('iva'), total: suma('total') } };
}

/** Unidades que se ofrecen en el menú de cada renglón. */
export const UNIDADES = ['m³', 'toneladas', 'viajes', 'horas'] as const;

/** Importe de un renglón tal como se muestra: precio unitario × cantidad, sin sumarle nada. */
export const importeRenglon = (r: Renglon) => r2(r.cantidad * r.precio);

/** Lo que ve el cliente (pantalla y PDF): el subtotal es la suma de los importes; el IVA se detalla aparte solo
 *  por los renglones marcados "+ IVA". Si todos los precios incluyen IVA, no se muestra IVA (hayIva = false). */
export function resumenVisible(renglones: Renglon[]): { subtotal: number; ivaAparte: number; total: number; hayIva: boolean } {
  const subtotal = r2(renglones.reduce((a, r) => a + importeRenglon(r), 0));
  const ivaAparte = r2(renglones.filter((r) => !r.iva_incluido).reduce((a, r) => a + calcularRenglon(r).iva, 0));
  return { subtotal, ivaAparte, total: r2(subtotal + ivaAparte), hayIva: renglones.some((r) => !r.iva_incluido) };
}

/** Problema de un renglón para mostrar al usuario, o null si está bien. */
export function errorRenglon(r: Renglon, n: number): string | null {
  if (!r.concepto.trim()) return `Renglón ${n}: falta el concepto.`;
  if (!Number.isFinite(r.cantidad) || r.cantidad <= 0) return `Renglón ${n}: la cantidad tiene que ser mayor a cero.`;
  if (!Number.isFinite(r.precio) || r.precio < 0) return `Renglón ${n}: el precio unitario no es válido.`;
  return null;
}

/** Lee un monto escrito a mano: "1.250.000,50", "1250000.5", "1.250.000", "$ 1250000". NaN si no se entiende. */
export function leerMonto(s: string): number {
  const t = s.replace(/[$\s]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return NaN;
  if (t.includes(',')) return /^\d{1,3}(\.\d{3})*,\d+$|^\d+,\d+$/.test(t) ? Number(t.replace(/\./g, '').replace(',', '.')) : NaN;
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, '')); // puntos de miles
  return Number(t);
}

/** Texto corto para la columna "Días": "vence hoy", "faltan 3 días", "venció hace 2 días". */
export function textoDias(d: number): string {
  if (d === 0) return 'vence hoy';
  if (d === 1) return 'vence mañana';
  if (d > 0) return `faltan ${d} días`;
  return d === -1 ? 'venció ayer' : `venció hace ${-d} días`;
}

export const ETIQUETA_ESTADO: Record<EstadoPresupuesto, string> = {
  vigente: 'Vigente', por_vencer: 'Por vencer', vencido: 'Vencido', aceptado: 'Aceptado', rechazado: 'Rechazado',
};
export const PILL_ESTADO: Record<EstadoPresupuesto, string> = {
  vigente: 'good', por_vencer: 'warn', vencido: 'bad', aceptado: 'info', rechazado: '',
};
