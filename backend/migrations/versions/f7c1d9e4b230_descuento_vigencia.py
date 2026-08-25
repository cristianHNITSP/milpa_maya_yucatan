"""catalogo: hasta cuándo vale el descuento de un enlace

Revision ID: f7c1d9e4b230
Revises: e3b7f04a2c58
Create Date: 2026-08-25 12:00:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

El descuento ya decía CUÁNTO baja, DESDE QUÉ precio y POR QUÉ MÉTODO se
supo, pero no hasta cuándo vale. Sin eso, una promoción de hace tres
semanas se sigue enseñando como si estuviera vigente y manda a alguien a
una tienda a pagar el precio de lista.

`descuento_vigente_hasta` cierra el dato: con fecha pasada el descuento
deja de contar (ni se pinta ni entra en `mejor_descuento_pct`), y sin
fecha se sigue mostrando —hay tiendas que no publican vencimiento— pero
apoyado en `precio_verificado_en`, que dice de cuándo es la lectura.

Se llena por dos vías, a propósito:
  · La tarea de precios, cuando la tienda publica `priceValidUntil` en sus
    datos estructurados (schema.org/Offer lo define justo para esto).
  · A mano desde el panel, que es lo normal: la mayoría de las tiendas
    anuncian la vigencia en el texto de la promoción y no en el marcado.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f7c1d9e4b230'
down_revision = 'e3b7f04a2c58'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'enlace_producto',
        sa.Column('descuento_vigente_hasta', sa.Date(), nullable=True),
        schema='catalogo',
    )


def downgrade():
    op.drop_column('enlace_producto', 'descuento_vigente_hasta', schema='catalogo')
