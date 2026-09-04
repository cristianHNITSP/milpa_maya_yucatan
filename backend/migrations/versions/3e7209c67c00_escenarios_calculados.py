"""Escenarios extra completos por proyecto, y versión de capacidades

Antes `guardar_proyecto` calculaba UN escenario ('neutro', casi siempre) y
lo persistía; el otro se perdía. `comparacion` existía para guardar un
resumen del alterno, pero nunca funcionó: leía `resultado.get(
"comparacion")`, y `dimensionar_proyecto()` —de donde sale `resultado`—
nunca calculó ni devolvió esa clave. Comprobado contra los 3 proyectos
reales de la base antes de escribir esto: los tres tienen `comparacion:
None`. No había nada que migrar.

`escenarios_calculados` lo reemplaza con el dato completo, no un resumen:
`{clave: dict}`, uno por cada escenario que no sea el principal (siempre
'neutro', que es el que cuentan las estadísticas del panel). Con eso
alcanza para generar el PDF de cualquier escenario extra sin recalcular
nada al pedirlo.

`version_capacidades` (con su respaldo `VERSION_CAPACIDADES_ACTUAL` en
`calculos/modelos_parametro.py`) es lo que reemplaza a "marcar los
proyectos viejos como obsoletos a mano" — un proyecto guardado ANTES de
este cambio no tiene `escenarios_calculados`, y en vez de escribirle un
estado fijo en esta misma migración (que habría que repetir a mano la
próxima vez que el motor gane algo), se sella con qué versión se guardó y
`ProyectoDimensionamiento.to_dict()` deriva `desactualizado` comparando
esa versión contra la actual, en el momento de leer. El `server_default`
de la columna (1) es lo único que hace falta para que TODO lo que ya
existe quede automáticamente por debajo de la versión 2 que trae este
cambio, sin un UPDATE aparte.

Revision ID: 3e7209c67c00
Revises: cc13216b0381
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "3e7209c67c00"
down_revision = "cc13216b0381"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("escenarios_calculados", postgresql.JSONB, nullable=True),
        schema="calculos",
    )
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("version_capacidades", sa.SmallInteger, nullable=False,
                  server_default="1"),
        schema="calculos",
    )
    op.drop_column("proyecto_dimensionamiento", "comparacion", schema="calculos")

    op.add_column(
        "reporte",
        sa.Column("escenario", sa.String(20), nullable=True),
        schema="reportes",
    )


def downgrade():
    op.drop_column("reporte", "escenario", schema="reportes")
    op.add_column(
        "proyecto_dimensionamiento",
        sa.Column("comparacion", postgresql.JSONB, nullable=True),
        schema="calculos",
    )
    op.drop_column("proyecto_dimensionamiento", "version_capacidades", schema="calculos")
    op.drop_column("proyecto_dimensionamiento", "escenarios_calculados", schema="calculos")
