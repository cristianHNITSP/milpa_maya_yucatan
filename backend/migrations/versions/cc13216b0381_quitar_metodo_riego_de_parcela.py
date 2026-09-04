"""Quitar `metodo_riego_id` de parcela: el método es del mecate

Una parcela es geometría, una delimitación del terreno. No siembra nada
por sí misma, así que no puede tener un método de riego. Quien lo tiene es
el mecate, por el cultivo que lleva pintado
(`parcelas.parcela_cultivo.metodo_riego_id`).

La columna nació como atajo de "regar todos los cultivos igual" y acabó
compitiendo con el reparto real: `desde_parcela._metodo_de` la leía
PRIMERO, así que una parcela con el atajo viejo en 'goteo' y sus mecates
en aspersión se dimensionaba como goteo, con otra presión y otra
eficiencia. Y como `brain.py` sí resolvía por reparto, las dos mitades del
cálculo podían contar historias distintas de la misma parcela.

También hacía mal su otro trabajo: `_referencias_de` contaba
`Parcela.metodo_riego_id` para no dejar borrar un método de riego en uso,
y esa cuenta daba 0 para un método usado por todos los mecates de una
parcela sin el atajo puesto. O sea que dejaba borrar métodos que sí se
estaban usando. Ahora cuenta `ParcelaCultivo`.

── Sin respaldo de datos, y no por descuido ────────────────────────────

Se comprobó contra la base antes de escribir esto: CERO filas de
`parcela_cultivo` sin su propio `metodo_riego_id`. Ningún cultivo depende
del valor de la parcela, así que no hay nada que copiar hacia abajo antes
de tirar la columna. El `downgrade` la devuelve vacía, que es lo honesto:
el dato que se pierde es precisamente el que no debía existir, y
reconstruirlo "adivinando" desde los cultivos escribiría en la parcela una
decisión que es de cada mecate.

Revision ID: cc13216b0381
Revises: f8676e58cb3d
"""
from alembic import op
import sqlalchemy as sa


revision = "cc13216b0381"
down_revision = "f8676e58cb3d"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_index("ix_parcela_metodo_riego_id", table_name="parcela",
                  schema="parcelas")
    op.drop_constraint("parcela_metodo_riego_id_fkey", "parcela",
                       schema="parcelas", type_="foreignkey")
    op.drop_column("parcela", "metodo_riego_id", schema="parcelas")


def downgrade():
    # Vuelve vacía. Ver el encabezado: rellenarla desde los cultivos sería
    # inventar una decisión de parcela que nunca fue de la parcela.
    op.add_column("parcela",
                  sa.Column("metodo_riego_id", sa.Integer(), nullable=True),
                  schema="parcelas")
    op.create_foreign_key("parcela_metodo_riego_id_fkey", "parcela",
                          "metodo_riego", ["metodo_riego_id"], ["id"],
                          source_schema="parcelas", referent_schema="parcelas")
    op.create_index("ix_parcela_metodo_riego_id", "parcela",
                    ["metodo_riego_id"], schema="parcelas")
