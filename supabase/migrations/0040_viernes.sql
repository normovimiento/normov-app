-- Sección "Viernes": lo que se decide cobrar y pagar cada viernes (certificados, canteras y otros). Solo administradores.
-- Los sueldos salen de Personal (0037). Es un registro: la app no mueve plata. Se puede correr más de una vez.
create table if not exists viernes_items (
  id      uuid primary key default gen_random_uuid(),
  viernes date not null check (extract(dow from viernes) = 5),
  tipo    text not null check (tipo in ('cobro', 'cantera', 'otro')),
  clave   text not null check (btrim(clave) <> ''),     -- certificado (cobro), cantera o concepto
  importe numeric(14,2) not null default 0 check (importe >= 0),
  hecho   boolean not null default false,               -- ya pagado
  autor   text,
  creado  timestamptz not null default now(),
  unique (viernes, tipo, clave)
);
alter table viernes_items enable row level security;
drop policy if exists viernes_items_admin on viernes_items;
create policy viernes_items_admin on viernes_items for all to authenticated
  using ((select rol_actual()) = 'admin') with check ((select rol_actual()) = 'admin');
