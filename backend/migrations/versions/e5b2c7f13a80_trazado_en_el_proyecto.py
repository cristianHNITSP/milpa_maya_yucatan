"""el trazado del riego se guarda con el proyecto

La vista previa de Mis Parcelas dibuja el riego de cada tarjeta. Recalcularlo
al vuelo sería correr el motor entero una vez por parcela solo para pintar —y
además enseñaría el trazado de HOY, con el catálogo y los precios de hoy, no
el del proyecto que el agricultor guardó.

Revision ID: e5b2c7f13a80
Revises: d3f81a5c9e42
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "e5b2c7f13a80"
down_revision = "d3f81a5c9e42"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("trazado", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        schema="calculos")


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "trazado", schema="calculos")
