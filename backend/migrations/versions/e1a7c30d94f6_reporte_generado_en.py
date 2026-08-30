"""reporte: cuándo quedó listo

`created_at` es cuándo se PIDIÓ el documento, no cuándo estuvo. Entre las dos
cosas hay medio minuto de cálculo, y en la lista de avisos lo que se busca es
"el de esta tarde", no cuándo se pulsó el botón.

Nulo mientras se genera y en los que fallaron: no hay hora de generación de
algo que no se generó.

Revision ID: e1a7c30d94f6
Revises: f4b6c1d8a207
"""
import sqlalchemy as sa
from alembic import op

revision = "e1a7c30d94f6"
down_revision = "f4b6c1d8a207"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "reporte",
        sa.Column("generado_en", sa.DateTime(timezone=True), nullable=True),
        schema="reportes",
    )
    # Los que YA están listos se rellenan con su `created_at`. No es la hora
    # exacta en que terminaron —esa no se guardó nunca— pero es la mejor
    # aproximación que hay, y evita que los documentos anteriores a esta
    # migración salgan sin fecha en una lista donde todos los demás la llevan.
    op.execute(
        "UPDATE reportes.reporte SET generado_en = created_at "
        "WHERE estado = 'listo' AND generado_en IS NULL"
    )


def downgrade():
    op.drop_column("reporte", "generado_en", schema="reportes")
