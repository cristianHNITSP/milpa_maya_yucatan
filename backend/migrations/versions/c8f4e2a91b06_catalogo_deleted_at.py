"""catalogo: deleted_at (soft delete) en bomba/panel_solar/controlador

Revision ID: c8f4e2a91b06
Revises: f3a7c21b8d40
Create Date: 2026-08-25 05:00:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado). Mismo patrón que
Usuario.deleted_at (auth/models.py) — completa el ciclo de vida
soft-delete + eliminado permanente en TODO el CRUD del sistema (ver
docs de la sesión): Usuario y Parcela y ProyectoDimensionamiento ya
tenían esta columna, solo faltaba en el catálogo.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'c8f4e2a91b06'
down_revision = 'f3a7c21b8d40'
branch_labels = None
depends_on = None

TABLAS = ['bomba', 'panel_solar', 'controlador']


def upgrade():
    for tabla in TABLAS:
        op.add_column(
            tabla,
            sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
            schema='catalogo',
        )
        op.create_index(
            f'ix_{tabla}_deleted_at', tabla, ['deleted_at'], schema='catalogo',
        )


def downgrade():
    for tabla in TABLAS:
        op.drop_index(f'ix_{tabla}_deleted_at', table_name=tabla, schema='catalogo')
        op.drop_column(tabla, 'deleted_at', schema='catalogo')
