"""Zonas de riego: varios pozos/bombas por parcela.

Hasta hoy una parcela es UN sistema: un `punto_equipo`, una `red_conduccion`,
un `ProyectoDimensionamiento`. Pedido: poder tener dos pozos en el mismo
terreno, cada uno con su bomba y su tubería, alimentando su propio conjunto
de mecates — el caso real de dos pozos, uno por conjunto.

── Por qué la ZONA 1 no se mueve ───────────────────────────────────────────

La forma más segura de añadir esto es la que NO toca ni un dato que ya
existe: `Parcela.punto_equipo` / `.orientacion_equipo_grados` /
`.red_conduccion` se QUEDAN donde están y pasan a significar "la Zona 1" —
que es, además, exactamente el 100% de las parcelas de hoy. Nada se
reescribe, nada se recalcula, cero riesgo de backfill sobre geometría real.
Lo nuevo es aparte: `parcela_zona` guarda la Zona 2 en adelante, con las
MISMAS tres columnas. `ParcelaCelda` gana a qué zona pertenece (1 por
omisión) y si esa asignación se fijó a mano.

Del lado del cálculo, `proyecto_zona` guarda el resultado POR zona
(incluida la 1, para que todas se lean igual); `ProyectoDimensionamiento`
sigue siendo uno por parcela y pasa a guardar el AGREGADO. `proyecto_producto`
y `reporte` ganan una `proyecto_zona_id` nullable — NULL sigue significando
"de toda la parcela" (agregado / documento combinado), exactamente lo que
ya significaba antes de que existiera el concepto de zona.
"""
from alembic import op
import sqlalchemy as sa
from geoalchemy2 import Geometry
from sqlalchemy.dialects.postgresql import JSONB

revision = "b3f7a09e5c14"
down_revision = "a2c6d81f3e75"
branch_labels = None
depends_on = None


def upgrade():
    # ── parcelas.parcela_zona — la Zona 2 en adelante ───────────────────
    op.create_table(
        "parcela_zona",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("parcela_id", sa.BigInteger(),
                  sa.ForeignKey("parcelas.parcela.id", ondelete="CASCADE"),
                  nullable=False),
        # >= 2: la Zona 1 ES la parcela (sus columnas de siempre), no una
        # fila aquí. Lo impone el CHECK de abajo, no la aplicación.
        sa.Column("numero", sa.SmallInteger(), nullable=False),
        sa.Column("punto_equipo", Geometry(geometry_type="POINT", srid=4326), nullable=True),
        sa.Column("orientacion_equipo_grados", sa.Numeric(5, 1), nullable=True),
        sa.Column("red_conduccion", JSONB(), nullable=True),
        # Puesta = "el agricultor borró la tubería de esta zona a mano, no
        # se vuelve a trazar sola". Ver PasoRiegoCultivos/CuadriculaPozo.jsx
        # y trazado.py::asignar_zonas.
        sa.Column("red_borrada_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now()")),
        sa.CheckConstraint("numero >= 2", name="ck_parcela_zona_numero"),
        sa.UniqueConstraint("parcela_id", "numero", name="uq_parcela_zona_numero"),
        schema="parcelas",
    )
    op.create_index("ix_parcela_zona_parcela_id", "parcela_zona", ["parcela_id"],
                    schema="parcelas")

    # ── parcelas.parcela_celda: a qué zona pertenece cada mecate ────────
    # 1 por omisión: toda celda existente hoy es, por definición, de la
    # Zona 1 (la única que hay). `zona_fijada` = se reasignó a mano y la
    # asignación automática por cercanía (trazado.py::asignar_zonas) ya no
    # la mueve.
    op.add_column(
        "parcela_celda",
        sa.Column("zona_numero", sa.SmallInteger(), nullable=False,
                  server_default="1"),
        schema="parcelas",
    )
    op.add_column(
        "parcela_celda",
        sa.Column("zona_fijada", sa.Boolean(), nullable=False,
                  server_default=sa.text("false")),
        schema="parcelas",
    )

    # ── calculos.proyecto_zona — resultado POR zona, incluida la 1 ──────
    op.create_table(
        "proyecto_zona",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("proyecto_id", sa.BigInteger(),
                  sa.ForeignKey("calculos.proyecto_dimensionamiento.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("numero", sa.SmallInteger(), nullable=False),
        sa.Column("area_ha", sa.Numeric(8, 4), nullable=True),
        sa.Column("deficit_m3_dia", sa.Numeric(8, 2), nullable=True),
        sa.Column("cdt_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("perdidas_friccion_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("potencia_hidraulica_w", sa.Numeric(8, 2), nullable=True),
        sa.Column("potencia_fv_kwp", sa.Numeric(6, 2), nullable=True),
        sa.Column("hsp_promedio", sa.Numeric(4, 2), nullable=True),
        sa.Column("costo_total_mxn", sa.Numeric(12, 2), nullable=True),
        sa.Column("profundidad_pozo_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("origen_profundidad", sa.String(20), nullable=True),
        sa.Column("origen_longitud_conduccion", sa.String(20), nullable=True),
        sa.Column("requisitos", JSONB(), nullable=True),
        sa.Column("costo_estimado", JSONB(), nullable=True),
        sa.Column("trazado", JSONB(), nullable=True),
        sa.Column("materiales", JSONB(), nullable=True),
        sa.Column("escenarios_calculados", JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("now()")),
        sa.UniqueConstraint("proyecto_id", "numero", name="uq_proyecto_zona_numero"),
        schema="calculos",
    )
    op.create_index("ix_proyecto_zona_proyecto_id", "proyecto_zona", ["proyecto_id"],
                    schema="calculos")

    # ── calculos.proyecto_producto: qué zona lo compra ──────────────────
    # NULL sigue significando lo que ya significaba (agregado de toda la
    # parcela) para cualquier fila escrita antes de este cambio.
    op.add_column(
        "proyecto_producto",
        sa.Column("proyecto_zona_id", sa.BigInteger(),
                  sa.ForeignKey("calculos.proyecto_zona.id", ondelete="CASCADE"),
                  nullable=True),
        schema="calculos",
    )
    op.drop_constraint("uq_proyecto_producto", "proyecto_producto", schema="calculos")
    op.create_unique_constraint(
        "uq_proyecto_producto",
        "proyecto_producto",
        ["proyecto_id", "proyecto_zona_id", "categoria", "producto_id"],
        schema="calculos",
    )

    # ── reportes.reporte: NULL = documento combinado (todas las zonas) ──
    op.add_column(
        "reporte",
        sa.Column("proyecto_zona_id", sa.BigInteger(),
                  sa.ForeignKey("calculos.proyecto_zona.id", ondelete="SET NULL"),
                  nullable=True),
        schema="reportes",
    )
    op.create_index("ix_reporte_proyecto_zona_id", "reporte", ["proyecto_zona_id"],
                    schema="reportes")


def downgrade():
    op.drop_index("ix_reporte_proyecto_zona_id", table_name="reporte", schema="reportes")
    op.drop_column("reporte", "proyecto_zona_id", schema="reportes")

    op.drop_constraint("uq_proyecto_producto", "proyecto_producto", schema="calculos")
    op.drop_column("proyecto_producto", "proyecto_zona_id", schema="calculos")
    op.create_unique_constraint(
        "uq_proyecto_producto",
        "proyecto_producto",
        ["proyecto_id", "categoria", "producto_id"],
        schema="calculos",
    )

    op.drop_index("ix_proyecto_zona_proyecto_id", table_name="proyecto_zona", schema="calculos")
    op.drop_table("proyecto_zona", schema="calculos")

    op.drop_column("parcela_celda", "zona_fijada", schema="parcelas")
    op.drop_column("parcela_celda", "zona_numero", schema="parcelas")

    op.drop_index("ix_parcela_zona_parcela_id", table_name="parcela_zona", schema="parcelas")
    op.drop_table("parcela_zona", schema="parcelas")
