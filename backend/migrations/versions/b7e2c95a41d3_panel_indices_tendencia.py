"""panel: índices para las tendencias por mes

Revision ID: b7e2c95a41d3
Revises: a4d9f1c37b52
Create Date: 2026-08-27 10:00:00.000000

Las dos series de "altas por mes" filtran `created_at >= :desde` y ninguna
de las dos tablas tenía índice por `created_at`: Postgres recorría la tabla
entera para quedarse con doce meses.

Medido con 500 000 proyectos, la consulta de la tendencia tardaba 336 ms
ella sola — más que las siete agregaciones de KPI juntas.

Parciales por `deleted_at IS NULL` porque es la condición que llevan TODAS
las consultas del panel: así el índice solo indexa las filas vivas y no
crece con la papelera.
"""
import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = 'b7e2c95a41d3'
down_revision = 'a4d9f1c37b52'
branch_labels = None
depends_on = None

INDICES = [
    ('ix_proyecto_created_at_vivos', 'proyecto_dimensionamiento', 'calculos'),
    ('ix_parcela_created_at_vivos', 'parcela', 'parcelas'),
]


def upgrade():
    for nombre, tabla, esquema in INDICES:
        op.create_index(
            nombre, tabla, ['created_at'], schema=esquema,
            postgresql_where=sa.text('deleted_at IS NULL'),
        )


def downgrade():
    for nombre, tabla, esquema in INDICES:
        op.drop_index(nombre, table_name=tabla, schema=esquema)
