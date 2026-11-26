/* "Cobro parcial" y "Pagado" no se guardan como estados: salen de lo cobrado en la app y de la fecha de pago de la planilla. */
export type EstadoBase = 'pendiente' | 'aprobado' | 'anulado';
export type EstadoVisto = EstadoBase | 'parcial' | 'pagado';

export function estadoCert(c: { estado: EstadoBase; fecha_pago?: string | null; total: number }, cobrado: number): { visto: EstadoVisto; cobrado: number; saldo: number | null } {
  if (c.estado !== 'aprobado') return { visto: c.estado, cobrado, saldo: null };
  if (c.fecha_pago || cobrado >= c.total - 0.5) return { visto: 'pagado', cobrado: c.total, saldo: 0 };
  return { visto: cobrado > 0.5 ? 'parcial' : 'aprobado', cobrado, saldo: Math.round((c.total - cobrado) * 100) / 100 };
}

export const ETIQUETA_ESTADO: Record<EstadoVisto, string> = {
  pendiente: 'Pendiente de aprobación', aprobado: 'Aprobado', parcial: 'Cobro parcial', pagado: 'Pagado', anulado: 'Anulado',
};
export const PILL_ESTADO: Record<EstadoVisto, string> = { pendiente: 'warn', aprobado: '', parcial: 'warn', pagado: 'good', anulado: 'bad' };
