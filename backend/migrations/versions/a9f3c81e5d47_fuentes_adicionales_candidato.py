"""catalogo: fuentes_adicionales en producto_candidato — otras tiendas del mismo producto

`descubrir_productos_candidatos` deduplicaba por URL exacta: el mismo
producto encontrado en dos tiendas distintas creaba dos candidatos
separados para revisar, en vez de uno solo con dos fuentes. Reportado tal
cual: "valida que si encuentra un candidato y luego vuelve entonces solo
suma otra fuente y no crea otro candidato".

Esta columna guarda las fuentes SECUNDARIAS (todo lo que no quedó como la
fila principal) — ver el upsert por marca+modelo en app/tasks.py.

Revision ID: a9f3c81e5d47
Revises: 1acca0a596a1
Create Date: 2026-09-02 02:00:00.000000
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = 'a9f3c81e5d47'
down_revision = '1acca0a596a1'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'producto_candidato',
        sa.Column('fuentes_adicionales', JSONB(), nullable=False, server_default='[]'),
        schema='catalogo',
    )


def downgrade():
    op.drop_column('producto_candidato', 'fuentes_adicionales', schema='catalogo')
