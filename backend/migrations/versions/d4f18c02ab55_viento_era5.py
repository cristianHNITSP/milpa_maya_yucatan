"""gis: el viento pasa a ERA5 y se guarda de cuál de los dos salió

Revision ID: d4f18c02ab55
Revises: c3a91d5e7b28

Penman-Monteith venía usando el viento de NASA POWER. Comparado contra
ERA5 (ECMWF) sobre 43 municipios y los mismos 10 años, ese viento sale un
52 % bajo, mientras el resto de los insumos concuerda:

    T max         −0.5 %      Humedad     +1.0 %
    T min         +0.5 %      Radiación   +2.6 %
    Viento 10 m  −52.3 %

Y ese solo insumo explica TODO el desajuste de nivel: cambiando únicamente
el viento —mismos datos nuestros de temperatura, humedad y radiación,
misma ecuación— la ET0 anual sube 8.5 % y queda a −0.5 % de la que publica
ERA5.

Importa hacia dónde iba el error. Nuestra ET0 estaba 9.2 % POR DEBAJO de
ERA5, por debajo del rango publicado para la península (Roa-Fuentes et al.
2013: 1457-2023 mm/año) y muy por debajo de Graniel et al. (1999). Una ET0
baja es menos agua, bomba más chica y un cultivo corto de riego.

── Por qué columnas nuevas y no reemplazar ─────────────────────────────

`viento_2m_ms` y `viento_10m_ms` siguen guardando lo de NASA aunque ya no
entren en el cálculo. Son la EVIDENCIA, y borrarla sería repetir el error
que costó un año encontrar: en Valladolid, abril, el renglón dice ahora
WS2M 0.012 (viento dentro del dosel), WS10M 1.282 y ERA5 ~2.7, y esa
comparación solo existe si las tres viven juntas.

`fuente_viento` dice cuál se usó, por fila: durante una re-ingesta
conviven las dos clases, y sin ella no se puede saber qué filas quedaron
degradadas.

Create Date: 2026-09-05
"""
from alembic import op
import sqlalchemy as sa

revision = "d4f18c02ab55"
down_revision = "c3a91d5e7b28"
branch_labels = None
depends_on = None

TABLA = "climatologia_et0_municipio"
ESQUEMA = "gis"


def upgrade():
    op.add_column(TABLA, sa.Column("viento_10m_era5_ms", sa.Numeric(5, 3), nullable=True),
                  schema=ESQUEMA)
    op.add_column(TABLA, sa.Column("fuente_viento", sa.String(16), nullable=True),
                  schema=ESQUEMA)
    # Lo que ya está se calculó con el viento de NASA. Que lo diga en vez
    # de quedarse en NULL, que se leería como "no se sabe".
    op.execute(f"UPDATE {ESQUEMA}.{TABLA} SET fuente_viento = 'nasa'")


def downgrade():
    op.drop_column(TABLA, "fuente_viento", schema=ESQUEMA)
    op.drop_column(TABLA, "viento_10m_era5_ms", schema=ESQUEMA)
