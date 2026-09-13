"""parcelas: los tipos de suelo se anclan a la clasificación maya publicada

Revision ID: c1f7a5e230b6
Revises: b9e04c72fa18

El catálogo de texturas describía el suelo en términos genéricos
—arenoso, franco, arcilloso— con dos guiños locales sueltos en el texto
que ve el agricultor (kankab, akalche). Funcionaba para preguntar, pero no
tenía detrás ninguna referencia citable, y este proyecto dimensiona los
106 municipios de la península: una referencia que no cubra el estado
entero no sirve de nada.

── La fuente, y por qué ESTA ───────────────────────────────────────────

Palma-López, D.J. & Bautista, F. (2019). «Technology and local wisdom:
The Maya soil classification app». *Boletín de la Sociedad Geológica
Mexicana* 71(2), 249-260. doi:10.18268/BSGM2019v71n2a2

Tres cosas la hacen la referencia correcta para esto:

  · Está publicada y revisada, con equivalencia explícita a la World
    Reference Base, que es el sistema internacional.
  · Cubre el ESTADO DE YUCATÁN completo, con mapa. No es un sitio ni una
    cuenca: es la cobertura que el proyecto necesita.
  · Y está en el vocabulario que el agricultor ya usa. La aplicación
    pregunta «¿cómo es tu tierra?» y quien contesta piensa en kankab o en
    akalche, no en «franco-arcilloso». La clasificación maya es la que
    hace que la pregunta y la referencia hablen el mismo idioma.

── Lo que esto ancla y lo que NO ───────────────────────────────────────

Ancla la CLASIFICACIÓN: qué suelos hay, cómo se llaman, a qué unidad
internacional corresponden y cómo se reconocen en campo.

NO ancla el `ancho_mojado_m`. Ese número —el que decide qué fracción del
suelo moja el goteo— sigue sin fuente comprobada, y se buscó en serio:

  · FAO-56 no tabula anchos de banda por textura. Solo fracciones por
    método (Tabla 20), sin conversión a metros.
  · El modelo de Schwartzman & Zur (1986), que es el más citado para
    geometría de bulbo húmedo, se calibró con DOS suelos israelíes
    (Gilat loam y arena del Sinaí) y dos caudales, sobre simulaciones de
    Bresler. Probado después contra datos independientes, su eficiencia
    de predicción del radio mojado baja hasta −6.18: peor que usar el
    promedio. Trasladarlo al karst yucateco con cinta de goteo sería
    vestir una suposición de ecuación.

Así que el ancho se queda declarado como lo que es, y su incertidumbre
viaja en la banda que publica cada propuesta (±35 % hoy). Es preferible
un número honesto con su margen que uno con una cita que no lo sostiene.

Create Date: 2026-09-06
"""
from alembic import op
import sqlalchemy as sa

revision = "c1f7a5e230b6"
down_revision = "b9e04c72fa18"
branch_labels = None
depends_on = None

ESQUEMA = "parcelas"

CITA = ("Clasificación maya de suelos; equivalencia WRB según Palma-López & "
        "Bautista (2019), Bol. Soc. Geol. Mex. 71(2):249-260, "
        "doi:10.18268/BSGM2019v71n2a2. La cita ancla la CLASIFICACIÓN, no el "
        "ancho de banda húmeda, que sigue sin fuente comprobada.")

# clave -> (nombre maya, equivalencia WRB)
SUELOS = {
    "arenoso": ("Ch'ich lu'um / Tsek'el", "Leptosol hiperesquelético"),
    "franco_arenoso": ("Chac lu'um sobre laja", "Leptosol réndzico / Luvisol somero"),
    "franco": ("K'ankab lu'um", "Luvisol"),
    "franco_arcilloso": ("K'ankab lu'um profundo", "Luvisol vértico"),
    "arcilloso": ("Ya'ax hom / Ak'alche'", "Vertisol háplico"),
}


def upgrade():
    # `fuente` se queda corta en cuanto la cita es de verdad: autores,
    # revista, volumen, páginas y DOI no caben en 200 caracteres, y
    # recortar una referencia para que quepa es empezar a perderla.
    for tabla in ("textura_suelo", "separacion_cinta_preset"):
        op.alter_column(tabla, "fuente", type_=sa.String(400),
                        existing_type=sa.String(200), schema=ESQUEMA)

    op.add_column("textura_suelo", sa.Column("nombre_maya", sa.String(60), nullable=True),
                  schema=ESQUEMA)
    op.add_column("textura_suelo", sa.Column("equivalencia_wrb", sa.String(80), nullable=True),
                  schema=ESQUEMA)

    for clave, (maya, wrb) in SUELOS.items():
        op.execute(sa.text(
            f"UPDATE {ESQUEMA}.textura_suelo "
            "SET nombre_maya = :m, equivalencia_wrb = :w, fuente = :f "
            "WHERE clave = :c"
        ).bindparams(m=maya, w=wrb, f=CITA, c=clave))


def downgrade():
    op.drop_column("textura_suelo", "equivalencia_wrb", schema=ESQUEMA)
    op.drop_column("textura_suelo", "nombre_maya", schema=ESQUEMA)
    for tabla in ("textura_suelo", "separacion_cinta_preset"):
        op.execute(f"UPDATE {ESQUEMA}.{tabla} SET fuente = left(fuente, 200)")
        op.alter_column(tabla, "fuente", type_=sa.String(200),
                        existing_type=sa.String(400), schema=ESQUEMA)
