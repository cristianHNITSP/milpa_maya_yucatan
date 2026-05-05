"""add intentos_fallidos to usuario and token_blocklist table

Revision ID: a1b2c3d4e5f6
Revises: 5acd1b1a119b
Create Date: 2026-05-05 00:00:00.000000

OWASP A07 — Lockout por fuerza bruta + revocación de JWT (logout).
"""
from alembic import op
import sqlalchemy as sa


revision = "a1b2c3d4e5f6"
down_revision = "5acd1b1a119b"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1) Contador de intentos fallidos en usuario (soporta lockout real)
    op.add_column(
        "usuario",
        sa.Column(
            "intentos_fallidos",
            sa.SmallInteger(),
            nullable=False,
            server_default="0",
        ),
    )

    # 2) Tabla de tokens revocados (logout invalida access tokens al instante)
    op.create_table(
        "token_blocklist",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("jti", sa.String(length=36), nullable=False, unique=True),
        sa.Column("usuario_id", sa.BigInteger(), nullable=True),
        sa.Column("expira_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_token_blocklist_jti", "token_blocklist", ["jti"], unique=True)
    op.create_index("ix_token_blocklist_expira_en", "token_blocklist", ["expira_en"])


def downgrade() -> None:
    op.drop_index("ix_token_blocklist_expira_en", table_name="token_blocklist")
    op.drop_index("ix_token_blocklist_jti", table_name="token_blocklist")
    op.drop_table("token_blocklist")
    op.drop_column("usuario", "intentos_fallidos")
