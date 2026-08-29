"""el documento dice por dónde va

Un PDF de propuesta tarda unos segundos, y en ese hueco la pantalla solo
podía decir "generando el documento…". Con el progreso puede decir QUÉ está
haciendo, que es lo que convierte una espera en algo que se entiende.

`paso` y no solo el porcentaje: un 40% no dice nada, "calculando la
hidráulica" sí. El porcentaje es para la barra; el paso, para la persona.

Revision ID: b2e4f6a891c3
Revises: d4b8e1f75a20
"""
import sqlalchemy as sa
from alembic import op

revision = "b2e4f6a891c3"
down_revision = "d4b8e1f75a20"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("reporte", sa.Column("progreso", sa.SmallInteger(),
                                       nullable=False, server_default="0"),
                  schema="reportes")
    op.add_column("reporte", sa.Column("paso", sa.String(80), nullable=True),
                  schema="reportes")
    # Los que ya están listos no se quedan en 0: eso los enseñaría como si
    # llevaran una eternidad sin arrancar.
    op.execute("UPDATE reportes.reporte SET progreso = 100 WHERE estado = 'listo'")


def downgrade():
    op.drop_column("reporte", "paso", schema="reportes")
    op.drop_column("reporte", "progreso", schema="reportes")
