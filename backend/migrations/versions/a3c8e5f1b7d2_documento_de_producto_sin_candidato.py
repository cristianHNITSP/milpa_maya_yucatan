"""documentos anexados directo a un producto (sin candidato padre)

`candidato_documento.candidato_id` pasa a admitir NULL: una ficha PDF puede quedar
ligada a un producto del catalogo (`producto_tipo`, `producto_id`) sin que haya un
candidato detras. La huella (`sha256`) de esos documentos es unica por producto.

Revision ID: a3c8e5f1b7d2
Revises: f1a9c3d7b2e4
"""
from alembic import op

revision = "a3c8e5f1b7d2"
down_revision = "f1a9c3d7b2e4"
branch_labels = None
depends_on = None

INDICE = "uq_candidato_documento_producto_sha"


def upgrade():
    op.alter_column("candidato_documento", "candidato_id", nullable=True, schema="catalogo")
    op.execute(
        f"CREATE UNIQUE INDEX {INDICE} ON catalogo.candidato_documento "
        "(producto_tipo, producto_id, sha256) WHERE candidato_id IS NULL"
    )


def downgrade():
    op.execute(f"DROP INDEX IF EXISTS catalogo.{INDICE}")
    # Sin candidato no pueden volver a la columna NOT NULL: se borran las filas (los PDF en disco se quedan).
    op.execute("DELETE FROM catalogo.candidato_documento WHERE candidato_id IS NULL")
    op.alter_column("candidato_documento", "candidato_id", nullable=False, schema="catalogo")
