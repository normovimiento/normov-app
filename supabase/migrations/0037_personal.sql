-- Personal: empleados, la liquidación de cada viernes y los adelantos. Solo administradores (ver y cargar).
-- Es un registro interno: la app no mueve plata. Requiere 0001. Todo o nada.
begin;

create table empleados (
  id        uuid primary key default gen_random_uuid(),
  nombre    text not null check (btrim(nombre) <> ''),
  puesto    text,
  tipo      text not null default 'fijo' check (tipo in ('fijo', 'variable')),
  semanal   numeric(14,2) not null default 0 check (semanal >= 0),
  conceptos jsonb not null default '[]'::jsonb,   -- habituales: [{concepto, precio}]
  alias     text,
  cbu       text,
  titular   text,
  notas     text,
  activo    boolean not null default true,
  orden     integer not null default 100,
  creado    timestamptz not null default now()
);
create unique index empleados_nombre_uq on empleados (upper(btrim(nombre)));

create table liquidaciones (
  id            uuid primary key default gen_random_uuid(),
  empleado_id   uuid not null references empleados on delete restrict,
  viernes       date not null check (extract(dow from viernes) = 5),   -- día de pago
  items         jsonb not null default '[]'::jsonb,                    -- [{concepto, cantidad, precio}]
  total         numeric(14,2) not null default 0,
  adelanto_desc numeric(14,2) not null default 0 check (adelanto_desc >= 0),
  pagado        numeric(14,2) not null default 0 check (pagado >= 0),
  medio         text,
  pagado_el     date,
  nota          text,
  autor         text,
  creado        timestamptz not null default now(),
  unique (empleado_id, viernes),
  check (adelanto_desc <= total)
);
create index liquidaciones_viernes_idx on liquidaciones (viernes);

create table adelantos (
  id          uuid primary key default gen_random_uuid(),
  empleado_id uuid not null references empleados on delete restrict,
  fecha       date not null,
  importe     numeric(14,2) not null check (importe > 0),
  nota        text,
  autor       text,
  creado      timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['empleados', 'liquidaciones', 'adelantos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for all to authenticated using ((select rol_actual()) = ''admin'') with check ((select rol_actual()) = ''admin'')', t || '_admin', t);
  end loop;
end $$;

commit;
