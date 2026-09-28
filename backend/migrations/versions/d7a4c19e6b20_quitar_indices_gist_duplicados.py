"""Quita los índices GiST duplicados.

Revision ID: d7a4c19e6b20
Revises: c5f2d8e1a930
Create Date: 2026-09-27

Cada columna geométrica tenía DOS índices GiST idénticos: el `idx_<tabla>_<col>`
que GeoAlchemy2 crea solo al crear la tabla, y un `ix_…` declarado a mano en
las migraciones (0001_initial_schema, b6d2e83a41c7_denue_local). Postgres usa
uno u otro para leer, pero MANTIENE los dos en cada escritura — en
`gis.denue_negocio` son 146 000 filas — sin ninguna consulta que gane nada.
Se quitan los `ix_` duplicados y se conservan los automáticos. Solo donde el
automático existe: `parcela_celda.geom` (spatial_index=False, ver el modelo)
se queda con el suyo.
"""
from alembic import op

revision = "d7a4c19e6b20"
down_revision = "c5f2d8e1a930"
branch_labels = None
depends_on = None

# (esquema, tabla, columna, índice a quitar, índice que se queda)
DUPLICADOS = [
    ("gis", "denue_negocio", "punto", "ix_denue_negocio_punto", "idx_denue_negocio_punto"),
    ("gis", "estado", "geom", "ix_estado_geom", "idx_estado_geom"),
    ("gis", "estado", "centroide", "ix_estado_centroide", "idx_estado_centroide"),
    ("gis", "evaporacion_municipio", "ubicacion", "ix_evaporacion_ubicacion", "idx_evaporacion_municipio_ubicacion"),
    ("gis", "irradiacion_municipio", "ubicacion", "ix_irradiacion_ubicacion", "idx_irradiacion_municipio_ubicacion"),
    ("gis", "municipio", "centroide", "ix_municipio_centroide", "idx_municipio_centroide"),
    ("gis", "municipio", "geom", "ix_municipio_geom", "idx_municipio_geom"),
    ("gis", "pais", "geom", "ix_pais_geom", "idx_pais_geom"),
    ("gis", "pozo", "ubicacion", "ix_pozo_ubicacion", "idx_pozo_ubicacion"),
    ("parcelas", "parcela", "centroide", "ix_parcela_centroide", "idx_parcela_centroide"),
    ("parcelas", "parcela", "geom", "ix_parcela_geom", "idx_parcela_geom"),
]


def upgrade():
    for esquema, _tabla, _col, quitar, queda in DUPLICADOS:
        # Solo si el que se queda existe: nunca dejar una columna sin índice.
        op.execute(f"""
            DO $$ BEGIN
              IF to_regclass('{esquema}.{queda}') IS NOT NULL THEN
                EXECUTE 'DROP INDEX IF EXISTS {esquema}.{quitar}';
              END IF;
            END $$;
        """)


def downgrade():
    for esquema, tabla, col, quitar, _queda in DUPLICADOS:
        op.execute(f"CREATE INDEX IF NOT EXISTS {quitar} ON {esquema}.{tabla} USING gist ({col})")
