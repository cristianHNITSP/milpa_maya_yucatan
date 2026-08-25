"""historial_precio: metodo_extraccion

Revision ID: d29a5e0c7143
Revises: b7f3c8a1e942
Create Date: 2026-08-24 13:00:00.000000

Escrito a mano. Guarda con qué método se extrajo el precio ('jsonld' |
'meta' | 'texto') — necesario para que verificar_precios_catalogo (en
app/tasks.py) pueda restringir la detección de descuentos a los métodos
confiables. Una prueba real mostró que el fallback de regex sobre texto
puede capturar basura (p. ej. "$1,000" de un aviso de envío gratis) — sin
este campo no había forma de diferenciar esos casos después del hecho.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'd29a5e0c7143'
down_revision = 'b7f3c8a1e942'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'historial_precio',
        sa.Column('metodo_extraccion', sa.String(length=20), nullable=True),
        schema='catalogo',
    )


def downgrade():
    op.drop_column('historial_precio', 'metodo_extraccion', schema='catalogo')
