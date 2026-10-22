"""¿El pozo es nuevo o ya estaba? (estadística y auditoría)

`pozo_existente`: TRUE = el agricultor ya tenía el pozo; FALSE = habrá que
perforarlo; NULL = no lo dijo. No entra al cálculo ni a la huella de las
propuestas: es un dato del sitio, para saber cuántos proyectos aprovechan
infraestructura existente y cuántos piden obra.

Revision ID: a3c8e51f7b92
Revises: e2a4c6b8d013
"""
from alembic import op
import sqlalchemy as sa


revision = "a3c8e51f7b92"
down_revision = "e2a4c6b8d013"
branch_labels = None
depends_on = None


def upgrade():
    for tabla in ("parcela", "parcela_zona"):
        op.add_column(tabla, sa.Column("pozo_existente", sa.Boolean(), nullable=True),
                      schema="parcelas")


def downgrade():
    for tabla in ("parcela_zona", "parcela"):
        op.drop_column(tabla, "pozo_existente", schema="parcelas")
