/* Qué cargas viejas borra el sync de la Planilla Combustible. Correr con:  npm test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filasHuerfanas } from './claves';

const vig = (hashes: string[], ids: string[] = []) => ({ hashes: new Set(hashes), ids: new Set(ids) });

test('borra la versión vieja de un renglón corregido y deja la nueva', () => {
  const ex = [{ id: 'a', source_hash: 'viejo:1' }, { id: 'b', source_hash: 'nuevo:1' }, { id: 'c', source_hash: 'otro:1' }];
  assert.deepEqual(filasHuerfanas(ex, vig(['nuevo:1', 'otro:1'])), { borrar: ['a'], frenado: false });
});

test('no borra filas que la planilla identifica por ID', () => {
  const ex = [{ id: 'x', source_hash: 'cambio:1' }];
  assert.deepEqual(filasHuerfanas(ex, vig([], ['x'])), { borrar: [], frenado: false });
});

test('dos cargas iguales en la planilla: quedan las dos; si sacan una, sobra la segunda', () => {
  const ex = [{ id: 'a', source_hash: 'h:1' }, { id: 'b', source_hash: 'h:2' }];
  assert.deepEqual(filasHuerfanas(ex, vig(['h:1', 'h:2'])).borrar, []);
  assert.deepEqual(filasHuerfanas(ex, vig(['h:1'])).borrar, ['b']);
});

test('si sobra demasiado (planilla incompleta) no borra nada', () => {
  const ex = Array.from({ length: 100 }, (_, i) => ({ id: `r${i}`, source_hash: `h${i}:1` }));
  const r = filasHuerfanas(ex, vig(ex.slice(0, 50).map((e) => e.source_hash)));
  assert.deepEqual(r, { borrar: [], frenado: true });
});
