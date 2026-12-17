/* Hojas REGISTRO CERTIFICADOS y CERT_ITEMS de la Planilla NORMOV 2026 → lo que recibe importar_certificados() (migración 0020). */
import { clean, label, num, toISO, up, type Libro, type Row, type Unidad } from './parsers';

export interface CertItemHoja { id_viaje: string; fecha: string; remito: string; cantidad: number; precio: number; total: number }
export interface CertHoja {
  numero: number; emision: string; cliente: string; cliente_planilla: string; obra: string | null; desde: string; hasta: string; unidad: Unidad;
  con_iva: boolean; neto: number; iva: number; adicionales: number; total: number; viajes: number; cantidad: number;
  estado: 'pendiente' | 'aprobado' | 'anulado'; fecha_aprobacion: string | null; fecha_pago: string | null; forma_pago: string | null;
  unidad_negocio: string | null; observaciones: string | null; cargado_por: string | null;
  /** Columna Ref: en los publicados desde la app, el id del certificado en la app. */
  ref: string | null;
  items: CertItemHoja[];
}

const plano = (v: unknown) => up(v).normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Encabezado en las primeras filas; devuelve una función que lee una columna por su nombre exacto. */
function tabla(rows: Row[], clave: string[]) {
  const i = rows.slice(0, 10).findIndex((r) => { const h = (r ?? []).map(plano); return clave.every((c) => h.includes(c)); });
  if (i < 0) return null;
  const h = rows[i].map(plano);
  return { filas: rows.slice(i + 1), de: (r: Row, nombre: string) => (h.indexOf(nombre) >= 0 ? r[h.indexOf(nombre)] : undefined) };
}

const unidadDe = (v: unknown): Unidad => { const u = plano(v); return u.startsWith('T') ? 't' : u.startsWith('H') ? 'h' : 'm3'; };
const redondo = (v: unknown) => Math.round(num(v) * 100) / 100;

/** null si el envío no trae la hoja (un script de sync anterior, o un Excel sin ella). */
export function parseCertificados(libro: Libro): CertHoja[] | null {
  const hoja = libro['REGISTRO CERTIFICADOS'];
  if (!hoja) return null;
  const R = tabla(hoja, ['N°', 'ESTADO', 'TOTAL', 'CLIENTE']);
  if (!R) throw new Error('La hoja REGISTRO CERTIFICADOS no tiene las columnas esperadas (N°, Cliente, Total, Estado).');

  const items = new Map<number, (CertItemHoja & { razon: string | null; obra: string | null })[]>();
  const I = libro['CERT_ITEMS'] ? tabla(libro['CERT_ITEMS'], ['N°', 'FECHA', 'CANTIDAD', 'IMPORTE']) : null;
  for (const r of I?.filas ?? []) {
    const numero = num(I!.de(r, 'N°')), fecha = toISO(I!.de(r, 'FECHA'));
    if (!numero || !fecha) continue;
    const remito = clean(I!.de(r, 'REMITO'));
    const lista = items.get(numero) ?? [];
    lista.push({
      id_viaje: up(I!.de(r, 'ID VIAJE')), fecha, remito: remito === '0' ? '' : remito.toUpperCase(),
      cantidad: redondo(I!.de(r, 'CANTIDAD')), precio: redondo(I!.de(r, 'PRECIO')), total: redondo(I!.de(r, 'IMPORTE')),
      razon: label(I!.de(r, 'RAZON SOCIAL')), obra: label(I!.de(r, 'OBRA')),
    });
    items.set(numero, lista);
  }

  const out = new Map<number, CertHoja>();
  for (const r of R.filas) {
    const v = (n: string) => R.de(r, n);
    const numero = Math.trunc(num(v('N°')));
    const emision = toISO(v('FECHA EMISION'));
    const nombre = label(v('CLIENTE'));
    if (!numero || !emision || !nombre) continue;
    const its = items.get(numero) ?? [];
    // Si se buscó por cliente / obra, la columna Cliente trae la obra: la razón social sale de los viajes.
    const porObra = plano(v('BUSCADO POR')).includes('OBRA');
    const cliente = (porObra && its.find((i) => i.razon)?.razon) || nombre;
    const obra = label(v('OBRA')) ?? (porObra ? nombre : null);
    const desde = toISO(v('DESDE')) ?? emision;
    const hasta = toISO(v('HASTA')) ?? desde;
    const est = plano(v('ESTADO'));
    const estado = est.startsWith('ANUL') ? 'anulado' : est.startsWith('APROB') || est.startsWith('PAGAD') ? 'aprobado' : 'pendiente';
    const pagado = est.startsWith('PAGAD');
    const texto = (n: string) => clean(v(n)) || null;
    out.set(numero, {
      numero, emision, cliente, cliente_planilla: clean(v('CLIENTE')), obra, desde, hasta: hasta < desde ? desde : hasta, unidad: unidadDe(v('UNIDAD')),
      con_iva: plano(v('CON IVA')) === 'SI', neto: redondo(v('NETO VIAJES')), iva: redondo(v('IVA')), adicionales: redondo(v('ADICIONALES')),
      total: redondo(v('TOTAL')), viajes: Math.trunc(num(v('VIAJES'))), cantidad: redondo(v('CANTIDAD')),
      estado, fecha_aprobacion: toISO(v('FECHA APROBACION')),
      // un pagado sin fecha cargada toma la de aprobación o emisión: lo que define "pagado" es que haya fecha
      fecha_pago: pagado ? toISO(v('FECHA PAGO')) ?? toISO(v('FECHA APROBACION')) ?? emision : null,
      forma_pago: texto('FORMA DE PAGO'), unidad_negocio: texto('UNIDAD DE NEGOCIO'), observaciones: texto('OBSERVACIONES'), cargado_por: texto('CARGO'), ref: texto('REF'),
      items: its.map(({ id_viaje, fecha, remito, cantidad, precio, total }) => ({ id_viaje, fecha, remito, cantidad, precio, total })),
    });
  }
  return [...out.values()].sort((a, b) => a.numero - b.numero);
}
