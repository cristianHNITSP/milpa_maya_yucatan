"""catalogo: precios de la escalera de PVC y del poliducto

Revision ID: a72e5c04f9d8
Revises: f61d3ba09475
Create Date: 2026-08-29 03:00:00.000000

Quedaban cuatro diámetros de PVC y dos poliductos sin precio, así que el
selector los estimaba por escala física y los marcaba. Ya no hace falta
para casi todos.

── Casa Myers, la escalera completa ────────────────────────────────────

    1"     25.00 mm   $  133.13   (Cresco, via Bedon)
    1-1/4" 31.75 mm   $  129.90
    1-1/2" 38.10 mm   $  180.15
    2"     51.00 mm   $  277.92
    3"     76.20 mm   $  623.63
    4"    101.60 mm   $1,051.55

Todos tramo de 6 m, IVA incluido. El de 1" es de otra tienda (Bedon) y
por eso sale 2.4 % MÁS CARO que el de 1-1/4" de Casa Myers — no es un
error de captura, es la diferencia entre dos mostradores, y queda así
porque cada precio va con su enlace.

── Qué tan bien estimaba el sistema ────────────────────────────────────

El estimador por escala física —material por metro proporcional al
cuadrado del diámetro— daba $25.85/m para el de 1-1/2" y el real es
$30.03/m: **14 % bajo**. Sirve como respaldo, no como precio, que es
justo como está usado.

── Un precio que se rechaza, con la prueba ─────────────────────────────

DepotMX lista el de 1-1/2" a $2,957.83 el tramo, y su propia ficha dice
que pesa 4.8 kg. Son $616 por kilo de PVC cuando el material va a unos
$55. No es una diferencia de tienda: el número está mal. Se documenta
aquí para que nadie lo vuelva a cargar creyendo que encontró una fuente.

── Poliducto ───────────────────────────────────────────────────────────

El de 1" en rollo de 100 m: $1,784.00 en Torke, EN EXISTENCIA, 153 PSI
de trabajo, polietileno 80/20. Son $17.84/m, más barato que el PVC del
mismo calibre ($22.19/m) — tiene sentido, es polietileno y va en rollo.

El de 2" se retira: las dos URLs que Torke tenía responden 404, o sea
que lo quitó del catálogo. Antes lo listaba a $3,539 y agotado. Queda
desactivado con la razón escrita; si aparece en otra tienda, vuelve con
un toggle.
"""
from alembic import op
import sqlalchemy as sa

revision = 'a72e5c04f9d8'
down_revision = 'f61d3ba09475'
branch_labels = None
depends_on = None

BASE = "https://www.casamyers.com.mx/"
# (modelo_like, precio, tienda, url)
PRECIOS = [
    ('%RD-26 1-1/4"', 129.90, "Casa Myers",
     BASE + "tubo-pvc-hidra-rd-26-1-1-4-x-6mts-160-12"),
    ('%RD-26 1-1/2"', 180.15, "Casa Myers",
     BASE + "tubo-pvc-hidra-rd-26-1-1-2-x-6-mts160-18"),
    ('%RD-26 3"', 623.63, "Casa Myers",
     BASE + "tubo-pvc-hidra-rd-26-3-x-6mt-160-30"),
    ('%RD-26 4"', 1051.55, "Casa Myers",
     BASE + "tubo-pvc-hidra-rd-26-4-x-6mts-160-40"),
    ('Poliducto reforzado 1"%', 1784.00, "Torke",
     "https://torke.com.mx/products/"
     "poliducto-negro-1-pulgada-reforzado-rollo-100-metros-agricola"),
]

NOTA_DEPOT = (
    " PRECIO DE DepotMX RECHAZADO (2026-08-29): lista el tramo a $2,957.83 "
    "y su ficha dice que pesa 4.8 kg — son $616 por kilo de PVC cuando el "
    "material va a ~$55. El numero esta mal, no es diferencia de tienda."
)


def upgrade():
    for patron, precio, tienda, url in PRECIOS:
        op.execute(sa.text("""
            UPDATE catalogo.tuberia
               SET precio_mxn = :p, proveedor = :t, proveedor_url = :u,
                   ficha_tecnica_url = :u, specs_verificadas_en = NOW(),
                   specs_fuente = COALESCE(specs_fuente, '') || :f
             WHERE modelo LIKE :m AND deleted_at IS NULL
        """).bindparams(p=precio, t=tienda, u=url, m=patron,
                        f=f" Precio {tienda} (2026-08-29): ${precio:,.2f}, "
                          f"tramo completo, IVA incluido."))
        op.execute(sa.text("""
            INSERT INTO catalogo.enlace_producto
                (tipo_producto, producto_id, tienda, url, principal, activo,
                 origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
                 es_ficha, precio_mxn, created_at, nota)
            SELECT 'tuberia', t.id, :tienda, :url, true, true, 'manual',
                   :tipo, true, :dias, 'MXN', true, :precio, NOW(), :nota
              FROM catalogo.tuberia t
             WHERE t.modelo LIKE :m AND t.deleted_at IS NULL
               AND NOT EXISTS (
                 SELECT 1 FROM catalogo.enlace_producto e
                  WHERE e.tipo_producto='tuberia' AND e.producto_id=t.id
                    AND e.tienda = :tienda)
        """).bindparams(tienda=tienda, url=url, m=patron, precio=precio,
                        tipo=("ambas" if tienda == "Casa Myers" else "en_linea"),
                        dias=(2 if tienda == "Casa Myers" else 5),
                        nota=("Ficha con precio publico (2026-08-29)."
                              + (" Mostrador de ferreteria." if tienda == "Casa Myers"
                                 else " En existencia, 3-5 dias.")))) 

    # La nota del precio rechazado, en el producto donde aplica.
    op.execute(sa.text("""
        UPDATE catalogo.tuberia
           SET specs_fuente = COALESCE(specs_fuente, '') || :n
         WHERE modelo LIKE '%RD-26 1-1/2"' AND deleted_at IS NULL
    """).bindparams(n=NOTA_DEPOT))

    # El poliducto de 2": Torke lo quito del catalogo.
    op.execute("""
        UPDATE catalogo.tuberia
           SET activo = false,
               specs_fuente = COALESCE(specs_fuente,'') ||
                 ' RETIRADO DEL PROVEEDOR (2026-08-29): las dos URLs que '
                 'Torke tenia responden 404. Antes lo listaba a $3,539 y '
                 'agotado. Sin otra tienda que lo surta, no se propone.'
         WHERE modelo LIKE 'Poliducto reforzado 2"%'
    """)


def downgrade():
    op.execute("""DELETE FROM catalogo.enlace_producto
                   WHERE tipo_producto='tuberia'
                     AND tienda IN ('Casa Myers', 'Torke')""")
    op.execute("""UPDATE catalogo.tuberia SET precio_mxn = NULL
                   WHERE modelo LIKE '%RD-26 1-1/4"' OR modelo LIKE '%RD-26 1-1/2"'
                      OR modelo LIKE '%RD-26 3"' OR modelo LIKE '%RD-26 4"'
                      OR modelo LIKE 'Poliducto reforzado 1"%'""")
    op.execute("UPDATE catalogo.tuberia SET activo = true "
               "WHERE modelo LIKE 'Poliducto reforzado 2\"%'")
