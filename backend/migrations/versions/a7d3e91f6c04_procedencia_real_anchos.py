"""parcelas: se escribe la procedencia REAL de los números del goteo

Revision ID: a7d3e91f6c04
Revises: f2a840cd61b7

La migración `e5c73b19d8a0` añadió la columna `fuente` y la dejó en NULL,
que era lo honesto mientras nadie hubiera comprobado nada. Aquí se
comprueba y se escribe lo que salió.

── Los marcos de siembra: SÍ tienen respaldo ───────────────────────────

Los presets de separación ENTRE CINTAS corresponden a marcos de siembra de
la milpa peninsular, y el propio catálogo de cultivos los documenta en
`Cultivo.marco_siembra_nota` (maíz 75-90 cm, frijol ~60 cm, calabaza
1.5-2 m). Es una fuente interna, verificable y coherente con los valores.
Se escribe.

── Los anchos de banda húmeda: la fuente citada NO comprueba ───────────

La migración `a1d5e8b7c930` afirmaba que los anchos (0.45 / 0.75 / 1.10 m)
salían de «FAO-56 §7 para la banda húmeda». Se fue a mirar: **FAO-56 no
contiene anchos de banda por textura de suelo**. Lo único que tabula sobre
esto es la Tabla 20, y son FRACCIONES de superficie mojada por método de
riego (goteo 0.30-0.40), sin conversión a metros y sin ninguna
dependencia de la textura. El documento no dice de dónde sale un ancho de
banda en metros, ni aquí ni en el capítulo 7.

Así que la cita no se copia: sería darle respaldo documental a un número
que no lo tiene. Se escribe lo que de verdad se sabe —que son valores de
referencia sin fuente comprobada— y se deja la comprobación pendiente.

Por qué importa: esos tres anchos son el numerador de la fracción mojada
de TODO el goteo del sistema, y ninguna de las 13 parcelas ha medido la
suya. Con la corrección de la versión 8 del método ya no escalan la bomba
—la fracción solo corrige la etapa inicial— pero siguen decidiendo cuánta
agua se pide mientras la planta es chica.

Qué lo cerraría: medir la banda en la instalación de Valladolid 24 h
después de un riego, en superficie y a 0.15 m de profundidad. Es una
tarde, y sustituye tres números sin ancla por tres medidos.

Create Date: 2026-09-06
"""
from alembic import op
import sqlalchemy as sa

revision = "a7d3e91f6c04"
down_revision = "f2a840cd61b7"
branch_labels = None
depends_on = None

ESQUEMA = "parcelas"

FUENTE_MARCOS = (
    "Marcos de siembra de la milpa peninsular; ver Cultivo.marco_siembra_nota"
)
SIN_COMPROBAR = (
    "Sin fuente comprobada. Se citó FAO-56 §7, pero FAO-56 no tabula anchos "
    "de banda por textura: solo fracciones por método (Tabla 20). Pendiente "
    "de medir en campo."
)


def upgrade():
    op.execute(sa.text(
        f"UPDATE {ESQUEMA}.separacion_cinta_preset SET fuente = :f "
        "WHERE eje = 'entre_cintas' AND fuente IS NULL"
    ).bindparams(f=FUENTE_MARCOS))

    op.execute(sa.text(
        f"UPDATE {ESQUEMA}.textura_suelo SET fuente = :f WHERE fuente IS NULL"
    ).bindparams(f=SIN_COMPROBAR))


def downgrade():
    op.execute(sa.text(
        f"UPDATE {ESQUEMA}.separacion_cinta_preset SET fuente = NULL "
        "WHERE fuente = :f").bindparams(f=FUENTE_MARCOS))
    op.execute(sa.text(
        f"UPDATE {ESQUEMA}.textura_suelo SET fuente = NULL "
        "WHERE fuente = :f").bindparams(f=SIN_COMPROBAR))
