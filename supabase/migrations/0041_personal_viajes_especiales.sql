-- Personal: unidades de pago para los viajes que tienen precio propio (asfalto a Trancas–Lules y Tafí del Valle). Requiere 0038.
-- Se puede correr más de una vez. Los precios se cambian después desde "Unidades y precios".
insert into tarifas (nombre, orden) values ('Viaje Trancas Lules', 60), ('Viaje Tafí del Valle', 70) on conflict do nothing;
insert into tarifa_precios (tarifa_id, desde, precio)
  select t.id, date '2026-01-01', 90000 from tarifas t
  where t.nombre in ('Viaje Trancas Lules', 'Viaje Tafí del Valle') and not exists (select 1 from tarifa_precios p where p.tarifa_id = t.id);
