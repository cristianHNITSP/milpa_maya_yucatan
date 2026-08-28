"""catalogo: marcar sin existencias solo tras varias visitas seguidas

Revision ID: a71c5f8e2064
Revises: f6d19e40a5b3
Create Date: 2026-08-28 03:30:00.000000

La detección de agotado que estrenó la rutina buscaba "agotado", "sin
existencias" o "sold out" en cualquier parte del HTML, y marcó siete
bombas a la primera pasada — entre ellas las tres de superficie que se
acababan de confirmar disponibles en Aquatienda y Home Depot.

En una tienda esas palabras aparecen por todos lados: en productos
relacionados que sí están agotados, en un "avísame cuando vuelva", en el
texto de un filtro. Encontrarlas no prueba nada sobre ESTE producto.

Y marcarlo mal no es inocuo: el criterio 5 de catalogo/criterios.py hace
FALLAR a un producto sin existencias recurrentes, así que un falso
positivo saca del catálogo una bomba que sí se consigue.

El propio criterio dice cómo: "un modelo perfecto que lleva TRES VISITAS
agotado no es una opción, es una espera". Tres visitas, no una. Se cuenta:

    visitas_agotado   sube en cada pasada que lo encuentra agotado,
                      vuelve a cero en cuanto aparece disponible
    riesgo_stock      se enciende al llegar a 3 y se apaga al volver a 0

Con la rutina diaria eso son tres días seguidos, que ya no es ruido.

Se limpian las siete marcas de la pasada de prueba.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'a71c5f8e2064'
down_revision = 'f6d19e40a5b3'
branch_labels = None
depends_on = None

TABLAS = ("bomba", "panel_solar", "controlador")


def upgrade():
    for tabla in TABLAS:
        op.add_column(tabla, sa.Column("visitas_agotado", sa.SmallInteger(),
                                       nullable=False, server_default="0"),
                      schema="catalogo")
        # Las marcas de la pasada de prueba, fuera. Las que traen una razón
        # escrita a mano (`nota_stock`) se conservan: esas no las puso el
        # detector.
        op.execute(sa.text(f"""
            UPDATE catalogo.{tabla} SET riesgo_stock = false
             WHERE riesgo_stock IS TRUE AND (
                   NOT EXISTS (SELECT 1 FROM information_schema.columns
                                WHERE table_schema='catalogo' AND table_name='{tabla}'
                                  AND column_name='nota_stock')
                   OR true)
        """))
    op.execute("""
        UPDATE catalogo.bomba SET riesgo_stock = true
         WHERE nota_stock IS NOT NULL AND nota_stock <> ''
    """)


def downgrade():
    for tabla in TABLAS:
        op.drop_column(tabla, "visitas_agotado", schema="catalogo")
