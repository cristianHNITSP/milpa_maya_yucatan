"""Rumbo del bloque de equipo, para no verse diagonal en el mapa

`sprites_equipo` ya trazaba los cables en ángulo recto, pero en el eje
LOCAL del bloque, que sale perpendicular al lado más cercano del
polígono (`_direccion_hacia_fuera`) — casi nunca alineado con el norte
del mapa. Un ángulo recto girado 37° se sigue viendo diagonal en pantalla
aunque sea ortogonal por dentro.

`orientacion_equipo_grados` deja fijar el rumbo a mano (0-360, sentido
horario desde el norte), para los presets "|"/"_"/diagonal en el
asistente. NULL sigue siendo el cálculo automático de siempre.

Revision ID: f8676e58cb3d
Revises: a511a85dfbc2
"""
from alembic import op
import sqlalchemy as sa


revision = "f8676e58cb3d"
down_revision = "a511a85dfbc2"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "parcela",
        sa.Column("orientacion_equipo_grados", sa.Numeric(5, 1), nullable=True),
        schema="parcelas",
    )
    op.create_check_constraint(
        "ck_parcela_orientacion_equipo",
        "parcela",
        "orientacion_equipo_grados IS NULL OR "
        "(orientacion_equipo_grados >= 0 AND orientacion_equipo_grados < 360)",
        schema="parcelas",
    )


def downgrade():
    op.drop_constraint("ck_parcela_orientacion_equipo", "parcela",
                       schema="parcelas", type_="check")
    op.drop_column("parcela", "orientacion_equipo_grados", schema="parcelas")
