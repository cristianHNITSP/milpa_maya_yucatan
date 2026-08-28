"""catalogo: la ficha oficial de los cuatro Solarever, y un mostrador para paneles

Revision ID: f27c8a05e3b1
Revises: e16b0c94d7a5
Create Date: 2026-08-28 06:20:00.000000

── Los cuatro Solarever ────────────────────────────────────────────────

Eran los únicos cuatro paneles del catálogo SIN PRECIO, y además colgaban
de la portada del fabricante. Resulta que los cuatro son el mismo módulo:
Solarever publica UNA ficha, `SOLAREVER-MONO-182-545560W`, que cubre el
rango 545-560 W —es un solo producto binado por potencia—, mono PERC de
144 celdas, 21.48 % de eficiencia, 2278 × 1134 × 35 mm. Es la ficha
oficial, en PDF, y responde 200 (comprobado).

El modelo se guarda con la potencia dentro —`SE-182*91-545M-144`,
`-550M-`, `-555M-`, `-560M-`— porque `panel_solar.modelo` es único y
porque así los nombra el propio fabricante en sus listas de distribución.
La ficha es la misma para los cuatro.

El precio sigue sin aparecer, y esta vez no por descuido: Solarever no
publica lista. PGI Energy figuraba como distribuidor autorizado, pero al
abrir su página de la marca hoy ya no lista ningún Solarever —el mismo
movimiento a 605 W en adelante que dejó huérfanos a los otros seis
paneles de esa tienda—. Así que el precio queda declarado como lo que es:
por cotizar al 55 4364 0437, no un número inventado.

Vale la pena que quede escrito por qué esto importa: en los tres paneles
cuyo precio SÍ se verificó contra ficha —ERDM 310 W a $5.93/W, Trina
505 W a $6.14/W, JA Solar 540 W a $6.09/W— el peso por watt cae en un
pañuelo alrededor de $6. Los doce que siguen marcados "PRECIO POR
REVISAR" están entre $9 y $15 por watt. No es que esos paneles sean
caros: es que su precio viene de listados viejos. Un hueco honesto es
mejor entrada que un número que arrastra ese sesgo al presupuesto.

── El mostrador que faltaba ────────────────────────────────────────────

Revisando la cobertura del criterio 6 (dos caminos para comprarlo):

    bombas        26 enlaces, 9 con mostrador
    controladores 11 enlaces, 5 con mostrador
    paneles       19 enlaces, 0 con mostrador

Cero. Todo panel del catálogo dependía de que llegara un envío. Para una
parcela en Yucatán eso significa que un módulo roto en el traslado —que
es donde se rompen— para el riego hasta la siguiente entrega.

Home Depot México vende paneles en el pasillo de eléctrico, tiene
sucursales en Mérida y su categoría responde 200. No se le fija modelo ni
precio porque su listado es dinámico y no se pudo leer: entra como lo que
sirve aquí, un lugar donde ir por un panel el mismo día. Se añade a los
del rango 500-560 W, que es donde su surtido coincide con el nuestro.
"""
from alembic import op
import sqlalchemy as sa

revision = 'f27c8a05e3b1'
down_revision = 'e16b0c94d7a5'
branch_labels = None
depends_on = None

FICHA_SE = ("https://solarever.com.mx/wp-content/uploads/2021/03/"
            "SOLAREVER-MONO-182-545560W-2278x1134x35-2022-light.pdf")
URL_HD = "https://www.homedepot.com.mx/b/electrico/paneles-solares"


def upgrade():
    op.execute(sa.text("""
        UPDATE catalogo.panel_solar
           SET modelo = 'SE-182*91-' || potencia_w || 'M-144',
               eficiencia_pct = 21.48,
               ficha_tecnica_url = :ficha,
               specs_verificadas_en = NOW(),
               specs_fuente = :fuente
         WHERE marca = 'Solarever' AND potencia_w IN (545, 550, 555, 560)
           AND deleted_at IS NULL
    """).bindparams(ficha=FICHA_SE, fuente=(
        "Ficha oficial SOLAREVER-MONO-182-545560W (2026-08-27): mono PERC, "
        "144 celdas, 21.48 %, 2278x1134x35 mm. Una sola ficha para los cuatro "
        "binados. SIN PRECIO PUBLICO: Solarever no publica lista y PGI Energy "
        "ya no lista la marca. Cotizar al 55 4364 0437.")))

    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto
           SET url = :ficha, es_ficha = true, telefono = '55 4364 0437',
               nota = :n
         WHERE id IN (64, 65, 66, 67)
    """).bindparams(ficha=FICHA_SE, n=(
        "Ficha oficial del fabricante en PDF, cubre 545-560 W. Sin precio "
        "publicado: cotizar. El binado exacto se confirma al pedir.")))

    # Un mostrador para los paneles grandes.
    op.execute(sa.text("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, plaza, envia_peninsula, dias_entrega,
             moneda, es_ficha, created_at, nota)
        SELECT 'panel_solar', p.id, 'The Home Depot Mexico', :url, false, true,
               'manual', 'ambas', 'Cadena nacional, sucursales en Merida',
               true, 1, 'MXN', false, NOW(), :nota
          FROM catalogo.panel_solar p
         WHERE p.potencia_w BETWEEN 500 AND 560 AND p.deleted_at IS NULL
    """).bindparams(url=URL_HD, nota=(
        "Pasillo de electrico, surtido de 270 a 570 W. Sin modelo ni precio "
        "fijados: su listado es dinamico y no se pudo leer. Vale como la "
        "opcion de ir por el panel el mismo dia, no como referencia de "
        "precio. Confirmar existencia en la sucursal antes de ir.")))


def downgrade():
    op.execute("DELETE FROM catalogo.enlace_producto "
               "WHERE tienda = 'The Home Depot Mexico' "
               "AND tipo_producto = 'panel_solar'")
    op.execute("""
        UPDATE catalogo.panel_solar SET modelo = 'Solarever ' || potencia_w || 'W',
               eficiencia_pct = NULL, specs_verificadas_en = NULL,
               specs_fuente = NULL
         WHERE marca = 'Solarever' AND potencia_w IN (545, 550, 555, 560)
    """)
