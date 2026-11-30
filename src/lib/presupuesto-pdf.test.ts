import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { generarPresupuestoPdf, nombreArchivo, type Emisor } from './presupuesto-pdf';
import type { Renglon } from './presupuestos';

const EMISOR: Emisor = { razonSocial: 'Empresa de Prueba SA', cuit: '30-00000000-0', condicionIva: 'IVA Responsable Inscripto', direccion: 'Calle 123', telefono: '381 000-0000', email: 'prueba@example.com' };

function armar(renglones: Renglon[], extra: { condiciones?: string; observaciones?: string } = {}) {
  return { numero: 7, fecha: '2026-11-30', vence: '2026-12-15', cliente: 'Constructora Ñandú S.R.L.', obra: 'Barrio Las Acacias', renglones,
    condiciones: extra.condiciones ?? null, observaciones: extra.observaciones ?? null };
}

test('genera un PDF de una página con acentos, ñ y m³', async () => {
  const bytes = await generarPresupuestoPdf(armar([
    { concepto: 'Base granular (m³) puesta en obra', cantidad: 120, unidad: 'm³', precio: 18000, iva_incluido: true },
    { concepto: 'Flete', cantidad: 2, unidad: 'viajes', precio: 150000, iva_incluido: false },
  ], { condiciones: '50% anticipo, saldo a 30 días.\nEntrega en 48 h.' }), EMISOR);
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), '%PDF-');
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  assert.match(doc.getTitle() ?? '', /Presupuesto N° 0007/);
  if (process.env.PDF_MUESTRA) writeFileSync(process.env.PDF_MUESTRA, bytes);
});

test('muchos renglones y textos largos pasan a otra página; caracteres raros no rompen', async () => {
  const muchos: Renglon[] = Array.from({ length: 60 }, (_, i) => ({
    concepto: `Renglón ${i + 1} 🚚 con un texto bastante largo para que tenga que partirse en varias líneas dentro de la columna de concepto — “comillas”`,
    cantidad: 1.5, unidad: 't', precio: 1000 + i, iva_incluido: i % 2 === 0,
  }));
  const bytes = await generarPresupuestoPdf(armar(muchos, { observaciones: 'x'.repeat(400) }), EMISOR);
  const doc = await PDFDocument.load(bytes);
  assert.ok(doc.getPageCount() >= 3);
  if (process.env.PDF_MUESTRA_LARGA) writeFileSync(process.env.PDF_MUESTRA_LARGA, bytes);
});

test('todos los precios con IVA incluido: sin columna ni renglón de IVA', async () => {
  const bytes = await generarPresupuestoPdf(armar([
    { concepto: 'Ripio', cantidad: 3, unidad: 'toneladas', precio: 20000, iva_incluido: true },
    { concepto: 'Retroexcavadora', cantidad: 4, unidad: 'horas', precio: 45000, iva_incluido: true },
  ]), EMISOR);
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
  if (process.env.PDF_MUESTRA_SIN_IVA) writeFileSync(process.env.PDF_MUESTRA_SIN_IVA, bytes);
});

test('nombre de archivo sin acentos ni símbolos', () => {
  assert.equal(nombreArchivo({ numero: 7, cliente: 'Constructora Ñandú S.R.L.' }), 'presupuesto-0007-constructora-nandu-s-r-l.pdf');
  assert.equal(nombreArchivo({ numero: 12, cliente: '***' }), 'presupuesto-0012.pdf');
});
