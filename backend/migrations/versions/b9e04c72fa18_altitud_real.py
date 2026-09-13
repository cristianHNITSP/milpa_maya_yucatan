"""gis: la altitud sale del terreno y deja de ser 10 m para los 106

Revision ID: b9e04c72fa18
Revises: a7d3e91f6c04

Penman-Monteith usa la altitud para la presión atmosférica (FAO-56 ec. 7),
y estaba clavada en 10 m para todos los municipios. La península no es
plana a esa escala: Progreso está a 1 m, Valladolid a 24, Ticul a 28, y la
sierrita llega a unos 200.

Mueve poco —0.27 % de ET0 por cada 100 m— y por eso el supuesto había
sobrevivido. Pero el dato viene GRATIS en cada respuesta de ERA5, que ya
se pide para el viento, así que mantener el supuesto era quedarse con la
aproximación teniendo la medición delante.

Nullable: las filas anteriores se calcularon con los 10 m y no se
reescriben. Un NULL dice «esta fila usó el supuesto», que es cierto.

Create Date: 2026-09-06
"""
from alembic import op
import sqlalchemy as sa

revision = "b9e04c72fa18"
down_revision = "a7d3e91f6c04"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("climatologia_et0_municipio",
                  sa.Column("altitud_m", sa.Numeric(6, 1), nullable=True),
                  schema="gis")


def downgrade():
    op.drop_column("climatologia_et0_municipio", "altitud_m", schema="gis")
