\x on
select column_name, data_type from information_schema.columns where table_schema='calculos' and table_name='resultado_calculo' order by ordinal_position;
select column_name, data_type from information_schema.columns where table_schema='calculos' and table_name='proyecto_dimensionamiento' order by ordinal_position;
select column_name, data_type from information_schema.columns where table_schema='parcelas' and table_name='parcela' order by ordinal_position;
