"""Tipo de fuente de cada candidato: tienda, fabricante, artículo, ficha PDF o listado.

Revision ID: e7a1c0d0e003
Revises: e7a1c0d0e002

Lo que se puede saber solo por la URL se llena aquí (PDF y artículos); lo demás
lo clasifica la verificación de candidatos al volver a abrir cada página.
"""
import sqlalchemy as sa
from alembic import op

revision = 'e7a1c0d0e003'
down_revision = 'e7a1c0d0e002'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('producto_candidato', sa.Column('tipo_fuente', sa.String(12), nullable=True), schema='catalogo')
    op.execute(r"""
        UPDATE catalogo.producto_candidato SET tipo_fuente = 'ficha_pdf'
        WHERE tipo_fuente IS NULL AND split_part(lower(url), '?', 1) ~ '\.pdf$'
    """)
    op.execute(r"""
        UPDATE catalogo.producto_candidato SET tipo_fuente = 'articulo'
        WHERE tipo_fuente IS NULL AND lower(url) ~ '/(blog|noticias|news|articulos?|guia|guias|conocimiento)/|/20[0-9]{2}/[01][0-9]/'
    """)


def downgrade():
    op.drop_column('producto_candidato', 'tipo_fuente', schema='catalogo')
