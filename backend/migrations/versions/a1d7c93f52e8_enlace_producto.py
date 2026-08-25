"""catalogo: enlace_producto — varios lugares donde comprar cada producto

Revision ID: a1d7c93f52e8
Revises: c8f4e2a91b06
Create Date: 2026-08-25 06:20:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

Hasta ahora cada producto del catálogo tenía UN solo lugar donde
conseguirlo (columnas `proveedor`/`proveedor_telefono`/`proveedor_url`),
así que no había forma de comparar precios entre tiendas — que es lo que
de verdad decide una compra — y el scraper diario solo podía verificar esa
única URL.

Esta migración es ADITIVA: crea la tabla nueva y COPIA a ella lo que ya
había en esas tres columnas (marcándolo `principal`), sin borrarlas. Así
un rollback no pierde nada y el código viejo que todavía lea
`proveedor_url` sigue funcionando.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a1d7c93f52e8'
down_revision = 'c8f4e2a91b06'
branch_labels = None
depends_on = None

# (tabla real, valor de tipo_producto) — el mismo par polimórfico que ya
# usa catalogo.historial_precio.
TABLAS = [('bomba', 'bomba'), ('panel_solar', 'panel_solar'), ('controlador', 'controlador')]


def upgrade():
    op.create_table(
        'enlace_producto',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('tipo_producto', sa.String(length=20), nullable=False),
        sa.Column('producto_id', sa.Integer(), nullable=False),
        sa.Column('tienda', sa.String(length=200), nullable=False),
        sa.Column('url', sa.String(length=500), nullable=True),
        sa.Column('telefono', sa.String(length=50), nullable=True),
        sa.Column('precio_mxn', sa.Numeric(precision=10, scale=2), nullable=True),
        sa.Column('precio_verificado_en', sa.DateTime(timezone=True), nullable=True),
        sa.Column('descuento_pct', sa.Numeric(precision=5, scale=2), nullable=True),
        sa.Column('principal', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('activo', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text('now()')),
        sa.CheckConstraint(
            "tipo_producto IN ('bomba','panel_solar','controlador')",
            name='ck_enlace_producto_tipo_producto',
        ),
        sa.PrimaryKeyConstraint('id'),
        schema='catalogo',
    )
    op.create_index(
        'ix_enlace_producto_producto', 'enlace_producto',
        ['tipo_producto', 'producto_id'], schema='catalogo',
    )
    op.create_index(
        'ix_enlace_producto_activo', 'enlace_producto', ['activo'], schema='catalogo',
    )

    # Migra el proveedor único que ya existía. Solo las filas que de verdad
    # tienen algo: sin `proveedor` ni `proveedor_url` no hay enlace que
    # crear (`tienda` es NOT NULL, y "sin nombre" no le sirve a nadie).
    # COALESCE para el caso de tener URL pero no nombre de proveedor.
    for tabla, tipo in TABLAS:
        op.execute(f"""
            INSERT INTO catalogo.enlace_producto
                (tipo_producto, producto_id, tienda, url, telefono, precio_mxn, principal, activo)
            SELECT
                '{tipo}', id,
                COALESCE(NULLIF(TRIM(proveedor), ''), 'Proveedor'),
                proveedor_url, proveedor_telefono, precio_mxn, true, true
            FROM catalogo.{tabla}
            WHERE COALESCE(NULLIF(TRIM(proveedor), ''), proveedor_url) IS NOT NULL
        """)


def downgrade():
    op.drop_index('ix_enlace_producto_activo', table_name='enlace_producto', schema='catalogo')
    op.drop_index('ix_enlace_producto_producto', table_name='enlace_producto', schema='catalogo')
    op.drop_table('enlace_producto', schema='catalogo')
