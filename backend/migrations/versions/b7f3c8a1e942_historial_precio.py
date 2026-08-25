"""catalogo.historial_precio — historial de precios por scraping diario

Revision ID: b7f3c8a1e942
Revises: a4e1d9c72f56
Create Date: 2026-08-24 12:00:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado). Tabla nueva para la tarea
Celery `verificar_precios_catalogo` (docs/estudios/catalogo-componentes-solares/) —
guarda cada intento de verificación de precio/descuento por producto.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'b7f3c8a1e942'
down_revision = 'a4e1d9c72f56'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'historial_precio',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('tipo_producto', sa.String(length=20), nullable=False),
        sa.Column('producto_id', sa.Integer(), nullable=False),
        sa.Column('tienda', sa.String(length=200), nullable=True),
        sa.Column('url', sa.String(length=500), nullable=True),
        sa.Column('precio_mxn', sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column('precio_anterior_mxn', sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column('descuento_detectado', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('descuento_pct', sa.Numeric(precision=5, scale=2), nullable=True),
        sa.Column('exito', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('duracion_ms', sa.Integer(), nullable=True),
        sa.Column('capturado_en', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "tipo_producto IN ('bomba','panel_solar','controlador')",
            name='ck_historial_precio_tipo_producto',
        ),
        sa.PrimaryKeyConstraint('id'),
        schema='catalogo',
    )
    op.create_index(
        'ix_historial_precio_producto', 'historial_precio',
        ['tipo_producto', 'producto_id'], schema='catalogo',
    )
    op.create_index(
        'ix_historial_precio_capturado_en', 'historial_precio',
        ['capturado_en'], schema='catalogo',
    )


def downgrade():
    op.drop_index('ix_historial_precio_capturado_en', table_name='historial_precio', schema='catalogo')
    op.drop_index('ix_historial_precio_producto', table_name='historial_precio', schema='catalogo')
    op.drop_table('historial_precio', schema='catalogo')
