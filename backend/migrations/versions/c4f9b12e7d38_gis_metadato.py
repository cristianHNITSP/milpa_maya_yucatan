"""gis: metadato — llave/valor para el estado de las cargas de datos

Revision ID: c4f9b12e7d38
Revises: b6d2e83a41c7
Create Date: 2026-08-25 17:05:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

Nace de un fallo real: la tarea mensual `actualizar_denue` guardaba la
fecha de publicación de INEGI en un archivo dentro de `scripts/data/`, y
al correr DENTRO del contenedor —que va como `appuser` (uid 1001) sobre un
directorio del host (uid 1000)— reventaba con `Permission denied`. La
tarea habría fallado siempre, en silencio, hasta que alguien mirara los
logs.

Los otros scripts de datos (inegi_cem, osm_calles, overture_edificios)
nunca lo sufrieron porque se ejecutan A MANO desde el host. Este es el
primero que corre en Celery, así que es el primero que se topa con eso.

La salida no es pelearse con permisos de volúmenes: es que el estado viva
donde ya vive todo lo demás que hay que recordar. Una tabla llave/valor
sirve para esta y para las próximas cargas que necesiten acordarse de algo
entre corridas.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'c4f9b12e7d38'
down_revision = 'b6d2e83a41c7'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'metadato',
        sa.Column('clave', sa.String(length=80), nullable=False),
        sa.Column('valor', sa.Text(), nullable=True),
        sa.Column('actualizado_en', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text('now()')),
        sa.PrimaryKeyConstraint('clave'),
        schema='gis',
    )


def downgrade():
    op.drop_table('metadato', schema='gis')
