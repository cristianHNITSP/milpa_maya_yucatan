"""catalogo: sin precio tampoco es razón para desactivar

Revision ID: f37a0e8c5b19
Revises: e26f9a1b704d
Create Date: 2026-08-29 09:00:00.000000

La migración e26f9a1b704d reactivó lo que se había desactivado por falta
de PROVEEDOR, pero quedaron cinco paneles fuera por falta de PRECIO. Es
el mismo error aplicado a otra columna, y hay que ser consistente:

    los cuatro Solarever   ficha OFICIAL del fabricante, 21.48 %,
                           medidas y peso completos. Solo falta el precio.
    SOLARSOL 460 W         eficiencia y potencia; sin medidas ni tienda.

Un panel sin precio no envenena nada: `_minimo_costo` y
`_minimo_costo_arreglo` ya saltan los candidatos sin `precio_mxn`, así
que nunca va a ser el que el sistema elige para poner una cifra en el
presupuesto. Aparece en la lista de opciones que cumplen, que es donde
tiene que aparecer: son paneles reales con ficha real.

`activo` responde a «¿este producto existe para el sistema?», y eso lo
decide su ficha. Ni el precio ni el proveedor son parte de esa pregunta;
los dos tienen su propio lugar y su propia marca.

Quedan inactivos, y con razón distinta, solo los que fueron SUSTITUIDOS:
los dos aspersores de rangos genéricos que reemplazaron los Truper con
curva, y el poliducto de 2" que Torke retiró y relevó la manguera plana.
Esos no es que falte información: es que hay algo mejor en su lugar.
"""
from alembic import op

revision = 'f37a0e8c5b19'
down_revision = 'e26f9a1b704d'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        UPDATE catalogo.panel_solar
           SET activo = true,
               specs_fuente = LEFT(COALESCE(specs_fuente,'') ||
                 ' Reactivado 2026-08-29: la falta de precio no lo saca del '
                 'catalogo; el selector ya salta los candidatos sin precio.',
                 500)
         WHERE NOT activo AND deleted_at IS NULL
    """)


def downgrade():
    pass
