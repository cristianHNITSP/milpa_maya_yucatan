"""catalogo: reingresado en producto_candidato — descartado que volvió más completo

Un candidato DESCARTADO se quedaba como está para siempre: si
`descubrir_productos_candidatos` volvía a encontrar el mismo producto (misma
URL, o misma marca+modelo) con más datos capturados, lo ignoraba sin más
(`estado != 'pendiente'` -> `continue`). Reportado tal cual: "si en una
segunda ronda encuentra el producto con todas las características que se
quiere, lo dirá como etiqueta ('reingresado' o algo similar)".

Esta columna marca esa reapertura — ver el upsert en
app/tasks.py::descubrir_productos_candidatos. `nota_revision` conserva el
motivo original del descarte (no se borra), así quien revisa ve las dos
cosas: por qué se descartó antes y que ahora hay más con qué decidir.

Revision ID: c3d7e91a4f68
Revises: a9f3c81e5d47
Create Date: 2026-09-02 03:00:00.000000
"""
import sqlalchemy as sa
from alembic import op

revision = 'c3d7e91a4f68'
down_revision = 'a9f3c81e5d47'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'producto_candidato',
        sa.Column('reingresado', sa.Boolean(), nullable=False, server_default='false'),
        schema='catalogo',
    )


def downgrade():
    op.drop_column('producto_candidato', 'reingresado', schema='catalogo')
