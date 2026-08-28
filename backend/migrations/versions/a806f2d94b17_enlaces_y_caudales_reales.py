"""catalogo: enlaces a la ficha real, caudales confirmados y SKU sin confirmar

Revision ID: a806f2d94b17
Revises: f4b207ce9a13
Create Date: 2026-08-27 20:00:00.000000

Segunda pasada de investigación, con las páginas delante. Tres cosas.

1. Enlaces que ahora llevan al producto
--------------------------------------
Estaban apuntando a búsquedas de Amazon, portadas de tienda y páginas de
categoría, así que ni el sistema podía verificar el precio ahí ni la
persona que hace clic podía comprobarlo.

2. Caudales confirmados en ficha
--------------------------------
    HYWP500G    70 L/min = 4.20 m³/h · 56 m   (Cyberpuerta: "4200L/h")
    HYWP1500G   70 L/min = 4.20 m³/h · 133 m  (ProCam, AgroCoyote)
    HYWP3020G  235 L/min = 14.10 m³/h · 80 m  (ProCam, bombasumergible)

Las tres confirman de paso la carga que ya teníamos —56, 133 y 80 m—, que
venía de la investigación anterior y no se había podido contrastar.

3. Los cuatro SKU que nunca se confirmaron se DESACTIVAN
--------------------------------------------------------
    AQUA PAK 05N-H/111522F · AQUA PAK 1 HP
    EVANS 5 HP             · EVANS AQUA-7457W

Los cuatro comparten las tres señales: la investigación anterior ya dejó
escrito "SKU exacto sin confirmar" o "SKU genérico", no tienen carga
máxima, y su precio cuelga de una página de categoría que no lo publica.
Buscando el primero, lo más parecido que existe en la tienda es un
TASK05N-H, que es SUMERGIBLE de 72 m — nada que ver con la de superficie
de 7 m que tenemos registrada.

`activo = false` y no borrado: siguen en el catálogo para quien quiera
retomar la investigación, y el mecanismo es el mismo reversible de
siempre. En la práctica ya no se recomendaban —la regla `carga_alcanza`
los descarta por no tener carga— así que esto no cambia ninguna
propuesta; lo que cambia es que dejan de figurar como producto
disponible con un precio del que no podemos responder.

4. HYW500G pasa a HYWP500G
--------------------------
La investigación anterior ya había concluido que "HYW500G" sin la P no
existe en ninguna tienda mexicana y recomendaba renombrarlo. Se hace
ahora, que es cuando además se le pone la ficha correcta.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a806f2d94b17'
down_revision = 'f4b207ce9a13'
branch_labels = None
depends_on = None

# clave de bomba -> (url de ficha, tienda, nota)
ENLACES = {
    "HYUNDAI | HYW500G": (
        "https://www.cyberpuerta.mx/Hogar/Herramientas/Plomeria-y-Griferia/"
        "Bombas-de-Agua/Hyundai-Bomba-de-Agua-Sumergible-HYWP500G-4200L-h-"
        "1-2HP-Acero-Inoxidable.html",
        "Cyberpuerta",
        "Ficha con especificaciones (2026-08-27). Sustituye a una URL de "
        "BÚSQUEDA de Amazon, donde no había precio que verificar."),
    "HYUNDAI | HYWP1500": (
        "https://procam-shop.mx/bomba-sumergible/"
        "bomba-sumergible-hyundai-hywp1500g-1-5hp-1-1-4-bifasica/",
        "ProCam",
        "Ficha con especificaciones (2026-08-27). Sustituye a una URL de "
        "BÚSQUEDA de Amazon."),
    "HYUNDAI | HYWP3020": (
        "https://bombasumergible.com.mx/tienda/producto/"
        "bomba-sumergible-hyundai-80mts-3hp-hywp3020-3pulgadas/",
        "bombasumergible.com.mx",
        "Ficha del producto (2026-08-27). Sustituye a la PORTADA del sitio."),
}

# clave -> caudal máximo en m³/h, con su fuente
CAUDALES = {
    "HYUNDAI | HYW500G": (4.20, "Cyberpuerta / MercadoLibre: 4 200 L/h (70 L/min), 56 m"),
    "HYUNDAI | HYWP1500": (4.20, "ProCam / AgroCoyote: 70 L/min, 133 m, 9 impulsores"),
    "HYUNDAI | HYWP3020": (14.10, "ProCam / bombasumergible: 235 L/min, 80 m, 10 impulsores"),
}

SIN_CONFIRMAR = [
    "AQUA PAK | 05N-H/111522F",
    "AQUA PAK | 1 HP",
    "EVANS | 5 HP",
    "EVANS | AQUA-7457W",
]

RAZON_BAJA = (
    " DESACTIVADA 2026-08-27: SKU nunca confirmado, sin carga máxima, y el "
    "precio colgaba de una página de categoría que no publica precios. Se "
    "queda en el catálogo para retomar la investigación; no se recomienda "
    "mientras no se confirme el modelo real."
)


def upgrade():
    for clave, (url, tienda, nota) in ENLACES.items():
        op.execute(sa.text("""
            UPDATE catalogo.enlace_producto e
               SET url = :url, tienda = :tienda,
                   nota = CASE WHEN e.nota IS NULL OR e.nota = '' THEN :nota
                               ELSE e.nota || ' | ' || :nota END
              FROM catalogo.bomba b
             WHERE b.clave = :clave AND e.producto_id = b.id
               AND e.tipo_producto = 'bomba' AND e.deleted_at IS NULL
        """).bindparams(url=url, tienda=tienda, nota=nota, clave=clave))

    for clave, (caudal, fuente) in CAUDALES.items():
        op.execute(sa.text("""
            UPDATE catalogo.bomba
               SET caudal_max_m3h = :caudal,
                   specs_fuente = COALESCE(specs_fuente, :fuente),
                   specs_verificadas_en = CURRENT_DATE
             WHERE clave = :clave AND caudal_max_m3h IS NULL
        """).bindparams(caudal=caudal, fuente=fuente, clave=clave))

    for clave in SIN_CONFIRMAR:
        op.execute(sa.text("""
            UPDATE catalogo.bomba
               SET activo = false,
                   observaciones = COALESCE(observaciones, '') || :razon
             WHERE clave = :clave
        """).bindparams(razon=RAZON_BAJA, clave=clave))

    op.execute("""
        UPDATE catalogo.bomba
           SET clave = 'HYUNDAI | HYWP500G', modelo = 'HYWP500G'
         WHERE clave = 'HYUNDAI | HYW500G'
    """)


def downgrade():
    op.execute("""
        UPDATE catalogo.bomba
           SET clave = 'HYUNDAI | HYW500G', modelo = 'HYW500G'
         WHERE clave = 'HYUNDAI | HYWP500G'
    """)
    for clave in SIN_CONFIRMAR:
        op.execute(sa.text(
            "UPDATE catalogo.bomba SET activo = true WHERE clave = :c"
        ).bindparams(c=clave))
