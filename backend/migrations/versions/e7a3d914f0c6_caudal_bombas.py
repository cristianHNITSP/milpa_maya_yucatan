"""catalogo: caudal de las bombas que se pudo confirmar en ficha

Revision ID: e7a3d914f0c6
Revises: d1f68c05b2ae
Create Date: 2026-08-27 18:00:00.000000

`caudal_max_m3h` estaba vacío en las 26. Investigación por modelo, igual
que se hizo con la profundidad y los precios. Seis confirmados en ficha
del fabricante o del distribuidor; los otros veinte se quedan nulos.

── Qué significa exactamente este número ───────────────────────────────

Es el caudal al MÍNIMO de carga, o sea el máximo de la curva. NO es lo
que la bomba entrega en el proyecto: la KOLOS3-47-40-4 da 46 L/min a
5 mca y 5 L/min a 45 mca, nueve veces menos. La ficha de TMS trae los dos
extremos y quedan anotados en `observaciones` de cada una.

Por eso la regla `caudal_alcanza` del selector es NECESARIA pero no
suficiente: una bomba cuyo máximo ya está por debajo de lo que hace falta
seguro que no sirve; una por encima puede seguir sin servir a la carga
del proyecto. Descarta lo imposible sin afirmar que lo demás alcanza. Para
afirmarlo hace falta la curva completa, que es el paso siguiente y pide
dos o tres puntos por modelo.

── Lo confirmado ───────────────────────────────────────────────────────

    KOLOS3-47-40-4    46 L/min  = 2.76 m³/h   ficha TMS (45 m)
    KOLOS3-80-60-7    48 L/min  = 2.88 m³/h   ficha TMS (70 m)
    KOLOS3-95-75-7    58 L/min  = 3.48 m³/h   distribuidores (95 m)
    EVANS SD4100...  100 GPM    = 22.71 m³/h  catálogo Evans
    HYUNDAI HYWSA1000 16 500 L/h = 16.50 m³/h Ferrepat
    Truper BOS-1-1/2SP 233 L/min = 13.98 m³/h Cyberpuerta

Las tres KOLOSAL confirman de paso la carga que ya teníamos (45, 70 y
95 m), que venía de la investigación anterior.

── Lo que falta, y por qué ─────────────────────────────────────────────

Las cinco GRUNDFOS SQFlex no se llenan. Del folleto oficial se confirmó
que la familia entera topa en 18 m³/h (79 gpm) y 250 m, y que el número
que abre el modelo es el caudal NOMINAL en galones por minuto —no el
máximo, y no en m³/h—. Meter el nominal en una columna que dice máximo
sería mentir en la dirección peligrosa: haría pasar la regla a bombas que
no entregan. Se anota lo aprendido para que el siguiente lo tenga hecho.

Las cuatro de SUPERFICIE tampoco: su `profundidad_max_m` de 7 m es el
límite de succión, no la carga, y sin carga el caudal no sirve de nada
para seleccionar.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'e7a3d914f0c6'
down_revision = 'd1f68c05b2ae'
branch_labels = None
depends_on = None

# clave -> (caudal_max_m3h, fuente, nota de curva para observaciones)
CAUDALES = {
    "KOLOSAL | KOLOS3-47-40-4": (
        2.76, "Ficha TMS México (tmsmx.com), consultada 2026-08-27",
        "Curva: 46 L/min a 5 mca y 5 L/min a 45 mca (16 560 L/día a 5 mca)."),
    "KOLOSAL | KOLOS3-80-60-7": (
        2.88, "Ficha TMS México (tmsmx.com), consultada 2026-08-27",
        "Curva: 48 L/min a 5 mca y 5 L/min a 70 mca (17 280 L/día a 5 mca)."),
    "KOLOSAL | KOLOS3-95-75-7": (
        3.48, "Distribuidores Connera (claroshop, irrigaciondelta), 2026-08-27",
        "58 LPM nominal a carga baja; 95 m de carga máxima."),
    "EVANS | SD4100ME300G3": (
        22.71, "Catálogo Evans (evans.com.mx), SKU 100 GPM",
        "100 GPM de caudal máximo; 3 HP; 60 m de carga."),
    "HYUNDAI | HYWSA1000": (
        16.50, "Ficha Ferrepat, 16 500 L/h",
        "16 500 L/h a carga baja; 8 m de carga: es bomba agrícola de "
        "achique, no de pozo profundo."),
    "Truper | BOS-1-1/2SP": (
        13.98, "Ficha Cyberpuerta, 233 L/min",
        "233 L/min a carga baja; 7 m. Sumergible de achique/agua sucia."),
}

NOTA_GRUNDFOS = (
    " INVESTIGACIÓN 2026-08-27: del folleto oficial SQFlex, la familia topa "
    "en 18 m³/h (79 gpm) y 250 m de carga. El número que abre el modelo es el "
    "caudal NOMINAL en US GPM, no el máximo ni en m³/h. Los modelos 3, 6 y 11 "
    "son de rotor helicoidal (poco caudal, mucha carga); 25 y 40, centrífugos. "
    "Falta el caudal máximo por modelo: pide la curva del fabricante."
)


def upgrade():
    for clave, (caudal, fuente, nota) in CAUDALES.items():
        op.execute(sa.text("""
            UPDATE catalogo.bomba
               SET caudal_max_m3h = :caudal,
                   specs_fuente = COALESCE(specs_fuente, :fuente),
                   specs_verificadas_en = CURRENT_DATE,
                   observaciones = COALESCE(observaciones, '') || ' ' || :nota
             WHERE clave = :clave AND caudal_max_m3h IS NULL
        """).bindparams(caudal=caudal, fuente=fuente, nota=nota, clave=clave))

    op.execute(sa.text("""
        UPDATE catalogo.bomba
           SET observaciones = COALESCE(observaciones, '') || :nota
         WHERE marca = 'GRUNDFOS' AND caudal_max_m3h IS NULL
    """).bindparams(nota=NOTA_GRUNDFOS))


def downgrade():
    op.execute("UPDATE catalogo.bomba SET caudal_max_m3h = NULL")
