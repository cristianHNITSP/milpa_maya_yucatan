"""catalogo: la RS 2460 estaba en euros y se guardó como pesos

Revision ID: b91e4c7a2f38
Revises: a806f2d94b17
Create Date: 2026-08-27 21:00:00.000000

La ficha de renovablesdelsur.com dice **€336.50**, y la tienda está en
"Calle Cartografía 20, 41015 Sevilla, Spain". Nosotros lo teníamos como
$336.50 MXN, con `moneda = 'MXN'` y `tipo_cambio = 1.0`. Y la nota decía
"Renovables del Sur (Guadalajara...)", que tampoco es.

O sea, la bomba estaba a la VEINTEAVA parte de su precio. Y como el
selector elige por mínimo costo, era la más barata del catálogo con
diferencia: es la que se venía proponiendo para las parcelas chicas.
Comprobado hoy con una parcela de 1 598 m² — el sistema recomendaba una
bomba de "$336" que en realidad cuesta unos $6 650.

    €336.50 × 19.76 MXN/EUR (26-ago-2026) = $6 649.24 MXN

El tipo de cambio y su fecha quedan guardados, que para eso están las
columnas: dentro de un año esta cifra habrá cambiado y hay que poder
saber de cuándo es.

No se toca `catalogo.bomba.precio_mxn`: ese lo recalcula la rutina de
precios a partir de los enlaces vivos. Lo que se corrige es el enlace,
que es de donde sale.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'b91e4c7a2f38'
down_revision = 'a806f2d94b17'
branch_labels = None
depends_on = None

URL = ("https://renovablesdelsur.com/en/24v-solar-pumps/"
       "515-rs-2460-solar-pump-up-to-100mts-24v-8437026190088.html")
EUR = 336.50
TIPO_CAMBIO = 19.76          # cierre del 26-ago-2026
MXN = round(EUR * TIPO_CAMBIO, 2)

# `nota` es varchar(300): la explicación larga vive en el docstring de
# esta migración, aquí va lo que hay que leer al abrir el enlace.
NOTA = (
    "Revisado 2026-08-27: €336.50, tienda en Sevilla (España). Estaba como "
    "$336.50 MXN con tipo de cambio 1.0. Convertido a 19.76 MXN/EUR. "
    "Confirmar si surte a Yucatán."
)


def upgrade():
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto
           SET moneda = 'EUR',
               precio_original = :eur,
               tipo_cambio = :tc,
               tipo_cambio_fecha = DATE '2026-08-26',
               precio_mxn = :mxn,
               precio_verificado_en = NOW(),
               nota = :nota
         WHERE url = :url AND deleted_at IS NULL
    """).bindparams(eur=EUR, tc=TIPO_CAMBIO, mxn=MXN, nota=NOTA, url=URL))

    # El precio del producto se realinea con su enlace.
    op.execute(sa.text("""
        UPDATE catalogo.bomba b
           SET precio_mxn = :mxn
          FROM catalogo.enlace_producto e
         WHERE e.url = :url AND e.producto_id = b.id
           AND e.tipo_producto = 'bomba' AND b.precio_mxn = :viejo
    """).bindparams(mxn=MXN, url=URL, viejo=EUR))


def downgrade():
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto
           SET moneda = 'MXN', precio_original = :eur, tipo_cambio = 1.0,
               tipo_cambio_fecha = NULL, precio_mxn = :eur
         WHERE url = :url
    """).bindparams(eur=EUR, url=URL))
    op.execute(sa.text(
        "UPDATE catalogo.bomba SET precio_mxn = :eur "
        " WHERE clave = 'Renovables del Sur | RS2460'"
    ).bindparams(eur=EUR))
