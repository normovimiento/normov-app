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
     certificado → Planilla NORMOV 2026 › REGISTRO CERTIFICADOS + CERT_ITEMS + ESTADO / CERTIFICADO N° de sus viajes en PRINCIPAL
                   (con el próximo N° de la planilla; la app renumera su certificado con ese N°)
     certEstado  → Planilla NORMOV 2026 › REGISTRO CERTIFICADOS (aprobar / anular; aprobar carga el Debe en NORMOV Diego › Cta Cte Clientes)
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
    // N° que la planilla les dio a los certificados publicados desde la app ({ idCola: numero }), para volver a avisarlo.
    const numerosDados = JSON.parse(props.getProperty('COLA_NUMEROS') || '{}');
    const ok = [], errores = [], numeros = [];
    filas.forEach(function (f) {
      if (escritas.indexOf(f.id) !== -1) {
        ok.push(f.id);
        if (numerosDados[f.id]) numeros.push({ id: f.id, numero: numerosDados[f.id] });
        return;
      }
      try {
        const r = escribirCargaDeLaApp_(f.tipo, f.datos || {});
        ok.push(f.id); escritas.push(f.id);
        if (r && r.numero) {
          numeros.push({ id: f.id, numero: r.numero });
          numerosDados[f.id] = r.numero;
          const claves = Object.keys(numerosDados);
          claves.slice(0, Math.max(0, claves.length - 100)).forEach(function (k) { delete numerosDados[k]; });
          props.setProperty('COLA_NUMEROS', JSON.stringify(numerosDados));
        }
        props.setProperty('COLA_ESCRITAS', JSON.stringify(escritas.slice(-200)));
      }
      catch (e) { errores.push({ id: f.id, error: String(e && e.message || e) }); }
    });

    const aviso = UrlFetchApp.fetch(cola, {
      method: 'post', contentType: 'application/json', headers: cabecera,
      payload: JSON.stringify({ ok: ok, errores: errores, numeros: numeros }), muteHttpExceptions: true,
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
  // Certificado armado en la app: se emite en la planilla como si fuera del tablero (devuelve { numero }).
  if (tipo === 'certificado') return publicarCertificadoDeLaApp_(d);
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

// ───────────── certificado armado en la app ─────────────
const ESTADO_EMITIDO_ = 'Pendiente de aprobación';
const certTexto_ = function (n) { return ('0000' + n).slice(-4); };
const fechaDe_ = function (iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : '';
};

/** Hoja con encabezados en la fila 1: sus títulos normalizados. */
function titulosDe_(hoja) {
  return hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0].map(normHeader_);
}

/** Agrega filas al final de la hoja poniendo cada valor bajo su título ({ 'TITULO NORMALIZADO': valor }). */
function agregarFilas_(hoja, titulos, filas) {
  if (!filas.length) return;
  const datos = filas.map(function (v) { return titulos.map(function (t) { return v[t] === undefined ? '' : v[t]; }); });
  hoja.getRange(hoja.getLastRow() + 1, 1, datos.length, titulos.length).setValues(datos);
}

/** Emite en la planilla un certificado armado en la app: REGISTRO CERTIFICADOS (con Ref = id de la app), CERT_ITEMS y
 *  ESTADO / CERTIFICADO N° de sus viajes en PRINCIPAL. Toma el próximo N° de la planilla. Si se reintenta, no lo duplica. */
function publicarCertificadoDeLaApp_(d) {
  if (!d.certId) throw new Error('certificado sin id de la app.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const reg = ss.getSheetByName('REGISTRO CERTIFICADOS'), its = ss.getSheetByName('CERT_ITEMS');
  if (!reg || !its) throw new Error('No se encontraron las hojas REGISTRO CERTIFICADOS y CERT_ITEMS.');
  const tReg = titulosDe_(reg), tIts = titulosDe_(its);
  const cNum = tReg.indexOf('N°'), cRef = tReg.indexOf('REF');
  if (cNum < 0 || cRef < 0) throw new Error('REGISTRO CERTIFICADOS no tiene las columnas N° y Ref.');
  const items = d.items || [];

  // ¿Ya se escribió en una corrida anterior? Entonces se completa lo que falte con ese mismo N°.
  const registro = reg.getLastRow() > 1 ? reg.getRange(2, 1, reg.getLastRow() - 1, tReg.length).getValues() : [];
  let numero = 0, maximo = 0;
  registro.forEach(function (f) {
    const n = Number(f[cNum]) || 0;
    if (n > maximo) maximo = n;
    if (String(f[cRef]).trim() === d.certId) numero = n;
  });
  const yaEstaba = numero > 0;
  if (!yaEstaba) numero = maximo + 1;
  const texto = certTexto_(numero);

  // Viajes en PRINCIPAL: un viaje que ya está en otro certificado vigente de la planilla frena todo (no se emite repetido).
  const viajes = marcarViajes_(items, texto, true);

  if (!yaEstaba) {
    const fila = {};
    fila['N°'] = numero; fila['FECHA EMISION'] = fechaDe_(d.emision); fila['CLIENTE'] = d.cliente; fila['BUSCADO POR'] = 'Razón social';
    fila['DESDE'] = fechaDe_(d.desde); fila['HASTA'] = fechaDe_(d.hasta); fila['UNIDAD'] = d.unidad; fila['CON IVA'] = 'No';
    fila['NETO VIAJES'] = d.neto; fila['IVA'] = 0; fila['ADICIONALES'] = 0; fila['TOTAL'] = d.total;
    fila['VIAJES'] = d.viajes; fila['CANTIDAD'] = d.cantidad; fila['ESTADO'] = ESTADO_EMITIDO_; fila['ORIGEN'] = 'App';
    fila['CARGO'] = d.autor || ''; fila['REF'] = d.certId;
    fila['REMITOS'] = items.map(function (i) { return i.remito || 0; }).join(', ');
    fila['OBSERVACIONES'] = 'Emitido desde la app (N° provisorio ' + d.numeroApp + ')';
    agregarFilas_(reg, tReg, [fila]);
  }

  // CERT_ITEMS: solo si todavía no tiene filas con este N°.
  const cItN = tIts.indexOf('N°');
  const yaItems = its.getLastRow() > 1 && its.getRange(2, cItN + 1, its.getLastRow() - 1, 1).getValues()
    .some(function (f) { return Number(f[0]) === numero; });
  if (!yaItems) {
    agregarFilas_(its, tIts, items.map(function (i) {
      const f = {};
      f['N°'] = numero; f['ID VIAJE'] = i.idViaje || ''; f['FECHA'] = fechaDe_(i.fecha); f['REMITO'] = i.remito || '';
      f['OBRA'] = i.obra || ''; f['MATERIAL'] = i.material || ''; f['CANTIDAD'] = i.cantidad; f['UNIDAD'] = i.unidad;
      f['PRECIO'] = i.precio; f['IMPORTE'] = i.importe; f['ORIGEN'] = 'app'; f['RAZON SOCIAL'] = i.razon || '';
      return f;
    }));
  }

  viajes.escribir();
  return { numero: numero };
}

/** Busca en PRINCIPAL los viajes del certificado (por ID VIAJE). Con controlar, frena si alguno ya está en OTRO certificado
 *  vigente. Devuelve { escribir() } que les pone ESTADO = Pendiente de aprobación y CERTIFICADO N° = texto. */
function marcarViajes_(items, texto, controlar) {
  const ids = items.map(function (i) { return String(i.idViaje || '').trim().toUpperCase(); }).filter(String);
  if (!ids.length) return { escribir: function () {} };
  const u = ubicarViaje_(ids[0]); // da la hoja y la fila de títulos
  const cId = u.titulos.indexOf('ID VIAJE'), cEst = u.titulos.indexOf('ESTADO'), cCert = u.titulos.indexOf('CERTIFICADO N°');
  if (cEst < 0 || cCert < 0) throw new Error('PRINCIPAL no tiene las columnas ESTADO y CERTIFICADO N°.');
  const ultFila = u.hoja.getLastRow();
  let filaH = 1;
  const arriba = u.hoja.getRange(1, cId + 1, Math.min(15, ultFila), 1).getValues();
  for (let i = 0; i < arriba.length; i++) { if (normHeader_(arriba[i][0]) === 'ID VIAJE') { filaH = i + 1; break; } }
  const desde = filaH + 1, n = ultFila - filaH;
  const col = function (c) { return n > 0 ? u.hoja.getRange(desde, c + 1, n, 1).getValues() : []; };
  const vIds = col(cId), vCert = col(cCert), vEst = col(cEst);
  const filas = [], faltan = [], ocupados = [];
  ids.forEach(function (id) {
    let fila = -1;
    for (let i = vIds.length - 1; i >= 0; i--) { if (String(vIds[i][0]).trim().toUpperCase() === id) { fila = i; break; } }
    if (fila < 0) { faltan.push(id); return; }
    const otro = String(vCert[fila][0] || '').trim();
    // un viaje de un certificado anulado vuelve a Realizado: ese N° viejo no cuenta
    const libre = /^(REALIZADO|SIN REMITO|)$/.test(normHeader_(vEst[fila][0]));
    if (controlar && otro && otro !== texto && !libre) ocupados.push(id + ' (N° ' + otro + ')');
    filas.push(desde + fila);
  });
  if (faltan.length) throw new Error('No están en PRINCIPAL los viajes ' + faltan.join(', ') + ' (si se cargaron hace poco, se reintenta).');
  if (ocupados.length) throw new Error('Viajes que ya están en otro certificado de la planilla: ' + ocupados.join(', ') + '. Anulá uno de los dos.');
  return {
    escribir: function () {
      filas.forEach(function (f) {
        u.hoja.getRange(f, cEst + 1).setValue(ESTADO_EMITIDO_);
        u.hoja.getRange(f, cCert + 1).setNumberFormat('@').setValue(texto);
      });
    },
  };
}
