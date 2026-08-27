"""calculos: parámetros de ingeniería, con escenario neutro y del estudio

Revision ID: d5f1a83c62e7
Revises: c7d2f9a41b83
Create Date: 2026-08-27 12:00:00.000000

Saca de `calculos/engine.py` los cinco números que más mueven el
resultado del dimensionamiento y que no había forma de tocar sin
desplegar: lluvia efectiva, las pérdidas del panel, y las eficiencias de
bomba y de transporte. Más el abatimiento del pozo, que hasta ahora
sencillamente no existía.

── OJO: esto CAMBIA el resultado del cálculo ───────────────────────────

No es una migración transparente y no debe presentarse como tal. El
escenario de omisión pasa a ser `neutro`, que asume un 10 % de pérdidas
por suciedad en vez del 4 % heredado del informe de Valladolid. Medido
sobre ese mismo caso (0.5 ha de milpa con goteo):

    antes   η_FV 0.805   ->  1.818 kWp  ->  4 paneles de 530 W
    ahora   η_FV 0.7545  ->  2.514 kWp  ->  5 paneles

El 4 % de suciedad es defendible en un techo con limpieza; en una parcela
con deshierbe, piedra suelta y polvo no lo es. El escenario `estudio`
conserva los supuestos del informe para poder contrastar, y la respuesta
de la API trae los dos.

`ondelete` no aplica: nadie referencia esta tabla, se lee por clave.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'd5f1a83c62e7'
down_revision = 'c7d2f9a41b83'
branch_labels = None
depends_on = None


# (clave, unidad, descripcion, valor_neutro, valor_estudio, fuente)
PARAMETROS = [
    ("lluvia_efectiva", "fracción",
     "Parte de la lluvia que de verdad aprovecha el cultivo. En suelo "
     "kárstico, plano y pedregoso, la infiltración se lleva el resto.",
     0.50, 0.90,
     "neutro: 50-70 % de la literatura para kárstico, extremo prudente. "
     "estudio: factor ke=0.90 del informe de Valladolid."),

    ("perdida_temperatura", "fracción",
     "Pérdida del panel por trabajar caliente, hasta 50 °C.",
     0.10, 0.10, "Informe de Valladolid, igual en los dos escenarios."),

    ("perdida_espectral", "fracción",
     "Pérdidas espectrales y angulares.",
     0.03, 0.03, "Informe de Valladolid."),

    ("perdida_suciedad", "fracción",
     "Polvo y suciedad sobre el módulo. Es el parámetro que separa un "
     "techo con limpieza de una parcela con deshierbe.",
     0.10, 0.04,
     "neutro: 10 %, habitual en instalación agrícola sin limpieza "
     "programada. estudio: 4 % del informe."),

    ("perdida_ohmica", "fracción",
     "Resistencia del cableado.",
     0.01, 0.01, "Informe de Valladolid."),

    ("perdida_controlador", "fracción",
     "Electrónica de control y seguimiento MPPT.",
     0.03, 0.03, "Informe de Valladolid."),

    ("eta_bomba", "fracción",
     "Eficiencia del conjunto motor-bomba.",
     0.30, 0.30, "CICY, tercer informe. Igual en los dos."),

    ("eta_transporte", "fracción",
     "Eficiencia de la conducción eléctrica.",
     0.80, 0.80, "CICY, tercer informe. Igual en los dos."),

    ("abatimiento_pozo_m", "m",
     "Cuánto baja el espejo de agua mientras la bomba trabaja. Es un "
     "SUPUESTO, no una medición: las 369 mediciones de CONAGUA traen el "
     "nivel dinámico vacío.",
     1.00, 1.00,
     "Informe de Valladolid. Comprobado que barrerlo de 0 a 3 m no cambia "
     "el número de paneles en ninguno de los casos probados."),

    ("kp_cubeta", "fracción",
     "Coeficiente de cubeta clase A, para contrastar la ET0 de "
     "Penman-Monteith contra la evaporación observada.",
     0.85, 0.85,
     "FAO-56 tabla 5 (0.65-0.85). La razón ET0/evaporación medida sobre "
     "los 552 registros de la base da 0.876."),
]


def upgrade():
    op.create_table(
        'parametro',
        sa.Column('id', sa.Integer(), autoincrement=True, primary_key=True),
        sa.Column('clave', sa.String(length=40), nullable=False),
        sa.Column('escenario', sa.String(length=20), nullable=False,
                  server_default='neutro'),
        sa.Column('valor', sa.Numeric(10, 4), nullable=False),
        sa.Column('unidad', sa.String(length=20), nullable=True),
        sa.Column('fuente', sa.String(length=200), nullable=True),
        sa.Column('descripcion', sa.Text(), nullable=True),
        sa.Column('actualizado_en', sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text('CURRENT_TIMESTAMP')),
        sa.UniqueConstraint('clave', 'escenario', name='uq_parametro_clave_escenario'),
        sa.CheckConstraint("escenario IN ('neutro','estudio')",
                           name='ck_parametro_escenario'),
        schema='calculos',
    )

    tabla = sa.table(
        'parametro',
        sa.column('clave', sa.String), sa.column('escenario', sa.String),
        sa.column('valor', sa.Numeric), sa.column('unidad', sa.String),
        sa.column('fuente', sa.String), sa.column('descripcion', sa.Text),
        schema='calculos',
    )
    filas = []
    for clave, unidad, desc, v_neutro, v_estudio, fuente in PARAMETROS:
        for escenario, valor in (("neutro", v_neutro), ("estudio", v_estudio)):
            filas.append({"clave": clave, "escenario": escenario, "valor": valor,
                          "unidad": unidad, "fuente": fuente, "descripcion": desc})
    op.bulk_insert(tabla, filas)


def downgrade():
    op.drop_table('parametro', schema='calculos')
