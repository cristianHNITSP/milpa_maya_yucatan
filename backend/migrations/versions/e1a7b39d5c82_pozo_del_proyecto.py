"""de dónde salió la profundidad del pozo

La CDT —y con ella la bomba entera— depende de lo hondo que esté el agua. Ese
número casi nunca se mide: se INTERPOLA de los pozos de CONAGUA cercanos, y a
veces ni eso (se cae a un valor de respaldo).

El documento no lo decía en ninguna parte. Enseñaba una CDT de 36.52 m sin
mencionar que 4.45 de esos salen de una estimación, así que nadie podía saber
que si su pozo real tiene 25 m la bomba propuesta no le sirve.

Guardarlo es lo que permite que el documento lo diga.

Revision ID: e1a7b39d5c82
Revises: c8f2a5d17e64
"""
import sqlalchemy as sa
from alembic import op

revision = "e1a7b39d5c82"
down_revision = "c8f2a5d17e64"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("proyecto_dimensionamiento",
                  sa.Column("profundidad_pozo_m", sa.Numeric(6, 2), nullable=True),
                  schema="calculos")
    # 'medido' | 'interpolado' | 'respaldo'. Un dato y su procedencia valen
    # más que el dato solo: 4.45 m medidos y 4.45 m interpolados llevan a la
    # misma bomba, pero no merecen la misma confianza.
    op.add_column("proyecto_dimensionamiento",
                  sa.Column("origen_profundidad", sa.String(20), nullable=True),
                  schema="calculos")


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "origen_profundidad", schema="calculos")
    op.drop_column("proyecto_dimensionamiento", "profundidad_pozo_m", schema="calculos")
