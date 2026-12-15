/* Sube el contenido de un Libro (ver parsers.ts) a Supabase. Es idempotente: se puede llamar todas las veces que
   haga falta, no duplica. Lo usan tres caminos, con el mismo código:
     - el sync automático desde Google Sheets (src/app/api/sync/route.ts, con la service role key),
     - la importación de Excel desde la app (src/app/api/importar/route.ts, con la sesión del usuario: rige RLS),
     - el importador manual por línea de comandos (scripts/import-sheets.ts).
   Cada hoja se importa por separado (importarRemitos, importarCargas, importarMovProveedores, importarCheques). */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  parsePrincipal, parseCtaClientes, parseClientesDiego, parseProveedores, parseCheques, parseCombustible,
  type Libro, type Unidad,
} from './parsers';
import { parseCertificados } from './certificados';
import { parseFrentes } from '@/lib/frentes';
import { hasher, hasherSinRemito, partesMov, partesCheque, partesCarga, partesSinRemito, filasHuerfanas } from './claves';
import { planificarRemitos, type Existente } from './emparejar';
import { fetchAll } from '@/lib/fetch-all';

export interface ResultadoImport { n: number; mensaje: string }

const chunk = <T,>(a: T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const ok = <T,>(r: { data: T; error: { message: string } | null }, ctx: string): T => {
  if (r.error) throw new Error(`${ctx}: ${r.error.message}`);
  return r.data;
};

/** Columnas que agregó la migración 0006. Si el código nuevo corre antes que la migración, se reintenta sin ellas
 *  en vez de romper el sync (los datos de siempre entran igual; lo nuevo entra cuando se corra la migración). */
const COLUMNAS_NUEVAS = ['fecha_pago', 'precio_litro', 'cuit', 'foto_path', 'origen', 'creado_por', 'autor', 'creado'];
const faltaColumnaNueva = (msg: string) => /schema cache|does not exist|no existe/i.test(msg) && COLUMNAS_NUEVAS.some((c) => msg.includes(c));

type Fila = Record<string, unknown>;

/** Upsert por tandas. Todas las filas de una llamada tienen que traer las mismas columnas. */
async function upsertar(db: SupabaseClient, tabla: string, filas: Fila[], onConflict: string) {
  for (const part of chunk(filas)) {
    let r = await db.from(tabla).upsert(part, { onConflict });
    if (r.error && faltaColumnaNueva(r.error.message)) {
      const limpio = part.map((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !COLUMNAS_NUEVAS.includes(k))));
      r = await db.from(tabla).upsert(limpio, { onConflict });
    }
    if (r.error) throw new Error(`${tabla}: ${r.error.message}`);
  }
}

async function idMap(db: SupabaseClient, table: string, keyCol: string, rows: Fila[], onConflict: string) {
  const map = new Map<string, string>();
  for (const part of chunk(rows)) {
    const data = (ok(await db.from(table).upsert(part, { onConflict }).select(`id,${keyCol}`), table) ?? []) as unknown as Record<string, string>[];
    for (const d of data) map.set(d[keyCol], d.id);
  }
  return map;
}

// ───────────── maestros: clientes, obras, materiales ─────────────
export interface Maestros { clientes: Map<string, string>; obras: Map<string, string>; materiales: Map<string, string> }
interface RefMaestro { razon: string | null; cliente: string | null; material: string | null; unidad: Unidad }

/** Crea los clientes / obras / materiales que falten y devuelve sus ids. */
export async function resolverMaestros(db: SupabaseClient, filas: RefMaestro[]): Promise<Maestros> {
  const razones = [...new Set(filas.map((r) => r.razon).filter((x): x is string => !!x))];
  const clientes = await idMap(db, 'clientes', 'razon_social', razones.map((razon_social) => ({ razon_social })), 'razon_social');

  const obraKeys = new Map<string, { cliente_id: string | null; nombre: string }>();
  for (const r of filas) {
    if (!r.cliente) continue;
    const cid = r.razon ? clientes.get(r.razon) ?? null : null;
    obraKeys.set(`${cid}|${r.cliente}`, { cliente_id: cid, nombre: r.cliente });
  }
  const obras = new Map<string, string>();
  for (const part of chunk([...obraKeys.values()])) {
    const data = (ok(await db.from('obras').upsert(part, { onConflict: 'cliente_id,nombre' }).select('id,cliente_id,nombre'), 'obras') ?? []) as { id: string; cliente_id: string | null; nombre: string }[];
    for (const o of data) obras.set(`${o.cliente_id}|${o.nombre}`, o.id);
  }

  const mats = new Map<string, string>();
  for (const r of filas) if (r.material) mats.set(r.material, r.unidad);
  const materiales = await idMap(db, 'materiales', 'nombre', [...mats].map(([nombre, unidad]) => ({ nombre, unidad })), 'nombre');
  return { clientes, obras, materiales };
}

export function idsMaestros(m: Maestros, r: Pick<RefMaestro, 'razon' | 'cliente' | 'material'>) {
  const cid = r.razon ? m.clientes.get(r.razon) ?? null : null;
  return {
    cliente_id: cid,
    obra_id: r.cliente ? m.obras.get(`${cid}|${r.cliente}`) ?? null : null,
    material_id: r.material ? m.materiales.get(r.material) ?? null : null,
  };
}

// ───────────── viajes (hoja PRINCIPAL) ─────────────
type FilaViaje = ReturnType<typeof parsePrincipal>[number] & { claveNatural: string; numeroFinal: string };

/** ¿La base ya tiene la columna id_viaje (migración 0007)? Si no, se sigue importando como antes. */
async function hayIdViaje(db: SupabaseClient): Promise<boolean> {
  const r = await db.from('remitos').select('id_viaje').limit(1);
  return !r.error || !/id_viaje|schema cache|does not exist/i.test(r.error.message);
}

/** IDs de viaje editados o borrados desde la app que la planilla todavía no aplicó (o aplicó hace muy poco: un sync que leyó
 *  la planilla antes del cambio puede llegar después). Esas filas no se importan, así no se pisa ni se revive lo cambiado. */
async function viajesCambiadosEnLaApp(db: SupabaseClient): Promise<Set<string>> {
  const hace = new Date(Date.now() - 5 * 60_000).toISOString();
  const r = await db.from('sheet_cola').select('datos').in('tipo', ['viajeEditar', 'viajeBorrar'])
    .or(`enviado.is.null,enviado.gt.${hace}`).lt('intentos', 5).limit(5000);
  if (r.error) return new Set(); // sin la tabla (o sin permiso, en la importación de Excel): se importa todo, como antes
  return new Set((r.data ?? []).map((q) => String((q.datos as { idViaje?: unknown })?.idViaje ?? '').toUpperCase()).filter(Boolean));
}

export async function importarRemitos(libro: Libro, db: SupabaseClient): Promise<ResultadoImport> {
  let rows = parsePrincipal(libro);
  if (!(await hayIdViaje(db))) return importarRemitosSinId(rows, db);
  const cambiados = await viajesCambiadosEnLaApp(db);
  if (cambiados.size) rows = rows.filter((r) => !r.idViaje || !cambiados.has(r.idViaje));

  // Cada viaje se identifica por su ID (columna ID VIAJE): el número de remito y la fecha pueden repetirse.
  // Los viajes sin número de remito se guardan igual y se muestran como "(sin número)": su número interno es SR-<ID>.
  const generarSR = hasherSinRemito();
  const filas: FilaViaje[] = rows.map((r) => {
    const claveNatural = r.numero ?? generarSR(partesSinRemito(r)); // para reconocer las filas viejas, que no tenían ID
    return { ...r, claveNatural, numeroFinal: r.numero ?? (r.idViaje ? `SR-${r.idViaje}` : claveNatural) };
  });
  // Un ID repetido dentro del archivo sería la misma fila dos veces: gana la última.
  const porIdViaje = new Map<string, FilaViaje>();
  const sinId: FilaViaje[] = [];
  for (const f of filas) { if (f.idViaje) porIdViaje.set(f.idViaje, f); else sinId.push(f); }
  const unicas = [...porIdViaje.values(), ...sinId];

  const existentes = await fetchAll<Existente>((from, to) =>
    db.from('remitos').select('id,id_viaje,numero,fecha,origen').order('fecha').order('numero').order('id').range(from, to),
  );
  const plan = planificarRemitos(unicas, existentes);

  const maestros = await resolverMaestros(db, unicas);
  const base = (r: FilaViaje) => ({
    numero: r.numeroFinal, fecha: r.fecha, ...idsMaestros(maestros, r),
    camion: r.camion, chofer: r.chofer, cantera: r.cantera,
    cantidad: r.cantidad, precio: r.precio, total: r.total, neto: r.neto, costo: r.costo,
  });
  const act = plan.actualizar;
  await upsertar(db, 'remitos', act.filter((a) => a.fila.idViaje).map((a) => ({ id: a.dbId, id_viaje: a.fila.idViaje, ...base(a.fila) })), 'id');
  await upsertar(db, 'remitos', act.filter((a) => !a.fila.idViaje).map((a) => ({ id: a.dbId, ...base(a.fila) })), 'id');
  await upsertar(db, 'remitos', plan.insertar.filter((f) => f.idViaje).map((f) => ({ id_viaje: f.idViaje, ...base(f) })), 'id_viaje');
  // id_viaje: null explícito: si no, la base le pone uno de la app (A…) por defecto, y cuando la planilla le asigna
  // su ID (V…) el próximo sync no la reconoce y la duplica. Sin ID queda "libre" y se adopta por número y fecha.
  await upsertar(db, 'remitos', plan.insertar.filter((f) => !f.idViaje).map((f) => ({ id_viaje: null, ...base(f) })), 'id');

  const sinNumero = unicas.filter((f) => !f.numero).length;
  const claves = new Map<string, number>();
  for (const f of unicas) if (f.numero) claves.set(`${f.numero}|${f.fecha}`, (claves.get(`${f.numero}|${f.fecha}`) ?? 0) + 1);
  const compartidos = [...claves.values()].filter((n) => n > 1).length;
  const adoptados = act.filter((a) => a.adopta).length;
  const mensaje = `Remitos: ${unicas.length} viajes (${plan.insertar.length} nuevos, ${act.length} ya estaban${adoptados ? `, ${adoptados} reconocidos por primera vez` : ''}) · ${sinNumero} sin número de remito · ${compartidos} números de remito compartidos entre viajes del mismo día.`;
  return { n: unicas.length, mensaje };
}

/** Importación de antes de la migración 0007: el viaje se identifica por (número, fecha). Se usa solo mientras la
 *  columna id_viaje no exista, para que el sync no se corte entre el despliegue y la migración. */
async function importarRemitosSinId(rows: ReturnType<typeof parsePrincipal>, db: SupabaseClient): Promise<ResultadoImport> {
  const generarSR = hasherSinRemito();
  type Conv = (typeof rows)[number] & { numero: string };
  const porClave = new Map<string, Conv>();
  const porId = new Map<string, Conv>();
  let repetidos = 0;
  for (const r of rows) {
    const numero = r.numero ?? generarSR(partesSinRemito(r));
    const fila: Conv = { ...r, numero };
    if (r.idDb) { porId.set(r.idDb, fila); continue; }
    const k = `${numero}|${r.fecha}`;
    if (porClave.has(k)) repetidos++;
    porClave.set(k, fila); // gana la última fila
  }
  const todas = [...porClave.values(), ...porId.values()];
  const maestros = await resolverMaestros(db, todas);
  const payload = (r: Conv) => ({
    numero: r.numero, fecha: r.fecha, ...idsMaestros(maestros, r),
    camion: r.camion, chofer: r.chofer, cantera: r.cantera,
    cantidad: r.cantidad, precio: r.precio, total: r.total, neto: r.neto, costo: r.costo,
  });
  await upsertar(db, 'remitos', [...porClave.values()].map(payload), 'numero,fecha');
  await upsertar(db, 'remitos', [...porId.entries()].map(([id, r]) => ({ id, ...payload(r) })), 'id');
  return { n: todas.length, mensaje: `Remitos: ${todas.length} importados · ${repetidos} repetidos (mismo número y fecha; falta correr la migración 0007 para guardarlos todos).` };
}

async function reemplazarSaldos(db: SupabaseClient, fuente: string, saldos: { nombre: string; ventas: number; cobranzas: number; saldo: number }[]) {
  ok(await db.from('saldos_clientes_planilla').delete().eq('fuente', fuente), 'saldos (borrar)');
  const porNombre = new Map(saldos.map((s) => [s.nombre, s])); // clave (fuente, nombre) única
  for (const part of chunk([...porNombre.values()].map((s) => ({ fuente, ...s, capturado: new Date().toISOString() }))))
    ok(await db.from('saldos_clientes_planilla').insert(part), 'saldos');
}

/** Sync de la Planilla NORMOV 2026: viajes + saldos de clientes (hoja Cta Clientes). */
export async function importarPlanilla(libro: Libro, db: SupabaseClient): Promise<string> {
  const r = await importarRemitos(libro, db);
  const saldos = parseCtaClientes(libro);
  await reemplazarSaldos(db, 'cta_clientes', saldos);
  // Después de los viajes, así cada ítem de certificado encuentra el suyo.
  const certs = await importarRegistroCertificados(libro, db);
  return `${r.mensaje} Saldos clientes (cta_clientes): ${saldos.length}.${certs}`;
}

/** El registro de certificados no frena el resto de la planilla: si falla, se avisa en el resumen. */
async function importarRegistroCertificados(libro: Libro, db: SupabaseClient): Promise<string> {
  try {
    const certs = parseCertificados(libro);
    if (!certs) return '';
    const { data, error } = await db.rpc('importar_certificados', { p: certs });
    if (error) {
      if (/permission denied/i.test(error.message)) return ' Certificados: solo entran con el sync automático.';
      if (/importar_certificados|schema cache/i.test(error.message)) return ' Certificados: falta correr la migración 0020_registro_certificados.sql.';
      throw new Error(error.message);
    }
    const r = data as { nuevos: number; actualizados: number; conflictos: number[] };
    const choques = r.conflictos.length ? ` No se copiaron los N° ${r.conflictos.join(', ')}: en la app hay otro certificado con ese número.` : '';
    return ` Certificados: ${r.nuevos} nuevos, ${r.actualizados} actualizados.${choques}`;
  } catch (e) {
    return ` Certificados: no se pudieron copiar (${e instanceof Error ? e.message : String(e)}).`;
  }
}

// ───────────── proveedores (hoja Cta Cte Proveedores) ─────────────
export async function importarMovProveedores(libro: Libro, db: SupabaseClient): Promise<ResultadoImport> {
  const movs = parseProveedores(libro);
  const provs = await idMap(db, 'proveedores', 'nombre', [...new Set(movs.map((m) => m.proveedor))].map((nombre) => ({ nombre })), 'nombre');
  const hash = hasher();
  const filas = movs.map((m) => ({
    id: m.id,
    datos: {
      proveedor_id: provs.get(m.proveedor)!, fecha: m.fecha, centro_costo: m.centro || null, unidad_negocio: m.unidad || null,
      rubro: m.rubro || null, subrubro: m.subrubro || null, detalle: m.detalle || null, nro_factura: m.factura || null,
      debe: m.debe, haber: m.haber, forma_pago: m.forma || null, nro_cheque: m.cheque || null, observaciones: m.obs || null,
      fecha_pago: m.fechaPago, source_hash: hash(partesMov(m)),
    },
  }));
  await upsertar(db, 'movimientos_proveedor', filas.filter((f) => !f.id).map((f) => f.datos), 'source_hash');
  await upsertar(db, 'movimientos_proveedor', filas.filter((f) => f.id).map((f) => ({ id: f.id, ...f.datos })), 'id');
  return { n: filas.length, mensaje: `Movimientos de proveedores: ${filas.length}.` };
}

// ───────────── cheques (hoja Cheques) ─────────────
export async function importarCheques(libro: Libro, db: SupabaseClient): Promise<ResultadoImport> {
  const chq = parseCheques(libro);
  const hash = hasher();
  const filas = chq.map((c) => ({
    id: c.id,
    datos: {
      tipo: c.tipo, contraparte: c.contraparte || null, numero: c.numero || null, banco: c.banco || null, librador: c.librador || null,
      monto: c.monto, emision: c.emision, vencimiento: c.vto, estado: c.estado, endosado_a: c.endosado || null, observaciones: c.obs || null,
      cuit: c.cuit || null, source_hash: hash(partesCheque(c)), // el estado cambia: no entra en el hash
    },
  }));
  await upsertar(db, 'cheques', filas.filter((f) => !f.id).map((f) => f.datos), 'source_hash');
  await upsertar(db, 'cheques', filas.filter((f) => f.id).map((f) => ({ id: f.id, ...f.datos })), 'id');
  return { n: filas.length, mensaje: `Cheques: ${filas.length}.` };
}

/** Sync de NORMOV Diego 2026. Cada hoja se importa por separado: si una falla, las otras igual se actualizan.
 *  Si algo falló, al final se avisa con un error que dice qué hoja (así queda registrado en Sistema). */
export async function importarDiego(libro: Libro, db: SupabaseClient): Promise<string> {
  const partes: string[] = [];
  const fallas: string[] = [];
  const correr = async (nombre: string, fn: () => Promise<string>) => {
    try { partes.push(await fn()); }
    catch (e) { fallas.push(`${nombre}: ${e instanceof Error ? e.message : String(e)}`); }
  };

  await correr('Saldos de clientes', async () => {
    const saldos = parseClientesDiego(libro);
    await reemplazarSaldos(db, 'clientes_diego', saldos);
    return `Saldos clientes (clientes_diego): ${saldos.length}.`;
  });
  await correr('Proveedores', async () => (await importarMovProveedores(libro, db)).mensaje);
  await correr('Cheques', async () => (await importarCheques(libro, db)).mensaje);

  if (fallas.length) throw new Error(`${fallas.join(' | ')}${partes.length ? ` (lo demás se importó: ${partes.join(' ')})` : ''}`);
  return partes.join(' ');
}

// ───────────── combustible (hoja Cargas) ─────────────
export async function importarCargas(libro: Libro, db: SupabaseClient): Promise<ResultadoImport> {
  const rows = parseCombustible(libro);
  const hash = hasher();
  const filas = rows.map((r) => ({
    id: r.id,
    datos: {
      fecha: r.fecha, remito: r.remito || null, patente: r.patente, es_camion: r.camion, litros: r.litros,
      tipo: r.tipo, estacion: r.estacion, chofer: r.chofer, precio_litro: r.precioLitro, source_hash: hash(partesCarga(r)),
    },
  }));
  await upsertar(db, 'cargas_combustible', filas.filter((f) => !f.id).map((f) => f.datos), 'source_hash');
  await upsertar(db, 'cargas_combustible', filas.filter((f) => f.id).map((f) => ({ id: f.id, ...f.datos })), 'id');
  return { n: filas.length, mensaje: `Cargas de combustible: ${filas.length}.` };
}

/** Sync de la Planilla Combustible. Como trae la hoja Cargas completa, además de subir lo nuevo borra las cargas
 *  que vinieron de la planilla y ya no están en ella (renglones corregidos o borrados). Lo cargado desde la app
 *  (origen 'app') nunca se toca. El import de Excel no borra: el archivo puede ser parcial. */
export async function importarCombustible(libro: Libro, db: SupabaseClient): Promise<string> {
  const rows = parseCombustible(libro);
  const res = await importarCargas(libro, db);
  if (!rows.length) return res.mensaje;
  const hash = hasher();
  const vigentes = {
    hashes: new Set(rows.map((r) => hash(partesCarga(r)))),
    ids: new Set(rows.map((r) => r.id).filter((x): x is string => !!x)),
  };
  const existentes = await fetchAll<{ id: string; source_hash: string | null }>((a, b) =>
    db.from('cargas_combustible').select('id,source_hash').eq('origen', 'planilla').order('id').range(a, b));
  const { borrar, frenado } = filasHuerfanas(existentes, vigentes);
  if (frenado) return `${res.mensaje} No se borraron cargas viejas: sobraban demasiadas, revisar que la hoja Cargas esté completa.`;
  for (const part of chunk(borrar, 200)) ok(await db.from('cargas_combustible').delete().in('id', part), 'cargas_combustible (borrar)');
  return borrar.length ? `${res.mensaje} Borradas ${borrar.length} que ya no están en la planilla.` : res.mensaje;
}

// ───────────── frentes de obra (planilla "Proyectos NORMOV") ─────────────
/** La planilla manda: cada sync deja las tablas iguales a ella. Se actualiza en el lugar (sin vaciar antes) para que
 *  quien esté mirando la pantalla no vea la lista vacía, y después se borra lo que ya no está. Los archivos subidos
 *  desde la app (frente_archivos) no se tocan, salvo los de un frente que desapareció de la planilla (se borran con él). */
export async function importarFrentes(libro: Libro, db: SupabaseClient): Promise<string> {
  const { frentes, filas } = parseFrentes(libro);
  if (!frentes.length) return 'La hoja Proyectos no trae obras: no se tocó nada.';
  await upsertar(db, 'frentes', frentes.map((f) => ({
    id: f.id, nombre: f.nombre, estado: f.estado, rubro: f.rubro, cliente: f.cliente, datos: f, actualizado: new Date().toISOString(),
  })), 'id');
  await upsertar(db, 'frente_filas', filas as unknown as Fila[], 'frente_id,hoja,n');

  // Lo que sobra: filas más allá de la última de cada (frente, hoja) y frentes que ya no están
  const ultimo = new Map<string, number>();
  for (const f of filas) ultimo.set(`${f.frente_id}|${f.hoja}`, Math.max(ultimo.get(`${f.frente_id}|${f.hoja}`) ?? -1, f.n));
  const existentes = await fetchAll<{ frente_id: string; hoja: string; n: number }>((a, b) =>
    db.from('frente_filas').select('frente_id,hoja,n').order('frente_id').order('hoja').order('n').range(a, b));
  let borradas = 0;
  const sobran = new Map<string, number[]>();
  for (const e of existentes) {
    if (e.n > (ultimo.get(`${e.frente_id}|${e.hoja}`) ?? -1)) {
      const k = `${e.frente_id}|${e.hoja}`;
      sobran.set(k, [...(sobran.get(k) ?? []), e.n]);
    }
  }
  for (const [k, ns] of sobran) {
    const [frente_id, hoja] = k.split('|');
    for (const part of chunk(ns, 200)) ok(await db.from('frente_filas').delete().eq('frente_id', frente_id).eq('hoja', hoja).in('n', part), 'frente_filas (borrar)');
    borradas += ns.length;
  }
  const vigentes = new Set(frentes.map((f) => f.id));
  const actuales = await fetchAll<{ id: string }>((a, b) => db.from('frentes').select('id').order('id').range(a, b));
  const quitar = actuales.map((x) => x.id).filter((id) => !vigentes.has(id));
  for (const part of chunk(quitar, 100)) ok(await db.from('frentes').delete().in('id', part), 'frentes (borrar)');
  return `Frentes: ${frentes.length}, filas de detalle: ${filas.length}${borradas ? `, ${borradas} filas viejas borradas` : ''}${quitar.length ? `, ${quitar.length} frentes que ya no están` : ''}.`;
}
