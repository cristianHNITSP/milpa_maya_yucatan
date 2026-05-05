from alembic import op
import sqlalchemy as sa

revision = 'd16e4081043a'
down_revision = '992d3fb76023'
branch_labels = None
depends_on = None

def upgrade():
    # 1. Crear tabla climatologia_et0_municipio en esquema GIS
    op.create_table('climatologia_et0_municipio',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('municipio_id', sa.Integer(), nullable=False),
        sa.Column('mes', sa.SmallInteger(), nullable=False),
        sa.Column('valor', sa.Numeric(precision=6, scale=2), nullable=False),
        sa.ForeignKeyConstraint(['municipio_id'], ['gis.municipio.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('municipio_id', 'mes', name='uq_climatologia_et0_mes'),
        schema='gis'
    )
    with op.batch_alter_table('climatologia_et0_municipio', schema='gis') as batch_op:
        batch_op.create_index('ix_climatologia_eto_municipio_id', ['municipio_id'], unique=False)

    # 2. Índices adicionales para optimizar dimensionamiento
    try:
        with op.batch_alter_table('proyecto_dimensionamiento', schema='calculos') as batch_op:
            batch_op.create_index('ix_proyecto_bomba_id', ['bomba_id'], unique=False)
            batch_op.create_index('ix_proyecto_controlador_id', ['controlador_id'], unique=False)
            batch_op.create_index('ix_proyecto_panel_id', ['panel_id'], unique=False)
            batch_op.create_index('ix_proyecto_tuberia_id', ['tuberia_id'], unique=False)
    except Exception:
        pass

def downgrade():
    try:
        with op.batch_alter_table('proyecto_dimensionamiento', schema='calculos') as batch_op:
            batch_op.drop_index('ix_proyecto_tuberia_id')
            batch_op.drop_index('ix_proyecto_panel_id')
            batch_op.drop_index('ix_proyecto_controlador_id')
            batch_op.drop_index('ix_proyecto_bomba_id')
    except Exception:
        pass
    op.drop_table('climatologia_et0_municipio', schema='gis')
