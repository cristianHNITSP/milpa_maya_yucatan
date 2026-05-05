"""Add et0_anual and HistoricoET0

Revision ID: 992d3fb76023
Revises: 0002

"""
from alembic import op
import sqlalchemy as sa

# Identificadores de revisión
revision = '992d3fb76023'
down_revision = '0002'
branch_labels = None
depends_on = None

def upgrade():
    # 1. Crear tabla historico_et0_municipio en esquema GIS
    op.create_table('historico_et0_municipio',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('municipio_id', sa.Integer(), nullable=False),
        sa.Column('valor_et0_anual', sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column('anio_referencia', sa.SmallInteger(), nullable=False),
        sa.Column('configuracion_calculo', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['municipio_id'], ['gis.municipio.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        schema='gis'
    )
    with op.batch_alter_table('historico_et0_municipio', schema='gis') as batch_op:
        batch_op.create_index('ix_historico_et0_municipio_id', ['municipio_id'], unique=False)

    # 2. Agregar columna et0_anual a municipio
    with op.batch_alter_table('municipio', schema='gis') as batch_op:
        batch_op.add_column(sa.Column('et0_anual', sa.Numeric(precision=10, scale=2), nullable=True))

def downgrade():
    with op.batch_alter_table('municipio', schema='gis') as batch_op:
        batch_op.drop_column('et0_anual')
    op.drop_table('historico_et0_municipio', schema='gis')
