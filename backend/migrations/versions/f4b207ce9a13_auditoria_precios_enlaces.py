"""catalogo: anotar qué precios se comprobaron contra su página

Revision ID: f4b207ce9a13
Revises: e7a3d914f0c6
Create Date: 2026-08-27 19:00:00.000000

Revisión de los 32 enlaces del catálogo con las páginas delante, a raíz de
una duda sobre si los descuentos se estaban leyendo bien.

── El descuento estaba bien ────────────────────────────────────────────

Aquatienda / AQUA PAK MAX15-H/12303H: la página publica $6,026 desde
$7,653 y anuncia "21% OFF". Guardábamos 21.26 %, que es el cálculo exacto
(la tienda redondea). Verificado hoy, sin cambios.

── Lo que sí está mal es de dónde salen algunos precios ────────────────

De 32 enlaces, 6 se han verificado alguna vez y 15 no llevan al producto:
son búsquedas, portadas de tienda o páginas de categoría. Dos comprobados
uno por uno hoy:

  · comegasa.com.mx/catalogo/bombas-sqflex-grundfos/ — NO publica precios.
    Es un catálogo con botón "COTIZA AQUÍ". De ahí cuelgan cuatro enlaces
    nuestros, tres de ellos con el MISMO precio de $45,630 para tres
    Grundfos distintas.
  · novusred.com — es la portada de la empresa, sin productos ni precios.
    De ahí cuelgan tres enlaces, dos con el mismo $18,000.

Un precio idéntico en modelos de gama distinta es la señal de que es un
valor de relleno, no una lectura.

── Por qué importa más de lo que parece ────────────────────────────────

El selector elige por MÍNIMO precio (selector.py::_minimo_costo). Un
número inventado no es solo feo en la propuesta: decide qué equipo se le
recomienda a un agricultor. Hoy mismo, para media hectárea, la bomba
propuesta es la que tiene el precio más bajo entre las candidatas, y ese
precio cuelga de una URL de BÚSQUEDA de Amazon.

Esta migración no borra precios —son una estimación de orden de magnitud
útil, y borrarlos dejaría la propuesta sin costo— pero deja escrito en
cada enlace qué se comprobó y qué no. `EnlaceProducto.calidad_precio()`
lo deriva para la API: verificado / por_revisar / sin_respaldo.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'f4b207ce9a13'
down_revision = 'e7a3d914f0c6'
branch_labels = None
depends_on = None

REVISADO = "Revisado 2026-08-27 contra la página: "

NOTAS = [
    ("https://www.comegasa.com.mx/catalogo/bombas-sqflex-grundfos/",
     REVISADO + "es un catálogo SIN precios, con botón «COTIZA AQUÍ». El "
     "precio guardado no sale de aquí y no se puede verificar en este "
     "enlace. Hace falta la ficha del modelo o una cotización."),
    ("https://novusred.com/",
     REVISADO + "es la portada de la empresa, sin productos ni precios. El "
     "precio guardado no sale de aquí."),
    ("https://aquatienda.mx/products/max15-h-12303h",
     REVISADO + "correcto. $6,026 desde $7,653, «21% OFF» anunciado por la "
     "tienda; el 21.26 % que guardamos es el cálculo exacto."),
]


def upgrade():
    for url, nota in NOTAS:
        op.execute(sa.text("""
            UPDATE catalogo.enlace_producto
               SET nota = CASE
                     WHEN nota IS NULL OR nota = '' THEN :nota
                     ELSE nota || ' | ' || :nota END
             WHERE url = :url AND deleted_at IS NULL
        """).bindparams(nota=nota, url=url))

    # El descuento sí se verificó hoy: que conste la fecha.
    op.execute("""
        UPDATE catalogo.enlace_producto
           SET precio_verificado_en = NOW()
         WHERE url = 'https://aquatienda.mx/products/max15-h-12303h'
           AND deleted_at IS NULL
    """)


def downgrade():
    # Las notas son historia de una revisión: no se deshacen.
    pass
