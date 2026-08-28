"""catalogo: sin proveedor no es razón para desactivar — se revierte

Revision ID: e26f9a1b704d
Revises: d15b8c37f0a2
Create Date: 2026-08-29 08:30:00.000000

La migración anterior (d15b8c37f0a2) desactivó seis productos por no
tener una sola tienda que los surta. Fue un exceso, y la corrección es
justa:

  «si solo no tiene proveedor realmente no importa; basta con tener las
   especificaciones técnicas para calcular. Si no hay esa información
   pero sí la demás, que no es esencial, no deberíamos quitarla.»

Confundí dos cosas que hay que separar:

  CALCULAR   necesita specs. Una bomba con carga, caudal y rango FV es
             una opción técnicamente válida aunque hoy nadie la surta.
             Mañana puede aparecer un distribuidor, y mientras tanto
             sirve para saber QUÉ CLASE de equipo hace falta.

  COTIZAR    necesita proveedor. Poner en el presupuesto el precio de
             algo que nadie vende es inventar un número.

`activo` es lo que decide si el producto EXISTE para el sistema, y eso
depende de sus specs. Que se consiga o no es otra dimensión, y ya tiene
dónde vivir: los enlaces.

Se reactivan los seis. En `selector.py`, `se_consigue` deja de ser
cláusula de Horn —que excluía de la lista de compatibles— y pasa a ser
una MARCA: el producto aparece entre las opciones con `sin_proveedor`,
pero no puede ser el que el sistema elige solo para poner una cifra en
el presupuesto. La lista informa; la elección automática compromete
dinero.

Se conserva la nota de `specs_fuente`, que es la que dice por qué no se
encontró dónde comprarlo — esa información no sobra.
"""
from alembic import op

revision = 'e26f9a1b704d'
down_revision = 'd15b8c37f0a2'
branch_labels = None
depends_on = None

MARCA = " DESACTIVADO 2026-08-29: sin una sola tienda que lo surta. Vuelve con un toggle si aparece."


def upgrade():
    for tabla in ("bomba", "panel_solar", "controlador"):
        op.execute(f"""
            UPDATE catalogo.{tabla}
               SET activo = true,
                   specs_fuente = LEFT(REPLACE(specs_fuente, '{MARCA}',
                     ' Sin tienda al 2026-08-29; sigue activo porque las '
                     'specs bastan para calcular.'), 500)
             WHERE deleted_at IS NULL AND NOT activo
               AND specs_fuente LIKE '%sin una sola tienda que lo surta%'
        """)


def downgrade():
    pass
