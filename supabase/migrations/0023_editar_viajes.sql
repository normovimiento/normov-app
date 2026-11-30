-- Editar y borrar viajes desde la lista de Viajes (Operaciones).
-- El cambio se guarda en la app y se deja en sheet_cola para que el Apps Script lo aplique en Planilla NORMOV 2026 › PRINCIPAL
-- (busca la fila por ID VIAJE). Mientras está pendiente, el sync no pisa el viaje con lo viejo de la planilla.
-- Se corre después de 0020. Todo o nada.

begin;

do $$
begin
  if to_regclass('public.sheet_cola') is null then
    raise exception 'Falta correr antes 0019_sheet_cola.sql y 0020_registro_certificados.sql.';
  end if;
end $$;

alter table sheet_cola drop constraint if exists sheet_cola_tipo_check;
alter table sheet_cola add constraint sheet_cola_tipo_check
  check (tipo in ('viaje', 'viajeEditar', 'viajeBorrar', 'combustible', 'proveedor', 'cheque', 'certEstado', 'cliente'));

drop policy if exists sheet_cola_insert on sheet_cola;
create policy sheet_cola_insert on sheet_cola for insert to authenticated
  with check (
    case tipo
      when 'viaje'       then puede_editar('viajes'::modulo_app)
      when 'viajeEditar' then puede_editar('viajes'::modulo_app)
      when 'viajeBorrar' then puede_editar('viajes'::modulo_app)
      when 'combustible' then puede_editar('combustible'::modulo_app)
      when 'proveedor'   then puede_editar('proveedores'::modulo_app)
      when 'cheque'      then puede_editar('cheques'::modulo_app)
      when 'certEstado'  then puede_editar('certificados'::modulo_app)
      when 'cliente'     then puede_editar('clientes'::modulo_app)
      else false
    end
  );

-- Un viaje que estuvo en un certificado anulado conserva la referencia en certificado_items: se suelta al borrar el viaje
-- (el ítem queda con su número, fecha y cantidad, como los remitos cargados a mano). Los certificados activos se protegen en la app.
alter table certificado_items drop constraint if exists certificado_items_remito_id_fkey;
alter table certificado_items add constraint certificado_items_remito_id_fkey
  foreign key (remito_id) references remitos (id) on delete set null;

commit;
