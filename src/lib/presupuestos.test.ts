import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularRenglon, calcularTotales, diasHasta, errorRenglon, estadoPresupuesto, importeRenglon, leerMonto, resumenVisible, sumarDias, textoDias, vigencia } from './presupuestos';

test('días hasta el vencimiento, cruzando meses y años', () => {
  assert.equal(diasHasta('2026-11-26', '2026-11-26'), 0);
  assert.equal(diasHasta('2026-12-01', '2026-11-26'), 5);
  assert.equal(diasHasta('2026-11-20', '2026-11-26'), -6);
  assert.equal(diasHasta('2027-01-02', '2026-12-30'), 3);
  assert.equal(diasHasta('2028-03-01', '2028-02-28'), 2); // año bisiesto
});

test('vigente, por vencer (últimos 7 días, incluido el día que vence) y vencido', () => {
  const hoy = '2026-11-26';
  assert.equal(vigencia('2026-12-31', hoy), 'vigente');
  assert.equal(vigencia('2026-12-04', hoy), 'vigente');      // faltan 8
  assert.equal(vigencia('2026-12-03', hoy), 'por_vencer');   // faltan 7
  assert.equal(vigencia('2026-11-26', hoy), 'por_vencer');   // vence hoy: todavía vale
  assert.equal(vigencia('2026-11-25', hoy), 'vencido');
  assert.equal(vigencia('2026-12-10', hoy, 15), 'por_vencer'); // aviso configurable
});

test('aceptado o rechazado pisa la vigencia', () => {
  const hoy = '2026-11-26';
  assert.equal(estadoPresupuesto({ vence: '2026-10-01', resultado: 'aceptado' }, hoy), 'aceptado');
  assert.equal(estadoPresupuesto({ vence: '2026-12-31', resultado: 'rechazado' }, hoy), 'rechazado');
  assert.equal(estadoPresupuesto({ vence: '2026-10-01', resultado: 'pendiente' }, hoy), 'vencido');
});

test('validez en días a fecha de vencimiento', () => {
  assert.equal(sumarDias('2026-11-26', 15), '2026-12-11');
  assert.equal(sumarDias('2026-12-20', 30), '2027-01-19');
  assert.equal(sumarDias('2026-11-26', 0), '2026-11-26');
});

test('texto de días', () => {
  assert.equal(textoDias(0), 'vence hoy');
  assert.equal(textoDias(1), 'vence mañana');
  assert.equal(textoDias(5), 'faltan 5 días');
  assert.equal(textoDias(-1), 'venció ayer');
  assert.equal(textoDias(-4), 'venció hace 4 días');
});

test('monto escrito a mano, con o sin puntos de miles', () => {
  assert.equal(leerMonto('1250000'), 1250000);
  assert.equal(leerMonto('1.250.000'), 1250000);
  assert.equal(leerMonto('1.250.000,50'), 1250000.5);
  assert.equal(leerMonto('1250000,5'), 1250000.5);
  assert.equal(leerMonto('1250000.5'), 1250000.5);
  assert.equal(leerMonto('$ 18.000'), 18000);
  assert.ok(Number.isNaN(leerMonto('')));
  assert.ok(Number.isNaN(leerMonto('abc')));
  assert.ok(Number.isNaN(leerMonto('1,2,3')));
});

test('fecha mal escrita: error, no un estado inventado', () => {
  assert.throws(() => vigencia('26/11/2026', '2026-11-26'));
});

test('renglón con IVA incluido: el precio es final, se le saca el 21%', () => {
  const r = calcularRenglon({ concepto: 'Base', cantidad: 10, unidad: 'm³', precio: 12100, iva_incluido: true });
  assert.deepEqual([r.neto, r.iva, r.total], [100000, 21000, 121000]);
});

test('renglón sin IVA: se le suma el 21%', () => {
  const r = calcularRenglon({ concepto: 'Flete', cantidad: 2, unidad: 'viaje', precio: 150000, iva_incluido: false });
  assert.deepEqual([r.neto, r.iva, r.total], [300000, 63000, 363000]);
});

test('cantidades con decimales y redondeo a centavos', () => {
  const r = calcularRenglon({ concepto: 'Arena', cantidad: 6.5, unidad: 'm³', precio: 18333.33, iva_incluido: true });
  assert.equal(r.total, 119166.65);
  assert.equal(Math.round((r.neto + r.iva) * 100) / 100, r.total); // neto + IVA cierra con el total
});

test('totales mezclando renglones con y sin IVA', () => {
  const { totales, renglones } = calcularTotales([
    { concepto: 'Base', cantidad: 10, unidad: 'm³', precio: 12100, iva_incluido: true },
    { concepto: 'Flete', cantidad: 2, unidad: 'viaje', precio: 150000, iva_incluido: false },
  ]);
  assert.equal(renglones.length, 2);
  assert.deepEqual(totales, { neto: 400000, iva: 84000, total: 484000 });
});

test('validación de renglones', () => {
  const ok = { concepto: 'Base', cantidad: 1, unidad: null, precio: 0, iva_incluido: true };
  assert.equal(errorRenglon(ok, 1), null);
  assert.match(errorRenglon({ ...ok, concepto: ' ' }, 2) ?? '', /Renglón 2: falta el concepto/);
  assert.match(errorRenglon({ ...ok, cantidad: 0 }, 1) ?? '', /cantidad/);
  assert.match(errorRenglon({ ...ok, precio: NaN }, 1) ?? '', /precio/);
});

test('lo que ve el cliente: importe = cantidad × precio, IVA aparte solo de los renglones "+ IVA"', () => {
  const renglones = [
    { concepto: 'Base', cantidad: 10, unidad: 'm³', precio: 12100, iva_incluido: true },
    { concepto: 'Flete', cantidad: 2, unidad: 'viajes', precio: 150000, iva_incluido: false },
  ];
  assert.deepEqual(renglones.map(importeRenglon), [121000, 300000]);
  const v = resumenVisible(renglones);
  assert.deepEqual(v, { subtotal: 421000, ivaAparte: 63000, total: 484000, hayIva: true });
  assert.equal(v.total, calcularTotales(renglones).totales.total); // cierra con lo que se guarda
});

test('si todos los precios incluyen IVA no se detalla IVA', () => {
  const v = resumenVisible([{ concepto: 'Base', cantidad: 3, unidad: 'm³', precio: 20000, iva_incluido: true }]);
  assert.deepEqual(v, { subtotal: 60000, ivaAparte: 0, total: 60000, hayIva: false });
});
