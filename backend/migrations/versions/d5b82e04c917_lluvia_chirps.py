"""gis: la lluvia pasa a CHIRPS, que es satélite corregido con pluviómetros

Revision ID: d5b82e04c917
Revises: c1f7a5e230b6

La precipitación venía de NASA POWER (`PRECTOTCORR`) y era el último
insumo del motor sin contrastar contra instrumento. Se contrastó, dos
veces y por caminos distintos, y las dos dijeron lo mismo.

── Contra pluviómetros de NOAA (GHCN-Daily, 5 estaciones, día a día) ───

    Mérida     −4.2 %      Campeche              +9.5 %
    Valladolid −3.8 %      Felipe Carrillo P.    −5.6 %
    Progreso  +62.1 %                    mediana −3.8 %

── Contra CHIRPS v2.0 (106 municipios, 116 meses) ─────────────────────

    interior (83)   +2.0 %
    costa (23)     +14.7 %
    Progreso       +84 %

Tierra adentro POWER acierta. En el litoral su celda mezcla mar y tierra y
el dato deja de sostenerse, y las dos fuentes señalan el mismo municipio
extremo. Además el campo de POWER sale demasiado LISO: nuestro rango era
919-1315 mm y el de CHIRPS 586-1485 — no teníamos ni un municipio seco,
cuando el review del acuífero (Bauer-Gottwein et al. 2011) reporta
550-1500 mm con TRMM.

Importa la dirección: la lluvia se RESTA de la demanda, así que
sobrestimarla hace que el sistema pida MENOS agua de la necesaria.

── Por qué una tabla y no una llamada más en la ingesta ───────────────

CHIRPS se publica como rásteres mensuales globales de 14 MB. La serie
2015-2024 son 1.7 GB, y bajarlos dentro de la tarea que ya llama a NASA y
a ERA5 convertiría una ingesta de once minutos en otra cosa. Es además un
dato que no cambia: es una climatología de una ventana fija.

Así que vive en su propia tabla, como `evaporacion_municipio`, y se
puebla con `scripts/cargar_chirps.py` — reproducible, con la fuente
escrita y sin meter 1272 números literales en una migración.

Fuente: Funk, C. et al. (2015). «The climate hazards infrared
precipitation with stations — a new environmental record for monitoring
extremes». *Scientific Data* 2:150066. doi:10.1038/sdata.2015.66

Create Date: 2026-09-06
"""
from alembic import op
import sqlalchemy as sa

revision = "d5b82e04c917"
down_revision = "c1f7a5e230b6"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "precipitacion_chirps",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("municipio_id", sa.Integer,
                  sa.ForeignKey("gis.municipio.id", ondelete="CASCADE"), nullable=False),
        sa.Column("mes", sa.SmallInteger, nullable=False),
        # Tasa diaria, igual que el resto del motor desde que se quitó el
        # par ×30/÷30. CHIRPS publica el total del mes; la conversión se
        # hace al cargar, con los días reales del calendario.
        sa.Column("precipitacion_mm_dia", sa.Numeric(6, 3), nullable=False),
        sa.Column("anio_inicio", sa.SmallInteger, nullable=False),
        sa.Column("anio_fin", sa.SmallInteger, nullable=False),
        sa.Column("meses_usados", sa.SmallInteger, nullable=False),
        sa.UniqueConstraint("municipio_id", "mes", name="uq_chirps_municipio_mes"),
        sa.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_chirps_mes"),
        schema="gis",
    )
    op.create_index("ix_chirps_municipio", "precipitacion_chirps", ["municipio_id"],
                    schema="gis")

    # De dónde salió la lluvia de cada fila: 'chirps' o 'nasa_power'. Por
    # fila y no global, como `fuente_clima` y `fuente_viento`: durante una
    # re-ingesta conviven las dos clases.
    op.add_column("climatologia_et0_municipio",
                  sa.Column("fuente_lluvia", sa.String(16), nullable=True),
                  schema="gis")
    op.execute("UPDATE gis.climatologia_et0_municipio SET fuente_lluvia = 'nasa_power'")


def downgrade():
    op.drop_column("climatologia_et0_municipio", "fuente_lluvia", schema="gis")
    op.drop_index("ix_chirps_municipio", table_name="precipitacion_chirps", schema="gis")
    op.drop_table("precipitacion_chirps", schema="gis")
