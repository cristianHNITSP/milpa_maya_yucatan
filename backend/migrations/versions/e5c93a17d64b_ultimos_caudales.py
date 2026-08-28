"""catalogo: la RS 2460 sí tenía caudal, y la AQUA-7457W no existe

Revision ID: e5c93a17d64b
Revises: d28b6a04f13e
Create Date: 2026-08-28 02:00:00.000000

Las dos que quedaban.

── RS 2460: 720 L/h, y eso cambia a quién se recomienda ────────────────

La ficha de Renovables del Sur publica la curva entera, no el punto que
teníamos anotado: **de 720 L/h a carga baja hasta 250 L/h a 100 m**. Los
250 L/h que estaban en las observaciones eran el extremo malo de la
curva, no el caudal de la bomba.

    caudal_max_m3h = 0.72

Y con eso se cae sola de donde no debía estar. El sistema venía
proponiéndola para la parcela de 1 600 m² de Valladolid, que necesita
1.166 m³/h — sesenta por ciento más de lo que la bomba entrega en su
mejor punto. Se recomendaba porque nadie sabía su caudal y porque su
precio estaba en euros leídos como pesos (b91e4c7a2f38): barata y sin
límite conocido, ganaba siempre.

── EVANS AQUA-7457W: no existe ─────────────────────────────────────────

Tres búsquedas en el catálogo de Evans, en sus distribuidores y en
tiendas generales: el modelo no aparece. Evans no tiene ningún
"AQUA-7457W" ni nada parecido; su nomenclatura es otra (3HME100,
MT1AME0750, AC3ME0750). Es una captura mala que nunca se pudo confirmar,
y lleva desde entonces con un precio de $20,689 que tampoco correspondía
a nada.

Va a la PAPELERA, no a `activo = false`. La diferencia importa: desactivar
es "existe pero no lo ofrecemos"; esto es "no existe". Y la papelera es
reversible, así que si alguien identifica de qué equipo se trata, se
restaura con su historia.

No deja hueco: el catálogo tiene ahora tres bombas de superficie
confirmadas —PET13/1127, FIX15E/3230 y 3HME100— que es lo que hacía falta
para los pozos someros.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'e5c93a17d64b'
down_revision = 'd28b6a04f13e'
branch_labels = None
depends_on = None

FUENTE_RS = ("Ficha Renovables del Sur: caudal de 720 L/h a carga baja hasta "
             "250 L/h a 100 m. Kit de bombeo directo 24 V sin baterías, con "
             "controlador PWM y protección de marcha en seco.")


def upgrade():
    op.execute(sa.text("""
        UPDATE catalogo.bomba
           SET caudal_max_m3h = 0.72,
               specs_fuente = COALESCE(specs_fuente || ' | ', '') || :fuente,
               specs_verificadas_en = CURRENT_DATE
         WHERE clave = 'Renovables del Sur | RS2460'
    """).bindparams(fuente=FUENTE_RS))

    op.execute("""
        UPDATE catalogo.bomba
           SET deleted_at = NOW(), activo = false,
               nota_stock = 'Modelo inexistente: tres búsquedas en el catálogo '
                            'de Evans y en sus distribuidores sin resultado. '
                            'Captura mala, nunca confirmada.'
         WHERE clave = 'EVANS | AQUA-7457W' AND deleted_at IS NULL
    """)
    op.execute("""
        UPDATE catalogo.enlace_producto e
           SET deleted_at = NOW()
          FROM catalogo.bomba b
         WHERE b.clave = 'EVANS | AQUA-7457W' AND e.producto_id = b.id
           AND e.tipo_producto = 'bomba' AND e.deleted_at IS NULL
    """)


def downgrade():
    op.execute("""
        UPDATE catalogo.bomba SET deleted_at = NULL, activo = true
         WHERE clave = 'EVANS | AQUA-7457W'
    """)
    op.execute("""
        UPDATE catalogo.bomba SET caudal_max_m3h = NULL
         WHERE clave = 'Renovables del Sur | RS2460'
    """)
