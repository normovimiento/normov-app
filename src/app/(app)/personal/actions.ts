'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { hoyAR } from '@/lib/periodo';
import { fetchAll } from '@/lib/fetch-all';
import { SEMANAL, proponer, totalItems, neto, sumarDias, diasDeSemana, portes, lineasDeViajes, choferDeEmpleado, claveChofer, esLineaDeViaje, sePagaPorViaje, esDeOtraEmpresa, type ViajeRemito, type Item, type Empleado, type Liquidacion, type Concepto, type Tarifa } from '@/lib/personal';

export type Res = { error: string | null; mensaje?: string };
const UUID = /^[0-9a-f-]{36}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

async function admin() {
  const a = await getAcceso();
  return a?.esAdmin ? a : null;
}
const NO: Res = { error: 'Solo los administradores pueden cargar en Personal.' };
/** Unidad de pago y recargo de una línea (si los tiene). */
const unidad = (x: { tarifa?: string | null; factor?: number }) => ({
  ...(x.tarifa && UUID.test(x.tarifa) ? { tarifa: x.tarifa } : {}),
  ...([1.5, 2].includes(Number(x.factor)) ? { factor: Number(x.factor) } : {}),
});
const listo = (mensaje?: string): Res => { revalidatePath('/personal'); return { error: null, mensaje }; };
const falla = (m: string): Res => ({ error: /controlado/.test(m) ? 'Falta correr la migración 0039_personal_control.sql en Supabase.' : /schema cache|does not exist/.test(m) ? 'Falta correr la migración 0037_personal.sql en Supabase.' : m });

export interface EmpleadoInput { id: string | null; nombre: string; puesto: string; tipo: 'fijo' | 'variable'; semanal: number; conceptos: Concepto[]; alias: string; cbu: string; titular: string; notas: string; activo: boolean }

export async function guardarEmpleado(e: EmpleadoInput): Promise<Res> {
  if (!(await admin())) return NO;
  if (!e.nombre.trim()) return { error: 'Poné el nombre.' };
  if (!(e.semanal >= 0)) return { error: 'El importe semanal no es válido.' };
  const datos = {
    nombre: e.nombre.trim().toUpperCase(), puesto: e.puesto.trim() || null, tipo: e.tipo === 'variable' ? 'variable' : 'fijo', semanal: e.semanal,
    conceptos: e.conceptos.filter((c) => c.concepto.trim()).map((c) => ({ concepto: c.concepto.trim(), precio: Number(c.precio) || 0, ...unidad(c) })),
    alias: e.alias.trim() || null, cbu: e.cbu.replace(/\s+/g, '') || null, titular: e.titular.trim() || null, notas: e.notas.trim() || null, activo: e.activo,
  };
  const db = await createClient();
  const { error } = e.id ? await db.from('empleados').update(datos).eq('id', e.id) : await db.from('empleados').insert(datos);
  if (error) return error.code === '23505' ? { error: `Ya hay un empleado llamado ${datos.nombre}.` } : falla(error.message);
  return listo();
}

export async function guardarLiquidacion(l: { empleadoId: string; viernes: string; items: Item[]; adelantoDesc: number; nota: string }): Promise<Res> {
  const a = await admin();
  if (!a) return NO;
  if (!UUID.test(l.empleadoId) || !FECHA.test(l.viernes)) return { error: 'Datos inválidos.' };
  const items = l.items.filter((i) => i.concepto.trim()).map((i) => ({ concepto: i.concepto.trim().slice(0, 80), cantidad: Number(i.cantidad) || 0, precio: Number(i.precio) || 0, ...unidad(i), ...(i.fecha && FECHA.test(i.fecha) ? { fecha: i.fecha } : {}) }));
  const total = totalItems(items);
  if (total < 0) return { error: 'El total no puede ser negativo.' };
  if (!(l.adelantoDesc >= 0) || l.adelantoDesc > total) return { error: 'El descuento por adelanto no puede superar el total de la semana.' };
  const db = await createClient();
  const { error } = await db.from('liquidaciones').upsert(
    { empleado_id: l.empleadoId, viernes: l.viernes, items, total, adelanto_desc: l.adelantoDesc, nota: l.nota.trim() || null, autor: a.nombre, controlado: false },
    { onConflict: 'empleado_id,viernes' },
  );
  return error ? falla(error.message) : listo();
}

/** Crea la liquidación de ese viernes para cada empleado activo que no la tenga, copiando su última semana. */
export async function copiarSemana(viernes: string): Promise<Res> {
  const a = await admin();
  if (!a) return NO;
  if (!FECHA.test(viernes)) return { error: 'Fecha inválida.' };
  const db = await createClient();
  const [emp, liq, tar] = await Promise.all([
    db.from('empleados').select('*').eq('activo', true),
    db.from('liquidaciones').select('empleado_id,viernes,items').lte('viernes', viernes).gte('viernes', sumarDias(viernes, -56)).order('viernes', { ascending: false }),
    db.from('tarifas').select('*, precios:tarifa_precios(desde,precio)'),
  ]);
  // Antes de la migración 0038 no hay unidades: se copia con los precios de la semana anterior
  const tarifas = ((tar.data ?? []) as Tarifa[]).map((t) => ({ ...t, precios: t.precios.map((p) => ({ desde: p.desde, precio: Number(p.precio) })) }));
  if (emp.error) return falla(emp.error.message);
  if (liq.error) return falla(liq.error.message);
  const previas = (liq.data ?? []) as Pick<Liquidacion, 'empleado_id' | 'viernes' | 'items'>[];
  const ya = new Set(previas.filter((l) => l.viernes === viernes).map((l) => l.empleado_id));
  const filas = ((emp.data ?? []) as Empleado[]).filter((e) => !ya.has(e.id)).map((e) => {
    const items = proponer({ semanal: Number(e.semanal), conceptos: e.conceptos }, previas.find((l) => l.empleado_id === e.id && l.viernes < viernes), tarifas, viernes);
    return { empleado_id: e.id, viernes, items, total: Math.max(0, totalItems(items)), autor: a.nombre };
  });
  if (!filas.length) return { error: 'Todos los empleados activos ya tienen cargado este viernes.' };
  const { error } = await db.from('liquidaciones').insert(filas);
  return error ? falla(error.message) : listo(`Se cargaron ${filas.length} empleados con lo de su semana anterior. Revisá los que cambiaron.`);
}

/** Registra un pago (total o parcial) de una liquidación; 'deshacer' vuelve a dejarla sin pagar. */
export async function registrarPago(id: string, p: { importe: number; medio: string } | 'deshacer'): Promise<Res> {
  if (!(await admin())) return NO;
  if (!UUID.test(id)) return { error: 'Datos inválidos.' };
  const db = await createClient();
  if (p === 'deshacer') {
    const { error } = await db.from('liquidaciones').update({ pagado: 0, medio: null, pagado_el: null }).eq('id', id);
    return error ? falla(error.message) : listo();
  }
  const { data, error: e1 } = await db.from('liquidaciones').select('total,adelanto_desc,pagado').eq('id', id).maybeSingle();
  if (e1 || !data) return falla(e1?.message ?? 'No se encontró la liquidación.');
  const total = Number(data.pagado) + p.importe;
  if (!(p.importe > 0) || total > neto({ total: Number(data.total), adelanto_desc: Number(data.adelanto_desc) }) + 0.01) return { error: 'El importe tiene que ser mayor a cero y no superar lo que falta pagar.' };
  const { error } = await db.from('liquidaciones').update({ pagado: total, medio: p.medio || null, pagado_el: hoyAR() }).eq('id', id);
  return error ? falla(error.message) : listo();
}

export async function cargarAdelanto(x: { empleadoId: string; fecha: string; importe: number; nota: string }): Promise<Res> {
  const a = await admin();
  if (!a) return NO;
  if (!UUID.test(x.empleadoId) || !FECHA.test(x.fecha) || !(x.importe > 0)) return { error: 'Poné la fecha y el importe del adelanto.' };
  const db = await createClient();
  const { error } = await db.from('adelantos').insert({ empleado_id: x.empleadoId, fecha: x.fecha, importe: x.importe, nota: x.nota.trim() || null, autor: a.nombre });
  return error ? falla(error.message) : listo();
}

export async function quitarAdelanto(id: string): Promise<Res> {
  if (!(await admin())) return NO;
  if (!UUID.test(id)) return { error: 'Datos inválidos.' };
  const db = await createClient();
  const { error } = await db.from('adelantos').delete().eq('id', id);
  return error ? falla(error.message) : listo();
}

/** Crea una unidad de pago o le pone un precio nuevo desde una fecha. Los precios anteriores quedan en el historial. */
export async function guardarTarifa(t: { id: string | null; nombre: string; precio: number; desde: string; activo: boolean }): Promise<Res> {
  if (!(await admin())) return NO;
  if (!t.nombre.trim()) return { error: 'Poné el nombre de la unidad.' };
  if (!FECHA.test(t.desde) || !(t.precio > 0)) return { error: 'Poné el precio y desde cuándo rige.' };
  const db = await createClient();
  const datos = { nombre: t.nombre.trim().slice(0, 60), activo: t.activo };
  const r = t.id ? await db.from('tarifas').update(datos).eq('id', t.id).select('id').single() : await db.from('tarifas').insert(datos).select('id').single();
  if (r.error) return r.error.code === '23505' ? { error: 'Ya hay una unidad con ese nombre.' } : { error: /tarifas|schema cache/.test(r.error.message) ? 'Falta correr la migración 0038_personal_unidades.sql en Supabase.' : r.error.message };
  const { error } = await db.from('tarifa_precios').upsert({ tarifa_id: r.data.id, desde: t.desde, precio: t.precio }, { onConflict: 'tarifa_id,desde' });
  return error ? falla(error.message) : listo();
}

/** Marca (o desmarca) lo de un empleado como revisado: número final para pagar. */
export async function marcarControlado(id: string, controlado: boolean): Promise<Res> {
  if (!(await admin())) return NO;
  if (!UUID.test(id)) return { error: 'Datos inválidos.' };
  const db = await createClient();
  const { error } = await db.from('liquidaciones').update({ controlado }).eq('id', id);
  return error ? falla(error.message) : listo();
}

/** Deja la semana de un empleado en cero, como sin llenar: conserva las líneas (unidad y precio) con cantidad 0. */
export async function dejarEnCero(id: string): Promise<Res> {
  const a = await admin();
  if (!a) return NO;
  if (!UUID.test(id)) return { error: 'Datos inválidos.' };
  const db = await createClient();
  const { data, error: e1 } = await db.from('liquidaciones').select('items,pagado').eq('id', id).maybeSingle();
  if (e1 || !data) return falla(e1?.message ?? 'No se encontró la liquidación.');
  if (Number(data.pagado) > 0) return { error: 'Ya tiene un pago registrado: primero deshacé el pago.' };
  const items = (data.items as Item[]).map((i) => ({ ...i, cantidad: 0 }));
  const { error } = await db.from('liquidaciones').update({ items, total: 0, adelanto_desc: 0, nota: null, controlado: false, autor: a.nombre }).eq('id', id);
  return error ? falla(error.message) : listo();
}

/** Marca como revisado todo lo cargado de ese viernes. */
export async function controlarTodos(viernes: string): Promise<Res> {
  if (!(await admin())) return NO;
  if (!FECHA.test(viernes)) return { error: 'Datos inválidos.' };
  const db = await createClient();
  const { error } = await db.from('liquidaciones').update({ controlado: true }).eq('viernes', viernes);
  return error ? falla(error.message) : listo();
}

/** Llena las líneas de viajes de ese viernes con los remitos de cada chofer. No toca lo controlado ni lo pagado. */
export async function precargarViajes(viernes: string): Promise<Res> {
  const a = await admin();
  if (!a) return NO;
  if (!FECHA.test(viernes)) return { error: 'Fecha inválida.' };
  const db = await createClient();
  const dias = diasDeSemana(viernes);
  type Remito = { fecha: string; chofer: string | null; camion: string | null; cantidad: number; materiales: { nombre: string } | null; clientes: { razon_social: string } | null; obras: { nombre: string } | null };
  const [emp, liq, tar, cam, rem] = await Promise.all([
    db.from('empleados').select('*').eq('activo', true),
    db.from('liquidaciones').select('*').lte('viernes', viernes).gte('viernes', sumarDias(viernes, -56)).order('viernes', { ascending: false }),
    db.from('tarifas').select('*, precios:tarifa_precios(desde,precio)'),
    db.from('camiones').select('patente,capacidad'),
    fetchAll<Remito>((d, h) => db.from('remitos').select('fecha,chofer,camion,cantidad,materiales(nombre),clientes(razon_social),obras(nombre)')
      .gte('fecha', sumarDias(viernes, -35)).lte('fecha', dias[6]).order('fecha').order('id').range(d, h)).catch((e: Error) => e),
  ]);
  if (emp.error) return falla(emp.error.message);
  if (liq.error) return falla(liq.error.message);
  if (tar.error) return { error: 'Falta correr la migración 0038_personal_unidades.sql en Supabase.' };
  if (rem instanceof Error) return { error: rem.message };
  const tarifas = (tar.data as Tarifa[]).map((t) => ({ ...t, precios: t.precios.map((p) => ({ desde: p.desde, precio: Number(p.precio) })) }));
  const viajes: ViajeRemito[] = rem.map((r) => ({ fecha: r.fecha, chofer: r.chofer, camion: r.camion, cantidad: Number(r.cantidad), material: r.materiales?.nombre ?? null, destino: `${r.clientes?.razon_social ?? ''} ${r.obras?.nombre ?? ''}` }));
  if (['TRANCAS', 'TAF'].some((k) => !tarifas.some((t) => t.nombre.toUpperCase().includes(k)))) return { error: 'Falta correr la migración 0041_personal_viajes_especiales.sql en Supabase (unidades de Trancas–Lules y Tafí del Valle).' };
  const porte = portes(viajes, (cam.data ?? []).map((c) => ({ patente: c.patente as string, capacidad: Number(c.capacidad) })));
  const deLaSemana = viajes.filter((v) => dias.includes(v.fecha));
  if (!deLaSemana.length) return { error: 'No hay viajes cargados en la app entre el viernes anterior y el jueves.' };

  const empleados = emp.data as Empleado[];
  const quien = choferDeEmpleado(empleados);
  const suyos = new Map<string, ViajeRemito[]>();
  const sinEmpleado = new Map<string, number>();
  let fuera = 0;
  for (const v of deLaSemana) {
    if (esDeOtraEmpresa(v)) continue;
    const id = v.chofer ? quien.get(claveChofer(v.chofer)) : undefined;
    if (!id) { const k = v.chofer?.trim().toUpperCase() || 'sin chofer'; sinEmpleado.set(k, (sinEmpleado.get(k) ?? 0) + 1); continue; }
    if (!sePagaPorViaje(v)) { fuera++; continue; }
    suyos.set(id, [...(suyos.get(id) ?? []), v]);
  }

  const previas = liq.data as Liquidacion[];
  const filas: object[] = [];
  const hechos: string[] = [], porHoras: string[] = [], cerrados: string[] = [];
  for (const e of empleados) {
    const vs = suyos.get(e.id);
    if (!vs) continue;
    const esta = previas.find((l) => l.empleado_id === e.id && l.viernes === viernes);
    const anterior = previas.find((l) => l.empleado_id === e.id && l.viernes < viernes);
    // solo a quienes cobran por viaje: los que van por horas no suman viajes
    const porViaje = [...e.conceptos, ...(esta?.items ?? []), ...(anterior?.items ?? [])].some((i) => esLineaDeViaje(i, tarifas));
    if (!porViaje) { porHoras.push(e.nombre); continue; }
    if (esta && (esta.controlado || Number(esta.pagado) > 0)) { cerrados.push(e.nombre); continue; }
    const base = esta?.items ?? proponer({ semanal: Number(e.semanal), conceptos: e.conceptos }, undefined, tarifas, viernes);
    const nuevas = lineasDeViajes(vs, porte, tarifas, viernes);
    const items = [...base.filter((i) => !esLineaDeViaje(i, tarifas)), ...nuevas];
    const total = Math.max(0, totalItems(items));
    filas.push({ empleado_id: e.id, viernes, items, total, adelanto_desc: Math.min(Number(esta?.adelanto_desc ?? 0), total), nota: esta?.nota ?? null, autor: a.nombre, controlado: false });
    hechos.push(`${e.nombre} ${nuevas.reduce((s, i) => s + i.cantidad, 0)}`);
  }
  if (filas.length) {
    const { error } = await db.from('liquidaciones').upsert(filas, { onConflict: 'empleado_id,viernes' });
    if (error) return falla(error.message);
  }
  const partes = [
    hechos.length ? `Viajes precargados: ${hechos.join(', ')}.` : 'No se precargó ningún viaje.',
    cerrados.length && `Sin tocar por estar controlados o pagados: ${cerrados.join(', ')}.`,
    porHoras.length && `Tienen viajes pero cobran por horas: ${porHoras.join(', ')}.`,
    sinEmpleado.size && `Choferes que no son un empleado: ${[...sinEmpleado].map(([k, n]) => `${k} (${n})`).join(', ')}.`,
    fuera && `${fuera} viajes de ceniza no se contaron.`,
  ];
  return listo(partes.filter(Boolean).join(' '));
}

/** Pone en 0 los viajes, horas y extras de todos ese viernes. El semanal queda; lo controlado o pagado no se toca. */
export async function ceroVariables(viernes: string): Promise<Res> {
  const a = await admin();
  if (!a) return NO;
  if (!FECHA.test(viernes)) return { error: 'Fecha inválida.' };
  const db = await createClient();
  const { data, error: e1 } = await db.from('liquidaciones').select('*').eq('viernes', viernes);
  if (e1) return falla(e1.message);
  const todas = data as Liquidacion[];
  const filas = todas.filter((l) => !l.controlado && !(Number(l.pagado) > 0)).map((l) => {
    const items = l.items.map((i) => (i.concepto === SEMANAL ? i : { ...i, cantidad: 0 }));
    const total = Math.max(0, totalItems(items));
    return { empleado_id: l.empleado_id, viernes, items, total, adelanto_desc: Math.min(Number(l.adelanto_desc), total), nota: l.nota, autor: a.nombre, controlado: false };
  });
  if (!filas.length) return { error: todas.length ? 'Todo lo de este viernes está controlado o pagado: no se cambió nada.' : 'Todavía no hay nada cargado este viernes.' };
  const { error } = await db.from('liquidaciones').upsert(filas, { onConflict: 'empleado_id,viernes' });
  const saltados = todas.length - filas.length;
  return error ? falla(error.message) : listo(`Variables en 0 para ${filas.length} empleados.${saltados ? ` ${saltados} sin tocar por estar controlados o pagados.` : ''}`);
}
