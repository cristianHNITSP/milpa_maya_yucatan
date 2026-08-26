"""catalogo: soft delete de enlaces + historial de descuentos

Revision ID: d8e3f5a91c60
Revises: c4f9b12e7d38
Create Date: 2026-08-26 06:00:00.000000

Escrita a mano (mismo motivo de siempre: autogenerate arrastra ruido de
postgis_tiger_geocoder/topology, que no están modelados).

Nace de una pérdida real de datos. Un enlace de producto se borró desde la
app y desapareció de la base en el acto: sin confirmación previa, sin paso
por "Eliminados" y sin ninguna forma de consultar qué descuento tenía. Se
pudo reconstruir SOLO porque la ruta guardaba `datos_antes` en
`audit.auditoria` — o sea, por suerte, no por diseño: la auditoría es un
registro de quién hizo qué, no un mecanismo de recuperación, y nadie
debería depender de ella para recobrar un dato.

Dos cambios:

1. `enlace_producto.deleted_at` — el enlace entra en el mismo ciclo que
   ya tienen productos, parcelas, proyectos y usuarios: baja reversible
   primero, borrado definitivo como segundo paso explícito.

2. `historial_precio` gana `enlace_id`, `origen` y
   `descuento_vigente_hasta`. La tabla ya guardaba precios y descuentos,
   pero solo los que capturaba la rutina de verificación y sin decir a
   qué tienda concreta pertenecían cuando un producto tiene varias. Con
   estas tres columnas pasa a ser el historial completo: qué descuento
   hubo, en qué tienda, hasta cuándo valía y si lo escribió una persona o
   el bot.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'd8e3f5a91c60'
down_revision = 'c4f9b12e7d38'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        'enlace_producto',
        sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True),
        schema='catalogo',
    )
    # Índice parcial: las consultas normales piden SIEMPRE los vivos
    # (`deleted_at IS NULL`) y los eliminados son unos pocos. Un índice
    # sobre la columna entera ocuparía espacio indexando el NULL de cada
    # fila viva; el parcial solo cubre las bajas.
    op.create_index(
        'ix_enlace_producto_eliminados',
        'enlace_producto', ['deleted_at'],
        unique=False, schema='catalogo',
        postgresql_where=sa.text('deleted_at IS NOT NULL'),
    )

    op.add_column(
        'historial_precio',
        sa.Column('enlace_id', sa.Integer(), nullable=True),
        schema='catalogo',
    )
    # ondelete SET NULL y no CASCADE: si algún día el enlace se borra de
    # verdad, su historial de precios NO debe irse con él — es justo lo
    # que hacía falta y no había. La fila conserva `tienda` y `url`, así
    # que sigue diciendo de dónde salió el dato aunque el enlace ya no
    # exista.
    op.create_foreign_key(
        'fk_historial_precio_enlace', 'historial_precio', 'enlace_producto',
        ['enlace_id'], ['id'],
        source_schema='catalogo', referent_schema='catalogo',
        ondelete='SET NULL',
    )
    op.create_index(
        'ix_historial_precio_enlace', 'historial_precio', ['enlace_id'],
        unique=False, schema='catalogo',
    )

    # 'rutina'  — lo capturó verificar_precios_catalogo
    # 'manual'  — lo escribió una persona (app Ionic o Flask-Admin)
    # 'baja'    — instantánea tomada al dar de baja el enlace
    op.add_column(
        'historial_precio',
        sa.Column('origen', sa.String(length=20), nullable=False,
                  server_default='rutina'),
        schema='catalogo',
    )
    op.create_check_constraint(
        'ck_historial_precio_origen', 'historial_precio',
        "origen IN ('rutina','manual','baja')",
        schema='catalogo',
    )

    op.add_column(
        'historial_precio',
        sa.Column('descuento_vigente_hasta', sa.Date(), nullable=True),
        schema='catalogo',
    )


def downgrade():
    op.drop_column('historial_precio', 'descuento_vigente_hasta', schema='catalogo')
    op.drop_constraint('ck_historial_precio_origen', 'historial_precio',
                       schema='catalogo', type_='check')
    op.drop_column('historial_precio', 'origen', schema='catalogo')
    op.drop_index('ix_historial_precio_enlace', table_name='historial_precio',
                  schema='catalogo')
    op.drop_constraint('fk_historial_precio_enlace', 'historial_precio',
                       schema='catalogo', type_='foreignkey')
    op.drop_column('historial_precio', 'enlace_id', schema='catalogo')
    op.drop_index('ix_enlace_producto_eliminados', table_name='enlace_producto',
                  schema='catalogo')
    op.drop_column('enlace_producto', 'deleted_at', schema='catalogo')
