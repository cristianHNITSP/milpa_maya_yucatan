"""Guardar también el precio unitario de cada producto asociado

`proyecto_producto.precio_referencia_mxn` guarda lo que costaría el sistema
con ese producto, piezas incluidas. Eso sirve para explicar el presupuesto,
pero no para saber después si el mercado se movió: habría que dividir por las
piezas, y para los paneles no funciona, porque ese total lleva dentro el costo
de montaje, que no cambia cuando cambia el precio del módulo.

Con el unitario la comparación es directa, y es lo que necesita la tarea
`revisar_costos_de_proyectos`.

Revision ID: b7e3f0a12c48
Revises: a4f21c8de905
"""
import sqlalchemy as sa
from alembic import op

revision = "b7e3f0a12c48"
down_revision = "a4f21c8de905"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("proyecto_producto",
                  sa.Column("precio_unitario_mxn", sa.Numeric(12, 2),
                            nullable=True),
                  schema="calculos")


def downgrade():
    op.drop_column("proyecto_producto", "precio_unitario_mxn",
                   schema="calculos")
