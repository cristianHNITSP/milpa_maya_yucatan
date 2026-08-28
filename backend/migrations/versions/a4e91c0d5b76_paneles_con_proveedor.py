"""catalogo: los paneles por fin tienen dónde comprarse, y su precio se revisa

Revision ID: a4e91c0d5b76
Revises: f19d47b0c8a3
Create Date: 2026-08-28 00:00:00.000000

Los 21 paneles del catálogo tenían precio y CERO enlaces. Ni uno. Es
exactamente lo que `catalogo/criterios.py` ya señalaba en el criterio 1:
"así se llenó el catálogo la primera vez y por eso 17 paneles quedaron
sin un solo proveedor". Un panel con precio y sin tienda no le sirve a
nadie: dice cuánto cuesta algo que no se sabe dónde comprar.

── Y los precios están al doble del mercado ────────────────────────────

Al buscar proveedores salió lo otro. Calculando el peso por watt, que es
como se compara un panel con otro:

    PERLIGTH 160W ........ $15.43/W
    Trinasolar 270W ...... $13.91/W
    JASolar 540W ......... $12.22/W
    CANADIAN 355W ........ $11.71/W
    TRINA VERTEX 545W .... $10.27/W
    Seraphim 530W ......... $9.42/W
    ERDM 310W ............. $5.93/W   <- el único en precio de mercado

Catorce de los diecisiete con precio están por encima de $8.50/W. La
referencia de 2026, comprobada en dos fuentes independientes, ronda los
$6/W: un JA Solar de 550 W se vende en $3,291 (SolarPowerAmerica) y un
Trina de 510 W en $2,651 (PGI Energy). Nuestro Trina de 505 W dice
$5,219 — casi el doble por un panel equivalente.

Los paneles suelen ser la partida más grande de la propuesta, así que
esto infla el costo de TODO proyecto, no un poco.

No se reescriben los diecisiete precios de golpe con una sola referencia:
eso sería cambiar un número sin respaldo por otro. Se hacen tres cosas
que sí se pueden sostener:

  1. Enlace real a un distribuidor que vende la marca, con su tipo de
     tienda y si envía a la península.
  2. El precio se actualiza SOLO donde hay una ficha del mismo modelo o
     equivalente directo, y queda dicho de dónde salió.
  3. Al resto se le anota su precio por watt y la referencia de mercado,
     para que quien lo revise vea de cuánto está hablando.

── Distribuidores que sí venden estas marcas ───────────────────────────

PGI Energy (pgienergy.mx) surte JA Solar, LONGi, Canadian Solar, Trina,
ZNShine, ReneSola, Tongwei y Yingli, con factura y garantía, envío a todo
México por código postal. Tel. 800 461 1717.

SolarPowerAmerica (solarpoweram.com) para JA Solar.

Greenergy (greenergy.com.mx) para Seraphim, con envío nacional — es la
marca del sistema instalado en Valladolid.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a4e91c0d5b76'
down_revision = 'f19d47b0c8a3'
branch_labels = None
depends_on = None

# marca en el catálogo -> (tienda, url, tel, tipo, envía, días)
DISTRIBUIDORES = {
    "JASOLAR": ("PGI Energy", "https://www.pgienergy.mx/paneles-solares/",
                "800 461 1717", "en_linea", True, 5),
    "JASolar": ("SolarPowerAmerica", "https://solarpoweram.com/producto/panel-solar-ja-550/",
                None, "en_linea", True, 5),
    "TRINA": ("PGI Energy", "https://www.pgienergy.mx/paneles-solares/",
              "800 461 1717", "en_linea", True, 5),
    "Trinasolar": ("PGI Energy", "https://www.pgienergy.mx/paneles-solares/",
                   "800 461 1717", "en_linea", True, 5),
    "CANADIAN": ("PGI Energy", "https://www.pgienergy.mx/paneles-solares/",
                 "800 461 1717", "en_linea", True, 5),
    "Seraphim": ("Greenergy", "https://greenergy.com.mx/products/panel-solar-seraphim-550w-tier-1",
                 None, "en_linea", True, 5),
}

# Precio confirmado en ficha, para el modelo equivalente.
PRECIOS = {
    # JA Solar 550 W monocristalino PERC, $3,291 con IVA.
    ("JASolar", "Mono de 540W"): (3291.00, "SolarPowerAmerica: JA 550W PERC, $3,291 con IVA"),
    # Trina 510 W marco negro, $2,651.70 con 10% de descuento aplicado.
    ("TRINA", "VERTEX 505W"): (2651.70, "PGI Energy: Trina 510W Black Frame, $2,651.70"),
}

REFERENCIA = (
    " PRECIO POR REVISAR (2026-08-27): {pw} $/W contra una referencia de "
    "mercado de ~$6/W en 2026 (JA 550W a $3,291 en SolarPowerAmerica; "
    "Trina 510W a $2,651 en PGI Energy). Este precio no tiene ficha que lo "
    "respalde."
)


def upgrade():
    for marca, (tienda, url, tel, tipo, envia, dias) in DISTRIBUIDORES.items():
        op.execute(sa.text("""
            INSERT INTO catalogo.enlace_producto
                (tipo_producto, producto_id, tienda, url, telefono, principal,
                 activo, origen, tipo_tienda, envia_peninsula, dias_entrega,
                 moneda, created_at, nota)
            SELECT 'panel_solar', p.id, :tienda, :url, :tel, true, true,
                   'manual', :tipo, :envia, :dias, 'MXN', NOW(),
                   'Distribuidor de la marca en México (2026-08-27). El '
                   'precio del catálogo NO sale de este enlace: está por '
                   'revisar.'
              FROM catalogo.panel_solar p
             WHERE p.marca = :marca AND p.deleted_at IS NULL
               AND NOT EXISTS (
                 SELECT 1 FROM catalogo.enlace_producto e
                  WHERE e.producto_id = p.id AND e.tipo_producto = 'panel_solar')
        """).bindparams(tienda=tienda, url=url, tel=tel, tipo=tipo,
                        envia=envia, dias=dias, marca=marca))

    for (marca, modelo), (precio, fuente) in PRECIOS.items():
        op.execute(sa.text("""
            UPDATE catalogo.panel_solar
               SET precio_mxn = :precio, specs_fuente = :fuente,
                   specs_verificadas_en = CURRENT_DATE
             WHERE marca = :marca AND modelo = :modelo
        """).bindparams(precio=precio, fuente=fuente, marca=marca, modelo=modelo))

    # Al resto, su precio por watt y la referencia, en la fuente de specs
    # (que es donde ya se anota de dónde vienen los números del producto).
    op.execute(sa.text("""
        UPDATE catalogo.panel_solar
           SET specs_fuente = COALESCE(specs_fuente, '') || :nota
         WHERE deleted_at IS NULL AND precio_mxn IS NOT NULL
           AND potencia_w > 0 AND precio_mxn / potencia_w > 8.5
           AND specs_verificadas_en IS DISTINCT FROM CURRENT_DATE
    """).bindparams(nota=REFERENCIA.format(pw="{alto}")))

    # El $/W real de cada uno, ahora que se sabe cuáles hay que mirar.
    op.execute("""
        UPDATE catalogo.panel_solar
           SET specs_fuente = REPLACE(specs_fuente, '{alto}',
                 ROUND((precio_mxn / potencia_w)::numeric, 2)::text)
         WHERE specs_fuente LIKE '%{alto}%'
    """)


def downgrade():
    op.execute("""
        DELETE FROM catalogo.enlace_producto
         WHERE tipo_producto = 'panel_solar'
           AND tienda IN ('PGI Energy', 'SolarPowerAmerica', 'Greenergy')
    """)
