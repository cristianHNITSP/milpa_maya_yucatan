"""catalogo: proveedor, telefono, url y riesgo_stock (bomba/panel/controlador)

Revision ID: a4e1d9c72f56
Revises: 7c2a9f14b8d3
Create Date: 2026-08-24 09:00:00.000000

Escrito a mano (ruido de siempre en autogenerate por tiger_geocoder/
topology). Prepara el catálogo para la investigación de mercado
(docs/estudios/) — antes no había forma de decir DÓNDE se consigue cada
componente ni si tiende a agotarse.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a4e1d9c72f56'
down_revision = '7c2a9f14b8d3'
branch_labels = None
depends_on = None

TABLAS = ['bomba', 'panel_solar', 'controlador']


def upgrade():
    for tabla in TABLAS:
        op.add_column(tabla, sa.Column('proveedor', sa.String(length=200), nullable=True), schema='catalogo')
        op.add_column(tabla, sa.Column('proveedor_telefono', sa.String(length=50), nullable=True), schema='catalogo')
        op.add_column(tabla, sa.Column('proveedor_url', sa.String(length=500), nullable=True), schema='catalogo')
        op.add_column(
            tabla,
            sa.Column('riesgo_stock', sa.Boolean(), nullable=False, server_default='false'),
            schema='catalogo',
        )


def downgrade():
    for tabla in TABLAS:
        op.drop_column(tabla, 'riesgo_stock', schema='catalogo')
        op.drop_column(tabla, 'proveedor_url', schema='catalogo')
        op.drop_column(tabla, 'proveedor_telefono', schema='catalogo')
        op.drop_column(tabla, 'proveedor', schema='catalogo')
