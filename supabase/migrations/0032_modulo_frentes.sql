-- Frentes de obra, paso 1 de 2: agrega la sección "frentes" a la lista de módulos con permisos.
-- Va en un archivo aparte porque Postgres no deja usar un valor de enum nuevo dentro de la misma transacción
-- que lo crea: corré esta migración, y después la 0033.
-- Nadie la hereda: los frentes los ven los administradores y quien reciba el permiso en Usuarios.
alter type modulo_app add value if not exists 'frentes';
