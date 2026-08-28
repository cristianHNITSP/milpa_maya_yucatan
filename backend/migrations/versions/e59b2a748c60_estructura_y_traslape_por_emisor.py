"""catalogo: la estructura de montaje, y el traslape deja de ser global

Revision ID: e59b2a748c60
Revises: d48a1c907e35
Create Date: 2026-08-28 23:00:00.000000

── 1. El traslape es del ASPERSOR, no del sistema ──────────────────────

Entró como parámetro de escenario (0.60 para todos) y está mal
planteado: el traslape depende del PATRÓN de reparto de cada aspersor,
no de lo optimista que uno sea.

Un aspersor de impacto de baja presión reparte con un perfil más
triangular —tira poco al borde— y necesita más encimado; uno de media
presión con boquilla dispersora reparte más parejo y admite marcos más
abiertos. La literatura da 50-65 % del diámetro justamente porque cubre
tipos distintos, no porque haya una banda de incertidumbre.

Así que pasa a columna del producto. El parámetro de escenario se queda
como respaldo para un aspersor que no lo declare, igual que pasa con la
tubería: producto > parámetro > código.

── 2. La estructura de montaje ─────────────────────────────────────────

`costo_montaje_por_panel_mxn` es un costo marginal por módulo que sirve
para COMPARAR paneles, pero no dice dónde va montado nada. Con las
medidas de los paneles ya cargadas se puede cotizar la estructura de
verdad, que es lo que evita dejarlos tirados en el suelo.

Riel de aluminio Aluminex NXT-RX-4200-MILL, 6105-T5, 4.2 m, **$36.00
USD** en CITSolar con envío gratis a toda la República (ficha leída
2026-08-28). Se guarda en USD porque así se publica; el enlace lleva su
moneda y el sistema ya sabe manejarlo.

Los metros de riel salen de la geometría del panel, no de un número
tecleado: dos rieles horizontales por fila, cada uno tan largo como la
fila de módulos puestos de canto.

    metros de riel = 2 x (ancho del panel x número de paneles)

── 3. La inclinación ───────────────────────────────────────────────────

Un arreglo fijo se inclina cerca de la latitud del sitio. Yucatán está a
20-21° N y la práctica local para el sureste es 15-20°: menos que la
latitud a propósito, porque acostar el panel gana en los meses de más
sol —que aquí son los de más déficit hídrico, marzo a mayo— y porque un
ángulo bajo aguanta mejor el viento de la temporada de nortes.

Entra como parámetro para poder cambiarlo sin desplegar. Hoy no altera
ningún cálculo —la irradiación de NASA que usamos es sobre superficie
horizontal— pero es el dato que la propuesta necesita para decirle al
instalador a cuántos grados montar, y queda listo para cuando se quiera
corregir la irradiación por inclinación.
"""
from alembic import op
import sqlalchemy as sa

revision = 'e59b2a748c60'
down_revision = 'd48a1c907e35'
branch_labels = None
depends_on = None

URL = ("https://tienda.citsolar.mx/producto/"
       "perfil-para-estructura-de-aluminio-para-paneles-solares-de-4-2m/")


def upgrade():
    # ── El traslape, al producto ──────────────────────────────────
    op.add_column("tuberia", sa.Column("traslape", sa.Numeric(4, 3)),
                  schema="catalogo")
    op.execute("""
        UPDATE catalogo.tuberia SET traslape = 0.55
         WHERE material = 'aspersor' AND modelo LIKE '%baja presion%'
    """)
    op.execute("""
        UPDATE catalogo.tuberia SET traslape = 0.65
         WHERE material = 'aspersor' AND modelo LIKE '%media presion%'
    """)

    # ── La estructura ─────────────────────────────────────────────
    op.drop_constraint("ck_tuberia_material", "tuberia",
                       schema="catalogo", type_="check")
    op.create_check_constraint(
        "ck_tuberia_material", "tuberia",
        "material IN ('pvc','pead','poliducto','manguera','cinta_goteo',"
        "'aspersor','estructura')",
        schema="catalogo")

    op.execute(sa.text("""
        INSERT INTO catalogo.tuberia
            (modelo, marca, material, diametro_interior_mm, longitud_tramo_m,
             proveedor, proveedor_url, ficha_tecnica_url, specs_fuente,
             specs_verificadas_en, activo, created_at)
        VALUES ('Riel de aluminio NXT-RX-4200-MILL', 'Aluminex', 'estructura',
                1, 4.2, 'CITSolar', :url, :url, :f, NOW(), true, NOW())
        ON CONFLICT (modelo) DO NOTHING
    """).bindparams(url=URL, f=(
        "Ficha CITSolar (2026-08-28): riel de aluminio 6105-T5, 4.2 m, "
        "$36.00 USD, envio gratis a toda la Republica, SKU "
        "NXT-RX-4200-MILL. Precio en DOLARES: va en el enlace con su "
        "moneda, no convertido.")))

    op.execute("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             es_ficha, precio_mxn, created_at, nota)
        SELECT 'tuberia', t.id, 'CITSolar', t.proveedor_url, true, true,
               'manual', 'en_linea', true, 7, 'USD', true, 36.00, NOW(),
               'Ficha con precio publico en USD. Envio gratis a toda la '
               'Republica (2026-08-28).'
          FROM catalogo.tuberia t
         WHERE t.modelo = 'Riel de aluminio NXT-RX-4200-MILL'
    """)

    # ── Parámetros ────────────────────────────────────────────────
    filas = [
        ("traslape_aspersion", 0.60, 0.60, "fraccion",
         "Literatura de riego: 50-65 % del diametro mojado.",
         "RESPALDO: solo se usa cuando el aspersor no declara el suyo. El "
         "traslape depende del patron de reparto del emisor, asi que vive "
         "en el producto (catalogo.tuberia.traslape)."),
        ("inclinacion_arreglo_grados", 15.0, 20.0, "grados",
         "Practica local para el sureste mexicano; Yucatan esta a 20-21 N.",
         "A cuantos grados se monta el arreglo fijo. Menos que la latitud a "
         "proposito: acostar el panel gana en los meses de mas sol, que aqui "
         "son los de mas deficit (marzo a mayo), y aguanta mejor los nortes. "
         "Hoy NO altera el calculo —la irradiacion de NASA es sobre "
         "superficie horizontal— pero es lo que la propuesta le dice al "
         "instalador."),
        ("rieles_por_fila", 2.0, 2.0, "piezas",
         "Practica de montaje: dos rieles horizontales por fila de modulos.",
         "Cuantos rieles lleva cada fila de paneles. Con esto y el ancho del "
         "modulo salen los metros de perfil, en vez de teclearlos."),
    ]
    for clave, v_neutro, v_estudio, unidad, fuente, desc in filas:
        for escenario, valor in (("neutro", v_neutro), ("estudio", v_estudio)):
            op.execute(sa.text("""
                INSERT INTO calculos.parametro
                    (clave, escenario, valor, unidad, fuente, descripcion,
                     actualizado_en)
                VALUES (:c, :e, :v, :u, :f, :d, NOW())
                ON CONFLICT (clave, escenario) DO UPDATE
                   SET valor = EXCLUDED.valor, fuente = EXCLUDED.fuente,
                       descripcion = EXCLUDED.descripcion
            """).bindparams(c=clave, e=escenario, v=valor, u=unidad,
                            f=fuente, d=desc))


def downgrade():
    op.execute("DELETE FROM calculos.parametro WHERE clave IN "
               "('inclinacion_arreglo_grados', 'rieles_por_fila')")
    op.execute("""DELETE FROM catalogo.enlace_producto WHERE tipo_producto='tuberia'
                  AND producto_id IN (SELECT id FROM catalogo.tuberia
                  WHERE material = 'estructura')""")
    op.execute("DELETE FROM catalogo.tuberia WHERE material = 'estructura'")
    op.drop_constraint("ck_tuberia_material", "tuberia",
                       schema="catalogo", type_="check")
    op.create_check_constraint(
        "ck_tuberia_material", "tuberia",
        "material IN ('pvc','pead','poliducto','manguera','cinta_goteo','aspersor')",
        schema="catalogo")
    op.drop_column("tuberia", "traslape", schema="catalogo")
