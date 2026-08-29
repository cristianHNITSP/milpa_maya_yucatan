"""auth: cuándo se usó por última vez cada sesión

Revision ID: d4b8e1f75a20
Revises: a1d5e8b7c930
Create Date: 2026-08-29

Añade `sesion.ultimo_uso`: el momento en que esa sesión renovó su token por
última vez, que es el único momento en que demuestra que sigue viva.

── Por qué hacía falta ──────────────────────────────────────────────────────
La pantalla de "Sesiones activas" mostraba `created_at` bajo la etiqueta
"último acceso". Con un refresh token de 90 días, una sesión abandonada al
minuto de crearse seguía apareciendo como reciente durante tres meses: no había
forma de distinguir un dispositivo en uso de uno que ya no existe. Reportado
tras borrar cookies en un aparato y ver que la sesión seguía listada desde otro.

Lo anterior se rellena con `created_at`: es lo único que se sabe de esas filas y
es también lo que se venía mostrando, así que nada cambia de golpe para nadie.
"""
import sqlalchemy as sa
from alembic import op

revision = 'd4b8e1f75a20'
down_revision = 'a1d5e8b7c930'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('sesion', sa.Column('ultimo_uso', sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE sesion SET ultimo_uso = created_at WHERE ultimo_uso IS NULL")


def downgrade():
    op.drop_column('sesion', 'ultimo_uso')
