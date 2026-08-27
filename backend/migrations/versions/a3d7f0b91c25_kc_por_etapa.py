"""parcelas: duración de las etapas del cultivo y fecha de siembra

Revision ID: a3d7f0b91c25
Revises: f2b6e91d443a
Create Date: 2026-08-27 14:00:00.000000

`cultivo` guardaba kc_inicial, kc_medio y kc_final, y el cálculo usaba
solo el medio, los doce meses del año. Eso sobreestima el agua de la
temporada: el maíz pasa por 0.30 al nacer y por 0.35 al secarse, no está
en 1.20 desde enero.

Faltaba lo único que permite repartirlos: cuánto dura cada etapa, y desde
cuándo contar. Las duraciones son de FAO-56 (tabla 11) para clima
tropical; la fecha de siembra es de cada parcela, porque la milpa se
siembra con las lluvias y no todos siembran el mismo día.

── Qué NO cambia ───────────────────────────────────────────────────────

Sin `fecha_siembra` el comportamiento es el de siempre: kc_medio todo el
año. Es deliberado — hay parcelas trazadas y proyectos guardados, y no
pueden cambiar de resultado porque alguien desplegó.

Y aun con fecha de siembra, el DIMENSIONAMIENTO no debería moverse: el
mes pico cae en la etapa media, que es justo la que usa kc_medio. Lo que
baja es el acumulado de agua y de costo de la temporada, que hoy sale
alto.

── De paso, el pastizal ────────────────────────────────────────────────

Estaba activo, se ofrecía en el pintor de mecates y tenía kc_medio nulo:
dimensionar con él respondía 400. Un cultivo que se puede pintar y no se
puede calcular. Se le cargan los Kc de FAO-56 para pasto de pastoreo en
rotación.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a3d7f0b91c25'
down_revision = 'f2b6e91d443a'
branch_labels = None
depends_on = None

# clave -> (ini, desarrollo, media, final, raiz_m)  — FAO-56 tabla 11 y 22
ETAPAS = {
    "maiz":           (20, 35, 40, 30, 1.20),
    "calabaza":       (20, 30, 25, 20, 1.00),
    "frijol":         (20, 30, 30, 10, 0.70),
    "chile_habanero": (25, 35, 40, 20, 0.80),
    "horta":          (20, 30, 25, 10, 0.50),
    "frutal":         (60, 90, 120, 95, 1.50),
    # El pastizal no tiene ciclo: se corta y rebrota. Se le da un ciclo
    # nominal de un año en etapa media, que es como se comporta.
    "pastizal":       (10, 20, 300, 35, 1.00),
}


def upgrade():
    for col in ("dias_inicial", "dias_desarrollo", "dias_media", "dias_final"):
        op.add_column("cultivo", sa.Column(col, sa.SmallInteger(), nullable=True),
                      schema="parcelas")
    # Desde cuándo contar las etapas. Sin esto, las duraciones no sirven de
    # nada: hay que saber en qué punto del ciclo está la planta cada mes.
    op.add_column("parcela", sa.Column("fecha_siembra", sa.Date(), nullable=True),
                  schema="parcelas")

    for clave, (ini, des, med, fin, raiz) in ETAPAS.items():
        op.execute(sa.text("""
            UPDATE parcelas.cultivo
               SET dias_inicial = :i, dias_desarrollo = :d,
                   dias_media = :m, dias_final = :f,
                   ciclo_dias = :ciclo,
                   profundidad_raiz_m = COALESCE(profundidad_raiz_m, :raiz)
             WHERE clave = :clave
        """).bindparams(i=ini, d=des, m=med, f=fin, ciclo=ini + des + med + fin,
                        raiz=raiz, clave=clave))

    # El pastizal, que se ofrecía sin Kc y rompía el dimensionamiento.
    op.execute("""
        UPDATE parcelas.cultivo
           SET kc_inicial = 0.40, kc_medio = 0.85, kc_final = 0.85
         WHERE clave = 'pastizal' AND kc_medio IS NULL
    """)


def downgrade():
    op.drop_column("parcela", "fecha_siembra", schema="parcelas")
    for col in ("dias_final", "dias_media", "dias_desarrollo", "dias_inicial"):
        op.drop_column("cultivo", col, schema="parcelas")
