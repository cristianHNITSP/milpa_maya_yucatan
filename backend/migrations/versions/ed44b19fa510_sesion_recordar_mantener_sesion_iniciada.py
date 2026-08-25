"""sesion recordar (mantener sesion iniciada)

Revision ID: ed44b19fa510
Revises: 59360210a414
Create Date: 2026-08-24 01:34:55.415980

El autogenerate volvió a traer el ruido de siempre (DROP de tablas del
sistema postgis_tiger_geocoder/topology no modeladas en SQLAlchemy). Este
archivo se reescribió a mano — solo el cambio real.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'ed44b19fa510'
down_revision = '59360210a414'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'sesion',
        sa.Column('recordar', sa.Boolean(), nullable=False, server_default='true'),
    )


def downgrade():
    op.drop_column('sesion', 'recordar')
