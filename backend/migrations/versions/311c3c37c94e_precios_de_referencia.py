"""De dónde salió cada precio, congelado con el proyecto

Al calcular, la pantalla enseña de qué tiendas viene el precio de cada
equipo, con su enlace. Ese dato NO se guardaba: en cuanto se cerraba la
propuesta desaparecía, y meses después no había forma de comprobar de dónde
había salido una cifra. La única copia iba en el PDF, así que un documento
impreso, perdido o borrado se llevaba consigo toda la trazabilidad.

Aquí se congela con el proyecto: tienda, enlace y precio del DÍA en que se
calculó. Congelado y no en vivo a propósito — el catálogo cambia (los
precios suben, las tiendas retiran productos) y un enlace que hoy marca otro
precio no explica el número que se guardó entonces. Lo que hace falta poder
decir es "esto costaba esto, aquí, este día".

Y `costo_tipico`: el mismo costo del sistema calculado a precio normal en
vez de al de la tienda más barata de cada producto. Se guardan los dos
porque se enseñan los dos, lado a lado — un estimado que solo dice el piso
se lee como si dijera lo que cuesta.

Revision ID: 311c3c37c94e
Revises: 8ffeedf79f10
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "311c3c37c94e"
down_revision = "8ffeedf79f10"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("precios_referencia", postgresql.JSONB, nullable=True),
        schema="calculos",
    )
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("costo_tipico", postgresql.JSONB, nullable=True),
        schema="calculos",
    )


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "costo_tipico", schema="calculos")
    op.drop_column("proyecto_dimensionamiento", "precios_referencia", schema="calculos")
