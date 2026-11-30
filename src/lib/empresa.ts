/** Datos públicos de la empresa para la página /home. Completá lo que quieras mostrar: lo que quede vacío no se muestra. */
export const EMPRESA = {
  nombre: 'NOR MOV',
  razonSocial: 'Nor Movimiento SAS',
  /** Frase corta bajo el título. */
  bajada: 'Transporte y provisión de materiales para obras.',
  /** Solo números con código de país, sin + ni espacios (ej: 5493810000000). Si está vacío no se muestra el botón de WhatsApp. */
  whatsapp: '',
  email: '',
  telefono: '',
  zona: '',
};

/** Datos fiscales y de contacto para los documentos que se mandan a clientes (PDF de presupuestos).
 *  Van aparte de EMPRESA para no publicarlos en la página /home sin querer. */
export const DATOS_FISCALES = {
  razonSocial: 'Nor Movimiento SAS',
  cuit: '30-71845370-0',
  condicionIva: 'IVA Responsable Inscripto',
  direccion: 'Av. Presidente Perón 2500 3C, Yerba Buena, Tucumán',
  telefono: '+54 9 381 577-7302',
  email: 'normovimientos@gmail.com',
};
