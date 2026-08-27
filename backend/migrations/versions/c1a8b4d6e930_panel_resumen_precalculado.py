"""panel: tabla de resúmenes precalculados

Revision ID: c1a8b4d6e930
Revises: b7e2c95a41d3
Create Date: 2026-08-27 10:30:00.000000

El panel agregaba las tablas enteras en CADA visita: contar, sumar,
promediar y agrupar sobre parcelas y proyectos, unas veinte consultas por
carga y por persona.

Medido con 500 000 proyectos: 1,6 s de respuesta, de los cuales ~1,5 s son
Postgres recorriendo la tabla una y otra vez. Con cinco millones son unos
quince segundos, y sube en línea recta con los datos. El trabajo además se
repite idéntico: dos personas abriendo el panel con un minuto de
diferencia hacen el mismo cálculo dos veces.

Aquí se guarda ya calculado. Una fila por ventana de meses; el worker la
rehace (tarea `refrescar_panel`) y la pantalla solo lee.

`datos` como JSONB y no veinte columnas: lo que se guarda es exactamente
el cuerpo que devuelve la API, y partirlo en columnas obligaría a una
migración cada vez que el panel enseñe una gráfica más.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision = 'c1a8b4d6e930'
down_revision = 'b7e2c95a41d3'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("CREATE SCHEMA IF NOT EXISTS panel")
    op.create_table(
        'resumen',
        # La ventana de meses ES la clave: /estadisticas?meses=6 y ?meses=12
        # son dos resúmenes distintos y se guardan por separado.
        sa.Column('meses', sa.SmallInteger(), primary_key=True),
        sa.Column('datos', JSONB(), nullable=False),
        sa.Column('calculado_en', sa.DateTime(timezone=True), nullable=False),
        # Cuánto costó calcularlo. No es adorno: es lo que dice si el
        # precálculo sigue haciendo falta o si ya se puede volver a lo de
        # antes, sin tener que medirlo a mano otra vez.
        sa.Column('duracion_ms', sa.Integer(), nullable=True),
        schema='panel',
    )


def downgrade():
    op.drop_table('resumen', schema='panel')
    op.execute("DROP SCHEMA IF EXISTS panel")
