select schemaname, tablename from pg_tables
where schemaname not in ('tiger','topology','pg_catalog','information_schema','public')
order by 1,2;
