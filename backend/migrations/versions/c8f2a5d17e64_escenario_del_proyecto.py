"""con qué supuestos se calculó, y qué daría el otro

Un dimensionamiento no es un número: es un número BAJO UNOS SUPUESTOS. Con
la lluvia útil y la suciedad de los paneles del escenario prudente salen más
paneles que con los del estudio, y la diferencia vale uno de cada cinco.

Guardar solo el resultado dejaba el documento sin poder decir cuál de los
dos estaba enseñando — y sin poder enseñar el otro, que es lo que permite
juzgar cuánto margen se está comprando.

Revision ID: c8f2a5d17e64
Revises: b2e4f6a891c3
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "c8f2a5d17e64"
down_revision = "b2e4f6a891c3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("proyecto_dimensionamiento",
                  sa.Column("escenario", sa.String(20), nullable=True),
                  schema="calculos")
    # El OTRO escenario, resumido: kWp, paneles y costo. No el resultado
    # entero — para contrastar bastan tres cifras, y guardar dos cálculos
    # completos por proyecto es pagar disco por algo que nadie lee.
    op.add_column("proyecto_dimensionamiento",
                  sa.Column("comparacion",
                            postgresql.JSONB(astext_type=sa.Text()),
                            nullable=True),
                  schema="calculos")


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "comparacion", schema="calculos")
    op.drop_column("proyecto_dimensionamiento", "escenario", schema="calculos")
