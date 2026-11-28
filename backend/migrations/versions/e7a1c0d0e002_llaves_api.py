"""Llaves de API para quien usa los rasters GIS desde fuera de la app.

Revision ID: e7a1c0d0e002
Revises: e7a1c0d0e001
"""
import sqlalchemy as sa
from alembic import op

revision = 'e7a1c0d0e002'
down_revision = 'e7a1c0d0e001'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'llave_api',
        sa.Column('id', sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column('usuario_id', sa.BigInteger(), sa.ForeignKey('usuario.id', ondelete='CASCADE'), nullable=False),
        sa.Column('nombre', sa.String(60), nullable=False),
        sa.Column('prefijo', sa.String(8), nullable=False),
        sa.Column('llave_hash', sa.String(64), nullable=False),
        sa.Column('creada_en', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('ultimo_uso_en', sa.DateTime(timezone=True), nullable=True),
        sa.Column('usos', sa.BigInteger(), nullable=False, server_default='0'),
        sa.Column('revocada_en', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_llave_api_llave_hash', 'llave_api', ['llave_hash'], unique=True)
    op.create_index('ix_llave_api_usuario_id', 'llave_api', ['usuario_id'])


def downgrade():
    op.drop_index('ix_llave_api_usuario_id', table_name='llave_api')
    op.drop_index('ix_llave_api_llave_hash', table_name='llave_api')
    op.drop_table('llave_api')
