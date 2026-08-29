"""un proyecto puede quedar OBSOLETO al redimensionar la parcela

Si el trazo cambia, el dimensionamiento guardado se calculó sobre otra
superficie y deja de valer. Se marca en vez de borrarse: el agricultor puede
querer ver lo que tenía antes de rehacerlo.

'obsoleto' y no 'borrador': borrador es "todavía no se ha calculado", y esto
es lo contrario — se calculó, y por eso hay algo que mirar. Confundirlos
perdería la diferencia entre una parcela nueva y una que hay que rehacer.

Revision ID: f7a913c4e206
Revises: e5b2c7f13a80
"""
from alembic import op

revision = "f7a913c4e206"
down_revision = "e5b2c7f13a80"
branch_labels = None
depends_on = None

ESTADOS = ("borrador", "calculado", "aprobado", "instalado")


def upgrade():
    op.drop_constraint("ck_proyecto_estado", "proyecto_dimensionamiento",
                       schema="calculos", type_="check")
    valores = ", ".join(f"'{e}'" for e in (*ESTADOS, "obsoleto"))
    op.create_check_constraint(
        "ck_proyecto_estado", "proyecto_dimensionamiento",
        f"estado_proyecto IN ({valores})", schema="calculos")


def downgrade():
    # Los que quedaron obsoletos vuelven a 'calculado': es lo que eran antes
    # de que la parcela se redimensionara, y dejarlos con un valor que el
    # CHECK ya no admite haría fallar la propia bajada.
    op.execute("UPDATE calculos.proyecto_dimensionamiento "
               "SET estado_proyecto = 'calculado' WHERE estado_proyecto = 'obsoleto'")
    op.drop_constraint("ck_proyecto_estado", "proyecto_dimensionamiento",
                       schema="calculos", type_="check")
    valores = ", ".join(f"'{e}'" for e in ESTADOS)
    op.create_check_constraint(
        "ck_proyecto_estado", "proyecto_dimensionamiento",
        f"estado_proyecto IN ({valores})", schema="calculos")
