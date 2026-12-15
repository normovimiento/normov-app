-- Frentes de obra, paso 2 de 2. Requiere haber corrido 0032. Todo o nada.
--
-- Los frentes (obras) y sus hojas (Avance, Equipos, Pendientes, Viajes, Horas, Movimientos, Paradas, Documentos)
-- vienen de la planilla "Proyectos NORMOV" por el sync (apps-script/sync-frentes.gs.js). La planilla es la fuente:
-- cada sync pisa estas dos tablas. Lo único que se carga desde la app son los archivos (frente_archivos), que
-- van al bucket "adjuntos", carpeta frentes/: los permisos salen del módulo (ver puede_ver_carpeta en 0006).

begin;

do $$
begin
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'modulo_app' and e.enumlabel = 'frentes') then
    raise exception 'Falta correr antes 0032_modulo_frentes.sql. Ejecutala y después volvé a correr esta (0033).';
  end if;
end $$;

create table frentes (
  id          text primary key,           -- columna ID de la hoja Proyectos
  nombre      text not null,
  estado      text,
  rubro       text,
  cliente     text,
  datos       jsonb not null,             -- la fila completa, ya interpretada (ver lib/frentes.ts)
  actualizado timestamptz not null default now()
);

create table frente_filas (
  frente_id text not null references frentes on delete cascade,
  hoja      text not null check (hoja in ('avance','equipos','pendientes','viajes','horas','movimientos','paradas','documentos')),
  n         int  not null,                -- posición dentro de (frente, hoja): permite actualizar sin borrar todo
  datos     jsonb not null,
  primary key (frente_id, hoja, n)
);

create table frente_archivos (
  id         uuid primary key default gen_random_uuid(),
  frente_id  text not null references frentes on delete cascade,
  tipo       text not null,
  nombre     text not null check (length(btrim(nombre)) > 0),
  path       text not null check (path like 'frentes/%'),
  notas      text,
  creado_por uuid references profiles on delete set null,
  autor      text,
  creado     timestamptz not null default now()
);
create index frente_archivos_frente_idx on frente_archivos (frente_id);

alter table frentes enable row level security;
alter table frente_filas enable row level security;
alter table frente_archivos enable row level security;

create policy frentes_sel on frentes for select using ((select puede_ver('frentes'::modulo_app)));
create policy frente_filas_sel on frente_filas for select using ((select puede_ver('frentes'::modulo_app)));
create policy frente_archivos_sel on frente_archivos for select using ((select puede_ver('frentes'::modulo_app)));
create policy frente_archivos_ins on frente_archivos for insert with check ((select puede_editar('frentes'::modulo_app)));
create policy frente_archivos_del on frente_archivos for delete using ((select puede_editar('frentes'::modulo_app)));

commit;
