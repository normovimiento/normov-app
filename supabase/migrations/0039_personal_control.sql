-- Personal: marca de "controlado" en lo que le corresponde a cada uno cada viernes. Requiere 0037.
-- Se puede correr más de una vez.
alter table liquidaciones add column if not exists controlado boolean not null default false;
