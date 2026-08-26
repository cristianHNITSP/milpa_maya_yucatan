"""catalogo: cuándo terminó un descuento

Revision ID: b5d1f83c27a0
Revises: a1c7e28b4f90
Create Date: 2026-08-26 09:00:00.000000

Escrita a mano (mismo motivo de siempre: autogenerate arrastra ruido de
postgis_tiger_geocoder/topology, que no están modelados).

Hasta ahora, cuando una promoción se acababa, la rutina simplemente dejaba
de marcar descuento y el porcentaje se quedaba ahí colgado o desaparecía
sin dejar rastro. Pedido explícito: que quede registrado CUÁNDO terminó,
que el descuento quede inhabilitado y que el técnico lo siga viendo en el
historial.

`descuento_termino_en` es la fecha en que la rutina COMPROBÓ que la tienda
ya no publica precio de lista. No es lo mismo que `descuento_vigente_hasta`
—esa es la fecha que anuncia la tienda por adelantado— y por eso son dos
columnas: una es una promesa y la otra es un hecho observado.
"""
from alembic import op
import sqlalchemy as sa

revision = 'b5d1f83c27a0'
down_revision = 'a1c7e28b4f90'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('enlace_producto',
                  sa.Column('descuento_termino_en', sa.Date(), nullable=True),
                  schema='catalogo')


def downgrade():
    op.drop_column('enlace_producto', 'descuento_termino_en', schema='catalogo')
