"""parcelas: dónde se planta el equipo

Revision ID: b6c40f9e2a81
Revises: a58e0d3c7f16
Create Date: 2026-08-29 16:00:00.000000

La propuesta dice qué bomba, cuántos paneles y qué estructura, pero no
dónde va nada de eso. `parcela.pozo_id` y `distancia_pozo_m` existen y
están NULOS en las tres parcelas de la base: nadie ha dicho dónde está el
pozo, y sin ese punto la mitad del sistema no se puede colocar sobre el
mapa.

`punto_equipo` es ese ancla: la boca del pozo, y junto a ella el
controlador, el arreglo y su estructura. Se fija tocando el mapa.

── Por qué un punto propio y no reutilizar `pozo_id` ───────────────────

`gis.pozo` son los pozos de monitoreo de CONAGUA, medidos entre 1988 y
2004 — sirven para interpolar la profundidad del nivel freático, no para
decir dónde perforó este agricultor. Apuntar la parcela a uno de ellos
diría que el equipo va a kilómetros de distancia.

Queda NULO hasta que alguien lo marque, y mientras tanto el trazado
dibuja los emisores pero no el equipo, con el aviso de que falta.
"""
from alembic import op
import sqlalchemy as sa
from geoalchemy2 import Geometry

revision = 'b6c40f9e2a81'
down_revision = 'a58e0d3c7f16'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("parcela",
                  sa.Column("punto_equipo",
                            Geometry(geometry_type="POINT", srid=4326,
                                     spatial_index=False),
                            nullable=True),
                  schema="parcelas")
    op.execute("""
        COMMENT ON COLUMN parcelas.parcela.punto_equipo IS
        'Boca del pozo: donde se plantan bomba, controlador, arreglo y '
        'estructura. Lo marca el usuario en el mapa. NO es gis.pozo, que '
        'son los de monitoreo de CONAGUA y sirven para interpolar el '
        'nivel freatico, no para ubicar este equipo.'
    """)


def downgrade():
    op.drop_column("parcela", "punto_equipo", schema="parcelas")
