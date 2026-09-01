"""catalogo: producto_candidato — lo que se encuentra buscando en la web

`descubrir_productos_candidatos` (app/tasks.py) busca en la web abierta
(ddgs) por especificación, no solo verifica las tiendas ya conocidas de un
producto que ya está en el catálogo (eso lo sigue haciendo
`buscar_tiendas_catalogo`). Lo que encuentra puede ser un modelo que nadie
había registrado — y eso no se puede meter directo a Bomba/PanelSolar/
Controlador: esos datos alimentan el motor de dimensionamiento
(app/calculos), así que una especificación mal leída de una página ajena
ahí no es un error de catálogo, es un sistema de riego real mal
dimensionado. Se queda en 'pendiente' hasta que alguien lo revise.

Revision ID: 1acca0a596a1
Revises: c9d4a1e70b53
Create Date: 2026-09-01 14:00:00.000000
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = '1acca0a596a1'
down_revision = 'c9d4a1e70b53'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'producto_candidato',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column('tipo_producto', sa.String(length=20), nullable=False),
        sa.Column('marca', sa.String(length=120), nullable=True),
        sa.Column('modelo', sa.String(length=200), nullable=True),
        sa.Column('titulo_pagina', sa.String(length=300), nullable=True),
        sa.Column('specs_detectadas', JSONB(), nullable=True),
        sa.Column('tienda', sa.String(length=200), nullable=True),
        sa.Column('url', sa.String(length=500), nullable=False),
        sa.Column('precio_mxn', sa.Numeric(10, 2), nullable=True),
        sa.Column('producto_relacionado_id', sa.Integer(), nullable=True),
        sa.Column('en_peninsula', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('envia_zona_rural', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('señas_ubicacion', sa.String(length=300), nullable=True),
        sa.Column('consulta_busqueda', sa.String(length=200), nullable=True),
        sa.Column('estado', sa.String(length=20), nullable=False, server_default='pendiente'),
        sa.Column('revisado_por', sa.Integer(), nullable=True),
        sa.Column('revisado_en', sa.DateTime(timezone=True), nullable=True),
        sa.Column('nota_revision', sa.String(length=300), nullable=True),
        sa.Column('encontrado_en', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text('now()')),
        sa.Column('actualizado_en', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text('now()')),
        sa.CheckConstraint(
            "tipo_producto IN ('bomba','panel_solar','controlador','tuberia')",
            name='ck_producto_candidato_tipo_producto',
        ),
        sa.CheckConstraint(
            "estado IN ('pendiente','aprobado','descartado')",
            name='ck_producto_candidato_estado',
        ),
        sa.UniqueConstraint('tipo_producto', 'url', name='uq_producto_candidato_url'),
        schema='catalogo',
    )
    op.create_index(
        'ix_producto_candidato_estado', 'producto_candidato', ['estado'],
        schema='catalogo',
    )


def downgrade():
    op.drop_index('ix_producto_candidato_estado', table_name='producto_candidato',
                   schema='catalogo')
    op.drop_table('producto_candidato', schema='catalogo')
