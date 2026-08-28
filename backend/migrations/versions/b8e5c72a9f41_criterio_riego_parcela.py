"""parcelas: criterio de riego por parcela

Revision ID: b8e5c72a9f41
Revises: a3d7f0b91c25
Create Date: 2026-08-27 15:00:00.000000

Regar no es una sola cosa. Reponer todo el déficit del cultivo y dar un
riego de auxilio para que no se muera en la sequía son dos objetivos
distintos, con dos sistemas distintos detrás, y el sistema calculaba
siempre el primero sin decirlo.

Es la diferencia que quedaba con el informe de Valladolid después de
normalizar todos los demás supuestos: 26 puntos de volumen. Ellos regaron
de auxilio —2.80 mm/día sobre media hectárea— y nosotros reponíamos la
ETc entera. Ninguno de los dos está mal; lo que estaba mal era no decir
cuál.

    reposicion_total   repone todo el déficit (lo de siempre, por omisión)
    auxilio            una fracción, la que diga `fraccion_riego`

`fraccion_riego` solo aplica al segundo. Se acota entre 0.05 y 1.00 en la
ruta: una fracción de cero es no regar, y por encima de uno no es auxilio.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'b8e5c72a9f41'
down_revision = 'a3d7f0b91c25'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "parcela",
        sa.Column("criterio_riego", sa.String(length=20), nullable=False,
                  server_default="reposicion_total"),
        schema="parcelas",
    )
    op.add_column(
        "parcela",
        sa.Column("fraccion_riego", sa.Numeric(3, 2), nullable=True),
        schema="parcelas",
    )
    op.create_check_constraint(
        "ck_parcela_criterio_riego", "parcela",
        "criterio_riego IN ('reposicion_total','auxilio')",
        schema="parcelas",
    )
    # Una fracción de auxilio fuera de (0,1] no es auxilio: es no regar, o
    # es regar de más llamándolo auxilio.
    op.create_check_constraint(
        "ck_parcela_fraccion_riego", "parcela",
        "fraccion_riego IS NULL OR (fraccion_riego > 0 AND fraccion_riego <= 1)",
        schema="parcelas",
    )


def downgrade():
    op.drop_constraint("ck_parcela_fraccion_riego", "parcela", schema="parcelas")
    op.drop_constraint("ck_parcela_criterio_riego", "parcela", schema="parcelas")
    op.drop_column("parcela", "fraccion_riego", schema="parcelas")
    op.drop_column("parcela", "criterio_riego", schema="parcelas")
