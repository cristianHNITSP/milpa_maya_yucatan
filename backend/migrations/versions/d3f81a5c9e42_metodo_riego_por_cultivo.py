"""método de riego por cultivo

Un solo sistema para la parcela, pero cada cultivo puede regarse distinto.
La bomba se dimensiona a la presión MAYOR de los métodos presentes y los
sectores no mezclan método: cada uno riega en su turno. Así no hacen falta
reguladores de presión y sigue habiendo una sola bomba y un solo arreglo.

Y en `cultivo`, qué método le CONVIENE a cada uno con su motivo — solo
para avisar cuando la parcela riega todo igual y algún cultivo pediría
otra cosa. No decide nada.

Revision ID: d3f81a5c9e42
Revises: c71fa0d846b2
"""
import sqlalchemy as sa
from alembic import op

revision = "d3f81a5c9e42"
down_revision = "c71fa0d846b2"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "parcela_cultivo",
        sa.Column("metodo_riego_id", sa.Integer(), nullable=True),
        schema="parcelas")
    op.create_foreign_key(
        "fk_parcela_cultivo_metodo_riego", "parcela_cultivo", "metodo_riego",
        ["metodo_riego_id"], ["id"],
        source_schema="parcelas", referent_schema="parcelas")

    op.add_column(
        "cultivo",
        sa.Column("metodo_riego_sugerido_id", sa.Integer(), nullable=True),
        schema="parcelas")
    op.add_column(
        "cultivo",
        sa.Column("motivo_metodo_riego", sa.String(length=200), nullable=True),
        schema="parcelas")
    op.create_foreign_key(
        "fk_cultivo_metodo_riego_sugerido", "cultivo", "metodo_riego",
        ["metodo_riego_sugerido_id"], ["id"],
        source_schema="parcelas", referent_schema="parcelas")

    # Lo que se sabe hoy, y solo eso: las cucurbitáceas y el frijol sufren
    # con el follaje mojado, el maíz no. Lo que no se sepa queda en NULL y
    # no genera aviso — inventar una recomendación sería peor que callar.
    op.execute("""
        UPDATE parcelas.cultivo SET
            metodo_riego_sugerido_id = (SELECT id FROM parcelas.metodo_riego
                                         WHERE clave = 'goteo'),
            motivo_metodo_riego = 'Mojarle el follaje favorece hongos '
                || '(mildiú, antracnosis). El goteo moja el suelo, no la hoja.'
         WHERE clave IN ('calabaza', 'frijol')
    """)
    op.execute("""
        UPDATE parcelas.cultivo SET
            metodo_riego_sugerido_id = (SELECT id FROM parcelas.metodo_riego
                                         WHERE clave = 'aspersion'),
            motivo_metodo_riego = 'Hoja erecta y marco amplio: tolera bien '
                || 'el follaje mojado y la aspersión cubre el marco de milpa.'
         WHERE clave = 'maiz'
    """)


def downgrade():
    op.drop_constraint("fk_cultivo_metodo_riego_sugerido", "cultivo",
                       schema="parcelas", type_="foreignkey")
    op.drop_column("cultivo", "motivo_metodo_riego", schema="parcelas")
    op.drop_column("cultivo", "metodo_riego_sugerido_id", schema="parcelas")
    op.drop_constraint("fk_parcela_cultivo_metodo_riego", "parcela_cultivo",
                       schema="parcelas", type_="foreignkey")
    op.drop_column("parcela_cultivo", "metodo_riego_id", schema="parcelas")
