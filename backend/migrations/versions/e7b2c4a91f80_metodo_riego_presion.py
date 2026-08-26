"""parcelas: presión de trabajo del método de riego

Revision ID: e7b2c4a91f80
Revises: c9a4b71e5d20
Create Date: 2026-08-26 12:00:00.000000

Escrita a mano (mismo motivo de siempre: autogenerate arrastra ruido de
postgis_tiger_geocoder/topology, que no están modelados).

La caracterización hidráulica del riego estaba PARTIDA EN DOS, y las dos
mitades no coincidían:

  · `parcelas.metodo_riego.aprovechamiento` (la base) decía goteo 0.90 y
    aspersión 0.75, con cuatro métodos dados de alta.
  · `calculos/brain.py::MAPEO_EFICIENCIA` (el código) decía goteo 0.85 y
    aspersión 0.70, y solo conocía esos dos. Dimensionar con
    microaspersión o manual —los otros dos que la app ofrece— reventaba
    con "Tipo de riego no soportado".

El cálculo usaba la del código, así que la tabla estaba de adorno: alguien
podía corregir el aprovechamiento desde el panel y el dimensionamiento
seguiría con el número viejo.

Esta migración añade la pieza que faltaba en la tabla —la presión de
trabajo, que hasta ahora vivía en `engine.py::_PRESION_RIEGO`— para que el
método de riego quede descrito ENTERO en un solo sitio y el cálculo pueda
leerlo de ahí.

`presion_m` es carga en metros de columna de agua: lo que hay que sumarle
al pozo para que el emisor trabaje a su presión nominal. Goteo pide poco
(10 m); la aspersión, mucho más (25 m), y por eso la misma parcela con el
mismo cultivo necesita más bomba con aspersión que con goteo.
"""
from alembic import op
import sqlalchemy as sa

revision = 'e7b2c4a91f80'
down_revision = 'c9a4b71e5d20'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('metodo_riego',
                  sa.Column('presion_m', sa.Numeric(5, 2), nullable=True),
                  schema='parcelas')

    # Valores de partida: los que ya usaba engine.py::_PRESION_RIEGO para
    # goteo y aspersión, más los dos que faltaban.
    #
    #   microaspersión — entre goteo y aspersión, emisores de baja presión.
    #   manual         — riego a cubetazos o manguera: no hay emisor que
    #                    presurizar, solo hay que sacar el agua del pozo.
    op.execute("""
        UPDATE parcelas.metodo_riego SET presion_m = CASE clave
            WHEN 'goteo'          THEN 10.0
            WHEN 'aspersion'      THEN 25.0
            WHEN 'microaspersion' THEN 15.0
            WHEN 'manual'         THEN  2.0
            ELSE 10.0
        END
    """)


def downgrade():
    op.drop_column('metodo_riego', 'presion_m', schema='parcelas')
