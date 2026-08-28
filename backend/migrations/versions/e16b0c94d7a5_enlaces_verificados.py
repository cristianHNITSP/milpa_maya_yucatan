"""catalogo: revisión enlace por enlace — 18 eran fichas, uno era falso

Revision ID: e16b0c94d7a5
Revises: d05a6b3e91c4
Create Date: 2026-08-28 05:45:00.000000

Se abrieron los 47 enlaces que el sistema tenía marcados como "no es
ficha". No eran 47 problemas: eran cuatro cosas distintas mezcladas.

── 1. Dieciocho ya eran fichas ─────────────────────────────────────────

Páginas de producto con su modelo, su precio y su botón de comprar
—Ferrepat, Hidroymas, Cyberpuerta, Home Depot, ProCam, Aguaequipos,
tmsmx, The Solar Store, Greenergy, SolarPowerAmerica, Walmart,
solartechmo, bombasumergible— a las que nunca se les puso la bandera.
El `es_ficha` explícito se añadió DESPUÉS de que estos enlaces se
cargaran, así que arrastraban el valor falso de origen. Se corrigen.

── 2. Un enlace falso: Novusred ────────────────────────────────────────

Tres productos (Sun Pumps SDS, SDS-T y el controlador PCA-30M1D)
apuntaban a novusred.com. Al abrirlo: redirige a novusred.mx, que vende
videovigilancia y redes, NO vende Sun Pumps, y publica como teléfono
`+1 555-555-5556` — el marcador de la plantilla, sin cambiar.

Se retiran los tres enlaces. Sun Pumps es fabricante de Arizona y no se
le encontró distribuidor mexicano, así que sus productos quedan marcados
igual que el Victron Phoenix: en el catálogo, con specs, y sin proponer
hasta que aparezca quién los venda.

Esto es exactamente lo que el criterio 1 quiere evitar: una bomba
recomendada a un agricultor de Yucatán que nadie en el país le puede
vender ni reparar.

── 3. Catálogos de distribuidor que nunca tendrán ficha por modelo ─────

Comegasa lista los once modelos SQFlex en una sola página, con las
tablas de especificación como imagen y un botón de cotizar. No hay
página por SKU y no la va a haber. Los tres modelos que proponemos
(3 SQF-3, 25 SQF-3, 40 SQF-5) aparecen ahí, o sea que el enlace SÍ
prueba que se consiguen — solo que probando existencia, no precio.
Se anota como catálogo con su teléfono (81) 8386 1000, y se deja
`es_ficha` en falso porque es verdad que no lo es.

Igual la página de la serie KOR de Bombas Altamira (fabricante) y la de
Bombas Rivas en Mérida, que es mostrador sin catálogo en línea.

── 4. Paneles que el proveedor ya no lista ─────────────────────────────

PGI Energy tenía siete paneles nuestros colgados de su categoría. Al
abrirla hoy solo sobrevive uno:

    TRINA 505 W  →  TSM-DE18M(II), $3,102.99, ficha propia

Los otros seis (Trina 270 y 330, Canadian 355, JA Solar 375 y 385, Trina
545) ya no aparecen: son generaciones de 2018-2020 y el catálogo se
movió a 500-635 W. NO se dan por descontinuados —un panel de 330 W sigue
fabricándose y sirve para arreglos chicos, ya se comprobó con los de
160 W de Enertik— pero sí se marca que ESTE proveedor dejó de listarlos,
que es lo que explica sus precios raros por watt.

Solarever publica la serie SE-18291-M-144 (555 W PERC). Los de 545, 550
y 560 son binados de la misma serie que no tienen página propia: se
apuntan a la ficha de la serie con el binado por confirmar, en vez de
seguir colgando de la portada.
"""
from alembic import op
import sqlalchemy as sa

revision = 'e16b0c94d7a5'
down_revision = 'd05a6b3e91c4'
branch_labels = None
depends_on = None

# Enlaces que sí eran página de producto y estaban marcados como que no.
FICHAS = [5, 6, 8, 9, 10, 11, 12, 13, 15, 17, 18, 24, 25, 26, 37, 54, 60, 61]

URL_TRINA505 = ("https://www.pgienergy.mx/productos/"
                "panel-solar-trina-tsm-de18mii-505-w-lneb1/")
URL_SE555 = "https://solarever.com.mx/producto/solarever-se-18291-m-144/"

RETIRADO_PGI = (
    " PGI Energy ya no lo lista (revisado 2026-08-27): su catálogo pasó a "
    "500-635 W. No consta descontinuado del fabricante —los paneles de esta "
    "potencia se siguen vendiendo— pero el precio guardado viene de un "
    "listado que ya no existe. Confirmar con otro proveedor antes de cotizar."
)

SIN_DISTRIBUIDOR_MX = (
    " SIN DISTRIBUIDOR MEXICANO (2026-08-27): el enlace que tenía apuntaba a "
    "novusred.com, que redirige a un sitio de videovigilancia que no vende "
    "Sun Pumps y publica un teléfono de plantilla. Sun Pumps fabrica en "
    "Arizona. No proponer hasta que haya quien lo venda y lo repare en el país."
)


def upgrade():
    op.execute(sa.text(
        "UPDATE catalogo.enlace_producto SET es_ficha = true WHERE id = ANY(:ids)"
    ).bindparams(sa.bindparam("ids", value=FICHAS,
                             type_=sa.ARRAY(sa.Integer))))

    # ── Novusred: fuera los tres enlaces, marcados los productos ──────
    op.execute("UPDATE catalogo.enlace_producto SET deleted_at = NOW(), "
               "activo = false WHERE id IN (21, 22, 28)")
    op.execute(sa.text("""
        UPDATE catalogo.bomba
           SET specs_fuente = COALESCE(specs_fuente, '') || :n, descontinuado = false
         WHERE marca = 'SUN PUMPS' AND deleted_at IS NULL
    """).bindparams(n=SIN_DISTRIBUIDOR_MX))
    op.execute(sa.text("""
        UPDATE catalogo.controlador
           SET specs_fuente = COALESCE(specs_fuente, '') || :n
         WHERE marca = 'Sun Pumps' AND deleted_at IS NULL
    """).bindparams(n=SIN_DISTRIBUIDOR_MX))

    # ── Comegasa: catálogo con teléfono, existencia confirmada ────────
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto
           SET telefono = '(81) 8386 1000',
               nota = :n
         WHERE id IN (16, 19, 20, 27)
    """).bindparams(n=("Catálogo SQFlex de Comegasa (2026-08-27): lista los 11 "
                       "modelos de la serie, con las tablas como imagen y "
                       "cotización por correo. No hay página por modelo. "
                       "Confirma que el modelo se consigue, no el precio.")))

    # ── Trina 505 W: la única que sobrevive en PGI, con su ficha ──────
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto
           SET url = :url, es_ficha = true, precio_mxn = 3102.99,
               nota = :n
         WHERE id = 55
    """).bindparams(url=URL_TRINA505,
                    n=("Ficha PGI Energy (2026-08-27). Modelo exacto "
                       "TSM-DE18M(II), $3,102.99.")))
    op.execute(sa.text("""
        UPDATE catalogo.panel_solar
           SET modelo = COALESCE(NULLIF(modelo, ''), 'TSM-DE18M(II)'),
               precio_mxn = 3102.99,
               ficha_tecnica_url = :url,
               specs_verificadas_en = NOW()
         WHERE marca = 'TRINA' AND potencia_w = 505 AND deleted_at IS NULL
    """).bindparams(url=URL_TRINA505))

    # ── Los seis que PGI dejó de listar ───────────────────────────────
    op.execute(sa.text("""
        UPDATE catalogo.panel_solar p
           SET specs_fuente = COALESCE(p.specs_fuente, '') || :n
          FROM catalogo.enlace_producto e
         WHERE e.producto_id = p.id AND e.tipo_producto = 'panel_solar'
           AND e.id IN (52, 53, 56, 57, 58, 59) AND p.deleted_at IS NULL
    """).bindparams(n=RETIRADO_PGI))

    # ── Solarever: la serie publicada, y los binados sin página ───────
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto
           SET url = :url, es_ficha = true, telefono = '55 4364 0437',
               nota = 'Ficha Solarever SE-18291-M-144, 555 W PERC (2026-08-27).'
         WHERE id = 66
    """).bindparams(url=URL_SE555))
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto
           SET url = :url, telefono = '55 4364 0437', nota = :n
         WHERE id IN (64, 65, 67)
    """).bindparams(url=URL_SE555,
                    n=("Ficha de la SERIE SE-18291-M-144 del fabricante "
                       "(2026-08-27). Este binado no tiene página propia: "
                       "confirmar potencia exacta al cotizar.")))
    op.execute(sa.text("""
        UPDATE catalogo.panel_solar
           SET modelo = COALESCE(NULLIF(modelo, ''), 'SE-18291-M-144'),
               ficha_tecnica_url = :url
         WHERE marca = 'Solarever' AND potencia_w IN (545, 550, 555, 560)
           AND deleted_at IS NULL
    """).bindparams(url=URL_SE555))

    # ── Altamira y Bombas Rivas: lo que son, dicho ────────────────────
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto SET nota = :n WHERE id IN (1, 23)
    """).bindparams(n=("Página de la serie KOR en el sitio del FABRICANTE. "
                       "Especificaciones sí, precio no: Altamira vende por "
                       "distribuidor.")))
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto SET nota = :n WHERE id IN (49, 50)
    """).bindparams(n=("Mostrador en Mérida sin catálogo en línea: el enlace "
                       "es la portada. Vale por la plaza, no por la ficha — "
                       "la ficha del modelo está en el enlace de Evans.")))


def downgrade():
    op.execute(sa.text(
        "UPDATE catalogo.enlace_producto SET es_ficha = false "
        "WHERE id = ANY(:ids) OR id IN (55, 66)"
    ).bindparams(sa.bindparam("ids", value=FICHAS, type_=sa.ARRAY(sa.Integer))))
    op.execute("UPDATE catalogo.enlace_producto SET deleted_at = NULL, "
               "activo = true WHERE id IN (21, 22, 28)")
    op.execute("UPDATE catalogo.enlace_producto "
               "SET url = 'https://www.pgienergy.mx/paneles-solares/', "
               "precio_mxn = NULL WHERE id = 55")
    op.execute("UPDATE catalogo.enlace_producto "
               "SET url = 'https://solarever.com.mx/' WHERE id IN (64,65,66,67)")
