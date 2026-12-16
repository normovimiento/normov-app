/* Cálculos de Personal (liquidación del viernes). Sin dependencias: se usa en el servidor y en el navegador. */
/** `tarifa` es la unidad de pago elegida (y `factor` su recargo: 1, 1,5 o 2). Sin unidad, el precio es libre. */
export interface Item { concepto: string; cantidad: number; precio: number; tarifa?: string | null; factor?: number; /** día trabajado */ fecha?: string | null }
export interface Concepto { concepto: string; precio: number; tarifa?: string | null; factor?: number }
export interface Tarifa { id: string; nombre: string; activo: boolean; orden: number; precios: { desde: string; precio: number }[] }
export interface Empleado {
  id: string; nombre: string; puesto: string | null; tipo: 'fijo' | 'variable'; semanal: number; conceptos: Concepto[];
  alias: string | null; cbu: string | null; titular: string | null; notas: string | null; activo: boolean; orden: number;
}
export interface Liquidacion {
  id: string; empleado_id: string; viernes: string; items: Item[]; total: number; adelanto_desc: number; pagado: number; medio: string | null; pagado_el: string | null; nota: string | null;
  /** Revisado: es el número final para pagar */
  controlado?: boolean;
}
export interface Adelanto { id: string; empleado_id: string; fecha: string; importe: number; nota: string | null }

export const SEMANAL = 'Semanal';
const r2 = (n: number) => Math.round(n * 100) / 100;

export const totalItems = (items: Item[]) => r2(items.reduce((s, i) => s + r2(i.cantidad * i.precio), 0));
export const neto = (l: Pick<Liquidacion, 'total' | 'adelanto_desc'>) => r2(l.total - l.adelanto_desc);
export const saldo = (l: Pick<Liquidacion, 'total' | 'adelanto_desc' | 'pagado'>) => r2(Math.max(0, neto(l) - l.pagado));

/** Primer viernes igual o posterior a `hoy` (AAAA-MM-DD): el próximo día de pago. */
export function viernesDePago(hoy: string): string {
  const d = new Date(hoy + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}
export function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Precio de una unidad a una fecha: el último que rige a partir de esa fecha o antes (si no hay, el primero). */
export function precioVigente(t: Pick<Tarifa, 'precios'>, fecha: string): number {
  const orden = [...t.precios].sort((a, b) => a.desde.localeCompare(b.desde));
  return (orden.filter((p) => p.desde <= fecha).pop() ?? orden[0])?.precio ?? 0;
}
/** Actualiza al precio vigente las líneas que tienen unidad de pago. */
export function conPrecios<T extends { precio: number; tarifa?: string | null; factor?: number }>(lineas: T[], tarifas: Tarifa[], fecha: string): T[] {
  return lineas.map((i) => {
    const t = i.tarifa ? tarifas.find((x) => x.id === i.tarifa) : undefined;
    return t ? { ...i, precio: r2(precioVigente(t, fecha) * (i.factor || 1)) } : { ...i };
  });
}

/** Marca o desmarca el recargo de una línea (1 = sin recargo, 1,5 = +50 %, 2 = +100 %): recalcula el precio desde el de base. */
export function conRecargo<T extends { precio: number; factor?: number }>(linea: T, factor: number): T {
  return { ...linea, factor, precio: r2((linea.precio / (linea.factor || 1)) * factor) };
}
export const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const diaDe = (iso: string) => new Date(iso + 'T12:00:00Z').getUTCDay();
/** Los días que se pagan un viernes: del viernes anterior al jueves. */
export const diasDeSemana = (viernes: string): string[] => Array.from({ length: 7 }, (_, k) => sumarDias(viernes, k - 7));
/** El mismo día de la semana que `dia` (0 domingo … 6 sábado) dentro de la semana que se paga ese viernes. */
const enSemana = (dia: number, viernes: string) => sumarDias(viernes, -7 + ((dia - 5 + 7) % 7));

/** Día de una línea: el que tiene cargado o, en lo anterior, el que nombra su detalle ("Horas lunes"). */
export function fechaDeLinea(i: Pick<Item, 'concepto' | 'fecha'>, viernes: string): string | null {
  if (i.fecha) return i.fecha;
  const t = i.concepto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const dia = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'].findIndex((d) => t.includes(d));
  return dia < 0 ? null : enSemana(dia, viernes);
}

/** El recargo de un feriado no se arrastra a la semana siguiente; el de un sábado o domingo sí. */
const sinFeriado = (i: Item): Item => {
  const finde = i.fecha ? [0, 6].includes(diaDe(i.fecha)) : /s[aá]bado|domingo/i.test(i.concepto);
  return (i.factor || 1) === 1 || finde ? { ...i } : conRecargo(i, 1);
};
/** Pasa una línea a la semana de otro viernes, en el mismo día. */
const aSemana = (i: Item, viernes: string): Item => {
  if (!viernes) return i;
  const fecha = i.fecha ? enSemana(diaDe(i.fecha), viernes) : fechaDeLinea(i, viernes);
  return fecha ? { ...i, fecha } : i;
};

/** Días en que a unos variables se les paga con recargo (sábado / feriado) y a otros no. */
export function avisosRecargo(personas: { nombre: string; items: Item[] }[], viernes: string): { fecha: string; con: string[]; sin: string[] }[] {
  const dias = new Map<string, Map<string, boolean>>(); // fecha → persona → ¿algo con recargo?
  for (const p of personas) {
    for (const i of p.items) {
      const f = fechaDeLinea(i, viernes);
      if (!f || !(i.cantidad > 0 && i.precio > 0)) continue;
      const d = dias.get(f) ?? new Map<string, boolean>();
      d.set(p.nombre, !!d.get(p.nombre) || (i.factor ?? 1) > 1);
      dias.set(f, d);
    }
  }
  return [...dias].sort((a, b) => a[0].localeCompare(b[0])).flatMap(([fecha, d]) => {
    const con = [...d].filter((x) => x[1]).map((x) => x[0]), sin = [...d].filter((x) => !x[1]).map((x) => x[0]);
    return con.length && sin.length ? [{ fecha, con, sin }] : [];
  });
}

/** Lo que se propone para un viernes a partir de la última liquidación del empleado (o de su ficha si es la primera).
 *  El semanal se actualiza al importe de la ficha; los adelantos no se copian. */
export function proponer(e: Pick<Empleado, 'semanal' | 'conceptos'>, anterior?: Pick<Liquidacion, 'items'>, tarifas: Tarifa[] = [], viernes = ''): Item[] {
  if (anterior?.items.length) return conPrecios(anterior.items.map((i) => (i.concepto === SEMANAL && e.semanal > 0 ? { ...i, precio: e.semanal } : aSemana(sinFeriado(i), viernes))), tarifas, viernes);
  const base = e.semanal > 0 ? [{ concepto: SEMANAL, cantidad: 1, precio: e.semanal }] : [];
  return [...base, ...conPrecios(e.conceptos.map((c) => aSemana({ ...c, cantidad: 0 }, viernes)), tarifas, viernes)];
}

/** Adelantos dados menos lo ya descontado en liquidaciones: lo que el empleado todavía debe. */
export function deudaAdelantos(empleadoId: string, adelantos: Pick<Adelanto, 'empleado_id' | 'importe'>[], liqs: Pick<Liquidacion, 'empleado_id' | 'adelanto_desc'>[]): number {
  const dado = adelantos.filter((a) => a.empleado_id === empleadoId).reduce((s, a) => s + a.importe, 0);
  const desc = liqs.filter((l) => l.empleado_id === empleadoId).reduce((s, l) => s + l.adelanto_desc, 0);
  return r2(dado - desc);
}

/** Cómo se movió la deuda por adelantos en la semana de un viernes: lo que debía al llegar, lo descontado y lo que sigue debiendo. */
export function historiaAdelantos(empleadoId: string, viernes: string, adelantos: Pick<Adelanto, 'empleado_id' | 'importe' | 'fecha'>[], liqs: Pick<Liquidacion, 'empleado_id' | 'adelanto_desc' | 'viernes'>[]) {
  const dado = adelantos.filter((a) => a.empleado_id === empleadoId && a.fecha <= viernes).reduce((s, a) => s + a.importe, 0);
  const suyas = liqs.filter((l) => l.empleado_id === empleadoId);
  const antes = suyas.filter((l) => l.viernes < viernes).reduce((s, l) => s + l.adelanto_desc, 0);
  const descontado = suyas.find((l) => l.viernes === viernes)?.adelanto_desc ?? 0;
  const debia = r2(Math.max(dado - antes, descontado));
  return { debia, descontado, debe: r2(debia - descontado) };
}

/* ── Precarga de viajes desde los remitos ─────────────────────────────── */
export interface ViajeRemito { fecha: string; chofer: string | null; camion: string | null; cantidad: number; material: string | null; /** cliente y obra */ destino?: string | null }
export type Porte = 'CHICO' | 'TATU' | 'BATEA';

const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase().replace(/\s+/g, ' ');
const patente = (x: string) => norm(x).replace(/[^A-Z0-9]/g, '');

/** La ceniza del ingenio no se paga por viaje (va por horas). */
export const sePagaPorViaje = (v: Pick<ViajeRemito, 'material'>) => !/CENIZA/.test(norm(v.material ?? ''));
const esAsfalto = (v: Pick<ViajeRemito, 'material'>) => /ASFALTO/.test(norm(v.material ?? ''));

/** Qué es cada camión: por su capacidad si está en Planeación y, si no, por lo que suele cargar (mediana de sus viajes). */
export function portes(viajes: ViajeRemito[], camiones: { patente: string; capacidad: number }[] = []): Map<string, Porte> {
  const de = (m3: number): Porte => (m3 <= 8 ? 'CHICO' : m3 <= 15 ? 'TATU' : 'BATEA');
  const cargas = new Map<string, number[]>();
  for (const v of viajes) {
    if (!v.camion || !(v.cantidad > 0) || !sePagaPorViaje(v) || esAsfalto(v)) continue;
    const k = patente(v.camion);
    cargas.set(k, [...(cargas.get(k) ?? []), v.cantidad]);
  }
  const res = new Map<string, Porte>();
  for (const [k, xs] of cargas) res.set(k, de([...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]));
  for (const c of camiones) res.set(patente(c.patente), de(c.capacidad));
  return res;
}

/** El nombre de chofer de los remitos que corresponde a cada empleado: el nombre completo o, si no se repite, el de pila. */
export function choferDeEmpleado(empleados: { id: string; nombre: string }[]): Map<string, string> {
  const res = new Map<string, string>();
  const pila = (n: string) => norm(n).split(' ')[0];
  for (const e of empleados) {
    res.set(norm(e.nombre), e.id);
    if (empleados.filter((x) => pila(x.nombre) === pila(e.nombre)).length === 1) res.set(pila(e.nombre), e.id);
  }
  return res;
}
export const claveChofer = norm;

/** ¿La línea es de viajes? (una unidad "Viaje…" o, en lo cargado a mano, un detalle que empieza con Viaje o Batea). */
export function esLineaDeViaje(i: Pick<Item, 'concepto' | 'tarifa'>, tarifas: Tarifa[]): boolean {
  const t = i.tarifa ? tarifas.find((x) => x.id === i.tarifa) : undefined;
  return t ? /^VIAJE/.test(norm(t.nombre)) : /^(VIAJE|BATEA|ASFALTO)/.test(norm(i.concepto));
}

/** Los viajes en el camión KRAN son de otra empresa, aunque el chofer se llame como un empleado. */
export const esDeOtraEmpresa = (v: Pick<ViajeRemito, 'camion'>) => patente(v.camion ?? '') === 'KRAN';

/** Una línea por día y unidad con la cantidad de viajes. El sábado va con +50 % y el domingo con +100 %. */
export function lineasDeViajes(viajes: ViajeRemito[], porte: Map<string, Porte>, tarifas: Tarifa[], viernes: string): Item[] {
  const unidad = (clave: string) => tarifas.find((t) => /^VIAJE/.test(norm(t.nombre)) && norm(t.nombre).includes(clave));
  const m = new Map<string, Item>();
  for (const v of [...viajes].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    const p = porte.get(patente(v.camion ?? '')) ?? (v.cantidad <= 8 ? 'CHICO' : v.cantidad <= 15 ? 'TATU' : 'BATEA');
    // asfalto y Tafí del Valle tienen precio propio, sea cual sea el camión
    const t = unidad(esAsfalto(v) ? 'TRANCAS' : /TAFI/.test(norm(v.destino ?? '')) ? 'TAFI' : p);
    if (!t) continue;
    const k = `${v.fecha}|${t.id}`;
    const ya = m.get(k);
    if (ya) { ya.cantidad++; continue; }
    const factor = diaDe(v.fecha) === 6 ? 1.5 : diaDe(v.fecha) === 0 ? 2 : 1;
    m.set(k, { concepto: t.nombre, cantidad: 1, precio: r2(precioVigente(t, viernes) * factor), tarifa: t.id, factor, fecha: v.fecha });
  }
  return [...m.values()];
}
