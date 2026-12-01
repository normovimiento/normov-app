/* Migración 0029: liquidación semanal de viajes a proveedores (compra + pagos imputados). */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { baseConStubs, aplicar, crearComo } from './helpers.mjs';

let db, como, prov, v1, v2, v3, liq;
const ADMIN = '00000000-0000-0000-0000-0000000000e1';
const PROV_W = '00000000-0000-0000-0000-0000000000e2'; // Proveedores: cargar; Viajes: ver
const PROV_R = '00000000-0000-0000-0000-0000000000e3'; // Proveedores: solo ver
const SIN_VIAJES = '00000000-0000-0000-0000-0000000000e4'; // Proveedores: cargar; sin Viajes
const q = (texto, params) => db.query(texto, params);

before(async () => {
  db = await baseConStubs();
  como = crearComo(db);
  await aplicar(db);
  for (const [id, mail] of [[ADMIN, 'a'], [PROV_W, 'pw'], [PROV_R, 'pr'], [SIN_VIAJES, 'sv']]) await q('insert into auth.users (id, email) values ($1, $2)', [id, `${mail}@test.com`]);
  await q("update profiles set rol = 'admin' where id = $1", [ADMIN]);
  await q("update profiles set rol = 'operador' where id <> $1", [ADMIN]);
  await q(`insert into permisos (user_id, modulo, nivel) values
    ($1, 'proveedores', 'escritura'), ($1, 'viajes', 'lectura'), ($2, 'proveedores', 'lectura'), ($3, 'proveedores', 'escritura')`, [PROV_W, PROV_R, SIN_VIAJES]);
  prov = (await q("insert into proveedores (nombre) values ('Garay') returning id")).rows[0].id;
  const viaje = async (num, fecha, costo) => (await q("insert into remitos (numero, fecha, cantera, cantidad, costo) values ($1, $2, 'GARAY', 10, $3) returning id", [num, fecha, costo])).rows[0].id;
  v1 = await viaje('1', '2026-11-20', 1000);
  v2 = await viaje('2', '2026-11-24', 500.5);
  v3 = await viaje('3', '2026-11-10', 300); // anotado tarde
});

const mov = (hash) => JSON.stringify({ centro: 'Cantera', rubro: 'Compras de Material', subrubro: 'Material', detalle: 'Material', source_hash: hash });
const liquidar = (u, remitos, total, sinMov = false, hash = 'h1') => como(u, async () => (await q(
  "select (crear_liquidacion($1, '2026-11-20', '2026-11-26', '2026-11-27', $2::uuid[], $3, $4, null, $5::jsonb, 'Tester')).id as id",
  [prov, remitos, total, sinMov, sinMov ? null : mov(hash)])).rows[0].id);

test('sin permiso de Viajes o solo con lectura no se liquida', async () => {
  await assert.rejects(() => liquidar(SIN_VIAJES, [v1], 1000), /Viajes/);
  await assert.rejects(() => liquidar(PROV_R, [v1], 1000), /Viajes/);
});

test('si el total no coincide con los costos, no se liquida', async () => {
  await assert.rejects(() => liquidar(PROV_W, [v1, v2], 1400), /cambió/);
});

test('liquidar carga la compra por el costo de los viajes', async () => {
  liq = await liquidar(PROV_W, [v1, v2, v3], 1800.5);
  const l = (await como(PROV_R, () => q('select total, viajes, pagado, pendiente, proveedor from v_liquidaciones where id = $1', [liq]))).rows[0];
  assert.equal(Number(l.total), 1800.5);
  assert.equal(l.viajes, 3);
  assert.equal(Number(l.pendiente), 1800.5);
  const m = (await q('select debe, haber, origen, source_hash from movimientos_proveedor where liquidacion_id = $1', [liq])).rows;
  assert.equal(m.length, 1);
  assert.equal(Number(m[0].debe), 1800.5);
  assert.equal(m[0].source_hash, 'h1');
});

test('un viaje no entra en dos liquidaciones vigentes', async () => {
  await assert.rejects(() => liquidar(PROV_W, [v1], 1000, false, 'h2'), /otra liquidación/);
});

test('pagos parciales bajan el pendiente y no se paga de más', async () => {
  const pagar = (monto, hash) => como(PROV_W, () => q("select pagar_liquidacion($1, '2026-11-28', $2, 'Transferencia', null, '2026-11-28', null, $3, 'Tester') as id", [liq, monto, hash]));
  const p1 = (await pagar(800, 'p1')).rows[0].id;
  await assert.rejects(() => pagar(1500, 'p2'), /faltan pagar/);
  let l = (await q('select pagado, pendiente from v_liquidaciones where id = $1', [liq])).rows[0];
  assert.equal(Number(l.pendiente), 1000.5);
  const m = (await q('select rubro, haber, forma_pago from movimientos_proveedor where id = $1', [p1])).rows[0];
  assert.equal(m.rubro, 'Compras de Material'); // copia la clasificación de la compra
  // con pagos cargados no se anula
  await assert.rejects(() => como(PROV_W, () => q('select anular_liquidacion($1)', [liq])), /pagos cargados/);
  await como(PROV_W, () => q('select anular_pago_liquidacion($1)', [p1]));
  l = (await q('select pendiente from v_liquidaciones where id = $1', [liq])).rows[0];
  assert.equal(Number(l.pendiente), 1800.5);
});

test('anular libera los viajes y borra la compra', async () => {
  await como(PROV_W, () => q('select anular_liquidacion($1)', [liq]));
  assert.equal((await q('select count(*)::int n from movimientos_proveedor where liquidacion_id = $1', [liq])).rows[0].n, 0);
  const otra = await liquidar(PROV_W, [v1], 1000, true); // "ya estaba en la planilla": sin compra
  assert.equal((await q('select count(*)::int n from movimientos_proveedor where liquidacion_id = $1', [otra])).rows[0].n, 0);
  const l = (await q('select pendiente from v_liquidaciones where id = $1', [otra])).rows[0];
  assert.equal(Number(l.pendiente), 0);
});

test('solo lectura ve las liquidaciones pero no las toca', async () => {
  const n = (await como(PROV_R, () => q('select count(*)::int n from liquidaciones_proveedor'))).rows[0].n;
  assert.ok(n >= 2);
  await assert.rejects(() => como(PROV_R, () => q("insert into liquidacion_items (liquidacion_id, remito_id, monto) values ($1, $2, 1)", [liq, v3])));
});
