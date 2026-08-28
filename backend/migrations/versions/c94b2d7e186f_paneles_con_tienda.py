"""catalogo: cuatro paneles más con distribuidor, y dos marcas sin rastro

Revision ID: c94b2d7e186f
Revises: b03e7a91d5c8
Create Date: 2026-08-28 04:30:00.000000

Siguiendo con los ocho paneles que no tenían dónde comprarse.

── Cuatro resueltos ────────────────────────────────────────────────────

ERDM Solar (310 W y 400 W) — fabricante MEXICANO, planta en Veracruz,
tel. +52 294 942-7523. Vende por MercadoLibre y por distribuidores como
Acomee. Que sea nacional pesa para el criterio 1: refacción y garantía
sin importar.

Jinko 465 W — el modelo exacto es JKM465M-7RL3-V, monocristalino de 156
medias celdas. Enertik es distribuidor OFICIAL en México, y además está
en Dimasol, RCI Energy Shop, Tienda Solar y Home Depot. De los que mejor
cobertura tienen.

Perlight 160 W y 280 W — Solinc, empresa mexicana que fabrica y
distribuye tecnología solar, tel. 442 550 1042, con ficha por modelo.

CSUN 275 W — serie Poly, se consigue en Ferrealberca y BMás Digital.

── Dos que no aparecen ─────────────────────────────────────────────────

Inessa y SOLARSOL: ni fabricante, ni distribuidor, ni una sola ficha en
la búsqueda. Se quedan marcados como los demás sin cobertura — no se
borran, porque no consta que no existan, solo que no se encontró quién
los vende. Es distinto de la EVANS AQUA-7457W, donde el modelo mismo
resultó inexistente en el catálogo del fabricante.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'c94b2d7e186f'
down_revision = 'b03e7a91d5c8'
branch_labels = None
depends_on = None

# (marca, potencia) -> (tienda, url, tel, tipo_tienda, plaza, es_ficha, nota)
ENLACES = [
    ("ERDM", 310, "Acomee",
     "https://www.acomee.com.mx/busqueda-marca-precio.php?prec=5&marca=ERDM-SOLAR",
     "+52 294 942-7523", "en_linea", None, False,
     "Distribuidor de ERDM Solar. Listado de la marca, no ficha del modelo: "
     "falta la URL del 310 W."),
    ("ERDM", 400, "Acomee",
     "https://www.acomee.com.mx/busqueda-marca-precio.php?prec=5&marca=ERDM-SOLAR",
     "+52 294 942-7523", "en_linea", None, False,
     "Distribuidor de ERDM Solar. Listado de la marca, no ficha del modelo."),
    ("Jinko", 465, "Dimasol",
     "https://dimasol.com.mx/paneles-solares/205-panel-solar-jinko-465w-monocristalino-jkm465m-7rl3-v.html",
     None, "en_linea", None, True,
     "Ficha del JKM465M-7RL3-V (2026-08-27). Enertik es distribuidor oficial "
     "de Jinko en México; tambien en Home Depot y Tienda Solar."),
    ("PERLIGTH", 160, "Solinc",
     "https://solinc.com.mx/paneles-solares/perlight-poly-160w/",
     "442 550 1042", "en_linea", None, True,
     "Ficha del Perlight Poly 160 W (2026-08-27). Solinc fabrica y distribuye "
     "tecnologia solar en Mexico."),
    ("PERLIGTH", 280, "Solinc",
     "https://solinc.com.mx/paneles-solares/perlight-poly-270w/",
     "442 550 1042", "en_linea", None, True,
     "Solinc, ficha de la serie Perlight Poly (2026-08-27). La ficha listada "
     "es la del 270 W; confirmar la del 280 antes de cotizar."),
    ("CSUN", 275, "Ferrealberca",
     "https://ferrealberca.mx/producto/panel-solar-policristalino-csun-serie-poly-280-watts-marco-de-aluminio-anodizado/",
     None, "en_linea", None, True,
     "Ficha CSUN serie Poly (2026-08-27). La listada es la de 280 W; "
     "confirmar la del 275 antes de cotizar. Tambien en BMas Digital."),
]

SIN_RASTRO = (
    " SIN PROVEEDOR NI FICHA (2026-08-27): no se encontró fabricante, "
    "distribuidor ni ficha técnica de esta marca. No se retira —no consta "
    "que no exista, solo que no se halló quién la vende— pero no debería "
    "proponerse mientras siga así."
)


def upgrade():
    for marca, pot, tienda, url, tel, tipo, plaza, ficha, nota in ENLACES:
        op.execute(sa.text("""
            INSERT INTO catalogo.enlace_producto
                (tipo_producto, producto_id, tienda, url, telefono, principal,
                 activo, origen, tipo_tienda, plaza, envia_peninsula,
                 dias_entrega, moneda, es_ficha, created_at, nota)
            SELECT 'panel_solar', p.id, :tienda, :url, :tel, true, true,
                   'manual', :tipo, :plaza, true, 7, 'MXN', :ficha, NOW(), :nota
              FROM catalogo.panel_solar p
             WHERE p.marca = :marca AND p.potencia_w = :pot
               AND p.deleted_at IS NULL
               AND NOT EXISTS (
                 SELECT 1 FROM catalogo.enlace_producto e
                  WHERE e.producto_id = p.id AND e.tipo_producto = 'panel_solar')
        """).bindparams(tienda=tienda, url=url, tel=tel, tipo=tipo, plaza=plaza,
                        ficha=ficha, nota=nota, marca=marca, pot=pot))

    op.execute(sa.text("""
        UPDATE catalogo.panel_solar
           SET specs_fuente = COALESCE(specs_fuente, '') || :nota
         WHERE marca IN ('Inessa', 'SOLARSOL') AND deleted_at IS NULL
    """).bindparams(nota=SIN_RASTRO))


def downgrade():
    op.execute("""
        DELETE FROM catalogo.enlace_producto
         WHERE tipo_producto = 'panel_solar'
           AND tienda IN ('Acomee', 'Dimasol', 'Solinc', 'Ferrealberca')
    """)
