\pset format unaligned
\pset tuples_only on
select json_build_object(
 'cultivos', (select json_agg(json_build_object('nombre', nombre, 'kc_ini', kc_inicial, 'kc_med', kc_medio, 'kc_fin', kc_final, 'ciclo', ciclo_dias, 'd', json_build_array(dias_inicial, dias_desarrollo, dias_media, dias_final), 'raiz', profundidad_raiz_m) order by id) from parcelas.cultivo where activo and deleted_at is null),
 'productos', (select json_agg(x) from (
    select pp.categoria, pp.piezas, pp.precio_unitario_mxn,
      coalesce((select to_jsonb(b) - 'id' from catalogo.bomba b where pp.categoria='bombas' and b.id=pp.producto_id),
               (select to_jsonb(s) - 'id' from catalogo.panel_solar s where pp.categoria='paneles' and s.id=pp.producto_id),
               (select to_jsonb(c) - 'id' from catalogo.controlador c where pp.categoria='controladores' and c.id=pp.producto_id)) as ficha
    from calculos.proyecto_producto pp where pp.proyecto_id = 1508724) x),
 'otros', (select json_agg(y) from (
    select pd.nombre_proyecto, pd.area_ha, pd.potencia_fv_kwp, pd.costo_total_mxn, pd.deficit_m3_dia, pd.cdt_m, pd.profundidad_pozo_m, pd.estado_proyecto,
      (select m.nomgeo from gis.municipio m join parcelas.parcela p on p.municipio_id=m.id where p.id=pd.parcela_id) municipio,
      (select c.nombre from parcelas.cultivo c join parcelas.parcela p on p.cultivo_id=c.id where p.id=pd.parcela_id) cultivo
    from calculos.proyecto_dimensionamiento pd where pd.deleted_at is null and pd.potencia_fv_kwp is not null order by pd.updated_at desc limit 8) y)
);
