"""gis: denue_negocio — DENUE de Yucatán en nuestra propia base

Revision ID: b6d2e83a41c7
Revises: a8e5c31f97d4
Create Date: 2026-08-25 16:30:00.000000

Escrito a mano (mismo motivo de siempre: autogenerate trae ruido de
postgis_tiger_geocoder/topology no modelado).

Por qué dejar de consultar la API de INEGI en vivo:

  · Limita por uso, y con el token de demostración que traía la app el
    margen es estrechísimo. Medido en los logs: tras una tanda de
    consultas empezó a cortar la conexión y devolvía `HTTP/1.1 000` a
    TODO durante varios minutos — también llamando directo a INEGI sin
    pasar por nosotros, y con radio chico. El mapa se quedaba sin
    negocios sin que hubiera nada roto de nuestro lado.
  · Cada consulta tardaba 2-6 s en un cache-miss. Con los datos en casa,
    una consulta espacial sobre índice GiST responde en milisegundos.
  · El dato NO es vivo: DENUE se actualiza cada varios meses (el archivo
    descargado es del 20 de mayo de 2026). Pedirlo en tiempo real cada
    vez que alguien mueve el mapa nunca tuvo sentido.

INEGI publica el estado completo en descarga masiva —146,384 negocios de
Yucatán en 10.8 MB— y es exactamente el mismo patrón que el proyecto ya usa
para relieve, calles y edificios: se baja una vez, se sirve desde aquí.
Ver backend/scripts/denue_carga.py.
"""
from alembic import op
import sqlalchemy as sa
from geoalchemy2 import Geometry

# revision identifiers, used by Alembic.
revision = 'b6d2e83a41c7'
down_revision = 'e91c4a7b2f60'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'denue_negocio',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        # Id de INEGI: permite recargar sin duplicar y saber qué cambió
        # entre una publicación y la siguiente.
        sa.Column('id_inegi', sa.String(length=20), nullable=False),
        sa.Column('nombre', sa.String(length=300), nullable=False),
        sa.Column('actividad', sa.String(length=300), nullable=True),
        # Grupo de ícono ya resuelto AL CARGAR, no en cada consulta: son
        # 146 mil filas y clasificarlas al vuelo en cada movimiento del
        # mapa sería repetir el mismo trabajo miles de veces.
        sa.Column('categoria', sa.String(length=20), nullable=False),
        sa.Column('municipio', sa.String(length=120), nullable=True),
        sa.Column('telefono', sa.String(length=60), nullable=True),
        sa.Column('www', sa.String(length=300), nullable=True),
        sa.Column('punto', Geometry('POINT', srid=4326), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('id_inegi', name='uq_denue_negocio_id_inegi'),
        schema='gis',
    )
    # GiST sobre el punto: es el índice que hace que "dame los negocios a
    # 3 km de aquí" responda en milisegundos sobre 146 mil filas.
    op.create_index(
        'ix_denue_negocio_punto', 'denue_negocio', ['punto'],
        unique=False, schema='gis', postgresql_using='gist',
    )
    op.create_index('ix_denue_negocio_categoria', 'denue_negocio', ['categoria'], schema='gis')


def downgrade():
    op.drop_index('ix_denue_negocio_categoria', table_name='denue_negocio', schema='gis')
    op.drop_index('ix_denue_negocio_punto', table_name='denue_negocio', schema='gis')
    op.drop_table('denue_negocio', schema='gis')
