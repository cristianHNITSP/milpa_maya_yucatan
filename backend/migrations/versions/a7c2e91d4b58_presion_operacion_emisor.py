"""Presión nominal de operación del emisor (catalogo.tuberia).

Revision ID: a7c2e91d4b58
Revises: c4d1e8b70f92
Create Date: 2026-09-16

La presión con la que se dimensionaba la bomba era una CONSTANTE por método
(`parcelas.metodo_riego.presion_emisor_m`: 5.63 m para goteo, 24.60 para
aspersión). El gotero o el aspersor que de verdad se compra no influía. Con
esta columna cada emisor del catálogo dice a qué presión trabaja según su
ficha, y `calculos/brain.py::caracteristicas_riego` la toma de ahí — la del
método queda solo como respaldo para un emisor sin dato.

Solo el esquema. Los VALORES van por `scripts/catalogo_investigacion.py`
(fuente por escrito, idempotente), no por un UPDATE aquí: una base nueva
siembra el catálogo DESPUÉS de migrar y un UPDATE no encontraría filas —
es exactamente lo que dejó a producción sin presiones en 2026-09-01.
"""
from alembic import op
import sqlalchemy as sa

revision = "a7c2e91d4b58"
down_revision = "c4d1e8b70f92"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "tuberia",
        sa.Column("presion_operacion_m", sa.Numeric(5, 2), nullable=True,
                  comment="Presión nominal de operación del emisor (m.c.a.), de su ficha"),
        schema="catalogo",
    )


def downgrade():
    op.drop_column("tuberia", "presion_operacion_m", schema="catalogo")
