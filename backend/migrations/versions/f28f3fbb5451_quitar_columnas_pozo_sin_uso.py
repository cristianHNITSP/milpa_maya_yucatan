"""Quitar de parcela las dos columnas de pozo que no entraban al cálculo

`distancia_pozo_m` no la leía nadie. `altura_bombeo_m` solo aparecía como
respaldo de la CDT al regenerar el reporte de un proyecto viejo
(`tasks.py`), y como estaba vacía en todas las parcelas ese respaldo nunca
aportó un número: solo daba la impresión de que había uno.

Lo que sí decide el cálculo se queda donde siempre estuvo, y es otra cosa:
la distancia real del pozo a la parcela sale de la geometría
(`desde_parcela::_longitud_conduccion_real`, midiendo desde `punto_equipo`)
y la carga que la bomba tiene que vencer es la CDT que calcula el motor
(profundidad del manto freático, abatimiento, presión de riego y pérdidas
por fricción), no una altura tecleada a mano.

Comprobado antes de tirarlas: 0 de 5 parcelas tenían valor en cualquiera de
las dos, así que no se pierde ningún dato.

Revision ID: f28f3fbb5451
Revises: 46ac7532c6c8
"""
from alembic import op
import sqlalchemy as sa


revision = "f28f3fbb5451"
down_revision = "46ac7532c6c8"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_column("parcela", "distancia_pozo_m", schema="parcelas")
    op.drop_column("parcela", "altura_bombeo_m", schema="parcelas")


def downgrade():
    # Vuelven nulas, que es como estaban: no hay valores que restaurar.
    op.add_column("parcela",
                  sa.Column("altura_bombeo_m", sa.Numeric(6, 2), nullable=True),
                  schema="parcelas")
    op.add_column("parcela",
                  sa.Column("distancia_pozo_m", sa.Numeric(8, 2), nullable=True),
                  schema="parcelas")
