"""reportes: soft delete del documento generado

Revision ID: a1c7e28b4f90
Revises: d8e3f5a91c60
Create Date: 2026-08-26 07:00:00.000000

Escrita a mano (mismo motivo de siempre: autogenerate arrastra ruido de
postgis_tiger_geocoder/topology, que no están modelados).

`reportes.reporte` era el único recurso del sistema sin forma de borrar
nada: se podía generar un documento equivocado y quedaba ahí para siempre.
Se le da el mismo ciclo que a todo lo demás —baja reversible, restaurar,
borrado definitivo— en vez de un DELETE directo, que es exactamente la
excepción que ya costó perder un enlace del catálogo con su descuento.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a1c7e28b4f90'
down_revision = 'd8e3f5a91c60'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'reporte',
        sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
        schema='reportes',
    )
    # Parcial, mismo criterio que en enlace_producto: las consultas normales
    # piden los vivos y los eliminados son unos pocos, así que no se indexa
    # el NULL de cada fila viva.
    op.create_index(
        'ix_reporte_eliminados', 'reporte', ['deleted_at'],
        unique=False, schema='reportes',
        postgresql_where=sa.text('deleted_at IS NOT NULL'),
    )


def downgrade():
    op.drop_index('ix_reporte_eliminados', table_name='reporte', schema='reportes')
    op.drop_column('reporte', 'deleted_at', schema='reportes')
