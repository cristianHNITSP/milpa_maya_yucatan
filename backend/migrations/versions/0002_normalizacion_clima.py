"""normalizacion_clima

Revision ID: 0002
Revises: 0001
Create Date: 2026-04-20

"""
from alembic import op
import sqlalchemy as sa


revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade():
    # evaporacion_municipio
    op.add_column('evaporacion_municipio', sa.Column('mes', sa.SmallInteger(), nullable=False), schema='gis')
    op.add_column('evaporacion_municipio', sa.Column('valor', sa.Numeric(precision=6, scale=1), nullable=True), schema='gis')
    op.drop_constraint('uq_evaporacion_mun_fuente_anio', 'evaporacion_municipio', schema='gis', type_='unique')
    op.create_index('ix_evaporacion_mes', 'evaporacion_municipio', ['mes'], unique=False, schema='gis')
    op.create_unique_constraint('uq_evaporacion_mun_fuente_anio_mes', 'evaporacion_municipio', ['municipio_id', 'fuente_id', 'anio', 'mes'], schema='gis')
    for col in ['eene', 'efeb', 'emar', 'eabr', 'emay', 'ejun', 'ejul', 'eago', 'esep', 'eoct', 'enov', 'edic']:
        op.drop_column('evaporacion_municipio', col, schema='gis')

    # irradiacion_municipio
    op.add_column('irradiacion_municipio', sa.Column('mes', sa.SmallInteger(), nullable=False), schema='gis')
    op.add_column('irradiacion_municipio', sa.Column('valor', sa.Numeric(precision=5, scale=2), nullable=True), schema='gis')
    op.drop_constraint('uq_irradiacion_mun_fuente_anio', 'irradiacion_municipio', schema='gis', type_='unique')
    op.create_index('ix_irradiacion_mes', 'irradiacion_municipio', ['mes'], unique=False, schema='gis')
    op.create_unique_constraint('uq_irradiacion_mun_fuente_anio_mes', 'irradiacion_municipio', ['municipio_id', 'fuente_id', 'anio', 'mes'], schema='gis')
    for col in ['iene', 'ifeb', 'imar', 'iabr', 'imay', 'ijun', 'ijul', 'iago', 'isep', 'ioct', 'inov', 'idic', 'promedio_anual']:
        op.drop_column('irradiacion_municipio', col, schema='gis')


def downgrade():
    # irradiacion_municipio
    for col in ['iene', 'ifeb', 'imar', 'iabr', 'imay', 'ijun', 'ijul', 'iago', 'isep', 'ioct', 'inov', 'idic', 'promedio_anual']:
        op.add_column('irradiacion_municipio', sa.Column(col, sa.Numeric(precision=5, scale=2), nullable=True), schema='gis')
    op.drop_constraint('uq_irradiacion_mun_fuente_anio_mes', 'irradiacion_municipio', schema='gis', type_='unique')
    op.drop_index('ix_irradiacion_mes', table_name='irradiacion_municipio', schema='gis')
    op.create_unique_constraint('uq_irradiacion_mun_fuente_anio', 'irradiacion_municipio', ['municipio_id', 'fuente_id', 'anio'], schema='gis')
    op.drop_column('irradiacion_municipio', 'valor', schema='gis')
    op.drop_column('irradiacion_municipio', 'mes', schema='gis')

    # evaporacion_municipio
    for col in ['eene', 'efeb', 'emar', 'eabr', 'emay', 'ejun', 'ejul', 'eago', 'esep', 'eoct', 'enov', 'edic']:
        op.add_column('evaporacion_municipio', sa.Column(col, sa.Numeric(precision=6, scale=1), nullable=True), schema='gis')
    op.drop_constraint('uq_evaporacion_mun_fuente_anio_mes', 'evaporacion_municipio', schema='gis', type_='unique')
    op.drop_index('ix_evaporacion_mes', table_name='evaporacion_municipio', schema='gis')
    op.create_unique_constraint('uq_evaporacion_mun_fuente_anio', 'evaporacion_municipio', ['municipio_id', 'fuente_id', 'anio'], schema='gis')
    op.drop_column('evaporacion_municipio', 'valor', schema='gis')
    op.drop_column('evaporacion_municipio', 'mes', schema='gis')
