-- Presupuestos desglosados, como una factura: cada presupuesto tiene renglones (concepto, cantidad, precio unitario,
-- si el precio incluye IVA o no). Requiere 0022. Todo o nada.
--
--   · El IVA es 21% fijo. Un renglón "con IVA incluido" toma el precio como final; uno "sin IVA" le suma el 21%.
--   · Los importes de cada renglón y los totales del presupuesto (neto, iva, monto) los calcula la app
--     (lib/presupuestos.ts) y se guardan, para que el listado y el PDF no tengan que recalcular.
--   · presupuestos.items pasa a ser el resumen automático (los conceptos, uno por línea), para buscar en el listado.
--   · guardar_presupuesto() graba cabecera y renglones juntos: o se guarda todo o nada. Corre con los permisos
--     del usuario (RLS del módulo presupuestos).

begin;

do $$
begin
  if to_regclass('public.presupuestos') is null then
    raise exception 'Falta correr antes 0021_modulo_presupuestos.sql y 0022_presupuestos.sql.';
  end if;
end $$;

alter table presupuestos
  add column neto numeric(14,2),
  add column iva  numeric(14,2);

create table presupuesto_items (
  id             uuid primary key default gen_random_uuid(),
  presupuesto_id uuid not null references presupuestos on delete cascade,
  orden          integer not null,
  concepto       text not null check (length(btrim(concepto)) > 0),
  cantidad       numeric(14,3) not null check (cantidad > 0),
  unidad         text,
  precio         numeric(14,2) not null check (precio >= 0),   -- precio unitario, tal como se cargó
  iva_incluido   boolean not null default true,
  neto           numeric(14,2) not null,
  iva            numeric(14,2) not null,
  total          numeric(14,2) not null,
  unique (presupuesto_id, orden)
);
create index presupuesto_items_presu_idx on presupuesto_items (presupuesto_id);

alter table presupuesto_items enable row level security;
create policy presupuesto_items_sel on presupuesto_items for select using ((select puede_ver('presupuestos'::modulo_app)));
create policy presupuesto_items_ins on presupuesto_items for insert with check ((select puede_editar('presupuestos'::modulo_app)));
create policy presupuesto_items_upd on presupuesto_items for update using ((select puede_editar('presupuestos'::modulo_app))) with check ((select puede_editar('presupuestos'::modulo_app)));
create policy presupuesto_items_del on presupuesto_items for delete using ((select puede_editar('presupuestos'::modulo_app)));

-- p: cabecera (cliente, obra, fecha, vence, condiciones, observaciones, archivo_path, neto, iva, monto, items, autor)
-- p_items: [{concepto, cantidad, unidad, precio, iva_incluido, neto, iva, total}, ...] en el orden en que se muestran
-- p_id null = nuevo. Devuelve el id.
create function guardar_presupuesto(p_id uuid, p jsonb, p_items jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := p_id;
  i jsonb;
  n integer := 0;
begin
  if not puede_editar('presupuestos'::modulo_app) then raise exception 'No tenés permiso para cargar presupuestos.'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'El presupuesto tiene que tener al menos un renglón.'; end if;

  if v_id is null then
    insert into presupuestos (cliente, obra, fecha, vence, condiciones, observaciones, archivo_path, neto, iva, monto, con_iva, items, creado_por, autor)
    values (p->>'cliente', p->>'obra', (p->>'fecha')::date, (p->>'vence')::date, p->>'condiciones', p->>'observaciones', p->>'archivo_path',
            (p->>'neto')::numeric, (p->>'iva')::numeric, (p->>'monto')::numeric, true, p->>'items', auth.uid(), p->>'autor')
    returning id into v_id;
  else
    update presupuestos set
      cliente = p->>'cliente', obra = p->>'obra', fecha = (p->>'fecha')::date, vence = (p->>'vence')::date,
      condiciones = p->>'condiciones', observaciones = p->>'observaciones', archivo_path = p->>'archivo_path',
      neto = (p->>'neto')::numeric, iva = (p->>'iva')::numeric, monto = (p->>'monto')::numeric, con_iva = true, items = p->>'items'
    where id = v_id;
    if not found then raise exception 'No se encontró el presupuesto.'; end if;
    delete from presupuesto_items where presupuesto_id = v_id;
  end if;

  for i in select * from jsonb_array_elements(p_items) loop
    n := n + 1;
    insert into presupuesto_items (presupuesto_id, orden, concepto, cantidad, unidad, precio, iva_incluido, neto, iva, total)
    values (v_id, n, i->>'concepto', (i->>'cantidad')::numeric, nullif(btrim(i->>'unidad'), ''), (i->>'precio')::numeric,
            (i->>'iva_incluido')::boolean, (i->>'neto')::numeric, (i->>'iva')::numeric, (i->>'total')::numeric);
  end loop;

  return v_id;
end $$;
revoke all on function guardar_presupuesto(uuid, jsonb, jsonb) from public, anon;
grant execute on function guardar_presupuesto(uuid, jsonb, jsonb) to authenticated;

commit;
