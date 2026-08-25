"""catalogo: version_producto — respaldo y restauración de cada producto

Revision ID: d9a4c17b3e60
Revises: c2f8b34e7a91
Create Date: 2026-08-25 09:00:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

Para qué: la rutina de investigación ACTUALIZA productos que ya existen.
Sin un respaldo, una corrida con un dato mal leído de una ficha pisaba el
valor bueno y no había forma de volver atrás — ni de saber qué día ni por
qué cambió.

Cada fila es una FOTO COMPLETA del producto ANTES de un cambio (el
`to_dict()` entero en JSONB), con quién y por qué lo cambió. Foto completa
y no un diff por dos razones: restaurar es entonces "escribe esto tal
cual" en vez de deshacer cambios en orden inverso, y una ficha vieja se
sigue entendiendo aunque el modelo haya ganado columnas después.

Es distinto de `common.auditoria` (quién hizo qué en el sistema) y de
`catalogo.historial_precio` (cómo varió un precio): esto es "cómo era este
producto el martes pasado, y devuélvemelo así".
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = 'd9a4c17b3e60'
down_revision = 'c2f8b34e7a91'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'version_producto',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        # Mismo par polimórfico que historial_precio y enlace_producto.
        sa.Column('tipo_producto', sa.String(length=20), nullable=False),
        sa.Column('producto_id', sa.Integer(), nullable=False),
        # Consecutivo por producto (1, 2, 3...), para poder decir "restaura
        # la versión 3" sin depender de ids globales.
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('datos', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        # Por qué se guardó esta foto: 'investigacion' (la rutina de
        # scripts/catalogo_investigacion.py), 'edicion' (una persona en el
        # panel), 'validacion' (la tarea semanal), 'restauracion'.
        sa.Column('motivo', sa.String(length=40), nullable=False),
        sa.Column('detalle', sa.Text(), nullable=True),
        # Quién: NULL cuando la escribió una tarea automática, no una
        # persona. Sin FK porque `usuario` vive en otro schema y esta tabla
        # debe sobrevivir a la baja de la cuenta que hizo el cambio.
        sa.Column('usuario_id', sa.Integer(), nullable=True),
        sa.Column('creado_en', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text('now()')),
        sa.CheckConstraint(
            "tipo_producto IN ('bomba','panel_solar','controlador')",
            name='ck_version_producto_tipo_producto',
        ),
        sa.PrimaryKeyConstraint('id'),
        # Que no puedan existir dos "versión 3" del mismo producto: es la
        # llave con la que se restaura.
        sa.UniqueConstraint('tipo_producto', 'producto_id', 'version',
                            name='uq_version_producto_consecutivo'),
        schema='catalogo',
    )
    op.create_index(
        'ix_version_producto_producto', 'version_producto',
        ['tipo_producto', 'producto_id'], schema='catalogo',
    )
    op.create_index(
        'ix_version_producto_creado_en', 'version_producto',
        ['creado_en'], schema='catalogo',
    )


def downgrade():
    op.drop_index('ix_version_producto_creado_en', table_name='version_producto', schema='catalogo')
    op.drop_index('ix_version_producto_producto', table_name='version_producto', schema='catalogo')
    op.drop_table('version_producto', schema='catalogo')
