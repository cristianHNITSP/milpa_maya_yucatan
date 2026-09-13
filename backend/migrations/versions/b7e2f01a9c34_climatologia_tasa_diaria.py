"""gis: la climatología pasa a TASAS DIARIAS y deja de fingir meses de 30 días

Revision ID: b7e2f01a9c34
Revises: 814ec28fd60c

`climatologia_et0_municipio` guardaba el total de un mes FICTICIO de 30
días: la ingesta multiplicaba la tasa diaria de Penman por 30 (`tasks.py`)
y el motor volvía a dividir entre 30 (`data/riego.py::DIAS_MES`). Los dos
se cancelaban, así que el dimensionamiento salía bien — pero los extremos
del par vivían en archivos distintos y nada los ataba.

── Por qué no bastaba con documentarlo ─────────────────────────────────

Arreglar UN solo lado —pasar la ingesta a días de calendario y dejar el
÷30— deja febrero 6.7 % corto y los meses de 31 días 3.3 % largos. Y eso
no es cosmético: medido sobre los 106 municipios, 7 tienen menos de 7 % de
margen entre su mes crítico y el segundo, o sea dentro de la banda en que
ese sesgo cambia CUÁL es el mes que dimensiona el sistema. Los dos más
apretados están en 3.3 %, exactamente el tamaño del sesgo de un mes de 31.

La corrección no es "usar días reales" sino quitar el par de en medio: se
guarda la TASA, y el calendario aparece una sola vez
(`app.data.dias_del_mes`), solo donde de verdad convierte una tasa en el
volumen de un periodo. El renombre es el mecanismo: ningún consumidor
puede seguir leyendo `valor` y creer que sabe qué contiene.

── Lo que cambia y lo que no ───────────────────────────────────────────

NO cambia el dimensionamiento. El déficit es `max(0, ETc − Pe)` y todo
escala por los mismos días:

    max(0, ETc·d − Pe·d) = d · max(0, ETc − Pe)

así que dividir al final entre los mismos `d` que se multiplicó al
principio devuelve el mismo número. Comprobado en
`tests/test_caracterizacion_tasa_diaria.py`, que congela la tasa diaria
del caso de Valladolid medida ANTES de este cambio.

SÍ cambian dos cosas, las dos para bien:
  · El volumen ANUAL. Sumaba doce meses de 30 = 360 días; ahora son 365.
  · El contraste contra la cubeta clase A, que compara mm/día contra
    mm/día en vez de un mes de 30 contra uno de calendario.

── Tres decimales ──────────────────────────────────────────────────────

`Numeric(6,2)` se queda corto para una tasa: al dividir entre 30, la
segunda cifra decimal del total mensual cae en la tercera de la diaria.
"""
from alembic import op
import sqlalchemy as sa

revision = "b7e2f01a9c34"
down_revision = "814ec28fd60c"
branch_labels = None
depends_on = None

_TABLA = "climatologia_et0_municipio"
_ESQUEMA = "gis"


def upgrade():
    # Primero la precisión, después el nombre: al revés, el ALTER TYPE
    # tendría que ir contra un nombre que acaba de cambiar y la migración
    # se lee peor de lo que es.
    op.alter_column(_TABLA, "valor", type_=sa.Numeric(6, 3),
                    existing_nullable=False, schema=_ESQUEMA)
    op.alter_column(_TABLA, "precipitacion", type_=sa.Numeric(6, 3),
                    existing_nullable=True, schema=_ESQUEMA)

    # Los 1 272 registros existentes son totales de un mes de 30 días.
    # Dividirlos entre 30 los convierte en la tasa que de verdad calculó
    # Penman: no se pierde información ni se inventa ninguna.
    op.execute(f"""
        UPDATE {_ESQUEMA}.{_TABLA}
           SET valor = valor / 30.0,
               precipitacion = precipitacion / 30.0
    """)

    op.alter_column(_TABLA, "valor", new_column_name="et0_mm_dia",
                    schema=_ESQUEMA)
    op.alter_column(_TABLA, "precipitacion", new_column_name="precipitacion_mm_dia",
                    schema=_ESQUEMA)


def downgrade():
    op.alter_column(_TABLA, "et0_mm_dia", new_column_name="valor",
                    schema=_ESQUEMA)
    op.alter_column(_TABLA, "precipitacion_mm_dia", new_column_name="precipitacion",
                    schema=_ESQUEMA)
    op.execute(f"""
        UPDATE {_ESQUEMA}.{_TABLA}
           SET valor = valor * 30.0,
               precipitacion = precipitacion * 30.0
    """)
    op.alter_column(_TABLA, "valor", type_=sa.Numeric(6, 2),
                    existing_nullable=False, schema=_ESQUEMA)
    op.alter_column(_TABLA, "precipitacion", type_=sa.Numeric(6, 2),
                    existing_nullable=True, schema=_ESQUEMA)
