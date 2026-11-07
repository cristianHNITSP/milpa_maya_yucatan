\pset format unaligned
\pset tuples_only on
select json_build_object('b',(select json_agg(to_jsonb(b)) from (select * from catalogo.bomba where deleted_at is null order by id limit 3) b),'p',(select json_agg(to_jsonb(s)) from (select * from catalogo.panel_solar where deleted_at is null order by id limit 2) s),'c',(select json_agg(to_jsonb(c)) from (select * from catalogo.controlador where deleted_at is null order by id limit 2) c),'k',(select json_agg(to_jsonb(k)) from (select * from catalogo.producto_candidato order by id desc limit 2) k));
