/* Migración 0037: Personal es solo para administradores. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { baseConStubs, aplicar, crearComo } from './helpers.mjs';

let db, como;
const ADM = '00000000-0000-0000-0000-0000000000a1';
const OPE = '00000000-0000-0000-0000-0000000000a2';
const q = (t, p) => db.query(t, p);

before(async () => {
  db = await baseConStubs();
  como = crearComo(db);
  await aplicar(db);
  for (const [id, m] of [[ADM, 'adm'], [OPE, 'ope']]) await q('insert into auth.users (id, email) values ($1, $2)', [id, `${m}@test.com`]);
  await q("update profiles set rol = 'operador'");
  await q("update profiles set rol = 'admin' where id = $1", [ADM]);
});

test('solo el administrador ve y carga empleados, liquidaciones y adelantos', async () => {
  const emp = (await como(ADM, () => q("insert into empleados (nombre, semanal) values ('PRUEBA', 100) returning id"))).rows[0].id;
  await como(ADM, () => q("insert into liquidaciones (empleado_id, viernes, total) values ($1, '2026-12-18', 100)", [emp]));
  await como(ADM, () => q("insert into adelantos (empleado_id, fecha, importe) values ($1, '2026-12-16', 50)", [emp]));
  for (const t of ['empleados', 'liquidaciones', 'adelantos']) assert.equal((await como(OPE, () => q(`select count(*)::int n from ${t}`))).rows[0].n, 0, t);
  await assert.rejects(() => como(OPE, () => q("insert into empleados (nombre) values ('OTRO')")), /row-level security|policy/i);
});

test('el día de pago es viernes y no se descuenta más que el total', async () => {
  const emp = (await q('select id from empleados limit 1')).rows[0].id;
  await assert.rejects(() => q("insert into liquidaciones (empleado_id, viernes, total) values ($1, '2026-12-17', 10)", [emp]), /check/i);
  await assert.rejects(() => q("insert into liquidaciones (empleado_id, viernes, total, adelanto_desc) values ($1, '2026-12-25', 10, 20)", [emp]), /check/i);
});

test('las unidades de pago vienen cargadas y son solo para administradores', async () => {
  assert.equal((await como(ADM, () => q('select count(*)::int n from tarifas'))).rows[0].n, 7);
  assert.equal((await como(OPE, () => q('select count(*)::int n from tarifa_precios'))).rows[0].n, 0);
});

test('lo cargado empieza sin controlar y el administrador lo puede marcar', async () => {
  const l = (await como(ADM, () => q('update liquidaciones set controlado = true returning controlado'))).rows;
  assert.ok(l.length && l.every((x) => x.controlado));
});
