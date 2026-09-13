"""Reparar los precios de producto tomados de un enlace en otra moneda.

El `precio_mxn` de un producto es un DERIVADO: el más barato de sus enlaces
activos con precio. Los dos sitios que lo recalculan —`_sincronizar_precio`
en catalogo/routes.py y la rutina `verificar_precios_catalogo` en tasks.py—
hacían `min(e.precio_mxn ...)` sin mirar `e.moneda`.

Un enlace en dólares guarda el número SIN convertir en esa columna: el riel
Aluminex NXT-RX-4200 se publica a $36.00 USD y ahí quedaban 36. Por ser el
más chico ganaba el `min` y el catálogo pasaba a publicar 36 PESOS como
precio de un riel de aluminio de 4.20 m.

De ahí bajaba al presupuesto. `calculos/tuberia.py::estructura` leía
`precio_mxn or precio_referencia_mxn`, y ese `or` funcionaba solo mientras
la columna estuviera vacía: en cuanto la rutina la rellenó, la estructura de
montaje pasó de $1,497 a $36 y el total de una propuesta cayó $1,461 sin que
nada del catálogo hubiera cambiado de verdad. Dos lecturas del mismo
proyecto hechas antes y después de la rutina no coincidían.

El código ya está corregido (la guarda `enlace_en_pesos` vive en
catalogo/models.py y la usan los tres consumidores). Esto repara las filas
que quedaron escritas con el valor malo.

Qué hace, por fila: si el `precio_mxn` del producto coincide con el de algún
enlace que NO consta en pesos, se reemplaza por el mínimo de los que SÍ. Si
no queda ninguno en pesos se pone a NULL — un precio que no se puede sumar
no es un precio barato, es un dato que falta, y así lo dice.

NO se convierte nada con un tipo de cambio: nadie fijó uno, y uno de hoy
cambiaría el catálogo cada mañana sin que se hubiera tocado.

Al escribir esta migración había UN producto afectado (tuberia#14, el riel),
pero la consulta recorre las cuatro tablas: la rutina corre sola cada noche
y cualquier producto con un enlace en dólares podía caer igual.

Revision ID: a2c6d81f3e75
Revises: a4d8f21c9be7
"""
import sqlalchemy as sa
from alembic import op

revision = "a2c6d81f3e75"
down_revision = "a4d8f21c9be7"
branch_labels = None
depends_on = None

# tabla del producto -> valor de `enlace_producto.tipo_producto`
TABLAS = {
    "catalogo.bomba": "bomba",
    "catalogo.panel_solar": "panel",
    "catalogo.controlador": "controlador",
    "catalogo.tuberia": "tuberia",
}

# Un enlace "consta en pesos" si su moneda es MXN o si trae el tipo de
# cambio con el que se convirtió. Misma regla que `enlace_en_pesos` en
# app/catalogo/models.py — si una cambia, la otra tiene que cambiar.
EN_PESOS = "(COALESCE(e.moneda, 'MXN') = 'MXN' OR e.tipo_cambio IS NOT NULL)"


def upgrade():
    conn = op.get_bind()
    for tabla, tipo in TABLAS.items():
        conn.execute(sa.text(f"""
            WITH afectados AS (
                SELECT p.id,
                       -- El mínimo de los que SÍ constan en pesos. NULL si
                       -- no hay ninguno: la fila se queda sin precio, que
                       -- es la verdad.
                       (SELECT MIN(e.precio_mxn)
                          FROM catalogo.enlace_producto e
                         WHERE e.tipo_producto = :tipo
                           AND e.producto_id = p.id
                           AND e.activo IS TRUE
                           AND e.precio_mxn IS NOT NULL
                           AND {EN_PESOS}) AS bueno
                  FROM {tabla} p
                 WHERE p.precio_mxn IS NOT NULL
                   -- Su precio salió de un enlace que no consta en pesos...
                   AND EXISTS (SELECT 1 FROM catalogo.enlace_producto e
                                WHERE e.tipo_producto = :tipo
                                  AND e.producto_id = p.id
                                  AND e.activo IS TRUE
                                  AND e.precio_mxn = p.precio_mxn
                                  AND NOT {EN_PESOS})
                   -- ...y no de uno que sí (dos tiendas al mismo precio,
                   -- una en cada moneda: no hay nada que reparar).
                   AND NOT EXISTS (SELECT 1 FROM catalogo.enlace_producto e
                                    WHERE e.tipo_producto = :tipo
                                      AND e.producto_id = p.id
                                      AND e.activo IS TRUE
                                      AND e.precio_mxn = p.precio_mxn
                                      AND {EN_PESOS})
            )
            UPDATE {tabla} p
               SET precio_mxn = a.bueno
              FROM afectados a
             WHERE p.id = a.id
        """), {"tipo": tipo})


def downgrade():
    # No se deshace: volver a poner un precio en dólares en la columna de
    # pesos sería reintroducir el defecto a propósito, y el valor viejo no
    # se guardó en ningún sitio porque era el mismo del enlace, que sigue
    # ahí con su moneda.
    pass
