/* Frentes de obra: lectura de la planilla "Proyectos NORMOV" y todos los cálculos (avance, ritmo, cascada de costos,
   cobros y pagos, choques de equipos). Es el mismo cálculo del tablero "Frentes de Obra NORMOV", porteado.
   Sin dependencias de servidor ni de navegador: lo usan el sync (parseo) y las pantallas (cálculo). */
import type { Libro } from '@/lib/sheets/parsers';

export const DAY = 864e5;
export const RUBROS: [string, string][] = [['Áridos', 'aridos'], ['Obra', 'obra'], ['Vialidad', 'vialidad'], ['Fletes', 'fletes'], ['Movimiento de suelo', 'suelo'], ['Servicio Ingenio', 'ingenio']];
export const ESTADOS = ['En ejecución', 'Por iniciar', 'Aprobado', 'Presupuestado', 'En evaluación', 'Pausado', 'Terminado', 'Cancelado'];
export const CLOSED: Record<string, 1> = { Terminado: 1, Cancelado: 1 };
export const ACTIVE: Record<string, 1> = { 'En ejecución': 1, 'Por iniciar': 1, Aprobado: 1 };
export const DOC_TIPOS: [string, string][] = [
  ['Presupuesto', 'Presupuesto por el total de la obra'],
  ['Plan de trabajo', 'Cuántas máquinas y camiones trabajan'],
  ['Orden de compra', 'Orden de compra del cliente'],
  ['Facturas y cobros', 'Facturas emitidas, anticipos y comprobantes de pago'],
  ['Otro', 'Contrato, pólizas, planos u otros'],
];

// ───────────── utilidades ─────────────
export const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const txt = (v: unknown) => (v == null ? '' : String(v).trim());

export function numAR(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  const pct = s.includes('%');
  s = s.replace(/[$%\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return null;
  return pct ? n / 100 : n;
}
const pctOf = (v: unknown, def: number | null): number | null => { const n = numAR(v); if (n == null) return def; return n > 1 ? n / 100 : n; };

/** "AAAA-MM-DD" (lo que manda Apps Script), "DD/MM/AAAA" o serial de Excel → "AAAA-MM-DD". */
export function isoDe(v: unknown): string | null {
  if (v == null || v === '') return null;
  const p2 = (n: number) => String(n).padStart(2, '0');
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null;
    const u = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * DAY);
    return `${u.getUTCFullYear()}-${p2(u.getUTCMonth() + 1)}-${p2(u.getUTCDate())}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[0].slice(0, 10);
  m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return `${y}-${p2(+m[2])}-${p2(+m[1])}`; }
  return null;
}
export const aFecha = (iso: string | null | undefined): Date | null => {
  if (!iso) return null;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
export const dias = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);

export function rubroKey(r: string): string {
  const n = norm(r);
  for (const [nombre, k] of RUBROS) if (norm(nombre) === n) return k;
  if (n.includes('arido')) return 'aridos';
  if (n.includes('flete')) return 'fletes';
  if (n.includes('vial')) return 'vialidad';
  if (n.includes('suelo')) return 'suelo';
  if (n.includes('ingenio') || n.includes('zafra')) return 'ingenio';
  if (n.includes('obra')) return 'obra';
  return 'otro';
}
export function canonEstado(e: unknown): string {
  const n = norm(e);
  for (const x of ESTADOS) if (norm(x) === n) return x;
  return txt(e) || 'Sin estado';
}
export function estadoCls(e: string): string {
  const n = norm(e);
  return n === 'en ejecucion' ? 'exe' : n === 'por iniciar' ? 'ini' : n === 'aprobado' ? 'apr' : n === 'pausado' ? 'pau' : n === 'cancelado' ? 'can' : '';
}
export const urlSegura = (u: unknown) => { const s = txt(u); return /^https:\/\//i.test(s) ? s : ''; };

// ───────────── datos tal como se guardan (JSON, fechas ISO) ─────────────
export interface FrenteRaw {
  id: string; nombre: string; titulo: string; desc: string; cliente: string; rubro: string; estado: string; prioridad: string; ubic: string;
  resp: string; socio: string; fAdj: string | null; fIni: string | null; fFin: string | null; plazo: number | null;
  montoCI: number | null; tc: number | null; iva: number; imp: number; alqSheet: number | null; prov: number | null; otros: number | null;
  unidad: string; precioU: number | null; cant: number | null; anticipo: number | null; formaPago: string; plazoCobro: number | null;
  freqCert: string; comoCert: string; fondoReparo: number | null; garantias: string; multas: string; redet: string; material: string;
  horario: string; contacto: string; tel: string; pagoChofer: number | null; combViaje: number | null; riesgos: string;
  linkContrato: string; linkCarpeta: string; carpRem: string;
}
export interface AvanceRaw { fecha: string | null; pct: number | null; cant: number | null; por: string; com: string; prob: string; prox: string }
export interface EquipoRaw { equipo: string; tipo: string; patente: string; prov: string; desde: string | null; hasta: string | null; unidad: string; tarifa: number | null; costo: number | null; chofer: string; obs: string; cantidad: number | null; prodDia: number | null; prodU: string; hsCont: number | null }
export interface PendienteRaw { tarea: string; resp: string; limite: string | null; estado: string; com: string }
export interface ViajeRaw { fecha: string | null; remito: string; camion: string; tipo: string; m3: number | null; venta: number | null; alq: number; costo: number | null; res: number | null }
export interface HoraRaw { fecha: string | null; equipo: string; hs: number | null; cert: string }
export interface MovimientoRaw { fecha: string | null; tipo: string; cp: string; medio: string; comp: string; vto: string | null; imp: number | null; estado: string; notas: string }
export interface ParadaRaw { motivo: string; desde: string | null; hasta: string | null; causa: string; notas: string }
export interface DocumentoRaw { tipo: string; nombre: string; link: string; fecha: string | null; por: string; notas: string }

export type Hoja = 'avance' | 'equipos' | 'pendientes' | 'viajes' | 'horas' | 'movimientos' | 'paradas' | 'documentos';
export const HOJAS: Hoja[] = ['avance', 'equipos', 'pendientes', 'viajes', 'horas', 'movimientos', 'paradas', 'documentos'];
export interface FilaFrente { frente_id: string; hoja: Hoja; n: number; datos: unknown }
export interface ParseoFrentes { frentes: FrenteRaw[]; filas: FilaFrente[] }

// ───────────── lectura de la planilla ─────────────
type Obj = Record<string, unknown>;
function filasDe(libro: Libro, nombre: string): Obj[] {
  const key = Object.keys(libro).find((k) => norm(k) === norm(nombre));
  if (!key) return [];
  const raw = libro[key];
  if (!raw?.length) return [];
  const hd = raw[0].map(norm);
  return raw.slice(1).filter((r) => r.some((c) => c !== '' && c != null)).map((r) => {
    const o: Obj = {};
    hd.forEach((h, i) => { if (h) o[h] = r[i]; });
    return o;
  });
}
const g = (o: Obj, ...ks: string[]): unknown => { for (const k of ks) { const v = o[norm(k)]; if (v != null && v !== '') return v; } return null; };

export function parseFrentes(libro: Libro): ParseoFrentes {
  const frentes: FrenteRaw[] = filasDe(libro, 'Proyectos').map((o, i) => ({
    id: txt(g(o, 'ID')) || `fila-${i + 2}`, nombre: txt(g(o, 'Proyecto')), titulo: txt(g(o, 'Título')), desc: txt(g(o, 'Descripción')),
    cliente: txt(g(o, 'Cliente')), rubro: txt(g(o, 'Rubro')), estado: canonEstado(g(o, 'Estado')), prioridad: txt(g(o, 'Prioridad')), ubic: txt(g(o, 'Ubicación')),
    resp: txt(g(o, 'Responsable')), socio: txt(g(o, 'Socio / asociado')),
    fAdj: isoDe(g(o, 'Fecha adjudicación')), fIni: isoDe(g(o, 'Fecha inicio')), fFin: isoDe(g(o, 'Fecha fin prevista')), plazo: numAR(g(o, 'Plazo (días)')),
    montoCI: numAR(g(o, 'Monto contratado c/IVA')), tc: numAR(g(o, 'Tipo de cambio (US$)')), iva: pctOf(g(o, 'Alícuota IVA'), 0.21) ?? 0.21, imp: pctOf(g(o, '% impuestos y retenciones'), 0.12) ?? 0.12,
    alqSheet: numAR(g(o, 'Costo equipos alquilados')), prov: numAR(g(o, 'Costo proveedores / materiales')), otros: numAR(g(o, 'Otros costos')),
    unidad: txt(g(o, 'Unidad de precio')), precioU: numAR(g(o, 'Precio unitario')), cant: numAR(g(o, 'Cantidad contratada')),
    anticipo: pctOf(g(o, 'Anticipo %'), null), formaPago: txt(g(o, 'Forma de pago')), plazoCobro: numAR(g(o, 'Plazo de cobro (días)')),
    freqCert: txt(g(o, 'Frecuencia de certificación')), comoCert: txt(g(o, 'Cómo se certifica')), fondoReparo: pctOf(g(o, 'Fondo de reparo %'), null),
    garantias: txt(g(o, 'Garantías / pólizas')), multas: txt(g(o, 'Multas / penalidades')), redet: txt(g(o, 'Redeterminación de precios')),
    material: txt(g(o, 'Material lo provee')), horario: txt(g(o, 'Horario / condiciones')), contacto: txt(g(o, 'Contacto cliente')), tel: txt(g(o, 'Teléfono contacto')),
    pagoChofer: numAR(g(o, 'Pago chofer por viaje (propios)')), combViaje: numAR(g(o, 'Combustible por viaje (propios)')), riesgos: txt(g(o, 'Riesgos / observaciones')),
    linkContrato: txt(g(o, 'Link contrato')), linkCarpeta: txt(g(o, 'Link carpeta')), carpRem: txt(g(o, 'Carpeta remitos')),
  })).filter((p) => p.nombre && norm(p.nombre).indexOf('ejemplo') !== 0);

  // el mismo ID dos veces rompería la clave: queda la primera
  const vistos = new Set<string>();
  const unicos = frentes.filter((f) => (vistos.has(f.id) ? false : (vistos.add(f.id), true)));
  const ids = new Set(unicos.map((f) => f.id));

  const filas: FilaFrente[] = [];
  const cont = new Map<string, number>();
  const agregar = (id: string, hoja: Hoja, datos: unknown) => {
    if (!ids.has(id)) return;
    const k = `${id}|${hoja}`; const n = cont.get(k) ?? 0; cont.set(k, n + 1);
    filas.push({ frente_id: id, hoja, n, datos });
  };
  const idDe = (o: Obj) => txt(g(o, 'ID proyecto'));

  for (const o of filasDe(libro, 'Avance')) {
    const a: AvanceRaw = { fecha: isoDe(g(o, 'Fecha')), pct: pctOf(g(o, '% avance físico'), null), cant: numAR(g(o, 'Cantidad ejecutada')), por: txt(g(o, 'Cargado por')), com: txt(g(o, 'Comentario')), prob: txt(g(o, 'Problemas / bloqueos')), prox: txt(g(o, 'Próximo paso')) };
    if (idDe(o) && (a.pct != null || a.com)) agregar(idDe(o), 'avance', a);
  }
  for (const o of filasDe(libro, 'Equipos')) {
    const e: EquipoRaw = { equipo: txt(g(o, 'Equipo')), tipo: txt(g(o, 'Propio / Alquilado')), patente: txt(g(o, 'Patente')), prov: txt(g(o, 'Proveedor')), desde: isoDe(g(o, 'Desde')), hasta: isoDe(g(o, 'Hasta')), unidad: txt(g(o, 'Unidad de cobro')), tarifa: numAR(g(o, 'Tarifa')), costo: numAR(g(o, 'Costo estimado total')), chofer: txt(g(o, 'Chofer / operador')), obs: txt(g(o, 'Observaciones')), cantidad: numAR(g(o, 'Cantidad')), prodDia: numAR(g(o, 'Producción diaria prevista')), prodU: txt(g(o, 'Unidad de producción')), hsCont: numAR(g(o, 'Horas contratadas')) };
    if (idDe(o) && e.equipo) agregar(idDe(o), 'equipos', e);
  }
  for (const o of filasDe(libro, 'Pendientes')) {
    const t: PendienteRaw = { tarea: txt(g(o, 'Tarea')), resp: txt(g(o, 'Responsable')), limite: isoDe(g(o, 'Fecha límite')), estado: txt(g(o, 'Estado')) || 'Pendiente', com: txt(g(o, 'Comentario')) };
    if (idDe(o) && t.tarea) agregar(idDe(o), 'pendientes', t);
  }
  for (const o of filasDe(libro, 'Viajes')) {
    const v: ViajeRaw = { fecha: isoDe(g(o, 'Fecha')), remito: txt(g(o, 'Remito')), camion: txt(g(o, 'Camión')), tipo: txt(g(o, 'Propio / Alquilado')).toUpperCase(), m3: numAR(g(o, 'm³')), venta: numAR(g(o, 'Venta neta')), alq: numAR(g(o, 'Alquiler camión')) ?? 0, costo: numAR(g(o, 'Costo camión')), res: numAR(g(o, 'Resultado')) };
    if (idDe(o) && v.fecha && v.remito) agregar(idDe(o), 'viajes', v);
  }
  for (const o of filasDe(libro, 'Horas')) {
    const h: HoraRaw = { fecha: isoDe(g(o, 'Fecha')), equipo: txt(g(o, 'Equipo')), hs: numAR(g(o, 'Horas')), cert: txt(g(o, 'Certificado')) };
    if (idDe(o) && h.fecha && h.equipo && h.hs != null) agregar(idDe(o), 'horas', h);
  }
  for (const o of filasDe(libro, 'Movimientos')) {
    const m: MovimientoRaw = { fecha: isoDe(g(o, 'Fecha')), tipo: txt(g(o, 'Tipo')), cp: txt(g(o, 'Contraparte')), medio: txt(g(o, 'Medio')), comp: txt(g(o, 'Comprobante / N°')), vto: isoDe(g(o, 'Vencimiento')), imp: numAR(g(o, 'Importe (con IVA)')), estado: txt(g(o, 'Estado')), notas: txt(g(o, 'Notas')) };
    if (idDe(o) && m.tipo && m.imp) agregar(idDe(o), 'movimientos', m);
  }
  for (const o of filasDe(libro, 'Paradas')) {
    const p: ParadaRaw = { motivo: txt(g(o, 'Motivo')), desde: isoDe(g(o, 'Desde')), hasta: isoDe(g(o, 'Hasta')), causa: txt(g(o, 'Causa')), notas: txt(g(o, 'Notas')) };
    if (idDe(o) && p.desde) agregar(idDe(o), 'paradas', p);
  }
  for (const o of filasDe(libro, 'Documentos')) {
    const d: DocumentoRaw = { tipo: txt(g(o, 'Tipo')), nombre: txt(g(o, 'Nombre del archivo')), link: txt(g(o, 'Link')), fecha: isoDe(g(o, 'Fecha de carga')), por: txt(g(o, 'Cargado por')), notas: txt(g(o, 'Notas')) };
    if (idDe(o) && (d.link || d.nombre)) agregar(idDe(o), 'documentos', d);
  }
  return { frentes: unicos, filas };
}

// ───────────── cálculo ─────────────
export interface Equipo extends Omit<EquipoRaw, 'desde' | 'hasta'> { desde: Date | null; hasta: Date | null; conf?: boolean }
export interface Avance { fecha: Date | null; pct: number | null; cant: number | null; por: string; com: string; prob: string; prox: string; acum?: number }
export interface Pendiente extends Omit<PendienteRaw, 'limite'> { limite: Date | null }
export interface Viaje extends Omit<ViajeRaw, 'fecha'> { fecha: Date }
export interface Hora extends Omit<HoraRaw, 'fecha'> { fecha: Date }
export interface Movimiento extends Omit<MovimientoRaw, 'fecha' | 'vto'> { fecha: Date | null; vto: Date | null }
export interface Parada extends Omit<ParadaRaw, 'desde' | 'hasta'> { desde: Date; hasta: Date | null }
export type Flag = ['cr' | 'wa' | 'nt', string];

export interface Cobros {
  M: Movimiento[]; antCli: number; cert: number; cobrado: number; ret: number; antPct: number; descontado: number; antPend: number;
  precioCI: number | null; ejec: number | null; sinCert: number | null; facturado: number; aCobrar: number;
  prov: { nombre: string; pagado: number; devengado: number; facturado: number; viajes: number; tarifa: number | null }[];
  cheques: Movimiento[];
}

export interface Frente extends Omit<FrenteRaw, 'fAdj' | 'fIni' | 'fFin'> {
  fAdj: Date | null; fIni: Date | null; fFin: Date | null; fFinOrig: Date | null;
  equipos: Equipo[]; avance: Avance[]; tareas: Pendiente[]; viajes: Viaje[]; horas: Hora[]; movs: Movimiento[]; paradas: Parada[];
  desdeViajes: boolean; desdeHoras: boolean;
  sinIVA: number | null; ivaM: number | null; impM: number | null; neto: number | null; alq: number; vjAlqPlan: number; vjPropPlan: number | null;
  chofEst: number; combEst: number; res: number | null; margen: number | null;
  hecho: number | null; lastQty: Avance | null; lastAv: Avance | null; pct: number | null; pausa: number; paradaAbierta: Parada | null;
  exp: number | null; run: boolean; ideal: number | null; dif: number | null; idealDia: number | null; flags: Flag[]; cobros: Cobros;
}
export interface Choque { equipo: string; a: Frente; b: Frente; desde: Date; hasta: Date }
export interface DatosFrentes { frentes: FrenteRaw[]; filas: FilaFrente[] }

export function parDias(x: Parada, fIni: Date | null, hoy: Date): number {
  const s = fIni && x.desde < fIni ? fIni : x.desde;
  const e = x.hasta && x.hasta < hoy ? x.hasta : hoy;
  return e >= s ? dias(s, e) + 1 : 0;
}

export function calcCobros(p: { cliente: string; iva: number; precioU: number | null; unidad: string; anticipo: number | null; montoCI: number | null; equipos: Equipo[] }, M: Movimiento[], viajes: Viaje[]): Cobros {
  const sum = (t: string) => M.filter((m) => norm(m.tipo) === norm(t)).reduce((a, m) => a + (m.imp ?? 0), 0);
  const iva = 1 + (p.iva || 0);
  const r = {} as Cobros;
  r.M = M;
  r.antCli = sum('Anticipo facturado'); r.cert = sum('Certificado'); r.cobrado = sum('Cobro'); r.ret = sum('Retención');
  r.antPct = p.anticipo != null ? p.anticipo : (p.montoCI && r.antCli ? r.antCli / p.montoCI : 0);
  r.descontado = Math.min(r.antCli, r.cert * r.antPct); r.antPend = r.antCli - r.descontado;
  r.precioCI = p.precioU && norm(p.unidad) === 'viaje' ? p.precioU * iva : null;
  r.ejec = r.precioCI != null ? viajes.length * r.precioCI : null;
  r.sinCert = r.ejec != null ? Math.max(0, r.ejec - r.cert) : null;
  r.facturado = r.antCli + r.cert - r.descontado;
  r.aCobrar = Math.round(r.facturado - r.cobrado - r.ret);
  if (Math.abs(r.aCobrar) < 1) r.aCobrar = 0;
  const prov: Record<string, Cobros['prov'][number]> = {};
  const nuevo = (nombre: string) => (prov[nombre] ??= { nombre, pagado: 0, devengado: 0, facturado: 0, viajes: 0, tarifa: null });
  for (const m of M) {
    const fr = /factura recibida/i.test(m.tipo);
    if (fr || /proveedor/i.test(m.tipo)) {
      const o = nuevo(m.cp || 'Sin nombre');
      if (fr) { o.devengado += m.imp ?? 0; o.facturado += m.imp ?? 0; } else o.pagado += m.imp ?? 0;
    }
  }
  for (const v of viajes) {
    if (v.tipo !== 'ALQUILADO') continue;
    const k = Object.keys(prov).find((n) => norm(n) === norm(v.camion)) ?? v.camion;
    const o = nuevo(k); o.devengado += (v.alq || 0) * iva; o.viajes++;
  }
  for (const k of Object.keys(prov)) {
    const e = p.equipos.find((q) => norm(q.prov) === norm(k) && q.tarifa);
    if (e) prov[k].tarifa = (e.tarifa as number) * iva;
  }
  r.prov = Object.values(prov);
  r.cheques = M.filter((m) => /cheq/i.test(m.medio) && !/debitado|cobrado|acreditado/i.test(m.estado));
  return r;
}

/** Terminada y ya cobrada y pagada: se esconde de la lista salvo que se pidan las cerradas. */
export function cerrada(p: Frente): boolean {
  if (!CLOSED[p.estado]) return false;
  if (norm(p.estado) !== 'terminado') return true;
  if (p.cobros.aCobrar > 0) return false;
  if (p.cobros.prov.some((x) => x.pagado < x.devengado - 1)) return false;
  return true;
}

export function enriquecer(datos: DatosFrentes, hoy: Date): { frentes: Frente[]; choques: Choque[] } {
  const por = <T,>(hoja: Hoja): Map<string, T[]> => {
    const m = new Map<string, T[]>();
    for (const f of datos.filas) if (f.hoja === hoja) { const l = m.get(f.frente_id) ?? []; l.push(f.datos as T); m.set(f.frente_id, l); }
    return m;
  };
  const byEq = por<EquipoRaw>('equipos'), byAv = por<AvanceRaw>('avance'), byT = por<PendienteRaw>('pendientes'), byVj = por<ViajeRaw>('viajes');
  const byHs = por<HoraRaw>('horas'), byMv = por<MovimientoRaw>('movimientos'), byPa = por<ParadaRaw>('paradas');

  const frentes: Frente[] = datos.frentes.map((raw) => {
    const equipos: Equipo[] = (byEq.get(raw.id) ?? []).map((e) => ({ ...e, desde: aFecha(e.desde), hasta: aFecha(e.hasta) }));
    const tareas: Pendiente[] = (byT.get(raw.id) ?? []).map((t) => ({ ...t, limite: aFecha(t.limite) }));
    const viajes: Viaje[] = (byVj.get(raw.id) ?? []).flatMap((v) => { const f = aFecha(v.fecha); return f ? [{ ...v, fecha: f }] : []; });
    const horas: Hora[] = (byHs.get(raw.id) ?? []).flatMap((h) => { const f = aFecha(h.fecha); return f ? [{ ...h, fecha: f }] : []; });
    const movs: Movimiento[] = (byMv.get(raw.id) ?? []).map((m) => ({ ...m, fecha: aFecha(m.fecha), vto: aFecha(m.vto) }))
      .sort((a, b) => (a.fecha?.getTime() ?? 0) - (b.fecha?.getTime() ?? 0));
    const paradas: Parada[] = (byPa.get(raw.id) ?? []).flatMap((x) => { const d = aFecha(x.desde); return d ? [{ ...x, desde: d, hasta: aFecha(x.hasta) }] : []; });
    let avance: Avance[] = (byAv.get(raw.id) ?? []).map((a) => ({ ...a, fecha: aFecha(a.fecha) })).sort((a, b) => (a.fecha?.getTime() ?? 0) - (b.fecha?.getTime() ?? 0));

    const unidad = raw.unidad || (viajes.length ? 'Viaje' : '');
    const desdeViajes = viajes.length > 0;
    if (desdeViajes) {
      const porDia = new Map<number, { fecha: Date; pr: number; al: number }>();
      for (const v of viajes) { const d = porDia.get(v.fecha.getTime()) ?? { fecha: v.fecha, pr: 0, al: 0 }; if (v.tipo === 'ALQUILADO') d.al++; else d.pr++; porDia.set(v.fecha.getTime(), d); }
      const vjAv: Avance[] = [...porDia.values()].map((d) => {
        const n = d.pr + d.al;
        return { fecha: d.fecha, pct: null, cant: n, por: 'Viajes', com: `${n} ${n > 1 ? 'viajes' : 'viaje'} (${[d.pr ? `${d.pr} ${d.pr > 1 ? 'propios' : 'propio'}` : '', d.al ? `${d.al} ${d.al > 1 ? 'alquilados' : 'alquilado'}` : ''].filter(Boolean).join(', ')})`, prob: '', prox: '' };
      });
      avance = avance.filter((a) => a.cant == null).concat(vjAv).sort((a, b) => (a.fecha?.getTime() ?? 0) - (b.fecha?.getTime() ?? 0));
    }
    const desdeHoras = !desdeViajes && horas.length > 0;
    if (desdeHoras) {
      const porDia = new Map<number, { fecha: Date; cant: number; det: string[] }>();
      for (const h of horas) { const d = porDia.get(h.fecha.getTime()) ?? { fecha: h.fecha, cant: 0, det: [] }; d.cant += h.hs ?? 0; d.det.push(`${h.equipo.toLowerCase()} ${h.hs ?? 0}`); porDia.set(h.fecha.getTime(), d); }
      const hAv: Avance[] = [...porDia.values()].map((d) => ({ fecha: d.fecha, pct: null, cant: d.cant, por: 'Horas', com: `${d.cant} hs (${d.det.join(', ')})`, prob: '', prox: '' }));
      avance = avance.filter((a) => a.cant == null).concat(hAv).sort((a, b) => (a.fecha?.getTime() ?? 0) - (b.fecha?.getTime() ?? 0));
    }

    let fIni = aFecha(raw.fIni), fFin = aFecha(raw.fFin);
    if (!fFin && fIni && raw.plazo) fFin = new Date(fIni.getTime() + raw.plazo * DAY);
    const montoCI = raw.montoCI ?? (raw.precioU && raw.cant ? raw.precioU * raw.cant * (1 + raw.iva) : null);
    const sinIVA = montoCI != null ? montoCI / (1 + raw.iva) : null;
    const ivaM = montoCI != null && sinIVA != null ? montoCI - sinIVA : null;
    const impM = sinIVA != null ? sinIVA * raw.imp : null;
    const neto = sinIVA != null && impM != null ? sinIVA - impM : null;
    const alqEq = equipos.filter((e) => norm(e.tipo) === 'alquilado' && e.costo != null);
    const alq = alqEq.length ? alqEq.reduce((a, e) => a + (e.costo as number), 0) : raw.alqSheet ?? 0;
    const vjAlqPlan = equipos.filter((e) => norm(e.tipo) === 'alquilado' && e.costo && e.tarifa).reduce((a, e) => a + (e.costo as number) / (e.tarifa as number), 0);
    const vjPropPlan = raw.cant && norm(unidad) === 'viaje' ? Math.max(0, Math.round(raw.cant - vjAlqPlan)) : null;
    const chofEst = raw.pagoChofer && vjPropPlan != null ? raw.pagoChofer * vjPropPlan : 0;
    const combEst = raw.combViaje && vjPropPlan != null ? raw.combViaje * vjPropPlan : 0;
    const res = neto != null ? neto - alq - (raw.prov ?? 0) - (raw.otros ?? 0) - chofEst - combEst : null;
    const margen = res != null && sinIVA ? res / sinIVA : null;

    const lastAv = [...avance].reverse().find((a) => a.pct != null) ?? null;
    const qs = avance.filter((a) => a.cant != null);
    const hecho = qs.length ? qs.reduce((s, a) => s + (a.cant as number), 0) : null;
    const lastQty = qs.length ? qs[qs.length - 1] : null;
    let run = 0; for (const a of avance) if (a.cant != null) { run += a.cant; a.acum = run; }
    const pct = hecho != null && raw.cant ? hecho / raw.cant : lastAv ? lastAv.pct : raw.estado === 'Terminado' ? 1 : null;

    const fFinOrig = fFin;
    let pausa = 0; let paradaAbierta: Parada | null = null;
    for (const x of paradas) {
      if (!x.hasta && x.desde <= hoy) paradaAbierta = x;
      if (norm(x.causa) !== 'nosotros') pausa += parDias(x, fIni, hoy);
    }
    if (pausa && fFin) fFin = new Date(fFin.getTime() + pausa * DAY);
    let exp: number | null = null;
    if (fIni && fFinOrig && fFinOrig > fIni) exp = Math.max(0, Math.min(1, (dias(fIni, hoy) - pausa) / dias(fIni, fFinOrig)));
    const corre = raw.estado === 'En ejecución' || (!!ACTIVE[raw.estado] && !!fIni && fIni <= hoy && ((hecho ?? 0) > 0 || (pct ?? 0) > 0));
    let ideal: number | null = null, dif: number | null = null, idealDia: number | null = null;
    if (exp != null && raw.cant) {
      ideal = raw.cant * exp;
      idealDia = raw.cant / Math.max(1, dias(fIni as Date, (fFinOrig ?? fFin) as Date));
      if (hecho != null) dif = hecho - ideal;
    }
    const cobros = calcCobros({ cliente: raw.cliente, iva: raw.iva, precioU: raw.precioU, unidad, anticipo: raw.anticipo, montoCI, equipos }, movs, viajes);
    return {
      ...raw, unidad, montoCI, fAdj: aFecha(raw.fAdj), fIni, fFin, fFinOrig, equipos, avance, tareas, viajes, horas, movs, paradas, desdeViajes, desdeHoras,
      sinIVA, ivaM, impM, neto, alq, vjAlqPlan, vjPropPlan, chofEst, combEst, res, margen, hecho, lastQty, lastAv, pct, pausa, paradaAbierta, exp,
      run: corre, ideal, dif, idealDia, flags: [], cobros,
    };
  });
  const choques = detectarChoques(frentes);
  for (const p of frentes) p.flags = avisos(p, hoy, choques);
  return { frentes, choques };
}

function detectarChoques(frentes: Frente[]): Choque[] {
  const out: Choque[] = [];
  const porNombre = new Map<string, { e: Equipo; p: Frente }[]>();
  for (const p of frentes) {
    if (CLOSED[p.estado]) continue;
    for (const e of p.equipos) { const k = norm(e.equipo); const l = porNombre.get(k) ?? []; l.push({ e, p }); porNombre.set(k, l); }
  }
  for (const L of porNombre.values()) {
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j];
      if (a.p.id === b.p.id) continue;
      const a0 = a.e.desde ?? a.p.fIni, a1 = a.e.hasta ?? a.p.fFin, b0 = b.e.desde ?? b.p.fIni, b1 = b.e.hasta ?? b.p.fFin;
      if (!a0 || !a1 || !b0 || !b1) continue;
      if (a0 <= b1 && b0 <= a1) {
        out.push({ equipo: a.e.equipo, a: a.p, b: b.p, desde: a0 > b0 ? a0 : b0, hasta: a1 < b1 ? a1 : b1 });
        a.e.conf = b.e.conf = true;
      }
    }
  }
  return out;
}

export function ritmoDe(p: Frente, hoy: Date): string {
  if (p.hecho == null || !p.cant || !p.fIni || !p.fFin || !p.run) return '';
  const trans = Math.max(1, dias(p.fIni, hoy)), rest = dias(hoy, p.fFin), falta = Math.max(0, p.cant - p.hecho);
  const f = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  let s = `Ritmo ${f(p.hecho / trans)} ${unitName(p.unidad, 2)}/día`;
  if (rest > 0 && falta > 0) s += ` · necesita ${f(falta / rest)}/día`;
  return s;
}

export function avisos(p: Frente, hoy: Date, choques: Choque[]): Flag[] {
  const f: Flag[] = [];
  if (CLOSED[p.estado]) return f;
  if (p.margen != null && p.margen < 0) f.push(['cr', 'Resultado negativo']);
  else if (p.margen != null && p.margen < 0.1) f.push(['wa', `Margen bajo (${pc(p.margen)})`]);
  if ((p.estado === 'Por iniciar' || p.estado === 'Aprobado') && !p.equipos.length) {
    const dd = p.fIni ? dias(hoy, p.fIni) : null;
    f.push([dd != null && dd <= 7 ? 'cr' : 'wa', `Sin equipos asignados${dd != null ? (dd >= 0 ? ` · arranca en ${dd} d` : ` · debía arrancar hace ${-dd} d`) : ''}`]);
  }
  if (p.paradaAbierta) f.push(['wa', `Parada: ${p.paradaAbierta.motivo} (desde ${fd(p.paradaAbierta.desde)})`]);
  if (p.run) {
    if (p.fFin && p.fFin < hoy && (p.pct == null || p.pct < 1)) f.push(['cr', `Plazo vencido hace ${dias(p.fFin, hoy)} d`]);
    if (p.pct != null && p.exp != null && p.exp - p.pct > 0.1) f.push(['wa', `Atrasada ${Math.round((p.exp - p.pct) * 100)} pts vs. plazo`]);
    const last = p.avance.length ? p.avance[p.avance.length - 1].fecha : null;
    if (!last) f.push(['wa', 'Sin avance cargado']);
    else if (dias(last, hoy) > 14) f.push(['wa', `Avance sin actualizar hace ${dias(last, hoy)} d`]);
  }
  const late = p.tareas.filter((t) => norm(t.estado) !== 'hecho' && t.limite && t.limite < hoy).length;
  if (late) f.push(['cr', `${late} ${late > 1 ? 'pendientes vencidos' : 'pendiente vencido'}`]);
  const m = choques.filter((c) => c.a.id === p.id || c.b.id === p.id);
  for (const c of m) f.unshift(['cr', `Choque de equipo: ${c.equipo} también en ${(c.a.id === p.id ? c.b : c.a).nombre}`]);
  return f;
}

export function pace(p: Frente, hoy: Date): [string, string] | null {
  if (!p.run) return null;
  if (p.fFin && p.fFin < hoy && (p.pct == null || p.pct < 1)) return ['cr', 'Vencida'];
  if (p.pct == null || p.exp == null) return null;
  const d = p.pct - p.exp;
  if (d < -0.1) return ['cr', `Atrasada ${Math.round(-d * 100)} pts`];
  if (d < -0.03) return ['wa', 'Algo atrasada'];
  if (d > 0.05) return ['ok', 'Adelantada'];
  return ['ok', 'Al día'];
}

export function idealTxt(p: Frente): [string, [string, string] | null] | null {
  if (p.ideal == null || !p.run) return null;
  const f = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  const t = `Ideal a hoy: ${f(p.ideal)} ${unitName(p.unidad, 2)} (${pc(p.exp)})${p.idealDia ? ` · ${f(p.idealDia)} ${unitName(p.unidad, 2)}/día` : ''}`;
  if (p.dif == null) return [t, null];
  const d = Math.round(p.dif), pts = Math.round(((p.pct ?? 0) - (p.exp ?? 0)) * 100);
  const cls = d >= 0 || pts >= -2 ? 'ok' : pts <= -10 ? 'cr' : 'wa';
  if (Math.abs(p.dif) < 1) return [t, ['ok', `Al día con el ideal${p.paradaAbierta ? ' (obra parada)' : ''}`]];
  return [t, [cls, `${d > 0 ? '+' : d < 0 ? '−' : ''}${nf0.format(Math.abs(d))} ${unitName(p.unidad, Math.abs(d))} vs. ideal (${pts > 0 ? '+' : ''}${pts} pts)${p.pausa ? ` · descontando ${p.pausa} d de parada` : ''}`]];
}

// ───────────── formato ─────────────
export const nf0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
export function money(n: number | null | undefined): string { if (n == null || !Number.isFinite(n)) return '—'; return `${n < 0 ? '−$ ' : '$ '}${nf0.format(Math.abs(Math.round(n)))}`; }
export function moneyC(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n), s = n < 0 ? '−$ ' : '$ ';
  if (a >= 1e9) return `${s}${(a / 1e9).toLocaleString('es-AR', { maximumFractionDigits: 2 })} MM`;
  if (a >= 1e6) return `${s}${(a / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M`;
  if (a >= 1e3) return `${s}${nf0.format(a / 1e3)} mil`;
  return s + nf0.format(a);
}
export const usd = (tc: number | null, n: number | null | undefined) => (!tc || n == null || !Number.isFinite(n) ? '' : `${n < 0 ? '−US$ ' : 'US$ '}${Math.abs(n / tc).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`);
export const pc = (n: number | null | undefined, d = 0) => (n == null || !Number.isFinite(n) ? '—' : `${(n * 100).toLocaleString('es-AR', { maximumFractionDigits: d })}%`);
export const fd = (d: Date | null | undefined) => (d ? d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—');
export const fdm = (d: Date | null | undefined) => (d ? d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }).replace('.', '') : '—');
const UNITS: Record<string, [string, string]> = { viaje: ['viaje', 'viajes'], 'm³': ['m³', 'm³'], m3: ['m³', 'm³'], tonelada: ['tonelada', 'toneladas'], hora: ['hora', 'horas'], dia: ['día', 'días'], km: ['km', 'km'] };
export function unitName(u: string, n: number): string {
  const k = norm(u), w = UNITS[k];
  if (!w) return k === 'global' ? '' : txt(u).toLowerCase();
  return n === 1 ? w[0] : w[1];
}
export const respList = (p: { resp: string }) => (p.resp ? p.resp.split(/\s*(?:,|\/|;|\sy\s)\s*/).map(txt).filter(Boolean) : []);
export const esMaq = (p: { unidad: string }) => norm(p.unidad) === 'hora';
export const slugFrente = (id: string) => id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'frente';

/** Texto corto del contrato para las tarjetas. */
export function contratoTxt(p: Frente): string {
  const iva = p.iva ? ' + IVA' : ' (sin IVA)';
  if (p.cant != null && p.precioU != null) return `${nf0.format(p.cant)} ${unitName(p.unidad, p.cant) || 'unid.'} × ${money(p.precioU)} · Total ${moneyC(p.sinIVA)}${iva}`;
  if (p.sinIVA != null) return `${moneyC(p.sinIVA)}${iva}${p.unidad ? ` · ${norm(p.unidad) === 'global' ? 'Precio global' : `Por ${unitName(p.unidad, 1)}`}` : ''}`;
  return 'Sin cargar';
}
