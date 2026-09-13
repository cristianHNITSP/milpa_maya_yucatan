"""parcelas: los catálogos de riego dicen de dónde salen sus números

Revision ID: e5c73b19d8a0
Revises: d4f18c02ab55

`TexturaSuelo.ancho_mojado_m` (0.45 / 0.75 / 1.10 m) es el NUMERADOR de la
fracción de suelo mojada, que multiplica la demanda de agua de todo el
goteo del sistema. Y no está anclado a nada citable: el modelo no tenía
dónde escribir de dónde salió.

Importa por dos motivos medidos:

  · De las 13 parcelas del sistema, NINGUNA ha medido su banda húmeda ni
    su separación de cintas. O sea que hoy el 100 % del goteo se
    dimensiona con estos tres números.
  · Con el catálogo actual, maíz en suelo franco da una fracción mojada
    de 0.9375 — «prácticamente no queda franja seca», que es la
    descripción de la aspersión, no del goteo. El propio documento que
    genera el sistema dibuja lo contrario.

── Por qué nullable y sin valor por omisión ────────────────────────────

Se podría escribir "FAO-56" y quedarnos tranquilos. Sería fabricar la
auditoría: nadie ha comprobado que esos tres anchos salgan de ahí. Un
NULL es la marca honesta de «este número no tiene ancla todavía», y es
visible en el panel de administración precisamente para que incomode
hasta que alguien lo llene con algo comprobable.

Esta migración NO cambia ningún cálculo: solo añade dónde escribir la
procedencia.

Create Date: 2026-09-06
"""
from alembic import op
import sqlalchemy as sa

revision = "e5c73b19d8a0"
down_revision = "d4f18c02ab55"
branch_labels = None
depends_on = None

ESQUEMA = "parcelas"


def upgrade():
    for tabla in ("textura_suelo", "separacion_cinta_preset"):
        op.add_column(tabla, sa.Column("fuente", sa.String(200), nullable=True),
                      schema=ESQUEMA)


def downgrade():
    for tabla in ("textura_suelo", "separacion_cinta_preset"):
        op.drop_column(tabla, "fuente", schema=ESQUEMA)
