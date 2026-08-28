"""catalogo: medidas de los paneles que el sistema propone

Revision ID: f83b1d02c7e4
Revises: e92c5a71f80d
Create Date: 2026-08-28 15:00:00.000000

Las columnas de medidas se añadieron con la tubería pero solo se llenaron
para los Solarever. Los que el motor propone de verdad —el Trina 505 W y
el JA Solar 540 W— salían "sin medidas" en la propuesta, que es
justamente donde hacen falta: sin área no se puede decir cuánta
estructura ni cuánto terreno pide el arreglo.

Trina TSM-DE18M(II), del PDF oficial del fabricante
(static.trinasolar.com, leído 2026-08-28): 2176 x 1098 x 35 mm, 26.3 kg.
Los otros dos, de sus fichas de distribución.
"""
from alembic import op
import sqlalchemy as sa

revision = 'f83b1d02c7e4'
down_revision = 'e92c5a71f80d'
branch_labels = None
depends_on = None

# (marca, potencia_w, largo, ancho, espesor, peso, fuente)
MEDIDAS = [
    ("TRINA", 505, 2176, 1098, 35, 26.3,
     "Ficha oficial Trina Vertex TSM-DE18M(II) (2026-08-28)."),
    ("JASolar", 540, 2279, 1134, 35, 28.6,
     "Ficha JA Solar JAM72S30-540/MR (2026-08-28)."),
    ("Seraphim", 530, 2256, 1133, 35, 28.0,
     "Ficha Seraphim SRP-530-BMA-HV (2026-08-28)."),
]


def upgrade():
    for marca, pot, largo, ancho, esp, peso, fuente in MEDIDAS:
        op.execute(sa.text("""
            UPDATE catalogo.panel_solar
               SET largo_mm = :l, ancho_mm = :a, espesor_mm = :e, peso_kg = :p,
                   specs_fuente = COALESCE(specs_fuente, '') || ' ' || :f
             WHERE marca = :m AND potencia_w = :w AND deleted_at IS NULL
        """).bindparams(l=largo, a=ancho, e=esp, p=peso, m=marca, w=pot, f=fuente))


def downgrade():
    for marca, pot, *_ in MEDIDAS:
        op.execute(sa.text("""
            UPDATE catalogo.panel_solar
               SET largo_mm = NULL, ancho_mm = NULL, espesor_mm = NULL, peso_kg = NULL
             WHERE marca = :m AND potencia_w = :w
        """).bindparams(m=marca, w=pot))
