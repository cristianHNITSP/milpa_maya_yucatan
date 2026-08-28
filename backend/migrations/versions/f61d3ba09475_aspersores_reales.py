"""catalogo: aspersores con precio y curva, en vez de rangos genéricos

Revision ID: f61d3ba09475
Revises: e59b2a748c60
Create Date: 2026-08-29 01:00:00.000000

Los dos aspersores cargados eran "de impacto 1/2\"" con rangos de ficha
genérica (654-1212 L/h, 8-13 m) y sin precio, porque el único proveedor
que los listaba bloquea la lectura automática. Sirven para probar la
fórmula, no para cotizar.

Se reemplazan por producto real con curva completa y precio:

  Truper ASP-3/4BR, latón sólido, conexión 3/4", 385 g
  Truper ASP-1BR,   latón sólido, conexión 1",   700 g

── Por qué Truper y no otro ────────────────────────────────────────────

No por marca sino por dónde se consigue. Truper está en El Ferretero,
Mundo Tool, FerreKasa, Home Depot, Ferrebox y Mercado Libre — y sobre
todo, en la ferretería del pueblo. Para el criterio 6 (dos caminos para
comprarlo) un aspersor que se repone el mismo día en el mostrador vale
más que uno importado un 20 % más barato: si se rompe uno en plena
temporada, el riego no espera cinco días de envío.

── El caudal y el alcance dependen de la PRESIÓN ───────────────────────

Esto es lo que la ficha genérica escondía. El ASP-3/4BR:

    30 PSI  1,300 L/h   10 m
    40 PSI  1,550 L/h
    50 PSI  1,800 L/h
    60 PSI  2,000 L/h
    70 PSI  2,150 L/h
    80 PSI  2,400 L/h
    90 PSI  2,550 L/h   14 m

Un solo par de números (caudal, alcance) no describe el emisor: describe
el emisor A UNA PRESIÓN. Y la presión ya la declara el método de riego:
`metodo_riego.aspersion` dice 30 m de columna de agua = 2.94 bar =
**42.6 PSI**.

Así que se guardan los valores A ESA PRESIÓN, no los máximos de
catálogo, que es el error fácil: cargar "2,550 L/h y 14 m" habría hecho
creer que caben marcos de 18 m cuando a la presión real son 11.

    ASP-3/4BR @ 42.6 PSI ->  1,590 L/h,  10.8 m
    ASP-1BR   @ 42.6 PSI ->  2,700 L/h,  12.2 m

Interpolado linealmente entre los puntos publicados. La fuente lo dice,
para que nadie confunda un valor interpolado con uno leído.

── El traslape ─────────────────────────────────────────────────────────

0.60 para los dos: son aspersores de impacto de brazo, mismo patrón de
reparto. El de 1/2" genérico llevaba 0.55 y 0.65 asignados por su
etiqueta de "baja"/"media presión", que era una distinción inventada por
mí sobre productos que no existían. Aquí los dos son el mismo tipo.

Los genéricos se DESACTIVAN, no se borran: si alguien encuentra su
precio vuelven con un toggle.
"""
from alembic import op
import sqlalchemy as sa

revision = 'f61d3ba09475'
down_revision = 'e59b2a748c60'
branch_labels = None
depends_on = None

FUENTE = (
    "Ficha El Ferretero (2026-08-29). Curva del ASP-3/4BR: 1300 L/h y 10 m "
    "@30 PSI, 1550 @40, 1800 @50, 2000 @60, 2150 @70, 2400 @80, 2550 L/h y "
    "14 m @90. Los valores guardados son los de 42.6 PSI (los 30 m de "
    "columna que declara metodo_riego.aspersion), INTERPOLADOS entre los "
    "puntos publicados — no son los maximos de catalogo."
)
FUENTE_1 = (
    "Ficha El Ferretero (2026-08-29). ASP-1BR: 12 m @40 PSI hasta 15 m y "
    "4350 L/h @90 PSI, desde 2700 L/h. Los valores guardados son los de "
    "42.6 PSI, INTERPOLADOS. Conexion 1\", laton solido, 700 g."
)

# (modelo, conexion_pulg, caudal_lph, alcance_m, precio, fuente)
ASPERSORES = [
    ("Aspersor agricola Truper ASP-3/4BR", 0.75, 1590.0, 10.8, 305.00, FUENTE),
    ("Aspersor agricola Truper ASP-1BR", 1.0, 2700.0, 12.2, 512.50, FUENTE_1),
]

TIENDAS = [
    ("El Ferretero", "https://www.elferretero.com.mx/Carrito/Producto.aspx?NumeroProducto={}",
     "en_linea", None, 3, True),
    ("Mundo Tool", "https://mundotool.com/products/aspersor-agricola-3-4-fundido-en-laton-truper-10316",
     "ambas", None, 4, True),
    ("The Home Depot Mexico", "https://www.homedepot.com.mx/b/jardin/riego/dispersores-y-aspersores",
     "ambas", "Cadena nacional, sucursales en Merida", 1, False),
]


def upgrade():
    op.execute("""
        UPDATE catalogo.tuberia
           SET activo = false,
               specs_fuente = COALESCE(specs_fuente,'') ||
                 ' DESACTIVADO (2026-08-29): rangos de ficha generica y sin '
                 'precio. Sustituido por los Truper, que si tienen curva y '
                 'se consiguen en mostrador.'
         WHERE material = 'aspersor' AND modelo LIKE '%impacto 1/2%'
    """)

    for modelo, conexion, caudal, alcance, precio, fuente in ASPERSORES:
        op.execute(sa.text("""
            INSERT INTO catalogo.tuberia
                (modelo, marca, material, diametro_nominal_pulg,
                 diametro_interior_mm, clase_presion, presion_max_kg_cm2,
                 longitud_tramo_m, caudal_lph, alcance_m, traslape,
                 precio_mxn, proveedor, proveedor_url, ficha_tecnica_url,
                 specs_fuente, specs_verificadas_en, garantia_anios,
                 activo, created_at)
            VALUES (:m, 'Truper', 'aspersor', :con, :con_mm, '90 PSI max',
                    6.33, 1, :q, :a, 0.60, :p, 'El Ferretero', :url, :url,
                    :f, NOW(), NULL, true, NOW())
            ON CONFLICT (modelo) DO NOTHING
        """).bindparams(m=modelo, con=conexion, con_mm=conexion * 25.4,
                        q=caudal, a=alcance, p=precio, f=fuente,
                        url=("https://www.elferretero.com.mx/Carrito/"
                             "Producto.aspx?NumeroProducto="
                             + ("10316" if conexion == 0.75 else "10317"))))

    # Varias tiendas por producto: en linea y de mostrador, que es lo que
    # el criterio 6 pide. Un aspersor roto en temporada no espera envio.
    for tienda, plantilla, tipo, plaza, dias, ficha in TIENDAS:
        for modelo, conexion, *_ in ASPERSORES:
            sku = "10316" if conexion == 0.75 else "10317"
            url = plantilla.format(sku) if "{}" in plantilla else plantilla
            if tienda == "Mundo Tool" and conexion != 0.75:
                continue   # su enlace es del de 3/4"
            op.execute(sa.text("""
                INSERT INTO catalogo.enlace_producto
                    (tipo_producto, producto_id, tienda, url, principal,
                     activo, origen, tipo_tienda, plaza, envia_peninsula,
                     dias_entrega, moneda, es_ficha, created_at, nota)
                SELECT 'tuberia', t.id, :tienda, :url, :principal, true,
                       'manual', :tipo, :plaza, true, :dias, 'MXN', :ficha,
                       NOW(), :nota
                  FROM catalogo.tuberia t
                 WHERE t.modelo = :modelo
                   AND NOT EXISTS (
                     SELECT 1 FROM catalogo.enlace_producto e
                      WHERE e.tipo_producto='tuberia' AND e.producto_id=t.id
                        AND e.tienda = :tienda)
            """).bindparams(
                tienda=tienda, url=url, principal=(tienda == "El Ferretero"),
                tipo=tipo, plaza=plaza, dias=dias, ficha=ficha, modelo=modelo,
                nota=("Ficha con curva de caudal y alcance." if ficha
                      else "Categoria de riego; el modelo Truper se consigue "
                           "en piso. Confirmar existencia en la sucursal.")))


def downgrade():
    op.execute("""DELETE FROM catalogo.enlace_producto WHERE tipo_producto='tuberia'
                  AND producto_id IN (SELECT id FROM catalogo.tuberia
                  WHERE modelo LIKE '%Truper ASP%')""")
    op.execute("DELETE FROM catalogo.tuberia WHERE modelo LIKE '%Truper ASP%'")
    op.execute("UPDATE catalogo.tuberia SET activo = true "
               "WHERE material = 'aspersor'")
