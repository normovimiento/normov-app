/* Instalar como archivo nuevo en el proyecto de Apps Script de "Proyectos NORMOV" (Extensiones → Apps Script),
   junto con _comun.gs.js. Si ya hay otro script en ese proyecto, dejalo como está.
   Propiedades del script: SYNC_URL (https://TU-DOMINIO/api/sync) y SYNC_SECRET, igual que en las otras planillas.
   Después crear un disparador (ícono del reloj) para sincronizarFrentes() cada 15-30 minutos.
   La planilla manda: la app muestra lo que haya en estas hojas. Solo se mandan los datos; los archivos que se
   adjuntan desde la app quedan en la app. */
function sincronizarFrentes() {
  const sheets = leerHojas_(['Proyectos', 'Avance', 'Equipos', 'Pendientes', 'Viajes', 'Horas', 'Movimientos', 'Paradas', 'Documentos']);
  if (!sheets.Proyectos) throw new Error('No se encontró la hoja Proyectos.');
  enviar_('frentes', sheets);
}
