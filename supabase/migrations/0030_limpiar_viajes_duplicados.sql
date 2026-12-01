-- Limpia los viajes duplicados por el sync (aparecieron desde el 26/11).
--
-- Causa: una fila de PRINCIPAL que llegaba al sync todavía sin ID VIAJE se insertaba sin id_viaje, y la base le ponía
-- uno de la app por defecto (A000075…). Cuando la planilla le asignaba su ID (V007094…), el sync no la reconocía y
-- creaba otra fila. Quedaban las dos: la A… (vieja) y la V… (la buena). El código del sync ya está corregido.
--
-- Esto borra la copia A… solo cuando hay una fila V… con el mismo remito, fecha, camión y cantidad, y la copia no está
-- en un certificado, pedido, planeación o liquidación. Idempotente: se puede correr más de una vez.
-- Es un solo bloque (todo o nada) para que funcione igual en el SQL Editor de Supabase.

do $$
declare
  borrados integer;
begin
  execute format($q$
    delete from remitos r
    where r.origen = 'planilla' and r.id_viaje like 'A%%'
      and exists (
        select 1 from remitos x
        where x.id <> r.id and x.id_viaje like 'V%%'
          and x.fecha = r.fecha and x.numero = r.numero
          and coalesce(x.camion, '') = coalesce(r.camion, '') and x.cantidad = r.cantidad
      )
      and not exists (select 1 from certificado_items ci where ci.remito_id = r.id)
      and not exists (select 1 from pedido_remitos pr where pr.remito_id = r.id)
      and not exists (select 1 from plan_viajes pv where pv.remito_id = r.id)
      %s
  $q$, case when to_regclass('public.liquidacion_items') is not null
            then 'and not exists (select 1 from liquidacion_items li where li.remito_id = r.id)' else '' end);
  get diagnostics borrados = row_count;
  raise notice 'Viajes duplicados borrados: %', borrados;
end $$;

-- Para revisar después: copias A… de la planilla que quedaron (sin gemelo exacto, o referenciadas).
-- select fecha, numero, id_viaje, camion, cantidad from remitos where origen = 'planilla' and id_viaje like 'A%' order by fecha;
