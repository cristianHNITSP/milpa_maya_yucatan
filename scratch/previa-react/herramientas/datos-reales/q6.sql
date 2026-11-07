\pset format unaligned
\pset tuples_only on
select json_build_object('bomba',(select to_jsonb(b) from catalogo.bomba b where id=203),'panel',(select to_jsonb(s) from catalogo.panel_solar s where id=124),'ctrl',(select to_jsonb(c) from catalogo.controlador c where id=(select producto_id from calculos.proyecto_producto where proyecto_id=1508724 and categoria='controladores')));
