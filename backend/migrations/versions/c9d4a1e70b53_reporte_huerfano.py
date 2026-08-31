"""Un documento sobrevive al borrado de su proyecto

`reportes.reporte.proyecto_id` era NOT NULL con ON DELETE NO ACTION, así que
un documento generado impedía purgar su proyecto: había que borrar el
documento primero, y la aplicación devolvía un 409 diciéndolo.

Eso es tenerlo al revés. El documento es lo que el agricultor SE LLEVÓ —lo
imprimió, se lo enseñó a alguien— y el proyecto es el cálculo que lo produjo.
Obligar a destruir el papel para poder tirar el borrador no protege nada.

Con SET NULL el documento sobrevive con su archivo, su fecha y su título. Lo
único que pierde es de dónde salió, y eso tiene consecuencia visible: no se
puede volver a generar, y la pantalla lo dice.

Revision ID: c9d4a1e70b53
Revises: b7e3f0a12c48
"""
import sqlalchemy as sa
from alembic import op

revision = "c9d4a1e70b53"
down_revision = "b7e3f0a12c48"
branch_labels = None
depends_on = None

_FK = "reporte_proyecto_id_fkey"


def upgrade():
    op.alter_column("reporte", "proyecto_id", existing_type=sa.BigInteger(),
                    nullable=True, schema="reportes")
    op.drop_constraint(_FK, "reporte", type_="foreignkey", schema="reportes")
    op.create_foreign_key(
        _FK, "reporte", "proyecto_dimensionamiento",
        ["proyecto_id"], ["id"],
        source_schema="reportes", referent_schema="calculos",
        ondelete="SET NULL",
    )


def downgrade():
    # Los documentos que ya quedaron huérfanos no pueden volver a NOT NULL:
    # no hay proyecto al que reasignarlos. Se borran, que es lo que había
    # que hacer con ellos antes de este cambio para poder purgar el proyecto.
    op.execute("DELETE FROM reportes.reporte WHERE proyecto_id IS NULL")
    op.drop_constraint(_FK, "reporte", type_="foreignkey", schema="reportes")
    op.create_foreign_key(
        _FK, "reporte", "proyecto_dimensionamiento",
        ["proyecto_id"], ["id"],
        source_schema="reportes", referent_schema="calculos",
    )
    op.alter_column("reporte", "proyecto_id", existing_type=sa.BigInteger(),
                    nullable=False, schema="reportes")
