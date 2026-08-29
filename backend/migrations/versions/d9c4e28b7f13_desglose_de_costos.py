"""el desglose del costo, no solo el total

El proyecto guardaba `costo_total_mxn` y nada más, así que el documento solo
podía enseñar una cifra: "Costo total estimado $21,033.94".

Y debajo una nota que decía que ese monto NO incluye tubería ni estructura de
montaje. Era falso: los $21,033.94 llevan dentro $720.60 de conducción,
$4,720 de aspersores y cinta, y $2,800 de riel. El documento se contradecía a
sí mismo y hacía pensar que faltaban miles por gastar.

Con el desglose guardado se puede enseñar de qué se compone y decir con
verdad qué queda fuera.

Revision ID: d9c4e28b7f13
Revises: e1a7b39d5c82
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "d9c4e28b7f13"
down_revision = "e1a7b39d5c82"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("proyecto_dimensionamiento",
                  sa.Column("costos", postgresql.JSONB(astext_type=sa.Text()),
                            nullable=True),
                  schema="calculos")


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "costos", schema="calculos")
