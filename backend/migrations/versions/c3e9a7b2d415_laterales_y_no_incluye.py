"""Los LATERALES de aspersión entran al presupuesto, y lo que NO entra se
dice en una lista editable.

Revision ID: c3e9a7b2d415
Revises: b7d3f1a9c2e4
Create Date: 2026-10-04

Un instalador de la zona (Perfect Home) comparó su plano con el nuestro:
el presupuesto sumaba la pieza de cada aspersor pero no la manguera que
los une con la tubería principal (con 140 aspersores a 12 m, más de 1.5
km). Esos metros salen del trazado (`trazado.laterales_de_aspersores`) y
se cotizan con el poliducto del catálogo, así que `proyecto_producto`
admite la categoría `laterales`.

Lo que no se puede calcular con datos que tengamos (conexiones, válvulas,
mano de obra, pozo, trámites, IVA, apoyos) se DICE: `nota_presupuesto` es
la lista "Este presupuesto no incluye" que leen el documento y la app.
Editable desde el panel; `orden` decide en qué orden sale.
"""
import sqlalchemy as sa
from alembic import op

revision = "c3e9a7b2d415"
down_revision = "b7d3f1a9c2e4"
branch_labels = None
depends_on = None

_ESQUEMA = "calculos"
_CON = ("'bombas','paneles','controladores','conduccion',"
        "'aspersores','goteo','estructura','laterales'")
_SIN = ("'bombas','paneles','controladores','conduccion',"
        "'aspersores','goteo','estructura'")

_NOTAS = [
    "Conexiones del riego (tees, codos y tapones), válvulas y filtros.",
    "Mano de obra de la instalación hidráulica: zanjas, tendido de tubería "
    "y montaje de los aspersores o de la cinta.",
    "Perforación del pozo y su equipamiento (tubería y cable dentro del pozo, "
    "cuerda de seguridad, tapa), si todavía no lo tienes.",
    "Cableado eléctrico de los paneles al controlador y a la bomba, y sus "
    "protecciones (pastillas, tierra física).",
    "Trámites ante CONAGUA (concesión o registro del pozo).",
    "IVA: los precios son de referencia y no todas las tiendas lo incluyen.",
    "Apoyos o subsidios de gobierno: el costo es el completo, sin descontarlos.",
]


# El aspersor grande (cañón) solo se ofrece si su agua cae en el cultivo: en
# una parcela chica su círculo mojado se sale casi entero y sería
# sobredimensionar. Se compara con la forma de siempre (los aspersores chicos
# también mojan algo fuera en los bordes): la alternativa debe dejar dentro
# al menos esta fracción de lo que deja la actual. Con 0.85, medido en
# cuadros con la rejilla del cálculo, un cañón de 25 m se descarta hasta 1 ha
# (0.68-0.78) y entra desde ~2 ha (0.90); el aspersor chico a más presión
# sigue entrando (0.92-0.98).
_DENTRO = {
    "clave": "alternativa_aspersion_dentro_min", "valor": 0.85, "unidad": "fracción",
    "fuente": "Criterio de diseño SIMDES (2026-10-04), no de literatura: agua "
              "dentro de lo sembrado de la alternativa entre la de la forma actual.",
}


def upgrade():
    op.drop_constraint("ck_proyecto_producto_categoria", "proyecto_producto",
                       schema=_ESQUEMA, type_="check")
    op.create_check_constraint("ck_proyecto_producto_categoria", "proyecto_producto",
                               f"categoria IN ({_CON})", schema=_ESQUEMA)

    tabla = op.create_table(
        "nota_presupuesto",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("texto", sa.Text, nullable=False),
        sa.Column("orden", sa.Integer, nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean, nullable=False, server_default=sa.true()),
        schema=_ESQUEMA,
    )
    op.bulk_insert(tabla, [{"texto": t, "orden": i, "activo": True}
                           for i, t in enumerate(_NOTAS, start=1)])

    parametro = sa.table("parametro", sa.column("clave"), sa.column("escenario"),
                         sa.column("valor"), sa.column("unidad"), sa.column("fuente"),
                         schema=_ESQUEMA)
    op.bulk_insert(parametro, [{**_DENTRO, "escenario": e} for e in ("neutro", "estudio")])
    ficha = sa.table("parametro_ficha", sa.column("clave"), sa.column("nombre"),
                     sa.column("grupo"), sa.column("orden"), sa.column("afecta"),
                     sa.column("efecto"), schema=_ESQUEMA)
    op.bulk_insert(ficha, [{
        "clave": _DENTRO["clave"], "nombre": "Agua dentro para ofrecer un aspersor grande",
        "grupo": "Riego en la parcela", "orden": 23, "afecta": "Cuándo se ofrece la alternativa",
        "efecto": "Cuánta del agua de la otra forma de regar debe caer en el cultivo, "
                  "comparada con la de siempre. Si sube, los aspersores grandes se ofrecen "
                  "solo en parcelas más grandes: en una chica su chorro moja fuera.",
    }])


def downgrade():
    op.execute(f"DELETE FROM {_ESQUEMA}.parametro_ficha WHERE clave = '{_DENTRO['clave']}'")
    op.execute(f"DELETE FROM {_ESQUEMA}.parametro WHERE clave = '{_DENTRO['clave']}'")
    op.drop_table("nota_presupuesto", schema=_ESQUEMA)
    op.execute(f"DELETE FROM {_ESQUEMA}.proyecto_producto WHERE categoria = 'laterales'")
    op.drop_constraint("ck_proyecto_producto_categoria", "proyecto_producto",
                       schema=_ESQUEMA, type_="check")
    op.create_check_constraint("ck_proyecto_producto_categoria", "proyecto_producto",
                               f"categoria IN ({_SIN})", schema=_ESQUEMA)
