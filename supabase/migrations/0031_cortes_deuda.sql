-- Cobros y pagos: "liberar deuda" hasta una fecha. Requiere 0029. Todo o nada.
--
-- Un corte dice "lo anterior a esta fecha (inclusive) ya está saldado" para un cliente, una cantera o para todos.
-- Los viajes de esas fechas que no se certificaron (cobro) o no se liquidaron (pago) dejan de aparecer en Cobros y pagos.
-- No borra ni modifica viajes, certificados ni movimientos: se puede deshacer anulando el corte.
-- Sirve para arrancar con la sección cuando lo viejo ya se cobró o pagó por fuera, o para olvidar deuda ya saldada.
-- Permisos: cortes de cobro = Certificados; cortes de pago = Saldos de proveedores (ver para leer, cargar para crear y deshacer).

begin;

do $$
begin
  if to_regclass('public.liquidaciones_proveedor') is null then
    raise exception 'Falta correr antes 0029_liquidaciones_proveedor.sql.';
  end if;
end $$;

create table cortes_deuda (
  id          uuid primary key default gen_random_uuid(),
  tipo        text not null check (tipo in ('cobro', 'pago')),
  -- cobro: id del cliente · pago: nombre de la cantera tal como figura en los viajes · null: todos
  clave       text,
  nombre      text,                    -- para mostrar (razón social o cantera); null = todos
  hasta       date not null,
  viajes      integer,                 -- cuántos viajes se liberaron al crearlo (informativo)
  importe     numeric(14,2),           -- importe o costo de esos viajes (informativo)
  nota        text,
  autor       text,
  creado_por  uuid references profiles on delete set null,
  creado      timestamptz not null default now(),
  anulado     boolean not null default false,
  anulado_en  timestamptz
);
create index cortes_deuda_idx on cortes_deuda (tipo, clave) where not anulado;

alter table cortes_deuda enable row level security;

create function modulo_corte(p_tipo text) returns modulo_app
language sql immutable as $$ select (case p_tipo when 'cobro' then 'certificados' else 'proveedores' end)::modulo_app $$;

create policy cortes_sel on cortes_deuda for select using ((select puede_ver(modulo_corte(tipo))));
create policy cortes_ins on cortes_deuda for insert with check ((select puede_editar(modulo_corte(tipo))) and not anulado);
-- Solo se "deshace" (se anula); no se borra, para que quede registro de quién liberó qué.
create policy cortes_upd on cortes_deuda for update using ((select puede_editar(modulo_corte(tipo)))) with check ((select puede_editar(modulo_corte(tipo))));

-- Un corte anulado no se vuelve a activar, y fuera de anularlo no se cambia nada.
create function cortes_guard() returns trigger language plpgsql as $$
begin
  if old.anulado then raise exception 'Ese corte ya estaba deshecho.'; end if;
  if (new.tipo, new.clave, new.hasta) is distinct from (old.tipo, old.clave, old.hasta) then
    raise exception 'Un corte no se modifica: deshacelo y creá otro.';
  end if;
  if new.anulado then new.anulado_en = now(); end if;
  return new;
end $$;
create trigger cortes_guard_upd before update on cortes_deuda for each row execute function cortes_guard();

commit;
