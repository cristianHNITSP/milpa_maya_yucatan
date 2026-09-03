"""estado de backoff por motor de búsqueda del bot de candidatos

Cuánto se le puede pedir hoy a cada motor (DuckDuckGo, SearXNG, Brave,
Google CSE) sin adivinar un número fijo — ver `MotorBusquedaEstado` en
catalogo/models.py y `app/scraping/motores.py`.

Revision ID: d21843b2ee70
Revises: 18cec80c322b
"""
import sqlalchemy as sa
from alembic import op

revision = "d21843b2ee70"
down_revision = "18cec80c322b"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "motor_busqueda_estado",
        sa.Column("motor", sa.String(30), primary_key=True),
        sa.Column("limite_actual", sa.SmallInteger, nullable=False),
        sa.Column("actualizado_en", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.func.now()),
        schema="catalogo",
    )


def downgrade():
    op.drop_table("motor_busqueda_estado", schema="catalogo")
