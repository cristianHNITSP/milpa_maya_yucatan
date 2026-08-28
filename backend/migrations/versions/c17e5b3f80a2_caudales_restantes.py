"""catalogo: caudal de doce bombas más, cada una con su fuente

Revision ID: c17e5b3f80a2
Revises: b6f0a72e394c
Create Date: 2026-08-28 01:00:00.000000

Segunda tanda de investigación de caudal. Van 24 de 26.

── Las cinco GRUNDFOS, por fin ─────────────────────────────────────────

En la migración e7a3d914f0c6 las dejé fuera porque no estaba seguro de si
el número del modelo era el caudal nominal o el máximo, ni en qué unidad.
Ya está resuelto, con la documentación del propio fabricante: el manual
de dimensionamiento de la serie SQ dice literalmente

    "Choose model family based on desired flow rate i.e. 15SQ for a flow
     rate of 15 gpm"

O sea que el número que abre el modelo es el caudal NOMINAL en galones
por minuto. Y el folleto SQFlex confirma el techo de la familia: 18 m³/h
(79 gpm) y 250 m de carga, que encaja con que el modelo más grande de la
gama sea el 77 SQF.

    3 SQF-3 .....  3 gpm =  0.68 m³/h
    6 SQF-3 .....  6 gpm =  1.36 m³/h
    11 SQF-2 .... 11 gpm =  2.50 m³/h
    25 SQF-3 .... 25 gpm =  5.68 m³/h
    40 SQF-5 .... 40 gpm =  9.09 m³/h

Es el NOMINAL, no el máximo de la curva. Se guarda igual y queda dicho:
usarlo en `caudal_max_m3h` hace que la regla del selector sea más
estricta de la cuenta —rechaza alguna bomba que quizá sí daría— y ese es
el error seguro. El contrario, dejar pasar una que no entrega, deja al
agricultor sin agua.

── Las demás, de ficha o de catálogo de serie ──────────────────────────

    ALTAMIRA KOR2 ....... 120 LPM =  7.20 m³/h   serie 50-120 LPM
    ALTAMIRA KOR4.5 ..... 350 LPM = 21.00 m³/h   serie 140-350 LPM
    IUSA XKS-750PW ...... 225 LPM = 13.50 m³/h   ficha Alcione
    IGOTO TBA69 .......... 95 LPM =  5.70 m³/h   ficha de distribuidores
    AQUA PAK MAX15-H .... 0.83 LPS =  3.00 m³/h  alta carga, poco gasto
    SUN PUMPS SDS ........ 3.9 GPM = 0.89 m³/h
    SUN PUMPS SDS-T ...... 2.0 GPM = 0.45 m³/h

Las dos ALTAMIRA y las dos SUN PUMPS son SERIES, no modelos: se toma el
extremo alto del rango de la familia, igual que ya se hizo con su carga.

Las SUN PUMPS son de diafragma y desplazamiento positivo, pensadas para
llevar poca agua muy lejos. Con 0.45 m³/h y $18,000 no van a ganar casi
ningún dimensionamiento de riego — y que eso se vea es justo el punto de
tener el dato.

── Las dos que siguen sin caudal ───────────────────────────────────────

RS2460: lo único publicado es un punto de la curva (250 L/h a 100 m), no
el máximo. Un punto no es una curva.

EVANS AQUA-7457W: el modelo sigue sin identificarse.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'c17e5b3f80a2'
down_revision = 'b6f0a72e394c'
branch_labels = None
depends_on = None

CAUDALES = {
    "GRUNDFOS | 3 SQF-3": (0.68, "Nominal 3 gpm de la designación Grundfos "
                                 "(manual SQ Sizing Guide). No es el máximo de curva."),
    "GRUNDFOS | 6 SQF-3": (1.36, "Nominal 6 gpm de la designación Grundfos."),
    "GRUNDFOS | 11 SQF 2": (2.50, "Nominal 11 gpm de la designación Grundfos."),
    "GRUNDFOS | 25 SQF 3": (5.68, "Nominal 25 gpm de la designación Grundfos."),
    "GRUNDFOS | 40 SQF 5": (9.09, "Nominal 40 gpm de la designación Grundfos."),
    "ALTAMIRA | KOR2": (7.20, "Serie KOR2: 2 LPS nominal, rango 50-120 LPM, "
                              "carga 14-410 mca (ficha Altamira / TMS)."),
    "ALTAMIRA | KOR4.5": (21.00, "Serie KOR4.5: 4.5 LPS nominal, rango 140-350 "
                                 "LPM, carga 14-146 mca (ficha Altamira / TMS)."),
    "IUSA | XKS-750PW": (13.50, "Ficha Alcione: 1 HP, 127 V, 3450 rpm, 225 LPM."),
    "IGOTO | TBA69": (5.70, "Distribuidores (Amazon, MercadoLibre, ferreterías): "
                            "95 L/min, 1 HP, 750 W."),
    "AQUA PAK | MAX15-H/12303H": (3.00, "Ficha Aquatienda: 0.83 LPS (13.2 GPM) a "
                                        "máxima eficiencia. Serie de alta carga."),
    "SUN PUMPS | SDS SERIES": (0.89, "Familia SDS: hasta 3.9 GPM (SDS-Q-128). "
                                     "Diafragma de desplazamiento positivo."),
    "SUN PUMPS | SDS-T SERIES": (0.45, "SDS-T-128: 0.6-2 GPM (2.3-7.6 LPM), "
                                       "hasta 70 m."),
}


def upgrade():
    for clave, (caudal, fuente) in CAUDALES.items():
        op.execute(sa.text("""
            UPDATE catalogo.bomba
               SET caudal_max_m3h = :caudal,
                   specs_fuente = COALESCE(specs_fuente || ' | ', '') || :fuente,
                   specs_verificadas_en = CURRENT_DATE
             WHERE clave = :clave AND caudal_max_m3h IS NULL
        """).bindparams(caudal=caudal, fuente=fuente, clave=clave))


def downgrade():
    for clave in CAUDALES:
        op.execute(sa.text(
            "UPDATE catalogo.bomba SET caudal_max_m3h = NULL WHERE clave = :c"
        ).bindparams(c=clave))
