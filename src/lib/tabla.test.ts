import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtrarFilas, opcionesDe, ordenarFilas, mostrar, VACIO, type Columna } from './tabla';

const cols: Columna[] = [{ key: 'cliente', titulo: 'Cliente' }, { key: 'material', titulo: 'Material' }, { key: 'fecha', titulo: 'Fecha', tipo: 'fecha' }, { key: 'total', titulo: 'Total', tipo: 'plata' }];
const filas = [
  { v: { cliente: 'SCHUJMAN SA', material: 'ARENA', fecha: '2026-10-02', total: 150000 } },
  { v: { cliente: 'ALTIVO', material: 'BASE', fecha: '2026-09-30', total: 9000 } },
  { v: { cliente: 'ALTIVO', material: 'ARENA', fecha: '2026-10-15', total: null } },
];

test('combina filtros de varias columnas y la búsqueda sin tildes ni mayúsculas', () => {
  assert.equal(filtrarFilas(filas, cols, { cliente: ['ALTIVO'] }).length, 2);
  assert.equal(filtrarFilas(filas, cols, { cliente: ['ALTIVO'], material: ['ARENA'] }).length, 1);
  assert.equal(filtrarFilas(filas, cols, {}, 'schújman').length, 1);
  assert.equal(filtrarFilas(filas, cols, { cliente: [] }).length, 0, 'nada tildado no muestra nada');
});

test('las opciones de una columna salen de las filas que dejan los OTROS filtros', () => {
  const base = filtrarFilas(filas, cols, { cliente: ['ALTIVO'], material: ['BASE'] }, '', 'material');
  assert.deepEqual(opcionesDe(base, cols[1]), ['ARENA', 'BASE']);
});

test('ordena fechas y números de verdad, con los vacíos al final', () => {
  assert.deepEqual(ordenarFilas(filas, cols[2], true).map((f) => f.v.fecha), ['2026-09-30', '2026-10-02', '2026-10-15']);
  assert.deepEqual(ordenarFilas(filas, cols[3], true).map((f) => f.v.total), [9000, 150000, null]);
  assert.deepEqual(ordenarFilas(filas, cols[3], false).map((f) => f.v.total), [150000, 9000, null]);
  assert.equal(mostrar(null, 'plata'), VACIO);
  assert.equal(mostrar('2026-10-02', 'fecha'), '02/10/2026');
});
