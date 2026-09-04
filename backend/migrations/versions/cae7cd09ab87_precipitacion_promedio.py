"""Precipitación promedio del proyecto, persistida igual que hsp_promedio

`hsp_promedio` ya se guardaba como columna, pero "Precipitación" no tenía
ningún sitio adonde ir: se calculaba solo al vuelo (`resumenClimaticoDe`,
frontend) a partir del desglose mensual de un cálculo recién hecho en la
misma sesión. Al reabrir una parcela YA GUARDADA, sin ese desglose en
memoria, la pantalla no tenía de dónde sacar el número — "Sin dato
disponible" siempre, sin importar que el cálculo original sí tuviera una
precipitación promedio real.

Mismo patrón que `hsp_promedio`: se calcula una vez al guardar
(`campos_de_resultado`, calculos/routes.py) y queda listo para leer sin
recalcular nada.

Revision ID: cae7cd09ab87
Revises: 3e7209c67c00
"""
from alembic import op
import sqlalchemy as sa


revision = "cae7cd09ab87"
down_revision = "3e7209c67c00"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("precipitacion_mm_promedio", sa.Numeric(7, 2), nullable=True),
        schema="calculos",
    )


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "precipitacion_mm_promedio", schema="calculos")
