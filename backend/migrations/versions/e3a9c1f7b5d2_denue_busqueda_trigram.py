"""Búsqueda de negocios del DENUE en la base, con índice trigram.

Revision ID: e3a9c1f7b5d2
Revises: d7a4c19e6b20
Create Date: 2026-09-29

El buscador del mapa cargaba los 146 000 negocios en memoria en CADA proceso
de gunicorn (~300 MB cada uno). Con 4 procesos y un límite de 1 GiB, en
producción el kernel mataba uno cada ~4 s y otro volvía a cargar: 413
reinicios en 35 min y un núcleo al 100 % sin hacer nada útil.

Aquí la búsqueda pasa a PostgreSQL:
  · `nombre_norm`: el nombre en minúsculas y sin acentos (con espacios), para
    puntuar "alguna palabra empieza por…";
  · `nombre_busqueda`: lo mismo SIN espacios, para casar "carwash" con
    "CAR WASH";
  · un índice GIN trigram sobre `nombre_busqueda`: `LIKE '%anita%'` lo usa.
Las dos columnas las calcula la base (GENERATED … STORED), así que la carga
mensual (`scripts/denue_carga.py`) no tiene que saber que existen.
"""
from alembic import op

revision = "e3a9c1f7b5d2"
down_revision = "d7a4c19e6b20"
branch_labels = None
depends_on = None

# Acentos y eñes, en mayúscula y minúscula (translate va antes de lower para
# no depender de la configuración regional de la base).
CON = "ÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇáàäâãéèëêíìïîóòöôõúùüûñç"
SIN = "aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc"
NORM = f"lower(translate(nombre, '{CON}', '{SIN}'))"


def upgrade():
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute(
        f"ALTER TABLE gis.denue_negocio ADD COLUMN nombre_norm text GENERATED ALWAYS AS ({NORM}) STORED"
    )
    op.execute(
        "ALTER TABLE gis.denue_negocio ADD COLUMN nombre_busqueda text "
        f"GENERATED ALWAYS AS (replace({NORM}, ' ', '')) STORED"
    )
    op.execute(
        "CREATE INDEX ix_denue_negocio_busqueda_trgm ON gis.denue_negocio "
        "USING gin (nombre_busqueda gin_trgm_ops)"
    )


def downgrade():
    op.execute("DROP INDEX IF EXISTS gis.ix_denue_negocio_busqueda_trgm")
    op.execute("ALTER TABLE gis.denue_negocio DROP COLUMN IF EXISTS nombre_busqueda")
    op.execute("ALTER TABLE gis.denue_negocio DROP COLUMN IF EXISTS nombre_norm")
