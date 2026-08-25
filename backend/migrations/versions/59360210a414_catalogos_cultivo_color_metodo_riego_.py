"""catalogos cultivo color, metodo_riego, parcela_celda y ajustes de parcela

Revision ID: 59360210a414
Revises: a1b2c3d4e5f6
Create Date: 2026-08-23 20:00:15.818460

El autogenerate de Alembic detectó, además de nuestros cambios, cientos de
DROP TABLE sobre tablas del sistema (postgis_tiger_geocoder / topology:
tiger.*, county*, place*, edges, faces, zip_*, etc.) porque esas extensiones
no están modeladas en SQLAlchemy. Este archivo se reescribió a mano
quitando todo eso — SOLO contiene los cambios reales de esta revisión.
"""
from alembic import op
import sqlalchemy as sa
import geoalchemy2
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = '59360210a414'
down_revision = 'a1b2c3d4e5f6'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'metodo_riego',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('clave', sa.String(length=30), nullable=False),
        sa.Column('nombre', sa.String(length=100), nullable=False),
        sa.Column('aprovechamiento', sa.Numeric(precision=3, scale=2), nullable=True),
        sa.Column('activo', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('clave'),
        schema='parcelas',
    )

    op.create_table(
        'parcela_celda',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('parcela_id', sa.BigInteger(), nullable=False),
        sa.Column('clave_celda', sa.String(length=40), nullable=False),
        sa.Column('cultivo_id', sa.Integer(), nullable=True),
        sa.Column(
            'geom',
            geoalchemy2.types.Geometry(
                geometry_type='POLYGON', srid=4326,
                from_text='ST_GeomFromEWKT', name='geometry',
                spatial_index=False,
            ),
            nullable=False,
        ),
        sa.Column('area_m2', sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['cultivo_id'], ['parcelas.cultivo.id']),
        sa.ForeignKeyConstraint(['parcela_id'], ['parcelas.parcela.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('parcela_id', 'clave_celda', name='uq_parcela_celda_clave'),
        schema='parcelas',
    )
    op.create_index(
        'ix_parcela_celda_geom', 'parcela_celda', ['geom'],
        schema='parcelas', postgresql_using='gist',
    )
    op.create_index(
        'ix_parcela_celda_cultivo_id', 'parcela_celda', ['cultivo_id'],
        schema='parcelas',
    )
    op.create_index(
        'ix_parcela_celda_parcela_id', 'parcela_celda', ['parcela_id'],
        schema='parcelas',
    )

    op.add_column(
        'cultivo', sa.Column('color', sa.String(length=7), nullable=True),
        schema='parcelas',
    )

    op.add_column(
        'parcela', sa.Column('metodo_riego_id', sa.Integer(), nullable=True),
        schema='parcelas',
    )
    op.create_index(
        'ix_parcela_metodo_riego_id', 'parcela', ['metodo_riego_id'],
        schema='parcelas',
    )
    op.create_foreign_key(
        'parcela_metodo_riego_id_fkey', 'parcela', 'metodo_riego',
        ['metodo_riego_id'], ['id'],
        source_schema='parcelas', referent_schema='parcelas',
    )
    op.add_column(
        'parcela', sa.Column('rejilla_meta', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        schema='parcelas',
    )

    # `estado_parcela` gana 'borrador' — una parcela recién trazada, sin
    # ProyectoDimensionamiento todavía (ver Parcela.estado_parcela).
    op.drop_constraint('ck_parcela_estado', 'parcela', schema='parcelas', type_='check')
    op.create_check_constraint(
        'ck_parcela_estado', 'parcela',
        "estado_parcela IN ('borrador','activo','evaluacion','inactivo')",
        schema='parcelas',
    )


def downgrade():
    op.drop_constraint('ck_parcela_estado', 'parcela', schema='parcelas', type_='check')
    op.create_check_constraint(
        'ck_parcela_estado', 'parcela',
        "estado_parcela IN ('activo','evaluacion','inactivo')",
        schema='parcelas',
    )

    op.drop_column('parcela', 'rejilla_meta', schema='parcelas')
    op.drop_constraint('parcela_metodo_riego_id_fkey', 'parcela', schema='parcelas', type_='foreignkey')
    op.drop_index('ix_parcela_metodo_riego_id', table_name='parcela', schema='parcelas')
    op.drop_column('parcela', 'metodo_riego_id', schema='parcelas')

    op.drop_column('cultivo', 'color', schema='parcelas')

    op.drop_index('ix_parcela_celda_parcela_id', table_name='parcela_celda', schema='parcelas')
    op.drop_index('ix_parcela_celda_cultivo_id', table_name='parcela_celda', schema='parcelas')
    op.drop_index('ix_parcela_celda_geom', table_name='parcela_celda', schema='parcelas')
    op.drop_table('parcela_celda', schema='parcelas')

    op.drop_table('metodo_riego', schema='parcelas')
