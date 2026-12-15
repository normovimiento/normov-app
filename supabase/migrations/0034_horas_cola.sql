-- Horas máquina cargadas desde la app: van a la cola de envío (sheet_cola) y un Apps Script instalado en la planilla
-- "Proyectos NORMOV" las escribe en la hoja Horas. La planilla sigue siendo la fuente: la app las ve cuando vuelven por el sync.
-- Requiere 0019, 0023 y 0032. Todo o nada.
begin;

do $$
begin
  if to_regclass('public.sheet_cola') is null then
    raise exception 'Falta correr antes 0019_sheet_cola.sql y 0023_editar_viajes.sql.';
  end if;
end $$;

alter table sheet_cola drop constraint if exists sheet_cola_tipo_check;
alter table sheet_cola add constraint sheet_cola_tipo_check
  check (tipo in ('viaje', 'viajeEditar', 'viajeBorrar', 'combustible', 'proveedor', 'cheque', 'certEstado', 'cliente', 'horas'));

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
      when 'horas'       then puede_editar('frentes'::modulo_app)
      else false
    end
  );

commit;
