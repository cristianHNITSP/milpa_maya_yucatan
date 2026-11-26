"""Candidatos: precio en su moneda original, país de origen y ficha PDF guardada

Revision ID: e4b7c2a9d618
Revises: a9d2f6c1b834
Create Date: 2026-11-25 22:00:00.000000

Escrito a mano (como las demás: autogenerate trae ruido de PostGIS).

  precio_original  precio tal como lo publica la tienda (`precio_mxn` ya viene en pesos)
  moneda           ISO 4217 de ese precio
  tipo_cambio      el tipo de cambio con el que se convirtió a pesos
  pais_origen      país de la tienda, ISO alfa-2
  ficha_pdf_url    dónde está la ficha técnica en PDF
  ficha_pdf_ruta   dónde quedó guardada (relativa a FICHAS_DIR), la llena `guardar_ficha_candidato`

Todo nulable y sin valor por omisión: son solo columnas nuevas, no reescriben filas.
"""
from alembic import op
import sqlalchemy as sa

revision = "e4b7c2a9d618"
down_revision = "a9d2f6c1b834"
branch_labels = None
depends_on = None

_COLUMNAS = (
    sa.Column("precio_original", sa.Numeric(12, 2), nullable=True),
    sa.Column("moneda", sa.String(3), nullable=True),
    sa.Column("tipo_cambio", sa.Numeric(12, 6), nullable=True),
    sa.Column("pais_origen", sa.String(2), nullable=True),
    sa.Column("ficha_pdf_url", sa.String(500), nullable=True),
    sa.Column("ficha_pdf_ruta", sa.String(300), nullable=True),
)


def upgrade():
    for col in _COLUMNAS:
        op.add_column("producto_candidato", col, schema="catalogo")


def downgrade():
    for col in reversed(_COLUMNAS):
        op.drop_column("producto_candidato", col.name, schema="catalogo")
