"""parcelas: la conducción de cada parcela, y los factores K editables

Revision ID: c4a91e7b3d68
Revises: b8e5c72a9f41
Create Date: 2026-08-27 16:00:00.000000

Darcy-Weisbach ya está en el motor, pero calculaba TODAS las parcelas con
los mismos 24 m de manguera de 2" y una sola "Te" — los valores por
omisión de `engine.py`, que son los de la instalación de Valladolid,
porque es la única que tenemos medida. Una parcela con 300 m de
conducción salía con la pérdida de una de 24.

Ahora cada parcela guarda la suya. Sin llenarla el comportamiento no
cambia: se siguen usando los valores por omisión, marcados como supuesto.

`accesorios` como JSONB —{"te": 1, "codo_90": 2}— y no tres columnas de
conteo: cada instalación tiene los suyos y añadir un tipo no debería
costar una migración.

── Y los factores K salen del código ───────────────────────────────────

`FACTOR_K` era un diccionario escrito en `engine.py`. Es exactamente la
misma enfermedad que acabamos de curar con las eficiencias: un número que
mueve el resultado y que solo se puede corregir desplegando. La tabla
`calculos.accesorio_k` lo saca de ahí; el diccionario se queda como
respaldo con los MISMOS valores, por si la migración no ha corrido.

El 1.7 de la "Te" es el del informe de Valladolid; el resto son los
valores habituales de manual hidráulico.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision = 'c4a91e7b3d68'
down_revision = 'b8e5c72a9f41'
branch_labels = None
depends_on = None

# clave, nombre, factor K, fuente
ACCESORIOS = [
    ("te", "Unión tipo Te", 1.70, "Informe de Valladolid"),
    ("codo_90", "Codo de 90°", 0.90, "Manual hidráulico"),
    ("codo_45", "Codo de 45°", 0.40, "Manual hidráulico"),
    ("valvula_compuerta", "Válvula de compuerta (abierta)", 0.20, "Manual hidráulico"),
    ("valvula_globo", "Válvula de globo (abierta)", 10.00, "Manual hidráulico"),
    ("check", "Válvula check", 2.50, "Manual hidráulico"),
    ("filtro_malla", "Filtro de malla", 4.00, "Manual hidráulico"),
    ("reduccion", "Reducción", 0.30, "Manual hidráulico"),
]


def upgrade():
    op.add_column("parcela", sa.Column("longitud_tuberia_m", sa.Numeric(7, 2),
                                       nullable=True), schema="parcelas")
    op.add_column("parcela", sa.Column("diametro_tuberia_pulg", sa.Numeric(4, 2),
                                       nullable=True), schema="parcelas")
    op.add_column("parcela", sa.Column("accesorios", JSONB(), nullable=True),
                  schema="parcelas")
    # Una manguera de 500 m o de 12" no es riego parcelario: es un error de
    # captura, y sin tope entra sin que nadie lo note.
    op.create_check_constraint(
        "ck_parcela_longitud_tuberia", "parcela",
        "longitud_tuberia_m IS NULL OR "
        "(longitud_tuberia_m > 0 AND longitud_tuberia_m <= 2000)",
        schema="parcelas",
    )
    op.create_check_constraint(
        "ck_parcela_diametro_tuberia", "parcela",
        "diametro_tuberia_pulg IS NULL OR "
        "(diametro_tuberia_pulg > 0 AND diametro_tuberia_pulg <= 12)",
        schema="parcelas",
    )

    op.create_table(
        "accesorio_k",
        sa.Column("id", sa.Integer(), autoincrement=True, primary_key=True),
        sa.Column("clave", sa.String(length=30), nullable=False, unique=True),
        sa.Column("nombre", sa.String(length=80), nullable=False),
        sa.Column("factor_k", sa.Numeric(5, 2), nullable=False),
        sa.Column("fuente", sa.String(length=200), nullable=True),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.CheckConstraint("factor_k >= 0 AND factor_k <= 100",
                           name="ck_accesorio_k_rango"),
        schema="calculos",
    )
    tabla = sa.table(
        "accesorio_k",
        sa.column("clave", sa.String), sa.column("nombre", sa.String),
        sa.column("factor_k", sa.Numeric), sa.column("fuente", sa.String),
        schema="calculos",
    )
    op.bulk_insert(tabla, [
        {"clave": c, "nombre": n, "factor_k": k, "fuente": f}
        for c, n, k, f in ACCESORIOS
    ])


def downgrade():
    op.drop_table("accesorio_k", schema="calculos")
    op.drop_constraint("ck_parcela_diametro_tuberia", "parcela", schema="parcelas")
    op.drop_constraint("ck_parcela_longitud_tuberia", "parcela", schema="parcelas")
    for col in ("accesorios", "diametro_tuberia_pulg", "longitud_tuberia_m"):
        op.drop_column("parcela", col, schema="parcelas")
