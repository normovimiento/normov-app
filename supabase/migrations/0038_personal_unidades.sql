-- Personal: unidades de pago (hora oficial, viaje batea…) con historial de precios. Solo administradores.
-- Cada liquidación guarda el precio con el que se hizo: un aumento no cambia lo ya cargado. Requiere 0037.
-- Se puede correr más de una vez (no duplica nada).

create table if not exists tarifas (
  id     uuid primary key default gen_random_uuid(),
  nombre text not null check (btrim(nombre) <> ''),
  activo boolean not null default true,
  orden  integer not null default 100
);
create unique index if not exists tarifas_nombre_uq on tarifas (upper(btrim(nombre)));

create table if not exists tarifa_precios (
  tarifa_id uuid not null references tarifas on delete cascade,
  desde     date not null,
  precio    numeric(14,2) not null check (precio >= 0),
  primary key (tarifa_id, desde)
);

alter table tarifas enable row level security;
alter table tarifa_precios enable row level security;
drop policy if exists tarifas_admin on tarifas;
create policy tarifas_admin on tarifas for all to authenticated using ((select rol_actual()) = 'admin') with check ((select rol_actual()) = 'admin');
drop policy if exists tarifa_precios_admin on tarifa_precios;
create policy tarifa_precios_admin on tarifa_precios for all to authenticated using ((select rol_actual()) = 'admin') with check ((select rol_actual()) = 'admin');

insert into tarifas (nombre, orden) values
  ('Hora oficial', 10), ('Hora oficial especializado', 20), ('Viaje chico', 30), ('Viaje Tatú', 40), ('Viaje batea', 50)
  on conflict do nothing;

insert into tarifa_precios (tarifa_id, desde, precio)
  select t.id, date '2026-01-01', v.precio
  from tarifas t
  join (values ('Hora oficial', 6697), ('Hora oficial especializado', 7828), ('Viaje chico', 10000), ('Viaje Tatú', 13000), ('Viaje batea', 15000)) as v(nombre, precio)
    on v.nombre = t.nombre
  where not exists (select 1 from tarifa_precios p where p.tarifa_id = t.id);

-- Lo ya cargado se vincula a su unidad cuando el precio coincide (o es 1,5 o 2 veces ese precio en las horas y la batea)
update liquidaciones l set items = (
  select coalesce(jsonb_agg(
    case when e.id is null or x.v->>'concepto' = 'Semanal' or x.v ? 'tarifa' then x.v
         else x.v || jsonb_build_object('tarifa', e.id, 'factor', e.factor) end order by x.n), '[]'::jsonb)
  from jsonb_array_elements(l.items) with ordinality as x(v, n)
  left join (
    select t.id, p.precio * f.factor as precio, f.factor::float as factor
    from tarifas t
    join tarifa_precios p on p.tarifa_id = t.id and p.desde = date '2026-01-01'
    join (values (1.0), (1.5), (2.0)) as f(factor)
      on f.factor = 1 or t.nombre like 'Hora%' or (t.nombre = 'Viaje batea' and f.factor = 1.5)
  ) e on e.precio = (x.v->>'precio')::numeric
);

update empleados m set conceptos = (
  select coalesce(jsonb_agg(
    case when e.id is null or x.v ? 'tarifa' then x.v
         else x.v || jsonb_build_object('tarifa', e.id, 'factor', e.factor) end order by x.n), '[]'::jsonb)
  from jsonb_array_elements(m.conceptos) with ordinality as x(v, n)
  left join (
    select t.id, p.precio * f.factor as precio, f.factor::float as factor
    from tarifas t
    join tarifa_precios p on p.tarifa_id = t.id and p.desde = date '2026-01-01'
    join (values (1.0), (1.5), (2.0)) as f(factor)
      on f.factor = 1 or t.nombre like 'Hora%' or (t.nombre = 'Viaje batea' and f.factor = 1.5)
  ) e on e.precio = (x.v->>'precio')::numeric
);

-- Comprobación: tiene que mostrar 5 unidades
select count(*) as unidades_cargadas from tarifas;
