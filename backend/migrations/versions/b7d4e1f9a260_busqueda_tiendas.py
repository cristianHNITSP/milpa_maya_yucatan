"""Búsquedas del bot de tiendas, con su estado y su pausa (catalogo.busqueda_tiendas)

Los avisos de "el asistente terminó" se perdían y la pausa tenía que ser
real y compartida entre aparatos: el estado, el aviso visto y el castigo por
pulsar Pausar/Reanudar sin parar viven en esta tabla.

Revision ID: b7d4e1f9a260
Revises: a3c8e51f7b92
"""
from alembic import op
import sqlalchemy as sa


revision = "b7d4e1f9a260"
down_revision = "a3c8e51f7b92"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "busqueda_tiendas",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("clave", sa.String(60), nullable=False),
        sa.Column("usuario_id", sa.Integer(), nullable=False),
        sa.Column("estado", sa.String(12), nullable=False, server_default="cola"),
        sa.Column("titulo", sa.String(160), nullable=True),
        sa.Column("nuevos", sa.Integer(), nullable=True),
        sa.Column("consulta", sa.Integer(), nullable=True),
        sa.Column("consultas", sa.Integer(), nullable=True),
        sa.Column("quedan", sa.Integer(), nullable=True),
        sa.Column("error", sa.String(400), nullable=True),
        sa.Column("creada_en", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("actualizada_en", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("terminada_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("vista_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("oculta_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("pausada_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("pausa_cambiada_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("pausa_cambios", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("pausa_bloqueada_hasta", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "estado IN ('cola','corriendo','pausando','pausada','reanudando','terminada','error')",
            name="ck_busqueda_tiendas_estado"),
        schema="catalogo",
    )
    op.create_index("ix_busqueda_tiendas_usuario", "busqueda_tiendas", ["usuario_id", "creada_en"], schema="catalogo")
    op.create_index("ux_busqueda_tiendas_viva", "busqueda_tiendas", ["clave"], unique=True, schema="catalogo",
                    postgresql_where=sa.text("estado IN ('cola','corriendo','pausando','pausada','reanudando')"))


def downgrade():
    op.drop_index("ux_busqueda_tiendas_viva", table_name="busqueda_tiendas", schema="catalogo")
    op.drop_index("ix_busqueda_tiendas_usuario", table_name="busqueda_tiendas", schema="catalogo")
    op.drop_table("busqueda_tiendas", schema="catalogo")
