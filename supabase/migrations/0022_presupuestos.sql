-- Presupuestos, paso 2 de 2. Requiere haber corrido 0021. Todo o nada.
--
-- Presupuestos que NORMOV le pasa a clientes / obras, cargados desde la app (no vienen de la planilla).
--   · El archivo (PDF o foto) va al bucket "adjuntos", carpeta presupuestos/: los permisos del bucket ya salen
--     del módulo (ver puede_ver_carpeta / puede_editar_carpeta en 0006), así que no hace falta otra política.
--   · El resumen (ítems principales y condiciones) se escribe a mano al cargarlo.
--   · La vigencia (vigente / por vencer / vencido) no se guarda: se calcula contra la fecha de hoy (ver lib/presupuestos.ts).
--   · resultado: pendiente / aceptado / rechazado, para el seguimiento.

begin;

do $$
begin
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'modulo_app' and e.enumlabel = 'presupuestos') then
    raise exception 'Falta correr antes 0021_modulo_presupuestos.sql. Ejecutala y después volvé a correr esta (0022).';
  end if;
end $$;

create table presupuestos (
  id             uuid primary key default gen_random_uuid(),
  numero         bigint generated always as identity unique,
  cliente        text not null check (length(btrim(cliente)) > 0),
  obra           text,
  fecha          date not null,
  vence          date not null,
  monto          numeric(14,2) not null check (monto >= 0),
  con_iva        boolean not null default true,
  items          text,            -- materiales / ítems principales
  condiciones    text,            -- forma de pago, plazos, flete, etc.
  observaciones  text,
  resultado      text not null default 'pendiente' check (resultado in ('pendiente', 'aceptado', 'rechazado')),
  resultado_fecha date,
  archivo_path   text check (archivo_path is null or archivo_path like 'presupuestos/%'),
  creado_por     uuid references profiles on delete set null,
  autor          text,
  creado         timestamptz not null default now(),
  actualizado    timestamptz not null default now(),
  check (vence >= fecha)
);
create index presupuestos_vence_idx on presupuestos (vence);
create index presupuestos_fecha_idx on presupuestos (fecha);

create function presupuestos_touch() returns trigger language plpgsql as $$
begin
  new.actualizado = now();
  return new;
end $$;
create trigger presupuestos_touch_upd before update on presupuestos for each row execute function presupuestos_touch();

alter table presupuestos enable row level security;
create policy presupuestos_sel on presupuestos for select using ((select puede_ver('presupuestos'::modulo_app)));
create policy presupuestos_ins on presupuestos for insert with check ((select puede_editar('presupuestos'::modulo_app)));
create policy presupuestos_upd on presupuestos for update using ((select puede_editar('presupuestos'::modulo_app))) with check ((select puede_editar('presupuestos'::modulo_app)));
create policy presupuestos_del on presupuestos for delete using ((select puede_editar('presupuestos'::modulo_app)));

commit;
