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
