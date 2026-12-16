/* Migraciones 0032 y 0033: frentes de obra. Permisos por sección, archivos y almacenamiento. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { baseConStubs, aplicar, crearComo } from './helpers.mjs';

let db, como;
const VE = '00000000-0000-0000-0000-0000000000f1';   // solo ve frentes
const ESC = '00000000-0000-0000-0000-0000000000f2';  // carga archivos en frentes
const SIN = '00000000-0000-0000-0000-0000000000f3';  // sin permiso en frentes (ve viajes)
const q = (t, p) => db.query(t, p);

before(async () => {
  db = await baseConStubs();
  como = crearComo(db);
  await aplicar(db);
  for (const [id, m] of [[VE, 've'], [ESC, 'esc'], [SIN, 'sin']]) await q('insert into auth.users (id, email) values ($1, $2)', [id, `${m}@test.com`]);
  await q("update profiles set rol = 'operador'");
  await q("delete from permisos where user_id in ($1, $2, $3)", [VE, ESC, SIN]);
  await q("insert into permisos (user_id, modulo, nivel) values ($1, 'frentes', 'lectura'), ($2, 'frentes', 'escritura'), ($3, 'viajes', 'escritura')", [VE, ESC, SIN]);
  await q(`insert into frentes (id, nombre, estado, rubro, cliente, datos) values ('P-001 VA', 'Viajes asfalto', 'Aprobado', 'FLETES', 'VIALIDAD', '{"id":"P-001 VA"}'::jsonb)`);
  await q(`insert into frente_filas (frente_id, hoja, n, datos) values ('P-001 VA', 'viajes', 0, '{"remito":"1"}'::jsonb)`);
});

test('quien tiene el permiso ve los frentes y su detalle; quien no, no ve nada', async () => {
  assert.equal((await como(VE, () => q('select count(*)::int n from frentes'))).rows[0].n, 1);
  assert.equal((await como(VE, () => q('select count(*)::int n from frente_filas'))).rows[0].n, 1);
  assert.equal((await como(SIN, () => q('select count(*)::int n from frentes'))).rows[0].n, 0);
  assert.equal((await como(SIN, () => q('select count(*)::int n from frente_filas'))).rows[0].n, 0);
});

test('nadie edita frentes ni su detalle desde la app: los pisa el sync', async () => {
  await assert.rejects(() => como(ESC, () => q(`insert into frentes (id, nombre, datos) values ('X', 'X', '{}'::jsonb)`)), /row-level security|policy/i);
  await como(ESC, () => q("update frentes set nombre = 'otro'"));
  assert.equal((await q("select nombre from frentes")).rows[0].nombre, 'Viajes asfalto');
});

test('los archivos: carga y borra quien tiene escritura, el que solo ve no puede', async () => {
  await como(ESC, () => q(`insert into frente_archivos (frente_id, tipo, nombre, path) values ('P-001 VA', 'Presupuesto', 'p.pdf', 'frentes/p-001-va/a.pdf')`));
  assert.equal((await como(VE, () => q('select count(*)::int n from frente_archivos'))).rows[0].n, 1);
  await assert.rejects(() => como(VE, () => q(`insert into frente_archivos (frente_id, tipo, nombre, path) values ('P-001 VA', 'Otro', 'x', 'frentes/p-001-va/b.pdf')`)), /row-level security|policy/i);
  await como(VE, () => q('delete from frente_archivos'));
  assert.equal((await q('select count(*)::int n from frente_archivos')).rows[0].n, 1); // no borró nada
  await assert.rejects(() => como(ESC, () => q(`insert into frente_archivos (frente_id, tipo, nombre, path) values ('P-001 VA', 'Otro', 'x', 'viajes/b.pdf')`)), /check|violates/i);
});

test('el almacenamiento: la carpeta frentes/ sigue el permiso de la sección', async () => {
  const subir = (u) => como(u, () => q(`insert into storage.objects (bucket_id, name) values ('adjuntos', 'frentes/p-001-va/z.pdf')`));
  await subir(ESC);
  await assert.rejects(() => subir(VE), /row-level security|policy/i);
  await assert.rejects(() => subir(SIN), /row-level security|policy/i);
  assert.equal((await como(VE, () => q('select count(*)::int n from storage.objects'))).rows[0].n, 1);
  assert.equal((await como(SIN, () => q('select count(*)::int n from storage.objects'))).rows[0].n, 0);
});

test('al desaparecer un frente se van su detalle y sus archivos', async () => {
  await q("delete from frentes where id = 'P-001 VA'");
  assert.equal((await q('select count(*)::int n from frente_filas')).rows[0].n, 0);
  assert.equal((await q('select count(*)::int n from frente_archivos')).rows[0].n, 0);
});

test('horas: solo quien carga en frentes deja un parte en la cola', async () => {
  const ins = "insert into sheet_cola (tipo, datos) values ('horas', '{\"frenteId\":\"P-001 VA\",\"fecha\":\"2026-12-01\",\"equipo\":\"RETRO\",\"horas\":8}'::jsonb)";
  await como(ESC, () => q(ins));
  assert.equal((await q("select count(*)::int n from sheet_cola where tipo = 'horas'")).rows[0].n, 1);
  await assert.rejects(() => como(VE, () => q(ins)), /row-level security|policy/i);
  await assert.rejects(() => como(SIN, () => q(ins)), /row-level security|policy/i);
});

test('planeación: un viaje puede ser de un frente (sin pedido), se marca hecho y se borra con el frente', async () => {
  await q("insert into frentes (id, nombre, estado, rubro, cliente, datos) values ('P-008 Y', 'Plan', 'Aprobado', 'FLETES', 'Y', '{}'::jsonb)");
  const cam = (await q("insert into camiones (patente, capacidad) values ('AA111BB', 12) returning id")).rows[0].id;
  const viaje = (await q("insert into plan_viajes (fecha, camion_id, orden, frente_id, material_txt, cantidad) values ('2026-12-10', $1, 1, 'P-008 Y', 'piedra', 10) returning id", [cam])).rows[0].id;
  // sin pedido ni frente no vale
  await assert.rejects(() => q("insert into plan_viajes (fecha, camion_id, orden, cantidad) values ('2026-12-10', $1, 2, 5)", [cam]), /plan_viajes_origen_check/);
  await q('select marcar_viaje_hecho($1, true)', [viaje]);
  assert.equal((await q('select hecho from plan_viajes where id = $1', [viaje])).rows[0].hecho, true);
  await q("insert into frentes (id, nombre, estado, rubro, cliente, datos) values ('P-009 X', 'Otra', 'Aprobado', 'FLETES', 'X', '{}'::jsonb)");
  const v2 = (await q("insert into plan_viajes (fecha, camion_id, orden, frente_id, cantidad) values ('2026-12-10', $1, 3, 'P-009 X', 5) returning id", [cam])).rows[0].id;
  await q("delete from frentes where id = 'P-009 X'");
  assert.equal((await q('select count(*)::int n from plan_viajes where id = $1', [v2])).rows[0].n, 0);
});

test('frenteViaje: lo deja en la cola quien carga en frentes, y nadie más', async () => {
  const ins = "insert into sheet_cola (tipo, datos) values ('frenteViaje', '{\"frenteId\":\"P-001 VA\",\"fecha\":\"2026-12-01\",\"m3\":32}'::jsonb)";
  await como(ESC, () => q(ins));
  await assert.rejects(() => como(VE, () => q(ins)), /row-level security|policy/i);
});
