/* PDF de un presupuesto para mandarle al cliente. Se arma en el navegador (para poder compartirlo desde el celular)
   y también corre en Node (tests). Solo usa las fuentes estándar del PDF: no hace falta descargar nada. */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { ALICUOTA_IVA, importeRenglon, resumenVisible, type Renglon } from './presupuestos';

export interface Emisor { razonSocial: string; cuit: string; condicionIva: string; direccion: string; telefono: string; email: string }
export interface PresupuestoPdf {
  numero: number; fecha: string; vence: string; cliente: string; obra: string | null;
  renglones: Renglon[]; condiciones: string | null; observaciones: string | null;
}

const A4: [number, number] = [595.28, 841.89];
const M = 40;
const ANCHO = A4[0] - 2 * M;
const TINTA = rgb(0.11, 0.11, 0.11);
const GRIS = rgb(0.42, 0.42, 0.42);
const LINEA = rgb(0.85, 0.83, 0.8);
const BRONCE = rgb(0.62, 0.45, 0.24);
const FONDO = rgb(0.96, 0.95, 0.93);

const plata = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cant = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
export const nroPresupuesto = (n: number) => String(n).padStart(4, '0');
const fecha = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const pesos = (n: number) => `$ ${plata.format(n)}`;

/** Nombre de archivo: presupuesto-0007-cliente.pdf */
export function nombreArchivo(p: { numero: number; cliente: string }): string {
  const c = p.cliente.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 40);
  return `presupuesto-${nroPresupuesto(p.numero)}${c ? '-' + c : ''}.pdf`;
}

type Col = { k: 'cant' | 'unidad' | 'concepto' | 'precio' | 'iva' | 'importe'; t: string; w: number; der: boolean };
/** Columnas de la tabla. La de IVA solo aparece si algún renglón lleva "+ IVA": si no, ese lugar es para el concepto. */
function columnas(conIva: boolean): Col[] {
  const iva = conIva ? 58 : 0;
  const cols: Col[] = [
    { k: 'cant', t: 'Cant.', w: 44, der: true },
    { k: 'unidad', t: 'Unidad', w: 58, der: false },
    { k: 'concepto', t: 'Concepto', w: ANCHO - 44 - 58 - 82 - iva - 88, der: false },
    { k: 'precio', t: 'P. unitario', w: 82, der: true },
    { k: 'iva', t: 'IVA', w: iva, der: false },
    { k: 'importe', t: 'Importe', w: 88, der: true },
  ];
  return cols.filter((c) => c.w > 0);
}

export async function generarPresupuestoPdf(p: PresupuestoPdf, emisor: Emisor): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Presupuesto N° ${nroPresupuesto(p.numero)} - ${p.cliente}`);
  doc.setAuthor(emisor.razonSocial);
  doc.setCreator('NOR MOV');
  const fN = await doc.embedFont(StandardFonts.Helvetica);
  const fB = await doc.embedFont(StandardFonts.HelveticaBold);

  // Las fuentes estándar solo tienen el alfabeto latino (WinAnsi): lo que no se pueda escribir se reemplaza.
  const cache = new Map<string, boolean>();
  const limpiar = (s: string) => [...s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\t/g, ' ')]
    .map((ch) => {
      if (!cache.has(ch)) { try { fN.encodeText(ch); cache.set(ch, true); } catch { cache.set(ch, false); } }
      return cache.get(ch) ? ch : ''; // emojis y símbolos raros se omiten
    }).join('');
  const ancho = (s: string, f: PDFFont, t: number) => f.widthOfTextAtSize(s, t);
  /** Parte un texto en líneas que entran en `w` puntos (respeta los saltos de línea). */
  function partir(texto: string, f: PDFFont, t: number, w: number): string[] {
    const out: string[] = [];
    for (const parrafo of texto.split(/\r?\n/).map(limpiar)) {
      let linea = '';
      for (const palabra of parrafo.split(/ +/)) {
        const prueba = linea ? `${linea} ${palabra}` : palabra;
        if (ancho(prueba, f, t) <= w) { linea = prueba; continue; }
        if (linea) out.push(linea);
        // una palabra más larga que el renglón se corta a la fuerza
        let resto = palabra;
        while (ancho(resto, f, t) > w) {
          let k = resto.length;
          while (k > 1 && ancho(resto.slice(0, k), f, t) > w) k--;
          out.push(resto.slice(0, k)); resto = resto.slice(k);
        }
        linea = resto;
      }
      out.push(linea);
    }
    return out;
  }

  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - M;
  const txt = (s: string, x: number, yy: number, o: { f?: PDFFont; t?: number; c?: ReturnType<typeof rgb>; der?: number } = {}) => {
    const f = o.f ?? fN, t = o.t ?? 9.5, s2 = limpiar(s);
    page.drawText(s2, { x: o.der !== undefined ? o.der - ancho(s2, f, t) : x, y: yy, size: t, font: f, color: o.c ?? TINTA });
  };
  const raya = (yy: number, c = LINEA, grosor = 0.6) => page.drawLine({ start: { x: M, y: yy }, end: { x: M + ANCHO, y: yy }, thickness: grosor, color: c });

  // ───── encabezado ─────
  txt('NOR MOV', M, y - 20, { f: fB, t: 22 });
  page.drawRectangle({ x: M, y: y - 27, width: 34, height: 2.2, color: BRONCE });
  let ye = y - 42;
  for (const l of [emisor.razonSocial, `CUIT ${emisor.cuit} · ${emisor.condicionIva}`, emisor.direccion, [emisor.telefono, emisor.email].filter(Boolean).join(' · ')].filter(Boolean)) {
    txt(l, M, ye, { t: 8.5, c: GRIS }); ye -= 11.5;
  }
  const xd = M + ANCHO;
  txt('PRESUPUESTO', 0, y - 16, { f: fB, t: 15, der: xd, c: BRONCE });
  txt(`N° ${nroPresupuesto(p.numero)}`, 0, y - 33, { f: fB, t: 12, der: xd });
  txt(`Fecha: ${fecha(p.fecha)}`, 0, y - 49, { t: 9.5, der: xd });
  txt(`Válido hasta: ${fecha(p.vence)}`, 0, y - 62, { t: 9.5, der: xd });
  y = Math.min(ye, y - 70) - 10;
  raya(y, LINEA, 0.8);

  // ───── cliente ─────
  y -= 18;
  txt('CLIENTE', M, y, { f: fB, t: 7.5, c: GRIS });
  y -= 13;
  for (const l of partir(p.cliente, fB, 11, ANCHO)) { txt(l, M, y, { f: fB, t: 11 }); y -= 14; }
  if (p.obra) { for (const l of partir(`Obra: ${p.obra}`, fN, 9.5, ANCHO)) { txt(l, M, y, { c: GRIS }); y -= 12.5; } }
  y -= 10;

  // ───── tabla ─────
  const v = resumenVisible(p.renglones);
  const COLS = columnas(v.hayIva);
  const anchoConcepto = COLS.find((c) => c.k === 'concepto')!.w;
  const PIE = M + 30;
  // En la tabla, `y` es el borde de arriba de cada fila. Medidas para que el texto quede centrado entre las rayas:
  // la letra de 9,5 pt sube ~7 pt sobre la línea base y baja ~2 pt; se deja el mismo aire (PAD) arriba y abajo.
  const PAD = 6, SUBE = 7, BAJA = 2, INTERLINEA = 12;
  const cabecera = () => {
    const alto = 20;
    page.drawRectangle({ x: M, y: y - alto, width: ANCHO, height: alto, color: FONDO });
    const base = y - alto / 2 - 3; // texto de 8,5 pt centrado en la franja
    let x = M;
    for (const c of COLS) { txt(c.t, x + 4, base, { f: fB, t: 8.5, der: c.der ? x + c.w - 4 : undefined }); x += c.w; }
    y -= alto;
  };
  const nuevaPagina = () => { page = doc.addPage(A4); y = A4[1] - M; };
  cabecera();
  for (const r of p.renglones) {
    const lineas = partir(r.concepto, fN, 9.5, anchoConcepto - 8);
    const alto = PAD + SUBE + (lineas.length - 1) * INTERLINEA + BAJA + PAD;
    if (y - alto < PIE) { nuevaPagina(); cabecera(); }
    const base = y - PAD - SUBE;
    const celdas: Record<Col['k'], string> = {
      cant: cant.format(r.cantidad), unidad: r.unidad ?? '', concepto: '', precio: pesos(r.precio),
      iva: r.iva_incluido ? '' : `+ ${Math.round(ALICUOTA_IVA * 100)}%`, importe: pesos(importeRenglon(r)),
    };
    let x = M;
    COLS.forEach((c) => {
      if (c.k === 'concepto') lineas.forEach((l, k) => txt(l, x + 4, base - k * INTERLINEA));
      else txt(celdas[c.k], x + 4, base, { der: c.der ? x + c.w - 4 : undefined, c: c.k === 'iva' ? GRIS : TINTA });
      x += c.w;
    });
    y -= alto;
    raya(y);
  }

  // ───── totales ─────
  if (y - 80 < PIE) nuevaPagina();
  y -= 18;
  const xEt = M + ANCHO - 230;
  const fila = (et: string, v: string, fuerte = false) => {
    txt(et, xEt, y, { f: fuerte ? fB : fN, t: fuerte ? 11 : 9.5 });
    txt(v, 0, y, { f: fuerte ? fB : fN, t: fuerte ? 11 : 9.5, der: M + ANCHO - 4 });
    y -= fuerte ? 18 : 14;
  };
  // el IVA se detalla solo si hay renglones "+ IVA"; si todos los precios lo incluyen, va directo el total
  if (v.hayIva) {
    fila('Subtotal', pesos(v.subtotal));
    fila(`IVA ${Math.round(ALICUOTA_IVA * 100)}%`, pesos(v.ivaAparte));
    y -= 6;
  }
  page.drawRectangle({ x: xEt - 8, y: y - 6, width: M + ANCHO - xEt + 8, height: 21, color: FONDO });
  page.drawRectangle({ x: xEt - 8, y: y - 6, width: 2.2, height: 21, color: BRONCE });
  fila('TOTAL', pesos(v.total), true);
  y -= 8;

  // ───── condiciones y observaciones ─────
  for (const [titulo, cuerpo] of [['CONDICIONES', p.condiciones], ['OBSERVACIONES', p.observaciones]] as const) {
    if (!cuerpo?.trim()) continue;
    const lineas = partir(cuerpo, fN, 9.5, ANCHO);
    if (y - 30 < PIE) nuevaPagina();
    y -= 6;
    txt(titulo, M, y, { f: fB, t: 7.5, c: GRIS });
    y -= 13;
    for (const l of lineas) {
      if (y < PIE) nuevaPagina();
      txt(l, M, y); y -= 12.5;
    }
    y -= 6;
  }

  // ───── pie en cada página ─────
  const paginas = doc.getPages();
  paginas.forEach((pg, i) => {
    page = pg;
    raya(M + 14);
    txt(`Presupuesto válido hasta el ${fecha(p.vence)}. Precios en pesos argentinos.`, M, M, { t: 7.5, c: GRIS });
    txt(`${emisor.razonSocial} · Página ${i + 1} de ${paginas.length}`, 0, M, { t: 7.5, c: GRIS, der: M + ANCHO });
  });

  return doc.save();
}
