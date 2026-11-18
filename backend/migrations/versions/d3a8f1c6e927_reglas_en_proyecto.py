"""Cuándo se calcularon las REGLAS de cada propuesta (parámetros y Kc).

── Qué defecto cierra ──────────────────────────────────────────────────────

Cuando el equipo técnico cambia un parámetro del cálculo (la lluvia efectiva,
la pérdida por calor del panel…) o la curva de Kc de un cultivo, las
propuestas ya guardadas siguen diciendo los números de antes, y su dueño
—agricultor o técnico— no tenía forma de saberlo.

── Por qué una fecha y no una huella ───────────────────────────────────────

`firma_entradas` es una huella porque las entradas son de la PARCELA y se
pueden calcular de nuevo al leer. Las reglas, en cambio, ya dejan rastro de
cada cambio en la auditoría (PARAMETRO_EDITAR y CULTIVO_EDITAR, con su antes y
su después): basta con saber CUÁNDO se calcularon las de esta propuesta y
compararlo, al leer, contra el último cambio que de verdad movió un valor
(ver `app/calculos/cambios_reglas.py`). Una nota o un color no cuentan.

── El sello inicial ────────────────────────────────────────────────────────

Las propuestas que ya existen se sellan con la hora de esta migración: no se
sabe con qué reglas se calcularon, y "no se sabe" no es "está mal" (mismo
criterio que `firma_entradas`). Desde aquí, cualquier cambio de valor que
llegue después las marca, sin recalcular nada al desplegar.
"""
from alembic import op
import sqlalchemy as sa

revision = "d3a8f1c6e927"
down_revision = "c9e2a4d7b813"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("proyecto_dimensionamiento",
                  sa.Column("reglas_en", sa.DateTime(timezone=True), nullable=True),
                  schema="calculos")
    op.execute("UPDATE calculos.proyecto_dimensionamiento SET reglas_en = now()")


def downgrade():
    op.drop_column("proyecto_dimensionamiento", "reglas_en", schema="calculos")
