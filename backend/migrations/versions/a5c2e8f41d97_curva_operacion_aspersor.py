"""Aspersión a más presión como ALTERNATIVA: la tabla de la ficha, los
umbrales que la ofrecen y la elección de cada zona.

Revision ID: a5c2e8f41d97
Revises: e3a9c1f7b5d2
Create Date: 2026-10-03

El catálogo guarda UN punto por aspersor —el mínimo de su rango de trabajo,
el de menos energía— y con él se calcula todo. Pero la misma pieza a más
presión llega más lejos: el ASP-1BR pasa de 12 m a 15 m entre 40 y 90 psi,
y eso cambia cuántos aspersores pide una hectárea. Un instalador de la zona
los pone así, más separados y con más bomba.

Nada de esto cambia el cálculo de siempre. Se añade:

  · `catalogo.tuberia.curva_operacion`: la tabla de la ficha. `alcance_m`,
    `caudal_lph` y `presion_operacion_m` siguen siendo el punto bajo.
  · `catalogo.tuberia.solo_alternativa`: un aspersor (un cañón, por ejemplo)
    que solo entra al calcular la alternativa, nunca a la propuesta normal.
  · `aspersion_alta` en la parcela (zona 1) y en `parcela_zona` (2 en
    adelante): la zona eligió "Usar esta" y se dimensiona a más presión.
  · tres parámetros que deciden CUÁNDO se ofrece la alternativa, editables
    como los demás en `calculos.parametro`.

Fuente de las tablas: El Ferretero 10316 y 10317 (las mismas de la ficha
Truper), leídas el 2026-10-03. 1 psi = 0.7031 m.c.a., igual que
scripts/catalogo_investigacion.py.
"""
import json

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "a5c2e8f41d97"
down_revision = "e3a9c1f7b5d2"
branch_labels = None
depends_on = None

_PSI = 0.7031

# (código en el nombre del modelo, [(psi, alcance m, caudal L/h), ...])
TABLAS = [
    ("ASP-3/4BR", [(30, 10, 1300), (40, 11, 1550), (50, 12, 1800), (60, 13, 2000),
                   (70, 13, 2150), (80, 14, 2400), (90, 14, 2550)]),
    ("ASP-1BR", [(40, 12, 2700), (50, 13, 3100), (60, 14, 3400),
                 (70, 14, 3800), (80, 15, 4050), (90, 15, 4350)]),
]

_FUENTE = ("Criterio de diseño SIMDES (2026-10-03), no de literatura: a partir de aquí "
           "una zona por aspersión se ve como muchas piezas chicas y muchos turnos.")
# (clave, valor, unidad, descripción) — igual en los dos escenarios.
PARAMETROS = [
    ("alternativa_aspersion_turnos", 8, "turnos",
     "Si una zona por aspersión pide MÁS turnos que esto, se calcula y se ofrece "
     "la forma de regar a más presión (aspersores más separados, bomba mayor)."),
    ("alternativa_aspersion_por_turno", 2, "aspersores",
     "Si la bomba abre esto o MENOS aspersores a la vez, se ofrece la alternativa "
     "a más presión."),
    ("alternativa_aspersion_por_ha", 40, "aspersores/ha",
     "Si salen MÁS aspersores por hectárea que esto, se ofrece la alternativa a más "
     "presión y el globo del aspersor lo menciona."),
]


def upgrade():
    op.add_column("tuberia", sa.Column("curva_operacion", JSONB, nullable=True),
                  schema="catalogo")
    op.add_column("tuberia", sa.Column("solo_alternativa", sa.Boolean(), nullable=False,
                                       server_default="false"), schema="catalogo")
    for tabla in ("parcela", "parcela_zona"):
        op.add_column(tabla, sa.Column("aspersion_alta", sa.Boolean(), nullable=False,
                                       server_default="false"), schema="parcelas")

    for codigo, filas in TABLAS:
        curva = [{"presion_m": round(psi * _PSI, 2), "alcance_m": float(alcance),
                  "caudal_lph": float(caudal)} for psi, alcance, caudal in filas]
        op.execute(sa.text(
            "UPDATE catalogo.tuberia SET curva_operacion = CAST(:c AS jsonb) "
            "WHERE material = 'aspersor' AND marca = 'Truper' AND modelo LIKE :m"
        ).bindparams(c=json.dumps(curva), m=f"%{codigo}%"))

    for clave, valor, unidad, descripcion in PARAMETROS:
        for escenario in ("neutro", "estudio"):
            op.execute(sa.text("""
                INSERT INTO calculos.parametro
                    (clave, escenario, valor, unidad, fuente, descripcion, actualizado_en)
                VALUES (:c, :e, :v, :u, :f, :d, NOW())
                ON CONFLICT (clave, escenario) DO NOTHING
            """).bindparams(c=clave, e=escenario, v=valor, u=unidad, f=_FUENTE, d=descripcion))


def downgrade():
    op.execute(sa.text("DELETE FROM calculos.parametro WHERE clave = ANY(:c)")
               .bindparams(c=[p[0] for p in PARAMETROS]))
    for tabla in ("parcela", "parcela_zona"):
        op.drop_column(tabla, "aspersion_alta", schema="parcelas")
    op.drop_column("tuberia", "solo_alternativa", schema="catalogo")
    op.drop_column("tuberia", "curva_operacion", schema="catalogo")
