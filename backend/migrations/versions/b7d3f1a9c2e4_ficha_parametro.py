"""La FICHA de cada parámetro del cálculo: qué es, qué mueve y qué rango
se espera — para que quien no escribió el motor (un técnico) lo pueda leer.

Revision ID: b7d3f1a9c2e4
Revises: a5c2e8f41d97
Create Date: 2026-10-03

En el panel, un técnico veía `abatimiento_pozo_m · estudio  1 m` y una
fuente: números que parecían puestos al azar. El valor ya vivía en
`calculos.parametro` (uno por escenario); lo que faltaba es lo que NO
depende del escenario y explica el número:

  · `nombre` y `grupo`: cómo se llama para una persona y de qué tema es;
  · `efecto` y `afecta`: qué pasa en la propuesta si el número sube;
  · `rango_min`/`rango_max`/`rango_fuente`: lo que se espera según la
    literatura citada en la propia fila. Solo donde la fuente da un rango:
    los que no lo tienen se quedan en NULL y la guía no dibuja banda, en
    vez de inventar una.

Una fila por CLAVE (no por escenario). Editable como el resto, desde el
admin.
"""
import sqlalchemy as sa
from alembic import op

revision = "b7d3f1a9c2e4"
down_revision = "a5c2e8f41d97"
branch_labels = None
depends_on = None

AGUA = "Agua y lluvia"
PANEL = "Panel solar"
BOMBA = "Bomba y tubería"
RIEGO = "Riego en la parcela"
UNIDAD = "Unidades"

# (clave, nombre, grupo, rango_min, rango_max, rango_fuente, afecta, efecto)
FICHAS = [
    ("lluvia_efectiva", "Lluvia efectiva", AGUA, 0.5, 0.7,
     "Literatura para suelo kárstico: 50 a 70 % (fuente de la fila). El escenario del estudio usa 0.90, el del informe de Valladolid.",
     "Agua a bombear",
     "Si sube, se cuenta más lluvia como aprovechada: baja el agua a bombear y con ella la bomba y los paneles."),
    ("eficiencia_riego", "Eficiencia de riego impuesta", AGUA, None, None, None,
     "Agua a bombear",
     "0 = no impone nada y usa la del método de riego. Si se impone un valor más alto, se bombea menos agua."),
    ("kp_cubeta", "Coeficiente de cubeta (Kp)", AGUA, 0.65, 0.85,
     "FAO-56, tabla 5: 0.65 a 0.85.",
     "Solo informa",
     "Solo sirve para contrastar la ET0 calculada contra la evaporación medida; no cambia la propuesta."),

    ("perdida_temperatura", "Pérdida por calor del panel", PANEL, None, None, None,
     "Paneles", "Si sube, cada panel rinde menos y hacen falta más."),
    ("perdida_espectral", "Pérdida espectral y por ángulo", PANEL, None, None, None,
     "Paneles", "Si sube, cada panel rinde menos y hacen falta más."),
    ("perdida_suciedad", "Pérdida por suciedad", PANEL, None, None, None,
     "Paneles", "Si sube (parcela con polvo y sin limpieza), cada panel rinde menos y hacen falta más."),
    ("perdida_ohmica", "Pérdida en el cableado", PANEL, None, None, None,
     "Paneles", "Si sube, llega menos energía a la bomba y hacen falta más paneles."),
    ("perdida_controlador", "Pérdida en el controlador", PANEL, None, None, None,
     "Paneles", "Si sube, llega menos energía a la bomba y hacen falta más paneles."),
    ("inclinacion_arreglo_grados", "Inclinación de los paneles", PANEL, None, None, None,
     "Solo informa", "No cambia la cuenta (la radiación de NASA es horizontal): es lo que la propuesta le dice al instalador."),
    ("rieles_por_fila", "Rieles por fila de paneles", PANEL, None, None, None,
     "Costo", "Si sube, se compran más metros de perfil para la estructura."),
    ("costo_montaje_por_panel_mxn", "Costo de montar un panel más", PANEL, 825, 3400,
     "Derivado de la fuente de la fila: mano de obra $200 a $400 por panel, más $5,000 a $12,000 de estructura repartidos en 4 a 8 módulos.",
     "Costo", "Si sube, pesan más los arreglos de muchos paneles chicos frente a los de pocos grandes."),

    ("eta_bomba", "Eficiencia de la bomba", BOMBA, None, None, None,
     "Paneles", "Si sube, la bomba aprovecha mejor la energía y hacen falta menos paneles."),
    ("eta_transporte", "Eficiencia de la conducción eléctrica", BOMBA, None, None, None,
     "Paneles", "Si sube, se pierde menos energía en el camino y hacen falta menos paneles."),
    ("abatimiento_pozo_m", "Abatimiento del pozo", BOMBA, 0, 3,
     "Barrido de 0 a 3 m sin que cambie el número de paneles en los casos probados (fuente de la fila). Es un supuesto, no una medición.",
     "Carga de la bomba", "Si sube, el agua está más honda al bombear: sube la carga de la bomba."),
    ("longitud_tuberia_m", "Largo de tubería por omisión", BOMBA, None, None, None,
     "Carga de la bomba", "Solo cuando la parcela no trae su tubería. Si sube, hay más fricción y sube la carga de la bomba."),
    ("diametro_tuberia_pulg", "Diámetro de tubería por omisión", BOMBA, None, None, None,
     "Carga de la bomba", "Solo cuando la parcela no lo declara. Si sube, baja mucho la fricción (va con la quinta potencia del diámetro)."),
    ("accesorios_te", "Uniones en T por omisión", BOMBA, None, None, None,
     "Carga de la bomba", "Solo cuando la parcela no lista sus accesorios. Cada T de más suma pérdida de carga."),
    ("velocidad_max_m_s", "Velocidad máxima en la tubería", BOMBA, 0.6, 2.0,
     "Literatura de riego: 0.6 a 2.0 m/s en conducción; sobre 1.5 el golpe de ariete deja de ser despreciable.",
     "Costo", "Si sube, cabe más caudal en un tubo más delgado (más barato), con más fricción y más golpe de ariete."),

    ("separacion_cintas_defecto_m", "Separación entre cintas por omisión", RIEGO, None, None, None,
     "Agua a bombear", "Solo cuando la parcela no la midió. Si sube, se compra menos cinta y se moja menos superficie."),
    ("traslape_aspersion", "Traslape de aspersores por omisión", RIEGO, 0.5, 0.65,
     "Literatura de riego: 50 a 65 % del diámetro mojado.",
     "Costo", "Solo si el aspersor no trae el suyo. Si sube, van más separados: menos aspersores, con riego menos parejo."),
    ("alternativa_aspersion_turnos", "Turnos para ofrecer otra forma de regar", RIEGO, None, None, None,
     "Cuándo se ofrece la alternativa", "Si sube, la tarjeta \"Otra forma de regar\" sale en menos zonas."),
    ("alternativa_aspersion_por_turno", "Aspersores a la vez para ofrecerla", RIEGO, None, None, None,
     "Cuándo se ofrece la alternativa", "Si sube, la tarjeta \"Otra forma de regar\" sale en más zonas."),
    ("alternativa_aspersion_por_ha", "Aspersores por hectárea para ofrecerla", RIEGO, None, None, None,
     "Cuándo se ofrece la alternativa", "Si sube, la tarjeta \"Otra forma de regar\" sale en menos zonas."),

    ("area_mecate_m2", "Superficie de un mecate", UNIDAD, None, None, None,
     "Solo informa", "No cambia ninguna cuenta: sirve para decir la propuesta en mecates, como piensa el agricultor."),
]


def upgrade():
    op.create_table(
        "parametro_ficha",
        sa.Column("clave", sa.String(40), primary_key=True),
        sa.Column("nombre", sa.String(80), nullable=False),
        sa.Column("grupo", sa.String(40), nullable=False),
        sa.Column("orden", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("rango_min", sa.Numeric(10, 4), nullable=True),
        sa.Column("rango_max", sa.Numeric(10, 4), nullable=True),
        sa.Column("rango_fuente", sa.Text(), nullable=True),
        sa.Column("afecta", sa.String(60), nullable=True),
        sa.Column("efecto", sa.Text(), nullable=True),
        sa.CheckConstraint("rango_min IS NULL OR rango_max IS NULL OR rango_min <= rango_max",
                           name="ck_parametro_ficha_rango"),
        schema="calculos",
    )
    for orden, (clave, nombre, grupo, rmin, rmax, rfuente, afecta, efecto) in enumerate(FICHAS):
        op.execute(sa.text("""
            INSERT INTO calculos.parametro_ficha
                (clave, nombre, grupo, orden, rango_min, rango_max, rango_fuente, afecta, efecto)
            VALUES (:c, :n, :g, :o, :rmin, :rmax, :rf, :a, :e)
        """).bindparams(c=clave, n=nombre, g=grupo, o=orden, rmin=rmin, rmax=rmax,
                        rf=rfuente, a=afecta, e=efecto))


def downgrade():
    op.drop_table("parametro_ficha", schema="calculos")
