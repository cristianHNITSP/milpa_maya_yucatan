"""catalogo: los inversores genéricos pasan a ser modelos reales

Revision ID: b6f0a72e394c
Revises: a4e91c0d5b76
Create Date: 2026-08-28 00:30:00.000000

Cinco de los trece controladores no tenían marca: "Inversor senoidal
120V", "Inversor senoidal 220V", "VFD solar 230V trifásico"... Son
categorías, no productos. Un agricultor no compra "un inversor senoidal
de 120 V": compra uno, de una marca, en una tienda.

── El de 120 V ya es un modelo ─────────────────────────────────────────

    EPEVER IP2000-21PLUS
    1 600 W continuos / 2 000 W pico · 24 VCD -> 120 VCA · onda senoidal
    pura · aislamiento galvánico de entrada y salida · 60 Hz

Se consigue en Walmart —que tiene tienda en Mérida Y venta en línea, o
sea los DOS caminos del criterio 6—, Amazon México, Movimiento Solar,
Solar Tech MO y MyBroadband. De los componentes con mejor cobertura de
todo el catálogo.

── Y EPEVER tiene distribuidor oficial en México ───────────────────────

Enertik es distribuidor oficial; CITSolar y Gictronics también surten la
marca. El controlador MPPT que ya teníamos a $3,200 queda confirmado en
precio de mercado: un XTRA4415N-XDS2 de 40 A se vende en $3,500 con IVA.
Ese sí estaba bien.

── Los otros cuatro genéricos ──────────────────────────────────────────

Se quedan como están, pero marcados: son marcadores de categoría, no
productos, y hay que sustituirlos por un modelo real igual que este.
Marcarlos es la diferencia entre una tarea pendiente y un error que nadie
ve.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'b6f0a72e394c'
down_revision = 'a4e91c0d5b76'
branch_labels = None
depends_on = None

WALMART = ("https://www.walmart.com.mx/ip/herramientas-electricas/"
           "inversor-2000w-24v-senoidal-pura-epever-original/00911611141078")

# (tienda, url, tel, tipo_tienda, plaza, envía, días)
TIENDAS_EPEVER = [
    ("Walmart México", WALMART, None, "ambas", "Mérida", True, 3),
    ("Enertik México", "https://enertik.com/mx/marca/epever/", None,
     "en_linea", None, True, 5),
    ("Movimiento Solar", "https://movimientosolar.com.mx/", None,
     "en_linea", None, True, 5),
]

MARCADOR = (
    " MARCADOR DE CATEGORÍA (2026-08-27): no es un producto, es un tipo. "
    "Sustituir por un modelo real con marca y tienda, como se hizo con el "
    "de 120 V (EPEVER IP2000-21PLUS). Mientras tanto su precio es una "
    "estimación de orden de magnitud, no una cotización."
)


def upgrade():
    # 1. El de 120 V pasa a ser un modelo con nombre y apellido.
    op.execute(sa.text("""
        UPDATE catalogo.controlador
           SET marca = 'EPEVER', modelo = 'IP2000-21PLUS',
               tipo = 'inversor',
               voltaje_entrada_v = 24, voltaje_salida_v = 120,
               potencia_max_w = 1600, fases = 1,
               specs_fuente = :url,
               specs_verificadas_en = CURRENT_DATE
         WHERE modelo = 'Inversor senoidal 120V'
    """).bindparams(url=WALMART))

    for tienda, url, tel, tipo, plaza, envia, dias in TIENDAS_EPEVER:
        op.execute(sa.text("""
            INSERT INTO catalogo.enlace_producto
                (tipo_producto, producto_id, tienda, url, telefono, principal,
                 activo, origen, tipo_tienda, plaza, envia_peninsula,
                 dias_entrega, moneda, created_at, nota)
            SELECT 'controlador', c.id, :tienda, :url, :tel, false, true,
                   'manual', :tipo, :plaza, :envia, :dias, 'MXN', NOW(),
                   'Distribuidor de EPEVER en México (2026-08-27).'
              FROM catalogo.controlador c
             WHERE c.marca = 'EPEVER' AND c.deleted_at IS NULL
               AND NOT EXISTS (
                 SELECT 1 FROM catalogo.enlace_producto e
                  WHERE e.producto_id = c.id AND e.tipo_producto = 'controlador'
                    AND e.tienda = :tienda)
        """).bindparams(tienda=tienda, url=url, tel=tel, tipo=tipo,
                        plaza=plaza, envia=envia, dias=dias))

    # 2. El MPPT que ya estaba: su precio queda confirmado contra mercado.
    op.execute("""
        UPDATE catalogo.controlador
           SET specs_fuente = COALESCE(specs_fuente, '') ||
               ' Precio contrastado 2026-08-27: un EPEVER XTRA4415N-XDS2 de '
               '40 A se vende en $3,500 con IVA (CITSolar). El nuestro, a '
               '$3,200, está en precio de mercado.'
         WHERE modelo = 'Controlador MPPT 24VDC'
    """)

    # 3. Los que siguen siendo categorías, marcados.
    op.execute(sa.text("""
        UPDATE catalogo.controlador
           SET specs_fuente = COALESCE(specs_fuente, '') || :nota
         WHERE marca IS NULL AND deleted_at IS NULL
    """).bindparams(nota=MARCADOR))


def downgrade():
    op.execute("""
        UPDATE catalogo.controlador
           SET marca = NULL, modelo = 'Inversor senoidal 120V'
         WHERE modelo = 'IP2000-21PLUS'
    """)
    op.execute("""
        DELETE FROM catalogo.enlace_producto
         WHERE tipo_producto = 'controlador'
           AND tienda IN ('Walmart México', 'Enertik México', 'Movimiento Solar')
    """)
