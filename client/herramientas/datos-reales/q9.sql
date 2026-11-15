\pset format unaligned
\pset tuples_only on
select json_build_object(
 'bombas', (select json_agg(json_build_object('id', 'b'||id, 'tipo', 'bombas', 'nombre', marca||' '||split_part(modelo, ',', 1), 'detalle', initcap(tipo_bomba)||', '||coalesce(potencia_hp::text||' HP, ','')||'hasta '||carga_max_m||' m, '||caudal_max_m3h||' m³/h', 'precio', precio_mxn, 'riesgo', riesgo_stock) order by precio_mxn) from catalogo.bomba where deleted_at is null and activo and precio_mxn is not null),
 'paneles', (select json_agg(json_build_object('id', 'p'||id, 'tipo', 'paneles', 'nombre', marca||' '||modelo, 'detalle', potencia_w||' W, '||tipo_celda||', '||eficiencia_pct||' %', 'precio', precio_mxn, 'riesgo', riesgo_stock) order by potencia_w) from catalogo.panel_solar where deleted_at is null and activo and precio_mxn is not null),
 'controladores', (select json_agg(json_build_object('id', 'c'||id, 'tipo', 'controladores', 'nombre', marca||' '||modelo, 'detalle', initcap(tipo)||coalesce(', '||potencia_max_w||' W',''), 'precio', precio_mxn, 'riesgo', riesgo_stock) order by precio_mxn) from catalogo.controlador where deleted_at is null and activo and precio_mxn is not null),
 'tiendas', (select json_agg(json_build_object('k', tipo_producto||producto_id, 'n', n)) from (select tipo_producto, producto_id, count(*) n from catalogo.enlace_producto where deleted_at is null and activo group by 1,2) e),
 'candidatos', (select json_agg(x) from (select id, tipo_producto, producto_relacionado_id, marca, modelo, titulo_pagina, tienda, precio_mxn, en_peninsula, envia_zona_rural, reingresado, enlace_activo, descuento_pct, consulta_busqueda, encontrado_en, actualizado_en, specs_detectadas, url
     from catalogo.producto_candidato where estado = 'pendiente' and precio_mxn is not null order by en_peninsula desc, actualizado_en desc limit 12) x),
 'pendientes', (select count(*) from catalogo.producto_candidato where estado='pendiente'),
 'por_tipo', (select json_object_agg(tipo_producto, n) from (select tipo_producto, count(*) n from catalogo.producto_candidato where estado='pendiente' group by 1) t)
);
