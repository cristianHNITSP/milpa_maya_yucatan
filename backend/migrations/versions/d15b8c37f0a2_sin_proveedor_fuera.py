"""catalogo: lo que nadie vende deja de estar activo

Revision ID: d15b8c37f0a2
Revises: c04a7e19b358
Create Date: 2026-08-29 07:00:00.000000

Seis productos llevaban tiempo marcados como "sin distribuidor mexicano"
pero seguían `activo = true`. La cláusula `se_consigue` ya los excluía de
las propuestas, así que no hacían daño al cálculo — pero sí seguían
apareciendo en el catálogo como si se pudieran comprar, que es
justamente la confusión que el marcado quería evitar.

    Inessa 380 W            ni fabricante ni distribuidor localizable
    SOLARSOL 460 W          idem
    SUN PUMPS SDS SERIES    fabricante de Arizona; el unico enlace que
    SUN PUMPS SDS-T SERIES  tenian apuntaba a un sitio que no las vende
    Sun Pumps PCA-30M1D     y publica un telefono de plantilla
    Victron Phoenix 120 V   sin distribuidor mexicano confirmado

Se desactivan. No se borran: conservan specs, ficha y su historia, y
vuelven con un toggle el día que aparezca quien los surta. El bot los
sigue revisando — `buscar_tiendas_catalogo` no filtra por `activo`.

Es la misma regla que se aplicó a los aspersores genericos y al
poliducto de 2": si no se encuentra dónde comprarlo, deja de ofrecerse.
"""
from alembic import op

revision = 'd15b8c37f0a2'
down_revision = 'c04a7e19b358'
branch_labels = None
depends_on = None

NOTA = (" DESACTIVADO 2026-08-29: sin una sola tienda que lo surta. "
        "Vuelve con un toggle si aparece.")


def upgrade():
    for tabla, tipo in (("bomba", "bomba"), ("panel_solar", "panel_solar"),
                        ("controlador", "controlador")):
        op.execute(f"""
            UPDATE catalogo.{tabla}
               SET activo = false,
                   specs_fuente = LEFT(COALESCE(specs_fuente,'') ||
                                       '{NOTA}', 500)
             WHERE activo AND deleted_at IS NULL
               AND NOT EXISTS (
                 SELECT 1 FROM catalogo.enlace_producto e
                  WHERE e.producto_id = {tabla}.id
                    AND e.tipo_producto = '{tipo}'
                    AND e.deleted_at IS NULL)
        """)


def downgrade():
    # No se reactiva a ciegas: quien deshaga esto tiene que decidir cuales.
    pass
