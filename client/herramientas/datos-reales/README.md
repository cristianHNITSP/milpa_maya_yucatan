# Datos reales de la previa

Regenera `src/simdes/reales.js` con los datos de simdes-db. Las consultas solo leen.

1. Corre cada `q*.sql` contra la base:
   `docker exec -i simdes-db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < q1.sql`
2. Guarda las salidas JSON en `proyecto.json`, `real.json` y `catalogo-real.json`.
3. `python3 generar-reales.py`
