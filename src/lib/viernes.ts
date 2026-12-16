/* Cálculos de la sección Viernes. Sin dependencias. */
export interface ItemViernes { id: string; tipo: 'cobro' | 'cantera' | 'otro'; clave: string; importe: number; hecho: boolean }
export interface CertCobrable { id: string; numero: number; cliente: string; emision: string; desde: string; hasta: string; saldo: number; pendienteAprobacion: boolean }
/** `semana`: gasto de la semana trabajada (viernes a jueves). `anterior`: deuda de antes. */
export interface Cantera { nombre: string; semana: number; viajesSemana: number; anterior: number; viajesAnterior: number }
export interface Sueldo { nombre: string; tipo: string; alias: string | null; semana: number; atrasado: number; controlado: boolean }

const r2 = (n: number) => Math.round(n * 100) / 100;
export const clave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase().replace(/\s+/g, ' ');

/** La ceniza del Ingenio no se le paga nunca a la cantera, aunque el viaje tenga costo cargado. */
export const sinPagoACantera = (cantera: string | null | undefined, material: string | null | undefined) => /INGENIO/.test(clave(cantera ?? '')) && /CENIZA/.test(clave(material ?? ''));

/** Lo que se le debe a cada cantera (viajes sin liquidar más lo liquidado sin pagar), separando la semana que empieza en `desde` de lo anterior. */
export function deudaCanteras(viajes: { cantera: string | null; costo: number; fecha: string }[], liquidaciones: { proveedor: string; pendiente: number; hasta: string }[], desde: string): Cantera[] {
  const m = new Map<string, Cantera>();
  const fila = (nombre: string) => {
    const k = clave(nombre);
    let f = m.get(k);
    if (!f) { f = { nombre: nombre.trim(), semana: 0, viajesSemana: 0, anterior: 0, viajesAnterior: 0 }; m.set(k, f); }
    return f;
  };
  for (const v of viajes) {
    if (!(v.costo > 0)) continue;
    const f = fila(v.cantera || '(sin cantera)');
    if (v.fecha >= desde) { f.semana = r2(f.semana + v.costo); f.viajesSemana++; } else { f.anterior = r2(f.anterior + v.costo); f.viajesAnterior++; }
  }
  for (const l of liquidaciones) {
    if (!(l.pendiente > 0)) continue;
    const f = fila(l.proveedor);
    if (l.hasta >= desde) f.semana = r2(f.semana + l.pendiente); else f.anterior = r2(f.anterior + l.pendiente);
  }
  return [...m.values()].sort((a, b) => b.semana - a.semana || b.anterior - a.anterior);
}

/** Balance del viernes: lo marcado para cobrar menos todo lo que hay que pagar. */
export function balance(items: ItemViernes[], sueldos: Sueldo[]) {
  const suma = (xs: { importe: number }[]) => r2(xs.reduce((s, x) => s + x.importe, 0));
  const cobros = suma(items.filter((i) => i.tipo === 'cobro'));
  const personal = r2(sueldos.reduce((s, x) => s + x.semana + x.atrasado, 0));
  const canteras = suma(items.filter((i) => i.tipo === 'cantera' && !i.hecho));
  const otros = suma(items.filter((i) => i.tipo === 'otro' && !i.hecho));
  return { cobros, personal, canteras, otros, pagos: r2(personal + canteras + otros), neto: r2(cobros - personal - canteras - otros) };
}
