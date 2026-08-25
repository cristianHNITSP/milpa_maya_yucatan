"""catalogo: procedencia del enlace — la rutina no pisa lo capturado a mano

Revision ID: a8e5c31f97d4
Revises: f7c1d9e4b230
Create Date: 2026-08-25 12:40:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

Regla que faltaba: lo que escribe una PERSONA manda sobre lo que encuentra
la rutina. Hasta ahora `verificar_precios_catalogo` sobrescribía el precio
y el descuento de cualquier enlace, así que un precio confirmado por
teléfono con el distribuidor se perdía en la siguiente corrida sin que
nadie se enterara.

  · `origen`: 'manual' (lo capturó alguien en el panel) o 'rutina' (lo
    encontró la búsqueda automática). Los enlaces que ya existen se marcan
    'manual': todos vienen de la investigación de mercado que se hizo a
    mano, y ante la duda se protege el dato humano.

  · `precio_observado_mxn` / `precio_observado_en`: lo que la rutina VIO en
    un enlace manual pero NO aplicó. Así no se pierde la corrección —se
    puede enseñar "la tienda ahora marca $X" y que una persona decida— sin
    machacar el dato bueno. Es el "quizá corregirla, pero no sobreponerla".

En los enlaces de origen 'rutina' nada cambia: los sigue actualizando ella,
que para eso los creó.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a8e5c31f97d4'
down_revision = 'f7c1d9e4b230'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'enlace_producto',
        sa.Column('origen', sa.String(length=10), nullable=False, server_default='manual'),
        schema='catalogo',
    )
    op.add_column(
        'enlace_producto',
        sa.Column('precio_observado_mxn', sa.Numeric(precision=10, scale=2), nullable=True),
        schema='catalogo',
    )
    op.add_column(
        'enlace_producto',
        sa.Column('precio_observado_en', sa.DateTime(timezone=True), nullable=True),
        schema='catalogo',
    )
    op.create_check_constraint(
        'ck_enlace_producto_origen', 'enlace_producto',
        "origen IN ('manual','rutina')", schema='catalogo',
    )


def downgrade():
    op.drop_constraint('ck_enlace_producto_origen', 'enlace_producto', schema='catalogo')
    op.drop_column('enlace_producto', 'precio_observado_en', schema='catalogo')
    op.drop_column('enlace_producto', 'precio_observado_mxn', schema='catalogo')
    op.drop_column('enlace_producto', 'origen', schema='catalogo')
