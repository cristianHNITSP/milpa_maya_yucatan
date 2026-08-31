"""El proyecto deja de guardar equipo elegido y guarda todo lo que cumple

SIMDES es una plataforma pública. Guardar en el proyecto "para esta parcela,
ESTA bomba" es dejar asentado que el Estado escogió la mercancía de un
particular, y eso choca con el principio de imparcialidad del artículo 134
constitucional y con la Ley General de Comunicación Social.

Lo que se va:
  · `bomba_id`, `panel_id`, `controlador_id` — el equipo elegido, con sus
    tres índices y sus tres claves foráneas.
  · `num_paneles` — además de lo anterior, es que no existe un número: las
    piezas dependen de la potencia del módulo, así que la cifra sólo tenía
    sentido junto a un panel elegido.

Lo que entra:
  · `requisitos` — lo que el sistema tiene que dar, que es lo único que el
    cálculo afirma y se puede comprobar sin mirar ningún catálogo.
  · `costo_estimado` — mediana por categoría, dispersión y rango.
  · `calculos.proyecto_producto` — todo lo que cumple, sin jerarquía.

Es IRREVERSIBLE para los datos: al bajar se recrean las columnas vacías,
porque el equipo que se había elegido no se puede reconstruir (dependía de un
`min(...)` sobre precios que ya cambiaron). Se documenta aquí en vez de
fingir que `downgrade` deja las cosas como estaban.

Revision ID: a4f21c8de905
Revises: e1a7c30d94f6
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "a4f21c8de905"
down_revision = "e1a7c30d94f6"
branch_labels = None
depends_on = None

_TABLA = "proyecto_dimensionamiento"
_ESQUEMA = "calculos"


def upgrade():
    # ── Lo nuevo primero ────────────────────────────────────────────────
    # Antes de tirar nada: si algo falla aquí, la migración aborta con las
    # columnas viejas intactas y no queda un proyecto sin equipo NI
    # requisitos.
    op.add_column(_TABLA, sa.Column("requisitos", JSONB(), nullable=True),
                  schema=_ESQUEMA)
    op.add_column(_TABLA, sa.Column("costo_estimado", JSONB(), nullable=True),
                  schema=_ESQUEMA)

    op.create_table(
        "proyecto_producto",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("proyecto_id", sa.BigInteger(), nullable=False),
        sa.Column("categoria", sa.String(length=20), nullable=False),
        sa.Column("producto_id", sa.Integer(), nullable=False),
        sa.Column("piezas", sa.Integer(), nullable=True),
        sa.Column("precio_referencia_mxn", sa.Numeric(12, 2), nullable=True),
        sa.Column("capturado_en", sa.DateTime(timezone=True),
                  server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(
            ["proyecto_id"], [f"{_ESQUEMA}.{_TABLA}.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("proyecto_id", "categoria", "producto_id",
                            name="uq_proyecto_producto"),
        sa.CheckConstraint(
            "categoria IN ('bombas','paneles','controladores','conduccion',"
            "'aspersores','goteo','estructura')",
            name="ck_proyecto_producto_categoria"),
        schema=_ESQUEMA,
    )
    op.create_index("ix_proyecto_producto_proyecto_id", "proyecto_producto",
                    ["proyecto_id"], schema=_ESQUEMA)
    # Para la pregunta al revés: en qué proyectos aparece un producto. Es la
    # consulta que hace falta el día que un fabricante reclame o que haya que
    # avisar a quien tenga en su propuesta algo que resultó defectuoso.
    op.create_index("ix_proyecto_producto_producto", "proyecto_producto",
                    ["categoria", "producto_id"], schema=_ESQUEMA)

    # ── Y ahora sí, fuera el equipo elegido ─────────────────────────────
    # Los índices antes que las columnas: Postgres los tiraría solos al
    # borrar la columna, pero nombrarlos deja constancia de qué se quitó.
    for indice in ("ix_proyecto_bomba_id", "ix_proyecto_panel_id",
                   "ix_proyecto_controlador_id"):
        op.execute(f"DROP INDEX IF EXISTS {_ESQUEMA}.{indice}")

    for columna in ("bomba_id", "panel_id", "controlador_id", "num_paneles"):
        op.drop_column(_TABLA, columna, schema=_ESQUEMA)

    # Los proyectos que ya existían quedan sin requisitos ni lista de
    # productos: se calcularon con el motor viejo y no hay forma honesta de
    # rellenarlos. Se marcan como obsoletos, que es el estado que ya existe
    # para "esta propuesta dejó de valer" y que la pantalla sabe enseñar
    # ofreciendo recalcular. Inventarles un costo estimado sería peor.
    op.execute(f"""
        UPDATE {_ESQUEMA}.{_TABLA}
           SET estado_proyecto = 'obsoleto'
         WHERE estado_proyecto = 'calculado'
    """)


def downgrade():
    # Las columnas vuelven VACÍAS. El equipo que se había elegido salía de un
    # `min(...)` sobre precios que ya cambiaron, así que no se puede
    # reconstruir; recrear la estructura es todo lo que este downgrade puede
    # prometer de verdad.
    op.add_column(_TABLA, sa.Column("num_paneles", sa.SmallInteger(),
                                    nullable=True), schema=_ESQUEMA)
    op.add_column(_TABLA, sa.Column("bomba_id", sa.Integer(), nullable=True),
                  schema=_ESQUEMA)
    op.add_column(_TABLA, sa.Column("panel_id", sa.Integer(), nullable=True),
                  schema=_ESQUEMA)
    op.add_column(_TABLA, sa.Column("controlador_id", sa.Integer(),
                                    nullable=True), schema=_ESQUEMA)
    op.create_foreign_key("fk_proyecto_bomba", _TABLA, "bomba",
                          ["bomba_id"], ["id"],
                          source_schema=_ESQUEMA, referent_schema="catalogo",
                          ondelete="SET NULL")
    op.create_foreign_key("fk_proyecto_panel", _TABLA, "panel_solar",
                          ["panel_id"], ["id"],
                          source_schema=_ESQUEMA, referent_schema="catalogo",
                          ondelete="SET NULL")
    op.create_foreign_key("fk_proyecto_controlador", _TABLA, "controlador",
                          ["controlador_id"], ["id"],
                          source_schema=_ESQUEMA, referent_schema="catalogo",
                          ondelete="SET NULL")
    op.create_index("ix_proyecto_bomba_id", _TABLA, ["bomba_id"],
                    schema=_ESQUEMA)
    op.create_index("ix_proyecto_panel_id", _TABLA, ["panel_id"],
                    schema=_ESQUEMA)
    op.create_index("ix_proyecto_controlador_id", _TABLA, ["controlador_id"],
                    schema=_ESQUEMA)

    op.drop_index("ix_proyecto_producto_producto", "proyecto_producto",
                  schema=_ESQUEMA)
    op.drop_index("ix_proyecto_producto_proyecto_id", "proyecto_producto",
                  schema=_ESQUEMA)
    op.drop_table("proyecto_producto", schema=_ESQUEMA)
    op.drop_column(_TABLA, "costo_estimado", schema=_ESQUEMA)
    op.drop_column(_TABLA, "requisitos", schema=_ESQUEMA)
