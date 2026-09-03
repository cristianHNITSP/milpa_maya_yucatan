"""separación de cintas de respaldo, cuando no hay cultivo ni medida

`separacion_cintas_sugerida_m` (por cultivo) y `separacion_cintas_m` (medida
a mano) ya cubrían casi todos los casos — pero sin ninguno de los dos, el
cálculo caía siempre a un `0.75` fijo (`parametros.separacion_cintas_defecto_m`),
el mismo número para cualquier parcela. Mismo patrón que `textura_suelo`
(ver a1d5e8b7c930_riego_sugerido.py): presets en lenguaje llano, con la
medida real siempre por encima si existe.

Revision ID: d8a4f271b3c9
Revises: c3d7e91a4f68
"""
import sqlalchemy as sa
from alembic import op

revision = "d8a4f271b3c9"
down_revision = "c3d7e91a4f68"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "separacion_cinta_preset",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("clave", sa.String(30), nullable=False, unique=True),
        sa.Column("nombre", sa.String(80), nullable=False),
        sa.Column("como_se_reconoce", sa.String(300), nullable=True),
        sa.Column("separacion_m", sa.Numeric(5, 3), nullable=False),
        sa.Column("orden", sa.SmallInteger, nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean, nullable=False, server_default="true"),
        schema="parcelas",
    )
    op.add_column("parcela", sa.Column("separacion_preset_id", sa.Integer,
                                       nullable=True), schema="parcelas")
    op.create_foreign_key(
        "fk_parcela_separacion_preset", "parcela", "separacion_cinta_preset",
        ["separacion_preset_id"], ["id"],
        source_schema="parcelas", referent_schema="parcelas")

    op.execute("""
        INSERT INTO parcelas.separacion_cinta_preset
            (clave, nombre, como_se_reconoce, separacion_m, orden)
        VALUES
            ('angosta', 'Hilera angosta',
             'Hortaliza de siembra densa, surcos muy juntos, como chile o '
             || 'tomate en cama estrecha.', 0.30, 1),
            ('media', 'Hilera media',
             'La más común en la milpa peninsular, una cinta por hilera '
             || 'de maíz o frijol.', 0.75, 2),
            ('ancha', 'Hilera ancha',
             'Cultivo de guía o marco amplio, como calabaza o sandía.',
             1.50, 3)
    """)


def downgrade():
    op.drop_constraint("fk_parcela_separacion_preset", "parcela",
                       schema="parcelas", type_="foreignkey")
    op.drop_column("parcela", "separacion_preset_id", schema="parcelas")
    op.drop_table("separacion_cinta_preset", schema="parcelas")
