from alembic import op
import sqlalchemy as sa

revision = '5acd1b1a119b'
down_revision = 'd16e4081043a'
branch_labels = None
depends_on = None

def upgrade():
    # Añadir columna precipitacion a la tabla existente
    op.add_column('climatologia_et0_municipio', 
        sa.Column('precipitacion', sa.Numeric(precision=6, scale=2), nullable=True), 
        schema='gis'
    )

def downgrade():
    op.drop_column('climatologia_et0_municipio', 'precipitacion', schema='gis')
