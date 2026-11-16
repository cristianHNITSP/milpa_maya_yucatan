"""Doble factor TOTP y códigos de recuperación (usuario_2fa, codigo_recuperacion)

Revision ID: d1a5c9e7f302
Revises: c9e2a4d7b813
"""
from alembic import op
import sqlalchemy as sa


revision = "d1a5c9e7f302"
down_revision = "c9e2a4d7b813"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "usuario_2fa",
        sa.Column("usuario_id", sa.BigInteger(), sa.ForeignKey("usuario.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("secreto_cifrado", sa.Text(), nullable=False),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("ultimo_paso", sa.BigInteger(), nullable=True),
        sa.Column("activado_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_table(
        "codigo_recuperacion",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("usuario_id", sa.BigInteger(), sa.ForeignKey("usuario.id", ondelete="CASCADE"), nullable=False),
        sa.Column("codigo_hash", sa.String(64), nullable=False),
        sa.Column("usado_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_codigo_recuperacion_usuario", "codigo_recuperacion", ["usuario_id"])
    op.create_index("ix_codigo_recuperacion_hash", "codigo_recuperacion", ["codigo_hash"])


def downgrade():
    op.drop_index("ix_codigo_recuperacion_hash", table_name="codigo_recuperacion")
    op.drop_index("ix_codigo_recuperacion_usuario", table_name="codigo_recuperacion")
    op.drop_table("codigo_recuperacion")
    op.drop_table("usuario_2fa")
