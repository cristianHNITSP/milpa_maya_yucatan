"""catalogo: moneda del enlace y rastro de la conversión a pesos

Revision ID: e3b7f04a2c58
Revises: d9a4c17b3e60
Create Date: 2026-08-25 10:30:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

Antecedente: el extractor leía el número del precio sin mirar la moneda.
Una Grundfos 11 SQF-2 de thesolarstore.com (EE. UU.) entró como $2,875 MXN
cuando eran USD 2,875 — en México cuesta ~$45,900. Como el dimensionador
ordena por precio, la presentaba como de las más baratas siendo de las más
caras.

El primer arreglo fue rechazar todo lo que no fuera MXN, pero eso tira
información: USD 2,875 sí dice algo (~$48,700 al cambio del día) y sirve
cuando no hay proveedor mexicano con precio publicado.

Con estas columnas se guarda el precio COMO LO PUBLICA LA TIENDA junto a su
moneda, y el equivalente en pesos queda en `precio_mxn` con el tipo de
cambio y la fecha que se usaron — auditable, no un número que aparece sin
explicación.

Comprobado en vivo (2026-08-25): las 4 tiendas mexicanas probadas
—solartechmo, tmsmx, tecnoligente, tiendasolar— DECLARAN "MXN" en la
página, así que el caso normal no depende de adivinar por el dominio.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'e3b7f04a2c58'
down_revision = 'd9a4c17b3e60'
branch_labels = None
depends_on = None


def upgrade():
    # Código ISO de 3 letras (MXN, USD, EUR...). Los enlaces que ya
    # existen son de tiendas mexicanas, así que MXN es el valor correcto
    # para ellos.
    op.add_column(
        'enlace_producto',
        sa.Column('moneda', sa.String(length=3), nullable=False, server_default='MXN'),
        schema='catalogo',
    )
    # El precio tal cual lo publica la tienda, en su moneda. Para los
    # enlaces existentes es el mismo que precio_mxn.
    op.add_column(
        'enlace_producto',
        sa.Column('precio_original', sa.Numeric(precision=10, scale=2), nullable=True),
        schema='catalogo',
    )
    op.add_column(
        'enlace_producto',
        sa.Column('tipo_cambio', sa.Numeric(precision=12, scale=6), nullable=True),
        schema='catalogo',
    )
    op.add_column(
        'enlace_producto',
        sa.Column('tipo_cambio_fecha', sa.Date(), nullable=True),
        schema='catalogo',
    )
    op.execute("""
        UPDATE catalogo.enlace_producto
           SET precio_original = precio_mxn,
               tipo_cambio = 1.0
         WHERE precio_mxn IS NOT NULL
    """)


def downgrade():
    op.drop_column('enlace_producto', 'tipo_cambio_fecha', schema='catalogo')
    op.drop_column('enlace_producto', 'tipo_cambio', schema='catalogo')
    op.drop_column('enlace_producto', 'precio_original', schema='catalogo')
    op.drop_column('enlace_producto', 'moneda', schema='catalogo')
