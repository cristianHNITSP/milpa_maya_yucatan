"""La red de tubería que traza la interfaz, guardada con la parcela

El recorrido de la conducción (bomba → bloques sembrados) lo calcula ahora
la interfaz mientras se arrastra el pozo: esperar al servidor en cada
movimiento no da esa respuesta. Aquí se guarda lo que manda, para que el
motor dimensione con EL MISMO tendido que el agricultor vio dibujado y no
con uno recalculado que podría diferir.

Se guarda en la PARCELA y no en el proyecto porque describe el terreno —
dónde está el pozo y por dónde va la zanja—, igual que `punto_equipo` y
`rejilla_meta`: sobrevive a recalcular la propuesta y no se duplica por
cada escenario.

Forma: `{"tramos": [[[lng, lat], ...], ...], "longitud_m": float,
"codos": int, "bloques": int}`. La valida `gis/routes.py` antes de
aceptarla — ver el porqué allí.

Revision ID: ed61e9e77941
Revises: cae7cd09ab87
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "ed61e9e77941"
down_revision = "cae7cd09ab87"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "parcela",
        sa.Column("red_conduccion", postgresql.JSONB, nullable=True),
        schema="parcelas",
    )


def downgrade():
    op.drop_column("parcela", "red_conduccion", schema="parcelas")
