-- Portal de clientes, paso 1 de 2: agrega el tipo de cuenta "cliente" y el estado de pedido "a_confirmar".
-- Va en un archivo aparte porque Postgres no deja usar un valor de enum nuevo dentro de la misma transacción
-- que lo crea: corré esta migración, y después la 0026. Se puede volver a correr sin problema.
alter type rol_usuario   add value if not exists 'cliente';
alter type estado_pedido add value if not exists 'a_confirmar';
