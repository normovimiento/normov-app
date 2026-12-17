import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCertificados } from './certificados';

const REG = ['N°', 'Fecha emisión', 'Cliente', 'Buscado por', 'Desde', 'Hasta', 'Unidad', 'Con IVA', 'Neto viajes', 'IVA', 'Adicionales', 'Total', 'Viajes', 'Cantidad', 'Estado', 'Fecha aprobación', 'Fecha pago', 'Forma de pago', 'Unidad de negocio', 'Origen', 'Cargó', 'Remitos', 'Observaciones', 'Ref', 'Obra'];
const ITEMS = ['N°', 'ID viaje', 'Fecha', 'Remito', 'Obra', 'Material', 'Cantidad', 'Unidad', 'Precio', 'Importe', 'Origen', 'Razón social'];

test('lee el registro: estados, importes con formato, obra y viajes', () => {
  const r = parseCertificados({
    'REGISTRO CERTIFICADOS': [REG,
      ['1', '23/9/2026', 'EVARISTO CORREA', 'Razón social', '9/9/2026', '23/9/2026', 'm³', 'No', '$ 520.000,00', '$ 0,00', '$ 0,00', '$ 520.000,00', '3', '18,00', 'Pagado', '28/9/2026', '30/09/2026', 'Efectivo', 'Áridos', 'Tablero', 'x', '1, 2', '', 'a', ''],
      [3, '2026-09-30', 'Obra Norte', 'Cliente / obra', '2026-09-15', '2026-09-30', 'm³', 'No', 100, 0, 50, 150, 1, 6, 'Pendiente de aprobación', '', '', '', '', 'Planilla', '', '', '', '', ''],
      ['', '', '', ''],
    ],
    CERT_ITEMS: [ITEMS, [3, 'v000009', '2026-09-20', 222, 'Obra Norte', 'ARENA', 6, 'm³', 20, 120, '', 'Melian SA']],
  })!;
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].numero, r[0].estado, r[0].fecha_pago, r[0].total, r[0].cantidad, r[0].unidad], [1, 'aprobado', '2026-09-30', 520000, 18, 'm3']);
  assert.deepEqual([r[1].estado, r[1].cliente, r[1].obra, r[1].adicionales, r[1].fecha_pago], ['pendiente', 'MELIAN SA', 'OBRA NORTE', 50, null]);
  assert.deepEqual([r[0].ref, r[1].ref], ['a', null]);
  assert.deepEqual(r[1].items, [{ id_viaje: 'V000009', fecha: '2026-09-20', remito: '222', cantidad: 6, precio: 20, total: 120 }]);
});

test('sin la hoja devuelve null (script de sync anterior)', () => {
  assert.equal(parseCertificados({ PRINCIPAL: [] }), null);
});
