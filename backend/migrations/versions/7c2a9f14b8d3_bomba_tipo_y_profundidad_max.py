"""bomba tipo_bomba + profundidad_max_m

Revision ID: 7c2a9f14b8d3
Revises: ed44b19fa510
Create Date: 2026-08-24 08:30:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado). Corrige un bug real:
seleccionar_bomba() (calculos/selector.py) nunca filtraba por profundidad
del pozo — una bomba de SUPERFICIE (límite físico ~7-8 m de succión) podía
recomendarse para un pozo de 50 m.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = '7c2a9f14b8d3'
down_revision = 'ed44b19fa510'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'bomba',
        sa.Column('tipo_bomba', sa.String(length=20), nullable=True),
        schema='catalogo',
    )
    op.add_column(
        'bomba',
        sa.Column('profundidad_max_m', sa.Numeric(precision=6, scale=2), nullable=True),
        schema='catalogo',
    )
    op.create_check_constraint(
        'ck_bomba_tipo_bomba',
        'bomba',
        "tipo_bomba IN ('sumergible','superficie')",
        schema='catalogo',
    )


def downgrade():
    op.drop_constraint('ck_bomba_tipo_bomba', 'bomba', schema='catalogo', type_='check')
    op.drop_column('bomba', 'profundidad_max_m', schema='catalogo')
    op.drop_column('bomba', 'tipo_bomba', schema='catalogo')
