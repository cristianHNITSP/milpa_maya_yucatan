"""historial de eventos por candidato, paginado

Ver `CandidatoEvento` en catalogo/models.py — reportado tal cual: "estaría
cool tenerlos y organizarlo, nuevamente paginado de 10 en 10 para estas
actualizaciones con fecha".

Revision ID: 46ac7532c6c8
Revises: f5a436913ffa
"""
import sqlalchemy as sa
from alembic import op

revision = "46ac7532c6c8"
down_revision = "f5a436913ffa"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "candidato_evento",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("candidato_id", sa.Integer, nullable=False),
        sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("detalle", sa.String(300), nullable=True),
        sa.Column("creado_en", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.func.now()),
        schema="catalogo",
    )
    op.create_index(
        "ix_candidato_evento_candidato_id", "candidato_evento", ["candidato_id"],
        schema="catalogo",
    )


def downgrade():
    op.drop_index("ix_candidato_evento_candidato_id", table_name="candidato_evento", schema="catalogo")
    op.drop_table("candidato_evento", schema="catalogo")
