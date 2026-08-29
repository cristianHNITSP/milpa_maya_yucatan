"""de qué se compone cada partida del costo

El desglose decía "Emisores de riego $4,720" y "Estructura $2,800" sin decir
CUÁNTOS aspersores, a qué distancia, cuántos metros de cinta o cuánto riel.
Un monto sin la cantidad que lo produce no se puede comprobar ni comprar: al
llegar a la tienda hay que saber que son 5 aspersores y 1,067 m de cinta.

Todo eso lo calcula el motor —y se enseñaba en la app— pero no se guardaba,
así que el documento no tenía de dónde sacarlo.

Revision ID: f4b6c1d8a207
Revises: d9c4e28b7f13
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "f4b6c1d8a207"
down_revision = "d9c4e28b7f13"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("proyecto_dimensionamiento",
                  sa.Column("materiales", postgresql.JSONB(astext_type=sa.Text()),
                            nullable=True),
                  schema="calculos")


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "materiales", schema="calculos")
