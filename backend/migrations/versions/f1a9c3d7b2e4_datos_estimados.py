"""datos estimados en el catalogo

Cada producto y candidato guarda en `estimados` los campos que el asistente
estimo (con metodo, n, quien lo acepto y cuando), para marcarlos «por
investigar» y avisar en el calculo.

Revision ID: f1a9c3d7b2e4
Revises: e7a1c0d0e003
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "f1a9c3d7b2e4"
down_revision = "e7a1c0d0e003"
branch_labels = None
depends_on = None

TABLAS = ("bomba", "panel_solar", "controlador", "tuberia", "producto_candidato")


def upgrade():
    for t in TABLAS:
        op.add_column(
            t,
            sa.Column("estimados", postgresql.JSONB(astext_type=sa.Text()), nullable=False,
                      server_default=sa.text("'{}'::jsonb")),
            schema="catalogo")


def downgrade():
    for t in TABLAS:
        op.drop_column(t, "estimados", schema="catalogo")
