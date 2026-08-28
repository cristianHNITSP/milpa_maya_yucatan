"""catalogo: la cinta de goteo, que era el renglón que faltaba

Revision ID: b26d9f4a03c1
Revises: a15c8e3f7902
Create Date: 2026-08-28 19:00:00.000000

El presupuesto tenía cinco renglones —bomba, paneles, controlador,
tubería y montaje— y le faltaba el riego mismo.

La `tuberia` que se cotizaba son los 24 m de CONDUCCIÓN del pozo a la
parcela. Dentro de la parcela no había nada: ni distribución ni cinta.
Y es un renglón grande, no un detalle. Para 1600 m² (cuatro mecates) con
cintas cada 0.75 m hacen falta 2 133 m de cinta; para media hectárea,
6 667 m.

── La cinta ────────────────────────────────────────────────────────────

GOLDEN TREE Bluedrip BL015-100-30-3050, ficha de Ferrepat (2026-08-28):
5/8" (15.875 mm), goteros cada 30 cm a 1.0 L/h, calibre 0.15 mm, rollo
de 3 050 m, $3,195 (rebajado de $4,000; exenta de IVA por ley).

Un detalle que vale la pena anotar: 1.0 L/h cada 0.30 m son **3.33 L/h
por metro**, que es exactamente el caudal de cinta que el informe de
Valladolid dice haber usado. No es la misma marca necesariamente, pero
sí la misma clase de producto — así que el presupuesto que sale de aquí
es comparable con el suyo.

── Por qué el metro de cinta se calcula y no se captura ────────────────

    metros de cinta = superficie / separación entre cintas

Es la misma geometría con la que ahora se calcula la fracción mojada
(ver la migración a15c8e3f7902). El mismo dato medido en campo sirve
para las dos cosas: cuánta agua pide la parcela y cuánta cinta hay que
comprar. Capturar los metros aparte sería dejar que se contradigan.

`separacion_cintas_defecto_m` entra como parámetro por escenario para
las parcelas que todavía no midieron:

    neutro    0.75 m   más cinta, más costo, más superficie mojada
    estudio   1.00 m   marco más abierto

No es un supuesto inocente: mueve el costo de la cinta un 33 % y la
demanda de agua en la misma proporción. Va declarado como todos.
"""
from alembic import op
import sqlalchemy as sa

revision = 'b26d9f4a03c1'
down_revision = 'a15c8e3f7902'
branch_labels = None
depends_on = None

URL = "https://www.ferrepat.com/riego/cinta-de-goteo-para-riego-15738"


def upgrade():
    op.execute(sa.text("""
        INSERT INTO catalogo.tuberia
            (modelo, marca, material, diametro_nominal_pulg,
             diametro_interior_mm, clase_presion, presion_max_kg_cm2,
             rugosidad_mm, longitud_tramo_m, precio_mxn, proveedor,
             proveedor_url, ficha_tecnica_url, specs_fuente,
             specs_verificadas_en, activo, created_at)
        VALUES ('Cinta de goteo BL015-100-30-3050', 'GOLDEN TREE',
                'cinta_goteo', 0.625, 15.875, '1.0 bar', 1.0, 0.0015,
                3050, 3195.00, 'Ferrepat', :url, :url, :fuente, NOW(),
                true, NOW())
        ON CONFLICT (modelo) DO NOTHING
    """).bindparams(url=URL, fuente=(
        "Ficha Ferrepat (2026-08-28): Bluedrip 5/8\", goteros cada 30 cm a "
        "1.0 L/h = 3.33 L/h por metro, calibre 0.15 mm, rollo de 3050 m, "
        "$3,195 (de $4,000), 6 en existencia, exenta de IVA. Los 3.33 L/h/m "
        "coinciden con la cinta que cita el informe de Valladolid.")))

    op.execute("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             es_ficha, precio_mxn, descuento_pct, descuento_precio_antes_mxn, descuento_metodo,
             created_at, nota)
        SELECT 'tuberia', t.id, 'Ferrepat', t.proveedor_url, true, true,
               'manual', 'ambas', true, 5, 'MXN', true, 3195.00, 20, 4000.00, 'ficha',
               NOW(), 'Ficha con precio publico, 6 en existencia. Oferta: de '
               '$4,000 a $3,195 (2026-08-28).'
          FROM catalogo.tuberia t
         WHERE t.modelo = 'Cinta de goteo BL015-100-30-3050'
    """)

    for escenario, valor in (("neutro", 0.75), ("estudio", 1.00)):
        op.execute(sa.text("""
            INSERT INTO calculos.parametro
                (clave, escenario, valor, unidad, fuente, descripcion, actualizado_en)
            VALUES ('separacion_cintas_defecto_m', :e, :v, 'm', :f, :d, NOW())
            ON CONFLICT (clave, escenario) DO UPDATE SET valor = EXCLUDED.valor
        """).bindparams(e=escenario, v=valor,
            f="Marco de riego por goteo en milpa. Se usa solo cuando la parcela "
              "no declara su separacion medida.",
            d="Separacion entre cintas cuando la parcela no la ha medido. "
              "Decide cuanta cinta se compra Y que fraccion de la superficie "
              "se moja, asi que mueve el costo y la demanda de agua en la "
              "misma proporcion. Medirla en campo la sustituye."))


def downgrade():
    op.execute("DELETE FROM calculos.parametro "
               "WHERE clave = 'separacion_cintas_defecto_m'")
    op.execute("""DELETE FROM catalogo.enlace_producto WHERE tipo_producto='tuberia'
                  AND producto_id IN (SELECT id FROM catalogo.tuberia
                  WHERE modelo = 'Cinta de goteo BL015-100-30-3050')""")
    op.execute("DELETE FROM catalogo.tuberia "
               "WHERE modelo = 'Cinta de goteo BL015-100-30-3050'")
