/* Instalar como archivo nuevo ("app-a-frentes") en el proyecto de Apps Script de la planilla "Proyectos NORMOV"
   (el MISMO donde ya están _comun y sync-frentes). Es el sentido contrario del sync: lo que se carga en la app
   se escribe en la planilla, que sigue siendo la fuente.

     horas → Proyectos NORMOV › Horas   (una fila por máquina: Fecha, ID proyecto, Proyecto, Equipo, Horas, Operador, Certificado vacío, Observaciones)

   Pide a la app (GET SYNC_URL + "/cola?destino=frentes") las cargas pendientes, las escribe y avisa cuáles salieron bien (POST).
   Después reenvía la planilla a la app (sincronizarFrentes) para que las horas aparezcan enseguida.

   Configuración: las mismas Propiedades del script que el sync (SYNC_URL = https://tu-dominio/api/sync y SYNC_SECRET).
   Activador: función  llevarCargasDeLaAppAFrentes  cada 5 minutos (reloj → Agregar activador → Basado en tiempo). */

function llevarCargasDeLaAppAFrentes() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return; // otra corrida está escribiendo: la próxima lo agarra
  try {
    const props = PropertiesService.getScriptProperties();
    const url = props.getProperty('SYNC_URL'), secreto = props.getProperty('SYNC_SECRET');
    if (!url || !secreto) throw new Error('Faltan SYNC_URL o SYNC_SECRET en Propiedades del script.');
    const cola = url.replace(/\/+$/, '') + '/cola';
    const cabecera = { Authorization: 'Bearer ' + secreto };

    const res = UrlFetchApp.fetch(cola + '?destino=frentes', { method: 'get', headers: cabecera, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('La app respondió ' + res.getResponseCode() + ': ' + res.getContentText());
    const filas = JSON.parse(res.getContentText()).filas || [];
    if (!filas.length) return;

    // Ids ya escritos cuyo aviso a la app falló: se vuelven a avisar, pero NO se vuelven a escribir.
    const escritas = JSON.parse(props.getProperty('COLA_FRENTES_ESCRITAS') || '[]');
    const ok = [], errores = [];
    let nuevas = 0;
    filas.forEach(function (f) {
      if (escritas.indexOf(f.id) !== -1) { ok.push(f.id); return; }
      try {
        escribirCargaFrente_(f.tipo, f.datos || {});
        ok.push(f.id); escritas.push(f.id); nuevas++;
        props.setProperty('COLA_FRENTES_ESCRITAS', JSON.stringify(escritas.slice(-200)));
      } catch (e) { errores.push({ id: f.id, error: String(e && e.message || e) }); }
    });

    const aviso = UrlFetchApp.fetch(cola, {
      method: 'post', contentType: 'application/json', headers: cabecera,
      payload: JSON.stringify({ ok: ok, errores: errores }), muteHttpExceptions: true,
    });
    if (aviso.getResponseCode() !== 200) {
      throw new Error('Se escribieron ' + ok.length + ' filas pero la app no confirmó (' + aviso.getResponseCode() + '): ' + aviso.getContentText());
    }
    if (errores.length) avisarError_('app-a-frentes', errores.length + ' cargas no se pudieron escribir:\n' + errores.map(function (e) { return '#' + e.id + ' ' + e.error; }).join('\n'));
    // Lo recién escrito vuelve a la app sin esperar al próximo disparador
    if (nuevas) { try { sincronizarFrentes(); } catch (e) { /* lo hará el disparador */ } }
  } finally {
    lock.releaseLock();
  }
}

function escribirCargaFrente_(tipo, d) {
  if (tipo === 'horas') return escribirHoras_(d);
  throw new Error('tipo desconocido: ' + tipo);
}

const normTitulo_ = function (s) { return String(s == null ? '' : s).trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' '); };

/** Agrega una fila a la hoja Horas, ubicando las columnas por su título (así no importa el orden). */
function escribirHoras_(d) {
  if (!d.frenteId || !d.fecha || !d.equipo || !(Number(d.horas) > 0)) throw new Error('Parte de horas incompleto.');
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Horas');
  if (!hoja) throw new Error('No se encontró la hoja Horas.');
  const titulos = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0].map(normTitulo_);
  const col = function (n) { return titulos.indexOf(n); };
  const cFecha = col('fecha'), cId = col('id proyecto'), cEq = col('equipo'), cHs = col('horas');
  if (cFecha < 0 || cId < 0 || cEq < 0 || cHs < 0) throw new Error('La hoja Horas no tiene las columnas Fecha, ID proyecto, Equipo y Horas.');
  const cProy = col('proyecto'), cOp = col('operador'), cObs = col('observaciones');

  const fila = hoja.getLastRow() + 1;
  const partes = String(d.fecha).split('-').map(Number);
  const valores = new Array(titulos.length).fill('');
  valores[cFecha] = new Date(partes[0], partes[1] - 1, partes[2]);
  valores[cId] = d.frenteId;
  valores[cEq] = d.equipo;
  valores[cHs] = Number(d.horas);
  if (cOp >= 0) valores[cOp] = d.operador || '';
  if (cObs >= 0) valores[cObs] = d.observaciones || '';
  hoja.getRange(fila, 1, 1, titulos.length).setValues([valores]);
  // El nombre del proyecto es una fórmula, como en las filas cargadas a mano
  if (cProy >= 0) {
    const letra = String.fromCharCode(65 + cId); // columna del ID (las hojas de esta planilla tienen pocas columnas)
    hoja.getRange(fila, cProy + 1).setFormula('=IFERROR(VLOOKUP(' + letra + fila + ',Proyectos!$A:$B,2,FALSE),"")');
  }
  hoja.getRange(fila, cFecha + 1).setNumberFormat('dd/mm/yyyy');
}
