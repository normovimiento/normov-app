/* Instalar como archivo nuevo ("app-a-planilla") en el proyecto de Apps Script de "Planilla NORMOV 2026"
   (el MISMO donde está el script del tablero v9 con insertarFila / insertarTipo / mapViaje…, y donde ya están
   _comun y sync-planilla). Es el sentido contrario del sync: lo que se carga en la app se escribe en las planillas.

   Qué hace: pide a la app (GET SYNC_URL + "/cola") las cargas que todavía no están en las planillas, las escribe
   con las MISMAS funciones que usa el tablero (así respeta fórmulas, filtros, columnas, IDs y el control de lo escrito)
   y le avisa a la app cuáles salieron bien (POST).
     viaje       → Planilla NORMOV 2026 › PRINCIPAL      (con el ID de viaje de la app, A000123, en ID VIAJE)
     viajeEditar → Planilla NORMOV 2026 › PRINCIPAL      (reescribe la fila con ese ID VIAJE; no toca celdas con fórmula)
     viajeBorrar → Planilla NORMOV 2026 › PRINCIPAL      (borra la fila con ese ID VIAJE)
     combustible → Planilla Combustible › Cargas
     proveedor   → NORMOV Diego 2026 › Cta Cte Proveedores
     cheque      → NORMOV Diego 2026 › Cheques
     certEstado  → Planilla NORMOV 2026 › REGISTRO CERTIFICADOS (aprobar / anular)
     cliente     → NORMOV Diego 2026 › Cta Cte Clientes (cobros de certificados)

   Configuración: usa las mismas Propiedades del script que el sync (SYNC_URL = https://tu-dominio/api/sync y SYNC_SECRET).
   Activador: función  llevarCargasDeLaApp  cada 5 minutos (reloj → Agregar activador → Basado en tiempo). */

function llevarCargasDeLaApp() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return; // otra corrida (o el tablero) está escribiendo: la próxima lo agarra
  try {
    const props = PropertiesService.getScriptProperties();
    const url = props.getProperty('SYNC_URL'), secreto = props.getProperty('SYNC_SECRET');
    if (!url || !secreto) throw new Error('Faltan SYNC_URL o SYNC_SECRET en Propiedades del script.');
    const cola = url.replace(/\/+$/, '') + '/cola';
    const cabecera = { Authorization: 'Bearer ' + secreto };

    const res = UrlFetchApp.fetch(cola, { method: 'get', headers: cabecera, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('La app respondió ' + res.getResponseCode() + ': ' + res.getContentText());
    const filas = JSON.parse(res.getContentText()).filas || [];
    if (!filas.length) return;

    // Ids ya escritos en la planilla cuyo aviso a la app falló: se vuelven a avisar, pero NO se vuelven a escribir.
    const escritas = JSON.parse(props.getProperty('COLA_ESCRITAS') || '[]');
    const ok = [], errores = [];
    filas.forEach(function (f) {
      if (escritas.indexOf(f.id) !== -1) { ok.push(f.id); return; }
      try { escribirCargaDeLaApp_(f.tipo, f.datos || {}); ok.push(f.id); escritas.push(f.id); props.setProperty('COLA_ESCRITAS', JSON.stringify(escritas.slice(-200))); }
      catch (e) { errores.push({ id: f.id, error: String(e && e.message || e) }); }
    });

    const aviso = UrlFetchApp.fetch(cola, {
      method: 'post', contentType: 'application/json', headers: cabecera,
      payload: JSON.stringify({ ok: ok, errores: errores }), muteHttpExceptions: true,
    });
    if (aviso.getResponseCode() !== 200) {
      // Lo escrito ya está en la planilla y quedó anotado (COLA_ESCRITAS): la próxima corrida solo vuelve a avisar, no duplica.
      throw new Error('Se escribieron ' + ok.length + ' filas pero la app no confirmó (' + aviso.getResponseCode() + '): ' + aviso.getContentText());
    }
    if (errores.length) avisarError_('app-a-planilla', errores.length + ' cargas no se pudieron escribir:\n' + errores.map(function (e) { return '#' + e.id + ' ' + e.error; }).join('\n'));
  } finally {
    lock.releaseLock();
  }
}

function escribirCargaDeLaApp_(tipo, d) {
  if (tipo === 'viaje') {
    const valores = mapViaje(d);
    if (d.idViaje) valores['ID VIAJE'] = d.idViaje; // la misma identidad en la app y en la planilla: el sync no lo duplica
    return insertarTipo('viaje', valores);
  }
  // Viaje editado o borrado desde la lista de Viajes de la app: se busca su fila en PRINCIPAL por ID VIAJE.
  if (tipo === 'viajeEditar') return editarViajeEnPlanilla_(d);
  if (tipo === 'viajeBorrar') return borrarViajeEnPlanilla_(d);
  if (tipo === 'combustible') return insertarTipo('combustible', mapCombustible(d));
  if (tipo === 'proveedor') return insertarTipo('proveedor', mapProveedor(d));
  if (tipo === 'cheque') return insertarTipo('cheque', mapCheque(d));
  // Aprobar / anular un certificado: la función del tablero (escribe el Debe en Cta Cte Clientes, o lo borra)
  if (tipo === 'certEstado') return cargaCertEstado(d);
  // Cobro de un certificado: una fila Haber en Cta Cte Clientes. Cuando los cobros lo cubren, el tablero lo marca Pagado.
  if (tipo === 'cliente') return insertarTipo('cliente', mapCliente(d));
  throw new Error('tipo desconocido: ' + tipo);
}

// ───────────── editar / borrar un viaje de PRINCIPAL ─────────────
const normHeader_ = function (s) { return String(s == null ? '' : s).trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' '); };

/** Hoja PRINCIPAL, fila de encabezados (1-based), sus títulos normalizados y la fila (1-based) del viaje con ese ID, o 0. */
function ubicarViaje_(idViaje) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PRINCIPAL');
  if (!hoja) throw new Error('No se encontró la hoja PRINCIPAL.');
  const ultCol = hoja.getLastColumn(), ultFila = hoja.getLastRow();
  const arriba = hoja.getRange(1, 1, Math.min(15, ultFila), ultCol).getValues();
  let filaH = -1;
  for (let i = 0; i < arriba.length; i++) {
    const h = arriba[i].map(normHeader_);
    if (h.indexOf('FECHA') !== -1 && h.indexOf('ID VIAJE') !== -1) { filaH = i; break; }
  }
  if (filaH < 0) throw new Error('No se encontró la fila de títulos de PRINCIPAL (con FECHA e ID VIAJE).');
  const titulos = arriba[filaH].map(normHeader_);
  const colId = titulos.indexOf('ID VIAJE') + 1;
  const desde = filaH + 2, n = ultFila - desde + 1;
  let fila = 0;
  if (n > 0) {
    const ids = hoja.getRange(desde, colId, n, 1).getValues();
    const buscado = String(idViaje).trim().toUpperCase();
    for (let i = ids.length - 1; i >= 0; i--) {
      if (String(ids[i][0]).trim().toUpperCase() === buscado) { fila = desde + i; break; }
    }
  }
  return { hoja: hoja, titulos: titulos, fila: fila };
}

/** Reescribe la fila del viaje con los mismos valores que usa el tablero (mapViaje). Las celdas con fórmula no se tocan. */
function editarViajeEnPlanilla_(d) {
  if (!d.idViaje) throw new Error('viajeEditar sin ID de viaje.');
  const u = ubicarViaje_(d.idViaje);
  if (!u.fila) throw new Error('No está en PRINCIPAL el viaje ' + d.idViaje + ' (si se cargó hace poco, se reintenta).');
  const valores = mapViaje(d);
  valores['ID VIAJE'] = d.idViaje;
  const rango = u.hoja.getRange(u.fila, 1, 1, u.titulos.length);
  const formulas = rango.getFormulas()[0];
  const actual = rango.getValues()[0];
  let cambio = false;
  Object.keys(valores).forEach(function (k) {
    const c = u.titulos.indexOf(normHeader_(k));
    if (c < 0 || formulas[c]) return;
    const nuevo = valores[k] === undefined || valores[k] === null ? '' : valores[k];
    if (actual[c] instanceof Date && nuevo instanceof Date ? actual[c].getTime() === nuevo.getTime() : actual[c] === nuevo) return;
    actual[c] = nuevo; cambio = true;
  });
  if (!cambio) return;
  // Se escribe solo lo que no es fórmula, celda por celda contigua, para no pisar fórmulas de la fila.
  for (let c = 0; c < actual.length; c++) {
    if (formulas[c]) continue;
    let fin = c;
    while (fin + 1 < actual.length && !formulas[fin + 1]) fin++;
    u.hoja.getRange(u.fila, c + 1, 1, fin - c + 1).setValues([actual.slice(c, fin + 1)]);
    c = fin;
  }
}

/** Borra la fila del viaje. Si ya no está, no hay nada que hacer. */
function borrarViajeEnPlanilla_(d) {
  if (!d.idViaje) throw new Error('viajeBorrar sin ID de viaje.');
  const u = ubicarViaje_(d.idViaje);
  if (u.fila) u.hoja.deleteRow(u.fila);
}
