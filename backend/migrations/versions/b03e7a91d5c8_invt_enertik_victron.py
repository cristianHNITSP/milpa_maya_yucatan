"""catalogo: el VFD de INVT ya tiene tienda, y el Victron no tiene ninguna

Revision ID: b03e7a91d5c8
Revises: a71c5f8e2064
Create Date: 2026-08-28 04:00:00.000000

Dos de los siete controladores sin enlace, resueltos en direcciones
opuestas — y las dos respuestas sirven.

INVT: Enertik México surte la línea BPD de inversores de bombeo solar,
compatibles con bombas mono y trifásicas de 220 VCA, en 750 W y 1500 W.
Es exactamente lo que el catálogo tenía como "INVT/VEICHI VFD solar 220V
trifásico" sin decir de qué modelo hablaba. Ahora lo dice y se puede
comprar.

VICTRON Phoenix 120 V: existe y es bueno, pero en la búsqueda solo
aparecen distribuidores de Estados Unidos — Signature Solar, PKYS,
Powerwerx, NAZ Solar. Ninguno en México. Se queda en el catálogo, marcado
con la razón, y el criterio 1 lo va a señalar en cada dictamen hasta que
alguien confirme un proveedor mexicano. Un producto que hay que importar
no es lo mismo que uno que no existe: sirve como referencia técnica, no
como recomendación de compra.

Esa diferencia es la que hace útil separar los casos. De los productos
sin cobertura en la península, unos necesitan que alguien busque la
tienda —y aparece a la primera búsqueda, como el INVT— y otros no la
tienen y hay que decirlo.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'b03e7a91d5c8'
down_revision = 'a71c5f8e2064'
branch_labels = None
depends_on = None

INVT_URL = ("https://enertik.com/mx/tienda/bombeo-solar/vfd-solares/"
            "inversor-de-bombeo-solar-invt-linea-bpd-1500w/")


def upgrade():
    op.execute(sa.text("""
        UPDATE catalogo.controlador
           SET marca = 'INVT', modelo = 'BPD 1500W',
               tipo = 'vfd', voltaje_salida_v = 220, potencia_max_w = 1500,
               specs_fuente = :url,
               specs_verificadas_en = CURRENT_DATE
         WHERE modelo = 'VFD solar 220V trifásico'
    """).bindparams(url=INVT_URL))

    op.execute(sa.text("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             es_ficha, created_at, nota)
        SELECT 'controlador', c.id, 'Enertik México', :url, true, true,
               'manual', 'en_linea', true, 5, 'MXN', true, NOW(),
               'Ficha del INVT BPD 1500W (2026-08-27). Enertik surte la '
               'linea BPD en 750 W y 1500 W, mono y trifasico 220 VCA.'
          FROM catalogo.controlador c
         WHERE c.modelo = 'BPD 1500W'
           AND NOT EXISTS (
             SELECT 1 FROM catalogo.enlace_producto e
              WHERE e.producto_id = c.id AND e.tipo_producto = 'controlador')
    """).bindparams(url=INVT_URL))

    op.execute("""
        UPDATE catalogo.controlador
           SET specs_fuente = COALESCE(specs_fuente || ' | ', '') ||
               'SIN PROVEEDOR EN MÉXICO (2026-08-27): solo se encontraron '
               'distribuidores de Estados Unidos (Signature Solar, PKYS, '
               'Powerwerx, NAZ Solar). Sirve como referencia técnica; para '
               'recomendarlo hace falta confirmar quién lo surte aquí.'
         WHERE marca = 'Victron'
    """)


def downgrade():
    op.execute("""
        UPDATE catalogo.controlador
           SET marca = 'INVT/VEICHI', modelo = 'VFD solar 220V trifásico'
         WHERE modelo = 'BPD 1500W'
    """)
    op.execute("""
        DELETE FROM catalogo.enlace_producto
         WHERE tipo_producto = 'controlador' AND tienda = 'Enertik México'
    """)
