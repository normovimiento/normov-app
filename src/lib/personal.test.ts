import { test } from 'node:test';
import assert from 'node:assert/strict';
import { totalItems, saldo, viernesDePago, proponer, deudaAdelantos, precioVigente, conRecargo, historiaAdelantos, avisosRecargo, fechaDeLinea, portes, lineasDeViajes, choferDeEmpleado, esLineaDeViaje, esDeOtraEmpresa } from './personal';

test('total, saldo y día de pago', () => {
  assert.equal(totalItems([{ concepto: 'Horas', cantidad: 10, precio: 7828 }, { concepto: 'Sábado extra', cantidad: 7, precio: 15656 }]), 187872);
  assert.equal(saldo({ total: 500000, adelanto_desc: 100000, pagado: 150000 }), 250000);
  assert.equal(viernesDePago('2026-12-16'), '2026-12-18');
  assert.equal(viernesDePago('2026-12-18'), '2026-12-18');
  assert.equal(viernesDePago('2026-12-19'), '2026-12-25');
});

test('copiar la semana anterior respeta cantidades y actualiza el semanal', () => {
  const e = { semanal: 520000, conceptos: [{ concepto: 'Viajes', precio: 10000 }] };
  assert.deepEqual(proponer(e, { items: [{ concepto: 'Semanal', cantidad: 1, precio: 500000 }, { concepto: 'Viajes', cantidad: 2, precio: 10000 }] }),
    [{ concepto: 'Semanal', cantidad: 1, precio: 520000 }, { concepto: 'Viajes', cantidad: 2, precio: 10000 }]);
  assert.deepEqual(proponer(e), [{ concepto: 'Semanal', cantidad: 1, precio: 520000 }, { concepto: 'Viajes', cantidad: 0, precio: 10000 }]);
  assert.equal(deudaAdelantos('a', [{ empleado_id: 'a', importe: 300000 }], [{ empleado_id: 'a', adelanto_desc: 100000 }]), 200000);
});

test('un aumento rige desde su fecha y se aplica al copiar la semana', () => {
  const t = { id: 'h', nombre: 'Hora oficial', activo: true, orden: 1, precios: [{ desde: '2027-01-01', precio: 7000 }, { desde: '2026-01-01', precio: 6697 }] };
  assert.equal(precioVigente(t, '2026-12-25'), 6697);
  assert.equal(precioVigente(t, '2027-01-01'), 7000);
  const previa = { items: [{ concepto: 'Sábado', cantidad: 5, precio: 13394, tarifa: 'h', factor: 2 }, { concepto: 'Uber', cantidad: 1, precio: 30000 }] };
  const nueva = proponer({ semanal: 0, conceptos: [] }, previa, [t], '2027-01-08');
  assert.deepEqual(nueva.map((i) => i.precio), [14000, 30000]);
});

test('recargo de sábado o feriado: se marca, se desmarca y el feriado no pasa a la otra semana', () => {
  const linea = { concepto: 'Horas lunes', cantidad: 8, precio: 6697 };
  const feriado = conRecargo(linea, 2);
  assert.equal(feriado.precio, 13394);
  assert.equal(conRecargo(feriado, 1.5).precio, 10045.5);
  assert.equal(conRecargo(feriado, 1).precio, 6697);
  const nueva = proponer({ semanal: 0, conceptos: [] }, { items: [feriado, { concepto: 'Horas sábado', cantidad: 5, precio: 10045.5, factor: 1.5 }] });
  assert.deepEqual(nueva.map((i) => i.precio), [6697, 10045.5]);
});

test('historia de adelantos de la semana: debía, descontado y lo que queda', () => {
  const ad = [{ empleado_id: 'a', importe: 300000, fecha: '2026-12-09' }, { empleado_id: 'a', importe: 50000, fecha: '2026-12-22' }];
  const liqs = [{ empleado_id: 'a', adelanto_desc: 100000, viernes: '2026-12-11' }, { empleado_id: 'a', adelanto_desc: 80000, viernes: '2026-12-18' }];
  assert.deepEqual(historiaAdelantos('a', '2026-12-18', ad, liqs), { debia: 200000, descontado: 80000, debe: 120000 });
  assert.deepEqual(historiaAdelantos('a', '2026-12-11', ad, liqs), { debia: 300000, descontado: 100000, debe: 200000 });
});

test('fechas de la semana y aviso de sábado o feriado pagado distinto', () => {
  assert.equal(fechaDeLinea({ concepto: 'Horas viernes' }, '2026-12-18'), '2026-12-11');
  assert.equal(fechaDeLinea({ concepto: 'Miércoles' }, '2026-12-18'), '2026-12-16');
  assert.equal(fechaDeLinea({ concepto: 'Batea' }, '2026-12-18'), null);
  const linea = (fecha: string, factor?: number) => ({ concepto: 'x', cantidad: 5, precio: 100, fecha, factor });
  const avisos = avisosRecargo([
    { nombre: 'A', items: [linea('2026-12-12'), linea('2026-12-12', 2), linea('2026-12-14')] },
    { nombre: 'B', items: [linea('2026-12-12'), linea('2026-12-14')] },
  ], '2026-12-18');
  assert.deepEqual(avisos, [{ fecha: '2026-12-12', con: ['A'], sin: ['B'] }]);
  const copiada = proponer({ semanal: 0, conceptos: [] }, { items: [linea('2026-12-12', 1.5)] }, [], '2026-12-25');
  assert.deepEqual([copiada[0].fecha, copiada[0].precio], ['2026-12-19', 100]);
});

test('precarga de viajes: camión, chofer, sábado y ceniza', () => {
  const tar = (id: string, nombre: string, precio: number) => ({ id, nombre, activo: true, orden: 1, precios: [{ desde: '2026-01-01', precio }] });
  const tarifas = [tar('c', 'Viaje chico', 10000), tar('t', 'Viaje Tatú', 13000), tar('b', 'Viaje batea', 15000), tar('h', 'Hora oficial', 6697)];
  const v = (fecha: string, camion: string, cantidad: number, material = 'BASE') => ({ fecha, chofer: 'JUAN', camion, cantidad, material });
  const todos = [v('2026-12-12', 'GQA834', 20), v('2026-12-12', 'GQA 834', 20), v('2026-12-14', 'GQA834', 14), v('2026-12-14', 'SDB668', 6), v('2026-12-14', 'GQA834', 14, 'CENIZA')];
  const p = portes(todos);
  const l = lineasDeViajes(todos.filter((x) => x.material !== 'CENIZA'), p, tarifas, '2026-12-18');
  assert.deepEqual(l.map((i) => [i.fecha, i.tarifa, i.cantidad, i.precio]), [['2026-12-12', 'b', 2, 22500], ['2026-12-14', 'b', 1, 15000], ['2026-12-14', 'c', 1, 10000]]);
  const finde = lineasDeViajes([v('2026-12-12', 'SDB668', 6), v('2026-12-13', 'SDB668', 6)], p, tarifas, '2026-12-18');
  assert.deepEqual(finde.map((i) => i.precio), [15000, 20000]);
  const esp = [...tarifas, tar('a', 'Viaje Trancas Lules', 90000), tar('f', 'Viaje Tafí del Valle', 90000)];
  const otros = lineasDeViajes([v('2026-12-15', 'GQA834', 32, 'ASFALTO'), { ...v('2026-12-15', 'GQA834', 20), destino: 'FRIAS SILVA TAFÍ DEL VALLE FS' }], p, esp, '2026-12-18');
  assert.deepEqual(otros.map((i) => [i.tarifa, i.precio]), [['a', 90000], ['f', 90000]]);
  assert.ok(esLineaDeViaje({ concepto: 'Asfalto sábado' }, tarifas));
  assert.ok(esDeOtraEmpresa({ camion: 'Kran' }) && !esDeOtraEmpresa({ camion: 'DIH724' }));
  assert.equal(portes(todos, [{ patente: 'gqa834', capacidad: 12 }]).get('GQA834'), 'TATU');
  const nombres = choferDeEmpleado([{ id: '1', nombre: 'JUAN GONZALES' }, { id: '2', nombre: 'PETI' }, { id: '3', nombre: 'PETI MAYOR' }]);
  assert.deepEqual([nombres.get('JUAN'), nombres.get('PETI'), nombres.get('PETI MAYOR')], ['1', '2', '3']);
  assert.ok(esLineaDeViaje({ concepto: 'Bateas jueves' }, tarifas) && !esLineaDeViaje({ concepto: 'Hora limpieza batea' }, tarifas));
});
