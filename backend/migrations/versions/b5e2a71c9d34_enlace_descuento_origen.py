"""catalogo: origen del descuento en enlace_producto

Revision ID: b5e2a71c9d34
Revises: a1d7c93f52e8
Create Date: 2026-08-25 07:10:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

Un "−36%" a secas no le dice nada a nadie. Con estas dos columnas la app
puede decir de dónde sale: "de $5,772 a $3,955 en Ferrepat, según la propia
tienda, el 25 de agosto" — la tienda ya está en `tienda` y la fecha en
`precio_verificado_en`; faltaban el precio de antes y el método.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'b5e2a71c9d34'
down_revision = 'a1d7c93f52e8'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'enlace_producto',
        sa.Column('descuento_precio_antes_mxn', sa.Numeric(precision=10, scale=2), nullable=True),
        schema='catalogo',
    )
    op.add_column(
        'enlace_producto',
        sa.Column('descuento_metodo', sa.String(length=20), nullable=True),
        schema='catalogo',
    )


def downgrade():
    op.drop_column('enlace_producto', 'descuento_metodo', schema='catalogo')
    op.drop_column('enlace_producto', 'descuento_precio_antes_mxn', schema='catalogo')
