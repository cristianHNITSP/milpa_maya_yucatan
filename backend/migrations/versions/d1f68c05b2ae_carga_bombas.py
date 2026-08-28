"""catalogo: estructurar la carga y la potencia que ya estaban investigadas

Revision ID: d1f68c05b2ae
Revises: c4a91e7b3d68
Create Date: 2026-08-27 17:00:00.000000

`carga_max_m` y `potencia_hp` estaban vacías en las 26 bombas, pero el
dato no faltaba del todo: estaba en `profundidad_max_m` y en el texto
libre de `observaciones`, de la investigación por modelo que ya se hizo.
Esto lo pasa a columnas, que es donde el selector puede usarlo.

── Qué se copia y qué NO ───────────────────────────────────────────────

SUMERGIBLES (22): `profundidad_max_m` se investigó de las fichas como la
altura máxima que levanta la bomba, así que es su carga. Se copia.

SUPERFICIE (4): ahí `profundidad_max_m` vale 7 m y NO es carga, es el
límite físico de SUCCIÓN — la presión atmosférica, que no depende de la
marca. Una bomba de superficie puede tener 30 m de carga y solo 7 de
succión. Copiarlo sería excluirlas de cualquier proyecto con carga por
encima de 7 m, que son todos. Se quedan nulas hasta que alguien
investigue su curva.

`potencia_hp` sale de las observaciones donde la investigación lo dejó
escrito: cuatro modelos. El resto se queda nulo.

── Lo que sigue faltando ───────────────────────────────────────────────

El CAUDAL, en las 26. No está en ninguna fila ni en ningún texto, y no se
puede deducir de la carga ni de la potencia sin la curva del fabricante.
Es lo único que impide cerrar la selección como la hace el informe de
Valladolid —cruzar caudal contra carga— y hay que ir a buscarlo modelo
por modelo. La regla `caudal_alcanza` ya está puesta y deja pasar a las
que no lo declaran, así que empezará a filtrar sola en cuanto se llene.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'd1f68c05b2ae'
down_revision = 'c4a91e7b3d68'
branch_labels = None
depends_on = None

# Los HP que la investigación dejó escritos en `observaciones`.
POTENCIAS_HP = {
    "ALTAMIRA | KOR4.5": 4.5,
    "EVANS | 5 HP": 5.0,
    "EVANS | SD4100ME300G3": 3.0,
    "HYUNDAI | HYWP1500": 1.5,
}


def upgrade():
    op.execute("""
        UPDATE catalogo.bomba
           SET carga_max_m = profundidad_max_m
         WHERE tipo_bomba = 'sumergible'
           AND profundidad_max_m IS NOT NULL
           AND carga_max_m IS NULL
    """)
    for clave, hp in POTENCIAS_HP.items():
        op.execute(sa.text(
            "UPDATE catalogo.bomba SET potencia_hp = :hp "
            " WHERE clave = :clave AND potencia_hp IS NULL"
        ).bindparams(hp=hp, clave=clave))


def downgrade():
    op.execute("UPDATE catalogo.bomba SET carga_max_m = NULL")
    op.execute("UPDATE catalogo.bomba SET potencia_hp = NULL")
