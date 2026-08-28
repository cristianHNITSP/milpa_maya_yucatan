"""catalogo: decir a mano si un enlace es ficha, en vez de adivinarlo

Revision ID: f6d19e40a5b3
Revises: e5c93a17d64b
Create Date: 2026-08-28 03:00:00.000000

`EnlaceProducto.enlace_es_ficha()` deducía de la URL si llevaba al
producto o a un listado. Fue útil para hacer el inventario, pero no
aguanta estar en el camino de ESCRITURA, y se demostró solo:

El enlace de PGI Energy es `pgienergy.mx/paneles-solares/`, una página de
categoría. La heurística la dio por ficha —no contenía ninguna de las
palabras de listado que buscaba— así que la rutina de precios la visitó,
leyó $4,300 de algún producto de la lista y lo escribió como precio del
JA Solar. Eso pisó el $3,291 que yo había verificado en ficha una hora
antes.

Adivinar por la URL falla en las dos direcciones: primero marcó como
listado las fichas de tmsmx.com (que sí traen precio y especificaciones),
y ahora dio por ficha un listado. Una tienda puede colgar el producto de
la raíz o meter la categoría en la ruta; no hay patrón que valga para
todas.

Así que se declara. `es_ficha` es una columna: la pone quien crea el
enlace, que es quien abrió la página. La heurística se queda solo como
valor por omisión para los enlaces viejos que nadie ha revisado.

Y de paso, el precio pisado vuelve a su valor verificado.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f6d19e40a5b3'
down_revision = 'e5c93a17d64b'
branch_labels = None
depends_on = None

# Enlaces que se abrieron uno por uno y se sabe qué son.
FICHAS = [
    "https://aquatienda.mx/products/max15-h-12303h",
    "https://aquatienda.mx/products/fix15e-3230",
    "https://aquatienda.mx/products/pet13-1127",
    "https://renovablesdelsur.com/en/24v-solar-pumps/515-rs-2460-solar-pump-up-to-100mts-24v-8437026190088.html",
]
LISTADOS = [
    "https://www.pgienergy.mx/paneles-solares/",
    "https://www.comegasa.com.mx/catalogo/bombas-sqflex-grundfos/",
    "https://novusred.com/",
    "https://www.bombasaltamira.com.mx/altamira/bombas-sumergibles-kor/",
    "https://aquatienda.mx/collections/marcas-aqua-pak",
    "https://evans.com.mx/bombas-de-superficie/residencial.html",
    "https://evans.com.mx/",
    "https://solarever.com.mx/",
    "https://bombasrivas.com/",
    "https://enertik.com/mx/marca/epever/",
    "https://movimientosolar.com.mx/",
    "https://www.bombasumergible.com.mx/",
]


def upgrade():
    op.add_column("enlace_producto",
                  sa.Column("es_ficha", sa.Boolean(), nullable=True),
                  schema="catalogo")

    for url in FICHAS:
        op.execute(sa.text(
            "UPDATE catalogo.enlace_producto SET es_ficha = true WHERE url = :u"
        ).bindparams(u=url))
    for url in LISTADOS:
        op.execute(sa.text(
            "UPDATE catalogo.enlace_producto SET es_ficha = false WHERE url = :u"
        ).bindparams(u=url))

    # El precio que la rutina pisó al leer una categoría.
    op.execute("""
        UPDATE catalogo.panel_solar
           SET precio_mxn = 3291.00
         WHERE marca = 'JASolar' AND modelo = 'Mono de 540W'
    """)
    op.execute("""
        UPDATE catalogo.enlace_producto e
           SET precio_mxn = NULL, precio_verificado_en = NULL,
               nota = 'Página de CATEGORÍA, no ficha: la rutina leyó de aquí '
                      'un precio que no era del producto. es_ficha=false.'
          FROM catalogo.panel_solar p
         WHERE e.producto_id = p.id AND e.tipo_producto = 'panel_solar'
           AND e.tienda = 'PGI Energy'
    """)


def downgrade():
    op.drop_column("enlace_producto", "es_ficha", schema="catalogo")
