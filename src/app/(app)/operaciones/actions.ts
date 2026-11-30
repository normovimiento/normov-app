'use server';
/* Editar y borrar viajes desde la lista de Viajes. El cambio se guarda en la base y se deja en la cola hacia la planilla
   (Planilla NORMOV 2026 › PRINCIPAL, la fila se busca por ID VIAJE): si no, el próximo sync lo volvería atrás. */
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { resolverMaestros, idsMaestros } from '@/lib/sheets/importar';
import { encolar } from '@/lib/sheets/cola';
import { up, remitoKey, unitOf } from '@/lib/sheets/parsers';
import { catalogoViaje, type CatalogoViaje } from '../cargar/datos';

export type Valores = Record<string, string>;
/** `aviso`: se guardó en la app, pero no se pudo mandar a la planilla. */
export type Resultado = { error: string | null; mensaje?: string; confirmar?: string; aviso?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const err = (error: string): Resultado => ({ error });
const redondear = (n: number) => Math.round(n * 100) / 100;
const numero = (s: string | undefined) => { const n = Number(String(s ?? '').trim().replace(',', '.')); return s?.trim() && Number.isFinite(n) ? n : NaN; };
const fechaOk = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const avisoCola = (a: string) => /check constraint|sheet_cola_tipo/i.test(a) ? 'Falta correr la migración 0023_editar_viajes.sql en Supabase' : a;

function refrescar() {
  for (const p of ['/operaciones', '/cargar', '/rentabilidad', '/pedidos', '/planeacion', '/certificados']) revalidatePath(p);
}

interface ViajeDb { id: string; id_viaje: string | null; numero: string; fecha: string; foto_path: string | null }

/** Trae el viaje y verifica que se pueda tocar: tiene ID de viaje y no está en un certificado vigente. */
async function cargarViaje(id: string) {
  const a = await getAcceso();
  if (!a?.puedeEscribir('viajes')) return { error: err('No tenés permiso para modificar viajes.') };
  if (!UUID.test(id)) return { error: err('Viaje inválido.') };
  const supabase = await createClient();
  const { data: v, error } = await supabase.from('remitos').select('id,id_viaje,numero,fecha,foto_path').eq('id', id).maybeSingle();
  if (error) return { error: err(error.message) };
  if (!v) return { error: err('No se encontró el viaje (¿ya lo borraron?).') };
  const viaje = v as ViajeDb;
  if (!viaje.id_viaje) return { error: err('Este viaje todavía no tiene ID de viaje, así que no se puede ubicar en la planilla: corregilo directamente en la planilla PRINCIPAL.') };
  const cert = await supabase.from('v_remitos_estado').select('cert_numero').eq('id', id).not('certificado_id', 'is', null).limit(1);
  const certNum = cert.data?.[0]?.cert_numero as number | undefined;
  if (certNum != null) return { error: err(`El viaje está en el certificado N° ${certNum}. Para modificarlo o borrarlo, anulá antes ese certificado.`) };
  return { a, supabase, viaje };
}

/** Opciones de los menús del editor (las mismas que en Cargar). Se piden al abrir el editor, no con la página. */
export async function catalogoEditor(): Promise<CatalogoViaje | null> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('viajes')) return null;
  return catalogoViaje(await createClient());
}

export async function editarViaje(id: string, v: Valores, confirmarRepetido = false): Promise<Resultado> {
  const c = await cargarViaje(id); if ('error' in c) return c.error!;
  const { a, supabase, viaje } = c;
  const idViaje = viaje.id_viaje!;

  const fecha = v.fecha;
  const cliente = up(v.cliente), razon = up(v.razon) || cliente, material = up(v.material);
  const cantera = up(v.cantera), camion = up(v.camion), chofer = up(v.chofer);
  const cantidad = numero(v.cantidad), precio = numero(v.precio);
  const costoUnit = v.costoUnit?.trim() ? numero(v.costoUnit) : 0;
  const faltan = [
    !fechaOk(fecha) && 'la fecha', !cliente && 'el cliente / obra', !material && 'el material', !cantera && 'la cantera',
    !camion && 'el camión', !chofer && 'el chofer', !(cantidad > 0) && 'la cantidad', !(precio >= 0) && 'el precio',
  ].filter(Boolean);
  if (faltan.length) return err(`Falta completar: ${faltan.join(', ')}.`);
  if (Number.isNaN(costoUnit) || costoUnit < 0) return err('El costo del material no es válido.');

  const neto = redondear(cantidad * precio);
  const total = v.iva === '1' ? redondear(neto * 1.21) : neto;
  const costo = costoUnit > 0 ? redondear(costoUnit * cantidad) : 0;
  const remitoIn = remitoKey(v.remito);
  const numeroFinal = remitoIn ?? `SR-${idViaje}`;

  // Mismo aviso que al cargar: otro viaje con ese remito y fecha (no se cuenta el propio).
  if (remitoIn && !confirmarRepetido && (remitoIn !== viaje.numero || fecha !== viaje.fecha)) {
    const { data } = await supabase.from('remitos').select('id_viaje').eq('numero', remitoIn).eq('fecha', fecha).neq('id', id).limit(5);
    if (data?.length) {
      const ids = data.map((r) => r.id_viaje).filter(Boolean).join(', ');
      return { error: null, confirmar: `Ya hay ${data.length === 1 ? 'otro viaje' : `${data.length} viajes`} con el remito ${remitoIn} en esa fecha${ids ? ` (${ids})` : ''}. ¿Guardar igual?` };
    }
  }

  try {
    const maestros = await resolverMaestros(supabase, [{ razon, cliente, material, unidad: unitOf(material) }]);
    const { data, error } = await supabase.from('remitos').update({
      numero: numeroFinal, fecha, ...idsMaestros(maestros, { razon, cliente, material }), camion, chofer, cantera,
      cantidad, precio, total, neto, costo,
    }).eq('id', id).select('id');
    if (error) return err(error.message);
    if (!data?.length) return err('No se pudo guardar (¿no tenés permiso o el viaje ya no existe?).');
  } catch (x) {
    return err(x instanceof Error ? x.message : 'No se pudo guardar.');
  }

  const aviso = await encolar(supabase, 'viajeEditar', {
    idViaje, fecha, cliente, razon, remito: remitoIn ?? '', camion, chofer, cantera, material, cantidad, precio, neto, total,
    costoUnit: costoUnit > 0 ? costoUnit : '', autor: a.nombre,
  });
  refrescar();
  return {
    error: null,
    aviso: aviso ? `El viaje ${idViaje} se guardó en la app, pero no se pudo mandar el cambio a la planilla (${avisoCola(aviso)}). Corregilo también en la planilla o el próximo sync lo va a volver atrás.` : undefined,
    mensaje: `Viaje ${idViaje} actualizado. El cambio se copia a la planilla en unos minutos.`,
  };
}

export async function borrarViaje(id: string): Promise<Resultado> {
  const c = await cargarViaje(id); if ('error' in c) return c.error!;
  const { a, supabase, viaje } = c;
  const idViaje = viaje.id_viaje!;

  const { data, error } = await supabase.from('remitos').delete().eq('id', id).select('id');
  if (error) return err(error.code === '23503' ? 'No se puede borrar: el viaje figura en un certificado. Hay que correr la migración 0023_editar_viajes.sql en Supabase.' : error.message);
  if (!data?.length) return err('No se pudo borrar (¿no tenés permiso o ya estaba borrado?).');
  if (viaje.foto_path) await supabase.storage.from('adjuntos').remove([viaje.foto_path]);

  const aviso = await encolar(supabase, 'viajeBorrar', {
    idViaje, remito: viaje.numero.startsWith('SR-') ? '' : viaje.numero, fecha: viaje.fecha, autor: a.nombre,
  });
  refrescar();
  return {
    error: null,
    aviso: aviso ? `El viaje ${idViaje} se borró de la app, pero no se pudo avisar a la planilla (${avisoCola(aviso)}). Borralo también de la planilla o el próximo sync lo va a volver a traer.` : undefined,
    mensaje: `Viaje ${idViaje} borrado. Se borra de la planilla en unos minutos.`,
  };
}
