"""Decisión del usuario sobre compartir su ubicación, y cuándo se guardó.

Revision ID: b3e7a1c9d052
Revises: a7c2e91d4b58
Create Date: 2026-09-24

`usuario.ubicacion` (punto PostGIS) existía pero ningún flujo la escribía:
al conceder la ubicación solo se guardaba el MUNICIPIO. Ahora se guarda el
punto real (para abrir el mapa donde estás, desde cualquier dispositivo) y
con él dos columnas:

- `ubicacion_decision`: 'aceptada' o 'rechazada'. NULL = aún no se le
  preguntó. Con 'rechazada' el mapa no vuelve a preguntar (pedido: "si le
  doy que no, ahí ya no vuelve a salir"), y vale en todos sus dispositivos
  porque vive en la cuenta y no en el navegador.
- `ubicacion_actualizada_en`: cuándo se guardó el punto por última vez.
"""
from alembic import op
import sqlalchemy as sa

revision = "b3e7a1c9d052"
down_revision = "a7c2e91d4b58"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "usuario",
        sa.Column("ubicacion_decision", sa.String(16), nullable=True,
                  comment="'aceptada' o 'rechazada'; NULL = aún no se le preguntó"),
    )
    op.add_column(
        "usuario",
        sa.Column("ubicacion_actualizada_en", sa.DateTime(timezone=True), nullable=True,
                  comment="Cuándo se guardó `ubicacion` por última vez"),
    )
    op.create_check_constraint(
        "ck_usuario_ubicacion_decision", "usuario",
        "ubicacion_decision IS NULL OR ubicacion_decision IN ('aceptada', 'rechazada')",
    )


def downgrade():
    op.drop_constraint("ck_usuario_ubicacion_decision", "usuario", type_="check")
    op.drop_column("usuario", "ubicacion_actualizada_en")
    op.drop_column("usuario", "ubicacion_decision")
