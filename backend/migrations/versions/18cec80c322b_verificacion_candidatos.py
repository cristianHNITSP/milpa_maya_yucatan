"""verificación periódica de candidatos: enlace vivo/muerto y descuento

Un `ProductoCandidato` solo se comprobaba una vez, al descubrirlo — nunca
después. Reportado tal cual: "veo muchos que tienen el link, pero está
muerto, de dónde sacaste la info si el link está caído". Mismos campos que
`EnlaceProducto.descuento_*` (ver ahí el porqué) más `enlace_verificado_en`/
`enlace_activo` para la nueva tarea `verificar_candidatos_pendientes`.

Revision ID: 18cec80c322b
Revises: d8a4f271b3c9
"""
import sqlalchemy as sa
from alembic import op

revision = "18cec80c322b"
down_revision = "d8a4f271b3c9"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("producto_candidato", sa.Column(
        "enlace_verificado_en", sa.DateTime(timezone=True), nullable=True), schema="catalogo")
    op.add_column("producto_candidato", sa.Column(
        "enlace_activo", sa.Boolean, nullable=True), schema="catalogo")
    op.add_column("producto_candidato", sa.Column(
        "descuento_pct", sa.Numeric(5, 2), nullable=True), schema="catalogo")
    op.add_column("producto_candidato", sa.Column(
        "descuento_precio_antes_mxn", sa.Numeric(10, 2), nullable=True), schema="catalogo")
    op.add_column("producto_candidato", sa.Column(
        "descuento_metodo", sa.String(20), nullable=True), schema="catalogo")
    op.add_column("producto_candidato", sa.Column(
        "descuento_vigente_hasta", sa.Date, nullable=True), schema="catalogo")


def downgrade():
    op.drop_column("producto_candidato", "descuento_vigente_hasta", schema="catalogo")
    op.drop_column("producto_candidato", "descuento_metodo", schema="catalogo")
    op.drop_column("producto_candidato", "descuento_precio_antes_mxn", schema="catalogo")
    op.drop_column("producto_candidato", "descuento_pct", schema="catalogo")
    op.drop_column("producto_candidato", "enlace_activo", schema="catalogo")
    op.drop_column("producto_candidato", "enlace_verificado_en", schema="catalogo")
