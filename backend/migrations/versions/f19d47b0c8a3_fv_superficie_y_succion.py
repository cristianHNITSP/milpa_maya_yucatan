"""catalogo: rango fotovoltaico real de las de superficie

Revision ID: f19d47b0c8a3
Revises: e83c5f1a967d
Create Date: 2026-08-27 23:30:00.000000

Al sustituir los marcadores por los modelos confirmados (c52f8a1b0d94 y
e83c5f1a967d) se actualizaron las especificaciones hidráulicas pero NO el
rango fotovoltaico, que se quedó con el del marcador. La EVANS 3HME100,
que es de 1 HP, pedía un arreglo de 4 a 7 kWp — el de la "EVANS 5 HP" que
sustituyó. Con eso quedaba fuera de todo proyecto pequeño, que es
justamente donde una bomba de 1 HP tiene sentido.

El rango sale de la potencia real, con el criterio de siempre: una bomba
con inversor necesita un arreglo por encima de su consumo, porque el sol
no da su máximo todo el día.

    PET13/1127   1.3 HP ≈ 0.97 kW  ->  1.2 - 2.0 kWp
    FIX15E/3230  1.5 HP ≈ 1.12 kW  ->  1.4 - 2.4 kWp
    3HME100      1.0 HP ≈ 0.75 kW  ->  0.9 - 1.6 kWp

Los mínimos son ~1.25 veces la potencia mecánica y los máximos ~2 veces,
que es la holgura con la que trabajan los kits comerciales de la misma
gama del catálogo.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f19d47b0c8a3'
down_revision = 'e83c5f1a967d'
branch_labels = None
depends_on = None

RANGOS = {
    "AQUA PAK | PET13/1127": (1.2, 2.0),
    "AQUA PAK | FIX15E/3230": (1.4, 2.4),
    "EVANS | 3HME100": (0.9, 1.6),
}


def upgrade():
    for clave, (minimo, maximo) in RANGOS.items():
        op.execute(sa.text("""
            UPDATE catalogo.bomba
               SET fv_min_kwp = :min, fv_max_kwp = :max
             WHERE clave = :clave
        """).bindparams(min=minimo, max=maximo, clave=clave))


def downgrade():
    pass
