import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viernesDe, semanaPorDefecto, semanaDe, inicioAtrasados, etiquetaSemana } from './semana';

test('el viernes de la semana', () => {
  assert.equal(viernesDe('2026-11-27'), '2026-11-27'); // viernes
  assert.equal(viernesDe('2026-11-26'), '2026-11-20'); // jueves: cierra la semana anterior
  assert.equal(viernesDe('2026-11-30'), '2026-11-27'); // lunes
  assert.equal(viernesDe('2026-11-29'), '2026-11-27'); // domingo
});

test('por defecto, la última semana cerrada', () => {
  assert.equal(semanaPorDefecto('2026-11-30'), '2026-11-20'); // lunes → 20 al 26
  assert.equal(semanaPorDefecto('2026-11-27'), '2026-11-20'); // viernes → la que terminó ayer
  assert.equal(semanaPorDefecto('2026-11-26'), '2026-11-13'); // jueves: la del 20 todavía no cerró
});

test('semana desde el parámetro, con anterior y siguiente', () => {
  const s = semanaDe('2026-11-24', '2026-11-30');
  assert.deepEqual([s.desde, s.hasta, s.anterior, s.siguiente], ['2026-11-20', '2026-11-26', '2026-11-13', '2026-11-27']);
  assert.equal(semanaDe('cualquier cosa', '2026-11-30').desde, '2026-11-20');
  assert.equal(semanaDe('2027-01-03', '2026-11-30').anterior, '2026-12-25'); // cruza el año
});

test('atrasados y etiqueta', () => {
  const s = semanaDe(undefined, '2026-11-30');
  assert.equal(inicioAtrasados(s, 4), '2026-10-23');
  assert.equal(etiquetaSemana('2026-11-10'), '06/11 al 12/11');
});
