"""catalogo: distinguir tienda física de tienda en línea, y marcar el surtido

Revision ID: d70a3e6c15f2
Revises: c52f8a1b0d94
Create Date: 2026-08-27 22:30:00.000000

Un enlace decía dónde comprar, pero no CÓMO. Y para un agricultor de
Yucatán no es lo mismo:

  · una ferretería en Mérida donde entra, ve la bomba y se la lleva hoy;
  · una tienda en línea que se la manda en tres días;
  · un distribuidor en Guadalajara que tarda dos semanas.

El criterio 1 de `catalogo/criterios.py` ya decía que lo primero vale más
que lo tercero, pero la base no tenía dónde guardarlo, así que el criterio
se aplicaba de memoria o no se aplicaba.

    tipo_tienda      'presencial' | 'en_linea' | 'ambas'
    plaza            ciudad del punto de venta físico
    envia_peninsula  si manda a Yucatán, Campeche o Quintana Roo
    dias_entrega     cuántos días tarda, cuando la tienda lo publica

Y en el producto, el surtido:

    riesgo_stock     ya existía como booleano suelto, sin decir por qué
    nota_stock       por qué se marcó — "agotado tres visitas seguidas"
                     no es lo mismo que "el fabricante lo descontinuó"

── Qué hace el bot con esto ────────────────────────────────────────────

La rutina de precios (`verificar_precios_catalogo`) ya visita los enlaces.
Con estas columnas puede además: marcar `riesgo_stock` cuando encuentre
"agotado" varias corridas seguidas, y no quedarse callada cuando un
producto solo tenga enlaces que no surten a la península.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'd70a3e6c15f2'
down_revision = 'c52f8a1b0d94'
branch_labels = None
depends_on = None

# Lo que ya sabemos de las tiendas que están en el catálogo hoy.
TIENDAS = {
    "Aquatienda.mx":            ("en_linea", None, True, 5),
    "Amazon México":            ("en_linea", None, True, 3),
    "Cyberpuerta":              ("en_linea", None, True, 4),
    "Ferrepat":                 ("ambas", "Mérida", True, 2),
    "Walmart México":           ("ambas", "Mérida", True, 3),
    "ProCam":                   ("en_linea", None, True, 5),
    "Evans México":             ("ambas", "Mérida", True, 5),
    "Comegasa":                 ("presencial", "Monterrey", None, None),
    "Novusred":                 ("ambas", "Cancún", True, 3),
    "tmsmx.com":                ("en_linea", None, True, 5),
    "Altamira":                 ("en_linea", None, True, 7),
    "bombasumergible.com.mx":   ("en_linea", None, True, 5),
    "Hidroymas":                ("en_linea", None, True, 5),
    "Renovables del Sur":       ("en_linea", None, False, None),
    "Aguaequipos":              ("en_linea", None, True, 5),
    "The Solar Store (EE. UU.)": ("en_linea", None, False, None),
    "solartechmo.com.mx":       ("en_linea", None, True, 5),
}


def upgrade():
    op.add_column("enlace_producto",
                  sa.Column("tipo_tienda", sa.String(length=12), nullable=True),
                  schema="catalogo")
    op.add_column("enlace_producto",
                  sa.Column("plaza", sa.String(length=60), nullable=True),
                  schema="catalogo")
    op.add_column("enlace_producto",
                  sa.Column("envia_peninsula", sa.Boolean(), nullable=True),
                  schema="catalogo")
    op.add_column("enlace_producto",
                  sa.Column("dias_entrega", sa.SmallInteger(), nullable=True),
                  schema="catalogo")
    op.create_check_constraint(
        "ck_enlace_tipo_tienda", "enlace_producto",
        "tipo_tienda IS NULL OR tipo_tienda IN ('presencial','en_linea','ambas')",
        schema="catalogo",
    )
    op.add_column("bomba",
                  sa.Column("nota_stock", sa.String(length=300), nullable=True),
                  schema="catalogo")

    for tienda, (tipo, plaza, envia, dias) in TIENDAS.items():
        op.execute(sa.text("""
            UPDATE catalogo.enlace_producto
               SET tipo_tienda = :tipo, plaza = :plaza,
                   envia_peninsula = :envia, dias_entrega = :dias
             WHERE tienda = :tienda AND tipo_tienda IS NULL
        """).bindparams(tipo=tipo, plaza=plaza, envia=envia,
                        dias=dias, tienda=tienda))

    # Renovables del Sur está en Sevilla: no surte a la península, y eso
    # tiene que constar aunque su bomba siga en el catálogo como
    # referencia técnica.
    op.execute("""
        UPDATE catalogo.bomba b
           SET nota_stock = 'Único enlace es una tienda en España; sin '
                            'proveedor confirmado en México.'
          FROM catalogo.enlace_producto e
         WHERE e.producto_id = b.id AND e.tipo_producto = 'bomba'
           AND e.envia_peninsula IS FALSE
           AND NOT EXISTS (
             SELECT 1 FROM catalogo.enlace_producto o
              WHERE o.producto_id = b.id AND o.tipo_producto = 'bomba'
                AND o.deleted_at IS NULL AND o.envia_peninsula IS TRUE)
    """)


def downgrade():
    op.drop_column("bomba", "nota_stock", schema="catalogo")
    op.drop_constraint("ck_enlace_tipo_tienda", "enlace_producto", schema="catalogo")
    for col in ("dias_entrega", "envia_peninsula", "plaza", "tipo_tienda"):
        op.drop_column("enlace_producto", col, schema="catalogo")
