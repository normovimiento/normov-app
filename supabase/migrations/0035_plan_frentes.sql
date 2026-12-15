-- Planeación: los frentes de obra se planifican como si fueran pedidos. Un viaje del itinerario puede ser de un pedido
-- (pedido_id + material_id, como hasta ahora) o de un frente (frente_id + el material como texto libre).
-- Requiere 0012, 0014, 0017 y 0033. Todo o nada.
begin;

do $$
begin
  if to_regclass('public.frentes') is null or to_regclass('public.plan_viajes') is null then
    raise exception 'Faltan migraciones anteriores: corré primero 0017_plan_remito.sql y 0033_frentes.sql.';
  end if;
end $$;

alter table plan_viajes add column if not exists frente_id text references frentes (id) on delete cascade;
alter table plan_viajes add column if not exists material_txt text;
alter table plan_viajes alter column pedido_id drop not null;
alter table plan_viajes alter column material_id drop not null;
alter table plan_viajes drop constraint if exists plan_viajes_origen_check;
alter table plan_viajes add constraint plan_viajes_origen_check check (
  (frente_id is null and pedido_id is not null and material_id is not null)
  or (frente_id is not null and pedido_id is null and material_id is null)
);
create index if not exists plan_viajes_frente_idx on plan_viajes (frente_id) where frente_id is not null;

-- Al cargar el viaje (remito), el de un frente solo queda vinculado y marcado como hecho: no hay pedido al que sumar.
create or replace function vincular_viaje_cargado(p_plan uuid, p_remito uuid, p_autor text) returns boolean
language plpgsql as $$
declare
  v plan_viajes%rowtype;
begin
  select * into v from plan_viajes where id = p_plan for update;
  if not found then raise exception 'El viaje del plan ya no existe.'; end if;
  if v.remito_id is not null then return false; end if;

  if v.pedido_id is not null then
    insert into pedido_remitos (remito_id, pedido_id, autor) values (p_remito, v.pedido_id, p_autor) on conflict (remito_id) do nothing;
  end if;
  update plan_viajes set remito_id = p_remito where id = p_plan;
  if not v.hecho then perform marcar_viaje_hecho(p_plan, true); end if;
  return true;
end $$;

commit;
