import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deudaCanteras, balance, sinPagoACantera } from './viernes';

test('deuda por cantera: separa la semana trabajada de lo anterior', () => {
  const c = deudaCanteras(
    [{ cantera: 'HARO', costo: 100, fecha: '2026-12-11' }, { cantera: 'haro ', costo: 50, fecha: '2026-12-10' }, { cantera: 'JACOUB', costo: 0, fecha: '2026-12-14' }],
    [{ proveedor: 'Haro', pendiente: 500, hasta: '2026-12-03' }, { proveedor: 'GARAY', pendiente: 70, hasta: '2026-12-17' }],
    '2026-12-11',
  );
  assert.deepEqual(c, [
    { nombre: 'HARO', semana: 100, viajesSemana: 1, anterior: 550, viajesAnterior: 1 },
    { nombre: 'GARAY', semana: 70, viajesSemana: 0, anterior: 0, viajesAnterior: 0 },
  ].sort((a, b) => b.semana - a.semana));
});

test('balance del viernes: cobros marcados menos lo que falta pagar', () => {
  const b = balance(
    [{ id: '1', tipo: 'cobro', clave: 'a', importe: 1000, hecho: false }, { id: '2', tipo: 'cantera', clave: 'HARO', importe: 300, hecho: false }, { id: '3', tipo: 'otro', clave: 'TAPA', importe: 200, hecho: true }],
    [{ nombre: 'X', tipo: 'fijo', alias: null, semana: 400, atrasado: 100, controlado: true }],
  );
  assert.deepEqual([b.cobros, b.pagos, b.neto], [1000, 800, 200]);
});

test('la ceniza del Ingenio no se paga a la cantera', () => {
  assert.ok(sinPagoACantera('Ingenio', 'CENIZA'));
  assert.ok(!sinPagoACantera('INGENIO', 'BASE') && !sinPagoACantera('HARO', 'CENIZA') && !sinPagoACantera(null, null));
});
