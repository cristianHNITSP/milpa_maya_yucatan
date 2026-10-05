"""ASPERSORES PESADOS (cañones): una forma de regar aparte, "más fuerte".

Revision ID: d5b8e2c7a913
Revises: c3e9a7b2d415
Create Date: 2026-10-04

Un instalador de la zona riega con cañones (radio de 30-40 m, pocos por
hectárea, mucha presión). No son el aspersor chico a más presión (eso es
`aspersion_alta`): mezclados en la misma rejilla saldrían separaciones
absurdas. Así que van en su propio modo:

  · `catalogo.tuberia.pesado`: el aspersor solo entra al calcular con
    aspersores pesados, y en ese cálculo solo entran ellos.
  · `aspersion_pesada` en la parcela (zona 1) y en `parcela_zona`: la zona
    eligió "Usar aspersores pesados".
  · Nelson Big Gun F75 (círculo completo, 2"), con sus dos anillos más
    chicos: los únicos que las bombas solares del catálogo alcanzan a mover
    (6.4-11 m³/h). Tabla oficial del folleto Nelson Big Gun 2020, unidades
    métricas, boquilla de anillos de la serie 75, trayectoria 24°. Precio de
    Irrigación Delta (2026-10-04), que no dice si incluye IVA.

El punto del catálogo (`alcance_m`, `caudal_lph`, `presion_operacion_m`) es
el más bajo de la tabla, el de menos energía; la curva entera va en
`curva_operacion`. 1 bar = 10.197 m.c.a.
"""
import json

import sqlalchemy as sa
from alembic import op

revision = "d5b8e2c7a913"
down_revision = "c3e9a7b2d415"
branch_labels = None
depends_on = None

_BAR = 10.197
_FICHA = "https://nelsonirrigation.com/library/Big-Gun_BROCHURE-2020.pdf"
_TIENDA = "https://irrigaciondelta.com.mx/categoria-producto/canones-nelson/"
# (anillo, filas (bar, m³/h, radio m)) — Nelson 75 Series, Taper Ring, 24°.
_ANILLOS = [
    ("0.40 in (10.2 mm)", [(3.0, 6.4, 23.5), (3.5, 6.9, 24.5), (4.0, 7.4, 25.5),
                           (4.5, 7.9, 26.5), (5.0, 8.3, 27.0), (5.5, 8.8, 27.5)]),
    ("0.45 in (11.4 mm)", [(2.5, 7.5, 24.0), (3.0, 8.2, 25.0), (3.5, 8.9, 26.5),
                           (4.0, 9.5, 27.5), (4.5, 10.0, 29.0), (5.0, 10.5, 30.0),
                           (5.5, 11.0, 31.5)]),
]


def _modelo(anillo):
    return f"Cañón Nelson Big Gun F75 2\" anillo {anillo}"


def upgrade():
    op.add_column("tuberia", sa.Column("pesado", sa.Boolean(), nullable=False,
                                       server_default="false"), schema="catalogo")
    for tabla in ("parcela", "parcela_zona"):
        op.add_column(tabla, sa.Column("aspersion_pesada", sa.Boolean(), nullable=False,
                                       server_default="false"), schema="parcelas")

    for anillo, filas in _ANILLOS:
        curva = [{"presion_m": round(bar * _BAR, 2), "alcance_m": float(radio),
                  "caudal_lph": round(m3h * 1000.0, 1)} for bar, m3h, radio in filas]
        bajo = curva[0]
        op.execute(sa.text("""
            INSERT INTO catalogo.tuberia
                (marca, modelo, material, diametro_nominal_pulg, diametro_interior_mm,
                 longitud_tramo_m, precio_mxn, proveedor, proveedor_url, ficha_tecnica_url,
                 specs_fuente, specs_verificadas_en, caudal_lph, alcance_m, traslape,
                 presion_operacion_m, curva_operacion, solo_alternativa, pesado,
                 activo, descontinuado, riesgo_stock, visitas_agotado, created_at)
            VALUES ('Nelson', :modelo, 'aspersor', 2.0, 50.8, 1.0, 10032.17,
                    'Irrigación Delta', :tienda, :ficha, :fuente, NOW(), :caudal, :alcance,
                    0.6, :presion, CAST(:curva AS jsonb), false, true,
                    true, false, false, 0, NOW())
            ON CONFLICT (modelo) DO NOTHING
        """).bindparams(
            modelo=_modelo(anillo), tienda=_TIENDA, ficha=_FICHA,
            fuente=(f"Folleto Nelson Big Gun 2020, 75 Series, Taper Ring 24°, anillo {anillo}: "
                    f"{filas[0][0]}-{filas[-1][0]} bar, {filas[0][1]}-{filas[-1][1]} m³/h, "
                    f"radio {filas[0][2]}-{filas[-1][2]} m. Punto de operación = mínimo "
                    "de la tabla. Precio F75 2\" círculo completo, Irrigación Delta 2026-10-04."),
            caudal=bajo["caudal_lph"], alcance=bajo["alcance_m"], presion=bajo["presion_m"],
            curva=json.dumps(curva)))


def downgrade():
    op.execute(sa.text("DELETE FROM catalogo.tuberia WHERE modelo = ANY(:m)")
               .bindparams(m=[_modelo(a) for a, _ in _ANILLOS]))
    for tabla in ("parcela", "parcela_zona"):
        op.drop_column(tabla, "aspersion_pesada", schema="parcelas")
    op.drop_column("tuberia", "pesado", schema="catalogo")
