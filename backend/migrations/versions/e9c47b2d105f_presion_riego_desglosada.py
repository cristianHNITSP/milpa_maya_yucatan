"""parcelas: la presión del riego, desglosada en sus tres componentes

Revision ID: e9c47b2d105f
Revises: d5f1a83c62e7
Create Date: 2026-08-27 12:30:00.000000

`metodo_riego.presion_m` era un solo número por método, y para goteo decía
10.00 m. Medido sobre el caso de Valladolid, la presión del sistema de
riego es el **50.2 % de la carga dinámica total** — pesa más que el pozo,
y muchísimo más que la fricción o el abatimiento, que juntos son el 4 %.

El sistema instalado en la parcela demostrativa necesita 22.50 m: 8 psi de
presión de trabajo del gotero (5.63 m) más filtración y distribución. Con
10 m, la carga salía 12.5 m corta y la bomba propuesta podía no levantar
el riego.

Un solo número tampoco dejaba discutirlo: no se sabía si esos 10 m eran el
gotero, el filtro o el conjunto. Ahora son tres columnas y `presion_m`
pasa a ser su suma, calculada al leer.

    presion_emisor_m        lo que el emisor necesita para gotear parejo
    perdida_filtrado_m      caída en el filtro de malla o de anillas
    perdida_distribucion_m  cabezal, múltiple y laterales

── Qué cambia en los resultados ────────────────────────────────────────

Para Valladolid, 0.5 ha de milpa con goteo, escenario neutro:

    antes   CDT 32.31 m
    ahora   CDT 44.81 m   (el informe calcula 45.98 m)

El desglose de goteo entre las tres columnas es un SUPUESTO razonable; el
total no: sale del sistema real. Por eso las tres columnas llevan su
fuente en la descripción del método.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'e9c47b2d105f'
down_revision = 'd5f1a83c62e7'
branch_labels = None
depends_on = None

# clave -> (emisor, filtrado, distribucion) en metros de columna de agua
DESGLOSE = {
    # 8 psi de gotero (informe de Valladolid) + filtro de anillas + cabezal.
    "goteo":          (5.63, 8.00, 7.49),
    # Aspersor de impacto: 30-45 psi en el emisor, casi todo ahí.
    "aspersion":      (24.60, 3.00, 2.40),
    # Microaspersión trabaja a media presión, 15-20 psi.
    "microaspersion": (12.30, 4.00, 3.20),
    # Riego manual con manguera: ni filtro ni red de distribución.
    "manual":         (2.00, 0.00, 0.00),
}


def upgrade():
    for col in ("presion_emisor_m", "perdida_filtrado_m", "perdida_distribucion_m"):
        op.add_column(
            "metodo_riego",
            sa.Column(col, sa.Numeric(5, 2), nullable=True),
            schema="parcelas",
        )
    for clave, (emisor, filtrado, distrib) in DESGLOSE.items():
        op.execute(sa.text("""
            UPDATE parcelas.metodo_riego
               SET presion_emisor_m = :e,
                   perdida_filtrado_m = :f,
                   perdida_distribucion_m = :d,
                   presion_m = :total
             WHERE clave = :clave
        """).bindparams(e=emisor, f=filtrado, d=distrib,
                        total=round(emisor + filtrado + distrib, 2), clave=clave))


def downgrade():
    # El total vuelve a los valores previos al desglose.
    for clave, total in (("goteo", 10.0), ("aspersion", 25.0),
                         ("microaspersion", 15.0), ("manual", 2.0)):
        op.execute(sa.text(
            "UPDATE parcelas.metodo_riego SET presion_m = :t WHERE clave = :c"
        ).bindparams(t=total, c=clave))
    for col in ("presion_emisor_m", "perdida_filtrado_m", "perdida_distribucion_m"):
        op.drop_column("metodo_riego", col, schema="parcelas")
