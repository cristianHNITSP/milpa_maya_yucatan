"""catalogo: la KOLOS4-60-150-11 quedó sin enlace y por eso no se proponía

Revision ID: b83f60d2a147
Revises: a72e5c04f9d8
Create Date: 2026-08-29 04:00:00.000000

Descuido de la migración a15c8e3f7902: al dar de alta la bomba que
Valladolid instaló se le pusieron `proveedor` y `proveedor_url` en el
producto, pero NO se creó su fila en `enlace_producto`.

Con la cláusula `se_consigue` —que exige al menos un enlace vivo para
proponer algo— eso la dejaba fuera de todas las propuestas. Se dio de
alta una bomba que el sistema no podía recomendar, y en silencio: no
falla nada, simplemente no aparece.

Es el argumento a favor de esa cláusula y en contra de mi propia
migración a la vez. `proveedor_url` en el producto es informativo; el
enlace es lo que cuenta, porque es lo que lleva precio, tienda, moneda,
descuento y plaza. Poner uno sin el otro es dejar un producto a medias.
"""
from alembic import op

revision = 'b83f60d2a147'
down_revision = 'a72e5c04f9d8'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             es_ficha, precio_mxn, created_at, nota)
        SELECT 'bomba', b.id, 'Tienda Solar', b.proveedor_url, true, true,
               'manual', 'en_linea', true, 5, 'MXN', false, 11882.13, NOW(),
               'Lista de la serie Kolosal con precios (2026-08-28). No es '
               'ficha por modelo: Connera no publica la curva caudal-carga, '
               'asi que el CAUDAL de esta bomba sigue por confirmar.'
          FROM catalogo.bomba b
         WHERE b.modelo = 'KOLOS4-60-150-11' AND b.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM catalogo.enlace_producto e
              WHERE e.tipo_producto = 'bomba' AND e.producto_id = b.id)
    """)


def downgrade():
    op.execute("""
        DELETE FROM catalogo.enlace_producto
         WHERE tipo_producto = 'bomba' AND producto_id IN (
           SELECT id FROM catalogo.bomba WHERE modelo = 'KOLOS4-60-150-11')
    """)
