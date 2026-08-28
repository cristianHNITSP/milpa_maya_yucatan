"""catalogo: los cuatro Solarever, con su ficha oficial completa

Revision ID: d28b6a04f13e
Revises: c17e5b3f80a2
Create Date: 2026-08-28 01:30:00.000000

Los cuatro paneles Solarever estaban en el catálogo con la potencia y
NADA más: sin precio, sin proveedor, sin una sola característica
eléctrica. Con eso no se puede ni dimensionar el arreglo —hace falta el
Vmp para saber cuántos van en serie— ni comprarlo.

La ficha oficial del fabricante (solarever.com.mx) los trae completos:

    W    eficiencia   Vmp     Imp      Voc     Isc
    545    18.85%    40.8 V  13.35 A  49.4 V  14.09 A
    550    19.01%    40.9 V  13.45 A  49.4 V  14.16 A
    555    19.17%    41.0 V  13.54 A  49.5 V  14.23 A
    560    19.33%    41.1 V  13.64 A  49.5 V  14.30 A

Módulo de 2278 x 1134 x 35 mm, 23.5 kg, monocristalino PERC de 144
medias celdas sobre oblea de 182 mm — de ahí el nombre del modelo.

Solarever fabrica en México y distribuye para Norteamérica, así que es de
las marcas con mejor cobertura para la península. El precio sigue en
blanco a propósito: en MercadoLibre el mismo panel aparece entre $1,999 y
$7,699 según el vendedor, y elegir uno de esos números al azar sería
volver a llenar el catálogo como estaba. Con la ficha cargada, cotizarlo
es trivial; inventarlo, no.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'd28b6a04f13e'
down_revision = 'c17e5b3f80a2'
branch_labels = None
depends_on = None

FICHA = ("https://solarever.com.mx/wp-content/uploads/2021/03/"
         "SOLAREVER-MONO-182-545560W-2278x1134x35-2022-light.pdf")

# potencia -> (eficiencia, vmp, imp, voc, isc)
SPECS = {
    545: (18.85, 40.8, 13.35, 49.4, 14.09),
    550: (19.01, 40.9, 13.45, 49.4, 14.16),
    555: (19.17, 41.0, 13.54, 49.5, 14.23),
    560: (19.33, 41.1, 13.64, 49.5, 14.30),
}


def upgrade():
    for potencia, (ef, vmp, imp, voc, isc) in SPECS.items():
        op.execute(sa.text("""
            UPDATE catalogo.panel_solar
               SET eficiencia_pct = :ef, voltaje_mpp_v = :vmp,
                   corriente_mpp_a = :imp, voltaje_oc_v = :voc,
                   corriente_sc_a = :isc,
                   tipo_celda = 'Monocristalino PERC',
                   num_celdas = 144,
                   largo_mm = 2278, ancho_mm = 1134, espesor_mm = 35,
                   peso_kg = 23.5,
                   area_m2 = 2.583,
                   ficha_tecnica_url = :ficha,
                   specs_fuente = 'Ficha oficial Solarever (solarever.com.mx), '
                                  'consultada 2026-08-27',
                   specs_verificadas_en = CURRENT_DATE
             WHERE marca = 'Solarever' AND potencia_w = :pot
        """).bindparams(ef=ef, vmp=vmp, imp=imp, voc=voc, isc=isc,
                        ficha=FICHA, pot=potencia))

    op.execute(sa.text("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             created_at, nota)
        SELECT 'panel_solar', p.id, 'Solarever (fabricante)',
               'https://solarever.com.mx/', true, true, 'manual',
               'en_linea', true, 7, 'MXN', NOW(),
               'Fabricante mexicano, ficha oficial cargada 2026-08-27. Sin '
               'precio: en MercadoLibre el mismo panel va de $1,999 a $7,699 '
               'segun el vendedor. Cotizar antes de proponer.'
          FROM catalogo.panel_solar p
         WHERE p.marca = 'Solarever' AND p.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM catalogo.enlace_producto e
              WHERE e.producto_id = p.id AND e.tipo_producto = 'panel_solar')
    """))


def downgrade():
    op.execute("""
        DELETE FROM catalogo.enlace_producto
         WHERE tienda = 'Solarever (fabricante)'
    """)
