"""parcelas: geometría de riego y fecha de siembra por cultivo

Revision ID: a58e0d3c7f16
Revises: f4a91c68e307
Create Date: 2026-08-29 14:00:00.000000

La geometría del goteo vive en la parcela —una separación entre cintas y
un ancho de banda húmeda para todo—, y para la milpa maya eso es lo
correcto: maíz, frijol y calabaza se siembran el mismo día en el mismo
hoyo, con un solo sistema de cintas.

Pero cuando los mecates se pintan por separado la cosa cambia: se puede
tener un bloque de maíz con cintas cada 0.75 m y otro de calabaza cada
1.20, y con un solo par de campos eso no se puede decir.

`parcelas.parcela_cultivo` guarda el override. Todo nullable, y ausente o
NULL hereda lo de la parcela: la tabla vacía deja el sistema exactamente
como está.

── Por qué aquí y no en la celda ───────────────────────────────────────

`parcela_celda` puede tener miles de filas con la subdivisión hasta 5 m.
Poner la geometría ahí duplicaría el mismo valor miles de veces, y nadie
va a capturar una separación de cintas mecate por mecate: el pintor no
tiene UI para eso y pedírselo al agricultor sería absurdo.

── La fecha de siembra ─────────────────────────────────────────────────

Se hereda igual. La milpa se siembra de una vez, así que lo normal es una
sola fecha por parcela y que las DURACIONES distintas de cada cultivo
—calabaza ~95 d, frijol ~90, maíz ~125— produzcan tres curvas que
terminan en meses distintos. El override existe para la resiembra
escalonada, que es real pero es la excepción.
"""
from alembic import op
import sqlalchemy as sa

revision = 'a58e0d3c7f16'
down_revision = 'f4a91c68e307'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "parcela_cultivo",
        sa.Column("parcela_id", sa.BigInteger,
                  sa.ForeignKey("parcelas.parcela.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("cultivo_id", sa.Integer,
                  sa.ForeignKey("parcelas.cultivo.id"), primary_key=True),
        # Todos nullable: NULL hereda lo de la parcela.
        sa.Column("separacion_cintas_m", sa.Numeric(5, 3)),
        sa.Column("ancho_mojado_m", sa.Numeric(5, 3)),
        sa.Column("fecha_siembra", sa.Date),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("NOW()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("NOW()")),
        sa.CheckConstraint(
            "separacion_cintas_m IS NULL OR "
            "(separacion_cintas_m > 0 AND separacion_cintas_m <= 20)",
            name="ck_parcela_cultivo_separacion"),
        sa.CheckConstraint(
            "ancho_mojado_m IS NULL OR "
            "(ancho_mojado_m > 0 AND ancho_mojado_m <= 20)",
            name="ck_parcela_cultivo_ancho"),
        schema="parcelas",
    )
    op.create_index("ix_parcela_cultivo_parcela_id", "parcela_cultivo",
                    ["parcela_id"], schema="parcelas")
    op.execute("""
        COMMENT ON TABLE parcelas.parcela_cultivo IS
        'Override por cultivo de lo que normalmente es de la parcela '
        'entera. Fila ausente o columna NULL = hereda. La tabla vacia deja '
        'el sistema como si no existiera.'
    """)


def downgrade():
    op.drop_index("ix_parcela_cultivo_parcela_id", "parcela_cultivo",
                  schema="parcelas")
    op.drop_table("parcela_cultivo", schema="parcelas")
