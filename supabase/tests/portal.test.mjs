/* Migraciones 0025 y 0026: portal de clientes (cuenta cliente, pedidos "a confirmar", qué ve cada uno). */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { baseConStubs, aplicar, crearComo } from './helpers.mjs';

let db, como, uno, dos, obraUno, obraDos, arena, piedra, interno;
const ADMIN = '00000000-0000-0000-0000-0000000000e1';
const CLI_UNO = '00000000-0000-0000-0000-0000000000e2';   // cuenta cliente de CLIENTE UNO
const CLI_DOS = '00000000-0000-0000-0000-0000000000e3';   // cuenta cliente de CLIENTE DOS
const CLI_SIN = '00000000-0000-0000-0000-0000000000e4';   // rol cliente sin cliente asignado
const PED_W = '00000000-0000-0000-0000-0000000000e5';     // personal con Pedidos "Ver y cargar"
const PED_R = '00000000-0000-0000-0000-0000000000e6';     // personal con Pedidos "Solo ver"
const q = (texto, params) => db.query(texto, params);
const falla = async (fn, re) => assert.rejects(fn, re);
const manana = () => new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);

before(async () => {
  db = await baseConStubs();
  como = crearComo(db);
  await aplicar(db);

  for (const [id, mail] of [[ADMIN, 'a'], [CLI_UNO, 'c1'], [CLI_DOS, 'c2'], [CLI_SIN, 'cs'], [PED_W, 'pw'], [PED_R, 'pr']]) {
    await q('insert into auth.users (id, email) values ($1, $2)', [id, `${mail}@test.com`]);
  }
  uno = (await q("insert into clientes (razon_social) values ('CLIENTE UNO') returning id")).rows[0].id;
  dos = (await q("insert into clientes (razon_social) values ('CLIENTE DOS') returning id")).rows[0].id;
  obraUno = (await q("insert into obras (cliente_id, nombre) values ($1, 'OBRA UNO') returning id", [uno])).rows[0].id;
  obraDos = (await q("insert into obras (cliente_id, nombre) values ($1, 'OBRA DOS') returning id", [dos])).rows[0].id;
  arena = (await q("insert into materiales (nombre) values ('ARENA') returning id")).rows[0].id;
  piedra = (await q("insert into materiales (nombre) values ('PIEDRA') returning id")).rows[0].id;
  interno = (await q("insert into materiales (nombre) values ('HORAS') returning id")).rows[0].id;
  await q("update materiales set en_portal = true where id in ($1, $2)", [arena, piedra]);

  await q("update profiles set rol = 'admin' where id = $1", [ADMIN]);
  await q("update profiles set rol = 'cliente', cliente_id = $2 where id = $1", [CLI_UNO, uno]);
  await q("update profiles set rol = 'cliente', cliente_id = $2 where id = $1", [CLI_DOS, dos]);
  await q("update profiles set rol = 'cliente' where id = $1", [CLI_SIN]);
  await q("update profiles set rol = 'operador' where id in ($1, $2)", [PED_W, PED_R]);
  await q("insert into permisos (user_id, modulo, nivel) values ($1, 'pedidos', 'escritura'), ($2, 'pedidos', 'lectura')", [PED_W, PED_R]);
  // Aunque por error le quede un permiso, una cuenta cliente no entra al sistema interno
  await q("insert into permisos (user_id, modulo, nivel) values ($1, 'viajes', 'escritura')", [CLI_UNO]);
});

const items = (lista = [[arena, 20], [piedra, 6]]) => JSON.stringify(lista.map(([material_id, cantidad]) => ({ material_id, cantidad })));
const pedir = (user, { id = null, obra = obraUno, nueva = null, fecha = manana(), lista, otros = [], nota = 'Entrar por el portón de atrás' } = {}) =>
  como(user, async () => (await q('select cliente_guardar_pedido($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7) as id', [id, obra, nueva, fecha, items(lista), JSON.stringify(otros), nota])).rows[0].id);

let pedidoUno;

test('el cliente crea un pedido: entra "a confirmar", con origen cliente y prioridad normal', async () => {
  pedidoUno = await pedir(CLI_UNO);
  const p = (await q('select cliente_id, estado, origen, prioridad, nota, autor from pedidos where id = $1', [pedidoUno])).rows[0];
  assert.equal(p.cliente_id, uno);
  assert.equal(p.estado, 'a_confirmar');
  assert.equal(p.origen, 'cliente');
  assert.equal(p.prioridad, 'normal');
  assert.equal(p.nota, 'Entrar por el portón de atrás');
  assert.equal((await q('select count(*)::int n from pedido_items where pedido_id = $1', [pedidoUno])).rows[0].n, 2);
});

test('una cuenta cliente no tiene acceso al sistema interno aunque tenga filas de permisos', async () => {
  await como(CLI_UNO, async () => {
    assert.equal((await q("select nivel_en('viajes') n")).rows[0].n, 'ninguno');
    assert.equal((await q('select tiene_acceso() t')).rows[0].t, false);
    assert.equal((await q('select count(*)::int n from remitos')).rows[0].n, 0);
  });
});

test('el cliente ve solo lo suyo: su cliente, sus obras, sus pedidos y su avance', async () => {
  await pedir(CLI_DOS, { obra: obraDos });
  await como(CLI_UNO, async () => {
    assert.deepEqual((await q('select razon_social from clientes')).rows.map((r) => r.razon_social), ['CLIENTE UNO']);
    assert.deepEqual((await q('select nombre from obras')).rows.map((r) => r.nombre), ['OBRA UNO']);
    const peds = (await q('select id from pedidos')).rows;
    assert.deepEqual(peds.map((r) => r.id), [pedidoUno]);
    assert.equal((await q('select count(*)::int n from pedido_items')).rows[0].n, 2);
    assert.equal((await q('select count(*)::int n from v_pedido_avance')).rows[0].n, 2);
    assert.deepEqual((await q('select nombre from materiales order by nombre')).rows.map((r) => r.nombre), ['ARENA', 'PIEDRA']);
  });
});

test('el cliente no puede escribir directo en las tablas', async () => {
  await como(CLI_UNO, async () => {
    await falla(() => q("insert into pedidos (cliente_id, estado) values ($1, 'pendiente')", [uno]), /row-level security/);
    const r = await q("update pedidos set estado = 'pendiente' where id = $1", [pedidoUno]);
    assert.equal(r.affectedRows ?? 0, 0);
  });
  assert.equal((await q('select estado from pedidos where id = $1', [pedidoUno])).rows[0].estado, 'a_confirmar');
});

test('no se puede pedir para la obra de otro cliente, ni sin cliente asignado, ni con fecha pasada', async () => {
  await falla(() => pedir(CLI_UNO, { obra: obraDos }), /no es tuya/);
  await falla(() => pedir(CLI_SIN), /no está habilitada/);
  await falla(() => pedir(CLI_UNO, { fecha: '2020-01-01' }), /anterior a hoy/);
  await falla(() => pedir(CLI_UNO, { lista: [[arena, 0]] }), /mayor a cero/);
  await falla(() => pedir(CLI_UNO, { lista: [[arena, 1], [arena, 2]] }), /repetido/);
});

test('una obra nueva se crea a nombre del cliente (y no se duplica)', async () => {
  const id = await pedir(CLI_UNO, { obra: null, nueva: 'Casa Yerba Buena' });
  const o = (await q('select o.nombre, o.cliente_id from pedidos p join obras o on o.id = p.obra_id where p.id = $1', [id])).rows[0];
  assert.equal(o.nombre, 'CASA YERBA BUENA');
  assert.equal(o.cliente_id, uno);
  await pedir(CLI_UNO, { obra: null, nueva: 'casa yerba buena' });
  assert.equal((await q("select count(*)::int n from obras where nombre = 'CASA YERBA BUENA'")).rows[0].n, 1);
});

test('el cliente modifica su pedido mientras está a confirmar; otro cliente no puede', async () => {
  await pedir(CLI_UNO, { id: pedidoUno, lista: [[arena, 30]] });
  const its = (await q('select material_id, cantidad from pedido_items where pedido_id = $1', [pedidoUno])).rows;
  assert.equal(its.length, 1);
  assert.equal(Number(its[0].cantidad), 30);
  await falla(() => pedir(CLI_DOS, { id: pedidoUno, obra: obraDos }), /no es tuyo/);
  await falla(() => como(CLI_DOS, () => q('select cliente_cancelar_pedido($1)', [pedidoUno])), /no es tuyo/);
});

test('solo quien carga en Pedidos confirma; al confirmar pasa a pendiente y ya no lo puede tocar el cliente', async () => {
  await falla(() => como(PED_R, () => q("select confirmar_pedido($1, null, 'alta', 'mayorista', null, 'x')", [pedidoUno])), /permiso/);
  await falla(() => como(CLI_UNO, () => q("select confirmar_pedido($1, null, 'alta', 'mayorista', null, 'x')", [pedidoUno])), /permiso/);
  await como(PED_W, () => q("select confirmar_pedido($1, null, 'alta', 'mayorista', 'Va el jueves a la mañana', 'Pedidos W')", [pedidoUno]));
  const p = (await q('select estado, prioridad, segmento, respuesta, confirmado_por, confirmado from pedidos where id = $1', [pedidoUno])).rows[0];
  assert.equal(p.estado, 'pendiente');
  assert.equal(p.prioridad, 'alta');
  assert.equal(p.segmento, 'mayorista');
  assert.equal(p.respuesta, 'Va el jueves a la mañana');
  assert.equal(p.confirmado_por, 'Pedidos W');
  assert.ok(p.confirmado);
  await falla(() => pedir(CLI_UNO, { id: pedidoUno }), /ya fue confirmado/);
  await falla(() => como(CLI_UNO, () => q('select cliente_cancelar_pedido($1)', [pedidoUno])), /ya fue confirmado/);
  await falla(() => como(PED_W, () => q("select confirmar_pedido($1, null, 'normal', null, null, 'x')", [pedidoUno])), /ya no está a confirmar/);
});

test('rechazar exige motivo y deja el pedido cancelado con la respuesta para el cliente', async () => {
  const id = await pedir(CLI_UNO);
  await falla(() => como(PED_W, () => q("select rechazar_pedido($1, '  ', 'x')", [id])), /motivo/);
  await como(PED_W, () => q("select rechazar_pedido($1, 'No tenemos piedra hasta fin de mes', 'Pedidos W')", [id]));
  const p = await como(CLI_UNO, async () => (await q('select estado, respuesta from pedidos where id = $1', [id])).rows[0]);
  assert.equal(p.estado, 'cancelado');
  assert.equal(p.respuesta, 'No tenemos piedra hasta fin de mes');
});

test('el cliente cancela su pedido a confirmar', async () => {
  const id = await pedir(CLI_UNO);
  await como(CLI_UNO, () => q('select cliente_cancelar_pedido($1)', [id]));
  assert.equal((await q('select estado from pedidos where id = $1', [id])).rows[0].estado, 'cancelado');
});

test('el personal sigue viendo todos los pedidos y su avance', async () => {
  await como(PED_R, async () => {
    assert.ok((await q('select count(*)::int n from pedidos')).rows[0].n >= 5);
    assert.ok((await q('select count(*)::int n from v_pedido_avance')).rows[0].n >= 5);
  });
});

test('solo se piden materiales visibles en el portal; lo demás va como "Otro"', async () => {
  await falla(() => pedir(CLI_UNO, { lista: [[interno, 3]] }), /no se puede pedir desde el portal/);
  await falla(() => pedir(CLI_UNO, { lista: [], otros: [{ descripcion: '  ', cantidad: 3 }] }), /Escribí qué material/);
  await falla(() => pedir(CLI_UNO, { lista: [], otros: [{ descripcion: 'GRANZA', cantidad: 0 }] }), /mayor a cero/);
  await falla(() => pedir(CLI_UNO, { lista: [], otros: [] }), /al menos un material/);
  const id = await pedir(CLI_UNO, { lista: [], otros: [{ descripcion: ' Granza fina ', cantidad: 6 }] });
  const p = (await q('select materiales_otros from pedidos where id = $1', [id])).rows[0];
  assert.deepEqual(p.materiales_otros, [{ descripcion: 'Granza fina', cantidad: 6 }]);
});

test('al confirmar, cada "Otro" se reemplaza por un material real (y se suma si ya estaba)', async () => {
  const id = await pedir(CLI_UNO, { lista: [[arena, 10]], otros: [{ descripcion: 'Arena lavada', cantidad: 4 }, { descripcion: 'Horas de máquina', cantidad: 2 }] });
  await falla(() => como(PED_W, () => q("select confirmar_pedido($1, null, 'normal', null, null, 'x', $2::jsonb)", [id, JSON.stringify([{ material_id: arena, cantidad: 4 }])])), /cada "Otro"/);
  await como(PED_W, () => q("select confirmar_pedido($1, null, 'normal', null, null, 'x', $2::jsonb)",
    [id, JSON.stringify([{ material_id: arena, cantidad: 4 }, { material_id: interno, cantidad: 2 }])]));
  const its = (await q('select material_id, cantidad from pedido_items where pedido_id = $1 order by cantidad', [id])).rows;
  assert.deepEqual(its.map((r) => [r.material_id, Number(r.cantidad)]), [[interno, 2], [arena, 14]]);
  const p = (await q('select estado, materiales_otros from pedidos where id = $1', [id])).rows[0];
  assert.equal(p.estado, 'pendiente');
  assert.deepEqual(p.materiales_otros, []);
  // El cliente ve el nombre de un material no visible en el portal si está en su pedido
  const nombres = await como(CLI_UNO, async () => (await q('select nombre from materiales order by nombre')).rows.map((r) => r.nombre));
  assert.deepEqual(nombres, ['ARENA', 'HORAS', 'PIEDRA']);
});

test('cada pedido guarda quién lo hizo; los usuarios del mismo cliente ven los de todos, con fecha y confirmación', async () => {
  const CLI_UNO_B = '00000000-0000-0000-0000-0000000000e7';
  await q('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [CLI_UNO_B, 'c1b@test.com', JSON.stringify({ full_name: 'Cliente de prueba 2' })]);
  await q("update profiles set rol = 'cliente', cliente_id = $2 where id = $1", [CLI_UNO_B, uno]);
  await q("update profiles set nombre = 'Cliente de prueba 1' where id = $1", [CLI_UNO]);

  const p1 = await pedir(CLI_UNO);
  const p2 = await pedir(CLI_UNO_B);
  await como(PED_W, () => q("select confirmar_pedido($1, null, 'normal', null, null, 'Pedidos W')", [p1]));

  // El otro usuario de la misma empresa ve los dos pedidos, quién los hizo, cuándo y cuándo se confirmó
  const vistos = await como(CLI_UNO_B, async () =>
    (await q('select id, autor, creado_por, creado, confirmado from pedidos where id in ($1, $2) order by numero', [p1, p2])).rows);
  assert.equal(vistos.length, 2);
  assert.deepEqual(vistos.map((r) => [r.autor, r.creado_por]), [['Cliente de prueba 1', CLI_UNO], ['Cliente de prueba 2', CLI_UNO_B]]);
  assert.ok(vistos[0].creado && vistos[0].confirmado);
  assert.equal(vistos[1].confirmado, null);

  // Otra empresa no los ve; y no puede leer los perfiles de los demás usuarios
  assert.equal((await como(CLI_DOS, async () => (await q('select count(*)::int n from pedidos where id in ($1, $2)', [p1, p2])).rows[0].n)), 0);
  assert.equal((await como(CLI_UNO_B, async () => (await q('select count(*)::int n from profiles')).rows[0].n)), 1);

  // Si lo cancela otro usuario de la misma empresa, queda quién fue
  await como(CLI_UNO, () => q('select cliente_cancelar_pedido($1)', [p2]));
  assert.equal((await q('select respuesta from pedidos where id = $1', [p2])).rows[0].respuesta, 'Cancelado por Cliente de prueba 1.');
});

test('los pedidos que carga el personal también guardan quién los hizo', async () => {
  const id = await como(PED_W, async () => (await q("select guardar_pedido(null, $1, null, 'normal', null, $2::jsonb, 'Pedidos W') as id", [uno, items()])).rows[0].id);
  assert.equal((await q('select creado_por from pedidos where id = $1', [id])).rows[0].creado_por, PED_W);
});
