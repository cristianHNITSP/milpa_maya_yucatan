"""Paleta con la que se generó cada documento (reportes.reporte.paleta)

El PDF sale con los colores de la paleta que el usuario tiene elegida en la
app. Se guarda para no devolver «ya lo tenías» un documento de otra paleta.

Revision ID: c9e2a4d7b813
Revises: b7d4e1f9a260
"""
from alembic import op
import sqlalchemy as sa


revision = "c9e2a4d7b813"
down_revision = "b7d4e1f9a260"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("reporte", sa.Column("paleta", sa.String(20), nullable=True), schema="reportes")


def downgrade():
    op.drop_column("reporte", "paleta", schema="reportes")
