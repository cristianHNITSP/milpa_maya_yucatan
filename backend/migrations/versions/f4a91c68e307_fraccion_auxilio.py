"""parcelas: la fracción mojada y la de auxilio son dos cosas y se multiplican

Revision ID: f4a91c68e307
Revises: e26f9a1b704d
Create Date: 2026-08-29 12:00:00.000000

`parcela.fraccion_riego` mezclaba dos ideas que no tienen nada que ver:

  FRACCIÓN MOJADA   es FÍSICA. En goteo se moja una franja a lo largo de
                    cada cinta y entre banda y banda el suelo queda seco.
                    Pasa siempre, se quiera o no, y sale de la geometría.

  RIEGO DE AUXILIO  es una DECISIÓN de manejo: dar a propósito solo una
                    parte del déficit, porque no alcanza el agua o porque
                    el cultivo aguanta.

Al ser un solo campo —y condicionado a `criterio_riego == 'auxilio'`—
no se podía decir lo más común de todo: «reposición total, pero en goteo
con cintas cada 0.75 m». La geometría medida se ignoraba justo en el
caso normal, así que capturarla no servía de nada.

Se renombra a `fraccion_auxilio` (con los datos que hubiera) y las dos
pasan a multiplicarse:

    fraccion = fraccion_mojada × fraccion_auxilio

Con reposición total la segunda es 1.0 y manda la geometría; con auxilio
y sin geometría manda la capturada, como antes. Nadie pierde nada y el
caso normal empieza a funcionar.
"""
from alembic import op
import sqlalchemy as sa

revision = 'f4a91c68e307'
down_revision = 'f37a0e8c5b19'
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("parcela", "fraccion_riego",
                    new_column_name="fraccion_auxilio", schema="parcelas")
    op.execute("""
        COMMENT ON COLUMN parcelas.parcela.fraccion_auxilio IS
        'Qué parte del déficit se repone a propósito (riego de auxilio). '
        'Es una decisión de manejo y solo aplica con criterio_riego = '
        'auxilio. NO confundir con la fracción mojada, que es física y '
        'sale de separacion_cintas_m / ancho_mojado_m: las dos se '
        'multiplican.'
    """)


def downgrade():
    op.alter_column("parcela", "fraccion_auxilio",
                    new_column_name="fraccion_riego", schema="parcelas")
