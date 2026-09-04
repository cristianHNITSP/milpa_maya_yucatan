"""De dónde salieron los metros de tubería del proyecto

Se guardaba el número (`longitud_conduccion_m` viaja en la hidráulica) pero
no su PROCEDENCIA, y esa es la que dice si se puede confiar en él: 24 m de
respaldo y 24 m medidos sobre el terreno llevan a la misma bomba y no
merecen la misma confianza. Mismo criterio que `origen_profundidad`, que ya
vivía al lado por esta misma razón.

Hacía falta al regenerar el documento: el PDF publica la lectura «sin bomba»
solo cuando la distancia fue un supuesto, y sin esta columna había que
deducirlo mirando la PARCELA. Eso engaña en cuanto la parcela cambia: si el
agricultor marca su pozo después de calcular, un PDF regenerado de aquel
proyecto diría "medido" sobre un cálculo que se hizo con el respaldo.

Anulable: los proyectos anteriores no lo tienen y ahí NULL significa "no
consta", que es la verdad. `tasks.py` cae a la deducción por parcela solo
para esos.

Revision ID: 814ec28fd60c
Revises: 311c3c37c94e
"""
from alembic import op
import sqlalchemy as sa

revision = "814ec28fd60c"
down_revision = "311c3c37c94e"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("origen_longitud_conduccion", sa.String(20), nullable=True),
        schema="calculos",
    )


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "origen_longitud_conduccion",
                   schema="calculos")
