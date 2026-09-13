"""parcelas: el ancho de banda húmeda deja de estar sin fuente

Revision ID: e83c1a45d70f
Revises: d5b82e04c917

`ancho_mojado_m` era el último número del motor sin respaldo. Se buscó en
serio y por fin apareció donde tenía que estar: en un manual de diseño de
riego, no en un tratado de evapotranspiración.

── La fuente ──────────────────────────────────────────────────────────

USDA-NRCS (2013). *National Engineering Handbook*, Part 623 Irrigation,
Chapter 7 «Microirrigation», Tabla 7-14: «Estimates of area (Aw) wetted
in various soils». Es el manual de ingeniería del servicio de
conservación de suelos de Estados Unidos — un documento de diseño,
público y revisado.

La tabla da el ancho de franja húmeda (Sw) por clase textural, para suelo
homogéneo y 76 cm de profundidad radicular:

    gruesa (arenas)                46 cm
    media  (francos)               91 cm
    fina   (arcillosos)           107 cm

── Y el catálogo ya estaba bien ───────────────────────────────────────

Contrastado contra esa tabla, lo que llevaba años en la base sin cita:

    arenoso    45 cm  contra  46   −2 %
    franco     75 cm  contra  91  −18 %
    arcilloso 110 cm  contra 107   +3 %

Dos de los tres coinciden dentro del 3 %. Quien puso esos números sabía
lo que hacía; lo que faltaba era poder demostrarlo.

── Por qué no se ajusta el franco al 91 de la tabla ───────────────────

Porque la tabla es para un emisor PUNTUAL de 3.785 L/h (1 galón/hora), y
la cinta del catálogo entrega 3.33 L/h por METRO con goteros cada 30 cm
— o sea alrededor de 1 L/h por gotero, menos de un tercio. Menos caudal
moja menos a lo ancho, así que quedar por debajo de la tabla es la
dirección correcta, no un error. Subir el franco a 91 cm sería aplicar
una tabla fuera de su caudal.

Se deja el valor y se escribe la referencia con su salvedad. Un número
que coincide con un manual oficial dentro del 3 % en dos de tres clases,
y que se separa en la tercera por una razón física identificada, es un
número defendible.

── Una nota de la propia tabla que aquí importa ───────────────────────

Su nota 3 dice: «if clays are cracked, treat as coarse to medium soils».
El ak'alche' de las hondonadas se agrieta al secar —es lo que el propio
catálogo describe para que el agricultor lo reconozca— así que en
temporada seca su banda se comporta como la de un suelo más grueso, no
más fino. Queda anotado para quien revise el valor del arcilloso.

Create Date: 2026-09-06
"""
from alembic import op
import sqlalchemy as sa

revision = "e83c1a45d70f"
down_revision = "d5b82e04c917"
branch_labels = None
depends_on = None

ESQUEMA = "parcelas"

CITA = (
    "Ancho de banda: USDA-NRCS (2013), National Engineering Handbook Part 623 "
    "cap. 7 Microirrigation, Tabla 7-14 (gruesa 46 cm, media 91, fina 107; "
    "emisor puntual de 3.785 L/h, 76 cm de profundidad). Nuestros valores "
    "quedan por debajo porque la cinta entrega ~1 L/h por gotero. "
    "Clasificación: Palma-López y Bautista (2019), Bol. Soc. Geol. Mex. "
    "71(2):249-260, doi:10.18268/BSGM2019v71n2a2."
)

# La nota 3 de la tabla, que aplica al ak'alche'.
NOTA_GRIETA = (
    " Al agrietarse en seco se comporta como un suelo más grueso "
    "(USDA-NRCS Tabla 7-14, nota 3)."
)


def upgrade():
    op.execute(sa.text(
        f"UPDATE {ESQUEMA}.textura_suelo SET fuente = :f"
    ).bindparams(f=CITA))

    op.execute(sa.text(
        f"UPDATE {ESQUEMA}.textura_suelo "
        "SET como_se_reconoce = como_se_reconoce || :n "
        "WHERE clave = 'arcilloso' AND como_se_reconoce NOT LIKE '%agrietarse en seco%'"
    ).bindparams(n=NOTA_GRIETA))


def downgrade():
    op.execute(
        f"UPDATE {ESQUEMA}.textura_suelo "
        "SET como_se_reconoce = replace(como_se_reconoce, "
        f"'{NOTA_GRIETA}', '') WHERE clave = 'arcilloso'")
