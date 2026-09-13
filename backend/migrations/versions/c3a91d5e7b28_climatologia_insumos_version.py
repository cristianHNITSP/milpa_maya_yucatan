"""gis: la climatología guarda sus INSUMOS y la versión del método

Revision ID: c3a91d5e7b28
Revises: b7e2f01a9c34

Dos cosas que faltaban en la misma tabla, por la misma razón de fondo:
la fila guardaba el RESULTADO y nada más.

── Los insumos ─────────────────────────────────────────────────────────

Sin ellos, auditar una ET0 significaba volver a llamar a la NASA y confiar
en que devolviera lo mismo. Y peor: una anomalía en un insumo era
literalmente invisible. El viento de Valladolid, WS2M = 0.01 m/s contra
WS10M = 1.23 (razón 0.008, físicamente imposible sobre pasto: es viento
DENTRO del dosel), estuvo un año entrando en Penman-Monteith sin que
nadie pudiera verlo, porque nunca se escribió en ninguna parte.

`viento_10m_ms` y `viento_2m_ms` se guardan LOS DOS a propósito: es la
RAZÓN entre ambos la que delata el dosel; quedarse con uno es tirar la
evidencia.

Todos nullable. Las 1 272 filas que ya existen no tienen insumos y NO se
rellenan: un NULL es la marca honesta de "esta fila no es auditable".
Ponerles ceros o promedios sería inventar la auditoría.

── La versión del método ───────────────────────────────────────────────

Esta es la puerta de la re-ingesta, y sin ella el resto del trabajo no
llega a producción. `sync_climatology_nasa_power` encolaba solo los
municipios SIN `HistoricoET0` del año en curso; 2026 ya está completo para
los 106. O sea: se corrige la física, se despliega, la tarea diaria dice
"Nada que actualizar" y los números viejos siguen ahí — hasta enero de
2027, desplegado y creyendo que sí.

`version_metodo` cambia el filtro de "¿tiene fila de este año?" a "¿está
calculada con el método actual?". `server_default='1'` marca todo lo
existente como método 1, que es exactamente lo que es.

`fuente_clima` guarda de qué endpoint salió la fila. Va POR FILA y no en
una variable global porque durante una re-ingesta conviven las clases, y
la regla dura del proceso —una fila `daily` nunca se sobrescribe con una
`climatology`— necesita consultarlo fila a fila. Las existentes quedan
como 'migracion': ni daily ni climatology, sino lo que había.

Create Date: 2026-09-05
"""
from alembic import op
import sqlalchemy as sa

revision = "c3a91d5e7b28"
down_revision = "b7e2f01a9c34"
branch_labels = None
depends_on = None

TABLA = "climatologia_et0_municipio"
ESQUEMA = "gis"

COLUMNAS = (
    ("t_max_c", sa.Numeric(5, 2)),
    ("t_min_c", sa.Numeric(5, 2)),
    ("t_media_c", sa.Numeric(5, 2)),
    ("rh_pct", sa.Numeric(5, 2)),
    ("viento_10m_ms", sa.Numeric(5, 3)),
    ("viento_2m_ms", sa.Numeric(5, 3)),
    ("rs_mj_m2_dia", sa.Numeric(6, 3)),
    ("fuente_clima", sa.String(32)),
)


def upgrade():
    for nombre, tipo in COLUMNAS:
        op.add_column(TABLA, sa.Column(nombre, tipo, nullable=True), schema=ESQUEMA)

    op.add_column(
        TABLA,
        sa.Column("version_metodo", sa.SmallInteger(), nullable=False, server_default="1"),
        schema=ESQUEMA,
    )

    # Lo que ya estaba no vino de `daily` ni de `climatology` en esta
    # ronda: vino de la migración anterior. Que lo diga.
    op.execute(f"UPDATE {ESQUEMA}.{TABLA} SET fuente_clima = 'migracion'")

    # La re-ingesta pregunta "¿quién se quedó atrás?" en cada corrida.
    op.create_index(
        "ix_climatologia_version_metodo",
        TABLA,
        ["version_metodo"],
        schema=ESQUEMA,
    )


def downgrade():
    op.drop_index("ix_climatologia_version_metodo", table_name=TABLA, schema=ESQUEMA)
    op.drop_column(TABLA, "version_metodo", schema=ESQUEMA)
    for nombre, _ in reversed(COLUMNAS):
        op.drop_column(TABLA, nombre, schema=ESQUEMA)
