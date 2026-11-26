/* Migración 0020: registro de certificados de la planilla, estados y cobros. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { baseConStubs, aplicar, crearComo } from './helpers.mjs';

let db, como;
const ADMIN = '00000000-0000-0000-0000-0000000000a1';
const LECTOR = '00000000-0000-0000-0000-0000000000a2'; // solo ve certificados
const q = (t, p) => db.query(t, p);
const uno = async (t, p) => (await q(t, p)).rows[0];

const cert = (numero, extra = {}) => ({
  numero, emision: '2026-10-01', cliente: 'ACME SRL', obra: null, desde: '2026-09-24', hasta: '2026-10-01', unidad: 'm3',
  con_iva: false, neto: 1000, iva: 0, adicionales: 0, total: 1000, viajes: 1, cantidad: 10, estado: 'aprobado',
  fecha_aprobacion: '2026-10-01', fecha_pago: null, forma_pago: null, unidad_negocio: 'Áridos', observaciones: null, cargado_por: 'x',
  items: [{ id_viaje: 'V000001', fecha: '2026-09-25', remito: '100', cantidad: 10, precio: 100, total: 1000 }],
  ...extra,
});
const importar = async (lista) => (await uno('select importar_certificados($1::jsonb) r', [JSON.stringify(lista)])).r;
const estado = (n) => uno('select estado, fecha_pago::text, forma_pago from certificados where numero = $1', [n]);

before(async () => {
  db = await baseConStubs();
  como = crearComo(db);
  await aplicar(db);
  for (const [id, m] of [[ADMIN, 'admin'], [LECTOR, 'lector']]) await q('insert into auth.users (id, email) values ($1, $2)', [id, `${m}@test.com`]);
  await q("update profiles set rol = case when id = $1 then 'admin'::rol_usuario else 'operador'::rol_usuario end", [ADMIN]);
  await q("insert into permisos (user_id, modulo, nivel) values ($1, 'certificados', 'lectura')", [LECTOR]);
});

test('importa con el mismo número y repetir el sync no duplica', async () => {
  const lista = [cert(1, { estado: 'aprobado', fecha_pago: '2026-10-09', forma_pago: 'Efectivo' }), cert(2, { estado: 'pendiente' })];
  assert.deepEqual(await importar(lista), { nuevos: 2, actualizados: 0, repetidos: 1, conflictos: [] }); // el 2 repite el viaje del 1
  assert.equal((await importar(lista)).actualizados, 2);
  assert.equal((await uno('select count(*)::int n from certificados')).n, 2);
  assert.equal((await uno('select count(*)::int n from certificado_items')).n, 2);
});

test('los certificados armados en la app se numeran desde 9001', async () => {
  const r = await uno("insert into certificados (cliente_id, desde, hasta, unidad) select id, '2026-10-01', '2026-10-02', 'm3' from clientes limit 1 returning numero");
  assert.equal(r.numero, 9001);
  assert.deepEqual((await importar([cert(9001)])).conflictos, [9001], 'la planilla no pisa uno creado en la app');
});

test('lo pagado en la planilla no queda como deuda; lo aprobado sí, y baja al cobrarlo', async () => {
  await importar([cert(3, { total: 500, items: [] })]);
  const deuda = () => como(ADMIN, async () => uno("select facturado::float f, cobrado::float c from v_cuenta_cliente where razon_social = 'ACME SRL'"));
  assert.deepEqual(await deuda(), { f: 500, c: 0 });
  const { cliente_id, id } = await uno('select id, cliente_id from certificados where numero = 3');
  const cobrar = (monto, medio) => como(ADMIN, () => q("select registrar_cobranza($1, '2026-10-10', $2, $3, '', $4::jsonb, 'yo')",
    [cliente_id, monto, medio, JSON.stringify([{ certificado_id: id, monto }])]));
  await cobrar(200, 'transferencia');
  await cobrar(100, 'efectivo');
  assert.equal((await uno('select count(*)::int n from caja_movimientos')).n, 1, 'solo el efectivo entra a la caja');
  assert.equal((await como(LECTOR, () => uno('select cobrado::float c from v_cert_cobrado where certificado_id = $1', [id]))).c, 300);
  await assert.rejects(() => como(ADMIN, () => q("update certificados set estado = 'anulado' where id = $1", [id])), /tiene cobranzas/);
  await assert.rejects(() => cobrar(300, 'efectivo'), /solo le faltan/);
  // la planilla lo marca pagado (parte se cobró por fuera): la deuda queda en cero
  await importar([cert(3, { total: 500, fecha_pago: '2026-10-12', forma_pago: 'Cheque', items: [] })]);
  assert.deepEqual(await deuda(), { f: 300, c: 300 });
});

test('un pagado no se puede anular desde la app', async () => {
  await assert.rejects(() => como(ADMIN, () => q("update certificados set estado = 'anulado' where numero = 1")), /ya está pagado/);
});

test('un cambio hecho en la app no se pisa mientras la planilla no lo escriba', async () => {
  await importar([cert(4, { estado: 'pendiente', items: [] })]);
  await como(ADMIN, async () => {
    await q("update certificados set estado = 'aprobado' where numero = 4");
    await q(`insert into sheet_cola (tipo, datos) values ('certEstado', '{"numero":4,"estado":"Aprobado"}'::jsonb)`);
  });
  await importar([cert(4, { estado: 'pendiente', items: [] })]);
  assert.equal((await estado(4)).estado, 'aprobado');
  await q('update sheet_cola set enviado = now()');
  await importar([cert(4, { estado: 'anulado', items: [] })]);
  assert.equal((await estado(4)).estado, 'anulado', 'ya enviado: manda la planilla');
});

test('anular libera el viaje y un usuario común no puede importar', async () => {
  await importar([cert(5, { items: [{ id_viaje: '', fecha: '2026-09-26', remito: '200', cantidad: 5, precio: 10, total: 50 }] })]);
  await importar([cert(5, { estado: 'anulado', items: [{ id_viaje: '', fecha: '2026-09-26', remito: '200', cantidad: 5, precio: 10, total: 50 }] })]);
  assert.equal((await uno("select count(*)::int n from certificado_items where remito_numero = '200' and cert_activo")).n, 0);
  await assert.rejects(() => como(ADMIN, () => q("select importar_certificados('[]'::jsonb)")), /permission denied/);
});
