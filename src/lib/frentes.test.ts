import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrentes, enriquecer, isoDe, numAR, rubroKey } from './frentes';

const libro = {
  Proyectos: [
    ['ID', 'Proyecto', 'Cliente', 'Rubro', 'Estado', 'Fecha inicio', 'Fecha fin prevista', 'Monto contratado c/IVA', 'Alícuota IVA', '% impuestos y retenciones', 'Unidad de precio', 'Precio unitario', 'Cantidad contratada', 'Costo equipos alquilados'],
    ['P-1', 'Viajes', 'Vialidad', 'FLETES', 'En ejecución', '2026-11-01', '2026-12-31', 121000, 0.21, 0.12, 'Viaje', 500, 100, ''],
    ['P-2', 'Otra', 'X', 'Obra', 'Aprobado', '2026-11-15', '2026-12-31', '', 0.21, 0.12, 'Global', '', '', ''],
    ['', 'Ejemplo · borrar', '', '', '', '', '', '', '', '', '', '', '', ''],
  ],
  Viajes: [
    ['Fecha', 'ID proyecto', 'Remito', 'Camión', 'Propio / Alquilado', 'm³', 'Venta neta'],
    ['2026-11-10', 'P-1', '1', 'ABC', 'PROPIO', 20, 500],
    ['2026-11-10', 'P-1', '2', 'DEF', 'ALQUILADO', 20, 500],
    ['2026-11-11', 'P-9', '3', 'ABC', 'PROPIO', 20, 500],
  ],
  Equipos: [
    ['ID proyecto', 'Equipo', 'Propio / Alquilado', 'Desde', 'Hasta'],
    ['P-1', 'Camión Iveco 1', 'Propio', '2026-11-01', '2026-12-31'],
    ['P-2', 'Camión Iveco 1', 'Propio', '2026-11-20', '2026-12-31'],
  ],
  Movimientos: [
    ['Fecha', 'ID proyecto', 'Tipo', 'Contraparte', 'Importe (con IVA)'],
    ['2026-11-12', 'P-1', 'Certificado', 'VIALIDAD', 50000],
    ['2026-11-20', 'P-1', 'Cobro', 'VIALIDAD', 20000],
  ],
};

test('números y fechas de la planilla', () => {
  assert.equal(numAR('$ 1.234.567'), 1234567);
  assert.equal(numAR('12%'), 0.12);
  assert.equal(isoDe('20/11/2026'), '2026-11-20');
  assert.equal(isoDe('2026-11-20T00:00'), '2026-11-20');
  assert.equal(rubroKey('FLETES'), 'fletes');
});

test('parseo: ignora ejemplos y filas de frentes que no existen', () => {
  const r = parseFrentes(libro);
  assert.deepEqual(r.frentes.map((f) => f.id), ['P-1', 'P-2']);
  assert.equal(r.filas.filter((f) => f.hoja === 'viajes').length, 2);
  assert.deepEqual(r.filas.filter((f) => f.hoja === 'viajes').map((f) => f.n), [0, 1]);
});

test('cálculo: avance por viajes, montos y cobros', () => {
  const { frentes, choques } = enriquecer(parseFrentes(libro), new Date(2026, 10, 30));
  const p = frentes[0];
  assert.equal(p.hecho, 2);
  assert.equal(p.pct, 0.02);
  assert.equal(Math.round(p.sinIVA ?? 0), 100000);
  assert.equal(p.cobros.cert, 50000);
  assert.equal(p.cobros.aCobrar, 30000);
  assert.equal(choques.length, 1); // el mismo camión en dos obras que se pisan desde el 20/11
  assert.ok(p.flags.some((f) => /Choque/.test(f[1])));
});

test('horas máquina: cargadas contra contratadas, y sin certificar', async () => {
  const { maquinas } = await import('../app/(app)/frentes/[id]/horas');
  const l = {
    Proyectos: [['ID', 'Proyecto', 'Unidad de precio', 'Cantidad contratada'], ['M-1', 'Alquiler', 'Hora', 520]],
    Equipos: [['ID proyecto', 'Equipo', 'Propio / Alquilado', 'Horas contratadas', 'Unidad de cobro'], ['M-1', 'Retro', 'Alquilado', 320, 'Hora'], ['M-1', 'Topadora', 'Alquilado', 200, 'Hora']],
    Horas: [['Fecha', 'ID proyecto', 'Equipo', 'Horas', 'Certificado'], ['2026-12-01', 'M-1', 'Retro', 8, 'Cert 1'], ['2026-12-02', 'M-1', 'Retro', 6, ''], ['2026-12-02', 'M-1', 'Topadora', 4, 'Cert 1']],
  };
  const { frentes } = enriquecer(parseFrentes(l), new Date(2026, 11, 10));
  const m = maquinas(frentes[0]);
  const retro = m.find((x) => x.nombre === 'Retro')!;
  assert.equal(retro.usadas, 14); assert.equal(retro.cont, 320); assert.equal(retro.sinCert, 6); assert.equal(retro.dias, 2);
  assert.equal(frentes[0].hecho, 18); // el avance de un frente por horas sale de las horas cargadas
});
