"""freno de "buscar más tiendas" a demanda por candidato

`POST /candidatos/<id>/buscar-mas-tiendas` (routes.py) deja un rastro de
cuándo se pidió por última vez, para no dejar mashear el botón — cada
click es una búsqueda real, no instantánea.

Revision ID: f5a436913ffa
Revises: d21843b2ee70
"""
import sqlalchemy as sa
from alembic import op

revision = "f5a436913ffa"
down_revision = "d21843b2ee70"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("producto_candidato", sa.Column(
        "ultima_busqueda_manual_en", sa.DateTime(timezone=True), nullable=True), schema="catalogo")


def downgrade():
    op.drop_column("producto_candidato", "ultima_busqueda_manual_en", schema="catalogo")
