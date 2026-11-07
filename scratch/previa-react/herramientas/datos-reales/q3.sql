\pset format unaligned
\pset tuples_only on
select json_build_object(
  'proyecto', to_jsonb(pd) - 'trazado' - 'precios_referencia' - 'escenarios_calculados' - 'firma_entradas' - 'uuid',
  'parcela', (select json_build_object('nombre', p.nombre, 'area_m2', p.area_m2, 'perimetro_m', p.perimetro_m, 'ciclo_riego', p.ciclo_riego, 'criterio_riego', p.criterio_riego,
      'longitud_tuberia_m', p.longitud_tuberia_m, 'diametro_tuberia_pulg', p.diametro_tuberia_pulg, 'separacion_cintas_m', p.separacion_cintas_m, 'separacion_goteros_m', p.separacion_goteros_m,
      'fecha_siembra', p.fecha_siembra, 'estado_parcela', p.estado_parcela, 'pozo_existente', p.pozo_existente,
      'cultivo', (select to_jsonb(c) from parcelas.cultivo c where c.id = p.cultivo_id),
      'municipio', (select m.nomgeo from gis.municipio m where m.id = p.municipio_id),
      'textura', (select t.nombre from parcelas.textura_suelo t where t.id = p.textura_suelo_id),
      'geojson', ST_AsGeoJSON(ST_Transform(p.geom, 4326), 6)::json)
    from parcelas.parcela p where p.id = pd.parcela_id),
  'meses', (select json_agg(to_jsonb(r) - 'id' - 'proyecto_id' - 'created_at' order by r.mes) from calculos.resultado_calculo r where r.proyecto_id = pd.id),
  'productos', (select json_agg(to_jsonb(pp)) from calculos.proyecto_producto pp where pp.proyecto_id = pd.id)
)
from calculos.proyecto_dimensionamiento pd
where pd.deleted_at is null and pd.potencia_fv_kwp is not null
order by pd.updated_at desc
limit 1;
