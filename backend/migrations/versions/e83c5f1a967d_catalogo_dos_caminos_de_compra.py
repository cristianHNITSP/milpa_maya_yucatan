"""catalogo: precios reales de las de superficie y punto de venta en Mérida

Revision ID: e83c5f1a967d
Revises: d70a3e6c15f2
Create Date: 2026-08-27 23:00:00.000000

Primera tanda de la ampliación del catálogo con el criterio nuevo: que
cada producto tenga los DOS caminos de compra, presencial y en línea.

── Precios que quedaron obsoletos al confirmar el modelo ───────────────

Al sustituir "EVANS 5 HP" por la 3HME100 confirmada, el precio se quedó
en $10,988 — el del marcador anterior. Una centrífuga doméstica de 1 HP
no cuesta eso:

    Home Depot México   $2,699  (de $2,999, 10% OFF)
    Evans oficial       $2,799  (de $3,258.44)
    Torke               $2,957
    Pulsar Water        $3,645

Se toma el de Home Depot, que además resuelve el criterio 6: tiene
sucursal en Mérida Y venta en línea. Especificaciones confirmadas en su
ficha: 110 L/min de caudal óptimo, 168 máximo; 19 m de altura óptima,
30 m máxima; motor WEG monofásico con protección térmica.

La EVANS AQUA-7457W se queda SIN precio en vez de con los $20,689 del
marcador: un número que no corresponde a ningún producto identificado es
peor que ninguno, porque el selector lo usa para elegir.

── Punto de venta físico en Mérida ─────────────────────────────────────

Bombas Rivas tiene dos sucursales en Mérida —Cámara de Comercio #346,
Villas La Hacienda, y Calle 63 #467 en el Centro— y es distribuidor de
bomba para agua en la plaza. Entra como enlace PRESENCIAL, sin precio:
ahí se cotiza, no se compra en línea, y decir un precio que no publican
sería inventarlo.

Que un enlace no traiga precio no lo hace inútil — al contrario. Para
alguien en Mérida, "puedes ir a verla a Calle 63" vale más que un precio
de una tienda que tarda dos semanas en enviar.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'e83c5f1a967d'
down_revision = 'd70a3e6c15f2'
branch_labels = None
depends_on = None

HOME_DEPOT = ("https://www.homedepot.com.mx/p/evans-bomba-de-agua-centrifuga-"
              "110l-min-1-hp-127-220-volts-3hme100-223998")

# Distribuidor físico en Mérida. Sin URL de producto porque no vende en
# línea: el enlace es su sitio y el dato que importa es el teléfono.
RIVAS = dict(tienda="Bombas Rivas (Mérida)", url="https://bombasrivas.com/",
             telefono="(999) 948 0250", plaza="Mérida")


def upgrade():
    # 1. La 3HME100 a su precio real, con la ficha de Home Depot.
    op.execute(sa.text("""
        UPDATE catalogo.bomba
           SET precio_mxn = 2699.00,
               caudal_max_m3h = 10.08,
               carga_max_m = 30.00,
               specs_fuente = :url,
               specs_verificadas_en = CURRENT_DATE
         WHERE clave = 'EVANS | 3HME100'
    """).bindparams(url=HOME_DEPOT))

    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto e
           SET url = :url, tienda = 'The Home Depot México',
               tipo_tienda = 'ambas', plaza = 'Mérida',
               envia_peninsula = true, dias_entrega = 3,
               precio_mxn = 2699.00,
               descuento_pct = 10.00, descuento_precio_antes_mxn = 2999.00,
               descuento_metodo = 'precio_tachado',
               precio_verificado_en = NOW(),
               nota = 'Revisado 2026-08-27: $2,699 de $2,999 (10% OFF). '
                      'Sucursal en Mérida y venta en línea.'
          FROM catalogo.bomba b
         WHERE b.clave = 'EVANS | 3HME100' AND e.producto_id = b.id
           AND e.tipo_producto = 'bomba' AND e.deleted_at IS NULL
    """).bindparams(url=HOME_DEPOT))

    # 2. La que sigue sin identificar, sin precio inventado.
    op.execute("""
        UPDATE catalogo.bomba
           SET precio_mxn = NULL,
               nota_stock = 'Modelo sin ficha localizable. Sin precio hasta '
                            'confirmar de qué equipo se trata.'
         WHERE clave = 'EVANS | AQUA-7457W'
    """)
    op.execute("""
        UPDATE catalogo.enlace_producto e
           SET precio_mxn = NULL,
               nota = 'Sin precio: el modelo no se pudo identificar. El que '
                      'había ($20,689) era del marcador anterior.'
          FROM catalogo.bomba b
         WHERE b.clave = 'EVANS | AQUA-7457W' AND e.producto_id = b.id
           AND e.tipo_producto = 'bomba' AND e.deleted_at IS NULL
    """)

    # 3. Punto de venta físico en Mérida para las Evans.
    op.execute(sa.text("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, telefono, principal,
             activo, origen, tipo_tienda, plaza, envia_peninsula, moneda,
             created_at, nota)
        SELECT 'bomba', b.id, :tienda, :url, :tel, false, true, 'manual',
               'presencial', :plaza, true, 'MXN', NOW(),
               'Distribuidor en Mérida (Cámara de Comercio #346 y Calle 63 '
               '#467). Se cotiza en mostrador: sin precio en línea.'
          FROM catalogo.bomba b
         WHERE b.marca = 'EVANS' AND b.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM catalogo.enlace_producto e
              WHERE e.producto_id = b.id AND e.tipo_producto = 'bomba'
                AND e.tienda = :tienda)
    """).bindparams(tienda=RIVAS["tienda"], url=RIVAS["url"],
                    tel=RIVAS["telefono"], plaza=RIVAS["plaza"]))


def downgrade():
    op.execute("DELETE FROM catalogo.enlace_producto WHERE tienda = 'Bombas Rivas (Mérida)'")
