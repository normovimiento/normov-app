/* Migración 0031: cortes de deuda (liberar lo anterior a una fecha en Cobros y pagos). */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { baseConStubs, aplicar, crearComo } from './helpers.mjs';

let db, como;
const CERT_W = '00000000-0000-0000-0000-0000000000c1'; // Certificados: cargar
const PROV_W = '00000000-0000-0000-0000-0000000000c2'; // Proveedores: cargar
const PROV_R = '00000000-0000-0000-0000-0000000000c3'; // Proveedores: solo ver
const q = (texto, params) => db.query(texto, params);
const crear = (u, tipo, clave = null) => como(u, async () => (await q(
  "insert into cortes_deuda (tipo, clave, nombre, hasta, autor) values ($1, $2, $2, '2026-11-01', 'Tester') returning id", [tipo, clave])).rows[0].id);

before(async () => {
  db = await baseConStubs();
  como = crearComo(db);
  await aplicar(db);
  for (const [id, mail] of [[CERT_W, 'c'], [PROV_W, 'p'], [PROV_R, 'r']]) await q('insert into auth.users (id, email) values ($1, $2)', [id, `${mail}@test.com`]);
  await q("update profiles set rol = 'operador'");
  await q("insert into permisos (user_id, modulo, nivel) values ($1, 'certificados', 'escritura'), ($2, 'proveedores', 'escritura'), ($3, 'proveedores', 'lectura')", [CERT_W, PROV_W, PROV_R]);
});

test('cada módulo crea solo sus cortes', async () => {
  await crear(CERT_W, 'cobro', 'algun-cliente');
  await crear(PROV_W, 'pago', 'GARAY');
  await assert.rejects(() => crear(CERT_W, 'pago', 'GARAY'));
  await assert.rejects(() => crear(PROV_W, 'cobro'));
  await assert.rejects(() => crear(PROV_R, 'pago'));
});

test('cada uno ve los cortes de su módulo', async () => {
  const tipos = async (u) => (await como(u, () => q('select distinct tipo from cortes_deuda order by tipo'))).rows.map((r) => r.tipo);
  assert.deepEqual(await tipos(PROV_R), ['pago']);
  assert.deepEqual(await tipos(CERT_W), ['cobro']);
});

test('deshacer anula el corte y no se puede rehacer ni modificar', async () => {
  const id = await crear(PROV_W, 'pago');
  await assert.rejects(() => como(PROV_W, () => q("update cortes_deuda set hasta = '2026-12-01' where id = $1", [id])), /no se modifica/);
  await como(PROV_W, () => q('update cortes_deuda set anulado = true where id = $1', [id]));
  const c = (await q('select anulado, anulado_en from cortes_deuda where id = $1', [id])).rows[0];
  assert.equal(c.anulado, true);
  assert.ok(c.anulado_en);
  await assert.rejects(() => como(PROV_W, () => q('update cortes_deuda set anulado = false where id = $1', [id])), /ya estaba deshecho/);
  await assert.rejects(() => como(PROV_W, () => q('delete from cortes_deuda where id = $1 returning id', [id])).then((r) => { if (!r.rows.length) throw new Error('no borra'); }));
});
