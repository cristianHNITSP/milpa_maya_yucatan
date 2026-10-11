"""TEMPORADA DE SIEMBRA: cuándo se siembra, como ventana de fechas.

Revision ID: e2a4c6b8d013
Revises: d5b8e2c7a913
Create Date: 2026-10-09

Sin ella el cálculo supone el peor caso: Kc medio los doce meses, o sea el
cultivo crecido y bebiendo al máximo justo en el mes más seco. Es lo
prudente y sigue siendo el valor por omisión («No sé / todo el año»).

Con ella, el motor prueba cada fecha de la ventana con la curva de FAO-56 y
se queda con la PEOR (ver `brain.dimensionar_proyecto`). Quien solo siembra
con las lluvias deja de pagar una bomba para abril, y su sistema aguanta la
siembra más exigente de SU temporada.

Las dos ventanas sembradas, con su fuente:

  · temporal: la milpa se siembra con las primeras lluvias, mayo-junio
    (Terán y Rasmussen, «La milpa de los mayas», 1994).
  · otoño-invierno: el ciclo agrícola oficial del SIAP, siembras de octubre
    a marzo. Cruza el año: `fin` antes que `inicio` = del año siguiente.

Se editan desde el panel interno (Agronomía → Temporadas de siembra).
"""
import sqlalchemy as sa
from alembic import op

revision = "e2a4c6b8d013"
down_revision = "d5b8e2c7a913"
branch_labels = None
depends_on = None

_FILAS = [
    {
        "clave": "temporal", "orden": 1,
        "nombre": "Con las lluvias (temporal)",
        "como_se_reconoce": "Siembras cuando llegan las primeras lluvias, entre mayo y junio, como la milpa de siempre.",
        "inicio_mes": 5, "inicio_dia": 1, "fin_mes": 6, "fin_dia": 30,
        "fuente": "Terán, S. y Rasmussen, C. H. (1994). La milpa de los mayas: la siembra se hace con "
                  "las primeras lluvias, en mayo y junio. https://www.cephcis.unam.mx/wp-content/uploads/2020/04/milpa-de-los-mayas.pdf",
    },
    {
        "clave": "otono_invierno", "orden": 2,
        "nombre": "En secas, con riego (otoño-invierno)",
        "como_se_reconoce": "Siembras después de las lluvias, de octubre a marzo, y la cosecha depende del riego.",
        "inicio_mes": 10, "inicio_dia": 1, "fin_mes": 3, "fin_dia": 31,
        "fuente": "SIAP (SADER): ciclo agrícola otoño-invierno, siembras de octubre a marzo.",
    },
]


def upgrade():
    tabla = op.create_table(
        "temporada_siembra",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("clave", sa.String(30), nullable=False, unique=True),
        sa.Column("nombre", sa.String(80), nullable=False),
        sa.Column("como_se_reconoce", sa.String(300)),
        sa.Column("inicio_mes", sa.SmallInteger, nullable=False),
        sa.Column("inicio_dia", sa.SmallInteger, nullable=False),
        sa.Column("fin_mes", sa.SmallInteger, nullable=False),
        sa.Column("fin_dia", sa.SmallInteger, nullable=False),
        sa.Column("fuente", sa.String(400)),
        sa.Column("orden", sa.SmallInteger, nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.CheckConstraint("inicio_mes BETWEEN 1 AND 12 AND fin_mes BETWEEN 1 AND 12",
                           name="ck_temporada_mes"),
        sa.CheckConstraint("inicio_dia BETWEEN 1 AND 31 AND fin_dia BETWEEN 1 AND 31",
                           name="ck_temporada_dia"),
        schema="parcelas",
    )
    op.bulk_insert(tabla, _FILAS)
    op.add_column("parcela", sa.Column(
        "temporada_siembra_id", sa.Integer,
        sa.ForeignKey("parcelas.temporada_siembra.id"), nullable=True),
        schema="parcelas")


def downgrade():
    op.drop_column("parcela", "temporada_siembra_id", schema="parcelas")
    op.drop_table("temporada_siembra", schema="parcelas")
