"""parcelas: la fracción mojada se mide, no se elige. Y tres datos de catálogo.

Revision ID: a15c8e3f7902
Revises: f83b1d02c7e4
Create Date: 2026-08-28 17:00:00.000000

── 1. La fracción mojada deja de ser un número suelto ──────────────────

`parcela.fraccion_riego` existe desde la fase 3 y está en 1.0 en todas.
Es el parámetro que reconcilia nuestro modelo con el informe de
Valladolid: con 0.616 el escenario neutro daría exactamente sus 14 m³/día.

Justamente por eso no se puede fijar a dedo. Un número que se elige para
que cuadre un resultado no es un supuesto, es un ajuste — y quedaría
escondido dentro de un solo campo sin decir de dónde salió.

En goteo la fracción tiene una definición física simple: qué parte de la
superficie se moja de verdad.

    fw = ancho de la banda húmeda / separación entre cintas

Los dos son medibles con una cinta métrica en la parcela. Así que se
guardan ESOS dos, y `fraccion_riego` se calcula. Deja de ser una
perilla y pasa a ser una consecuencia de cómo está sembrada la milpa.

Lo que esto permite preguntar en campo, que antes no se podía: el
informe implica una fracción de 0.532. Con una banda húmeda de 0.40 m
—lo típico de una cinta de bajo caudal en suelo kárstico, que drena
rápido y ensancha poco— eso significa cintas cada 0.75 m. Es una
afirmación verificable: se va a la parcela y se mide. Si las cintas
están cada 1.20 m la fracción real sería 0.33 y el informe estaría
sobrestimando; si están cada 0.60 m sería 0.67 y estaría subestimando.

Ningún valor se fija en esta migración. Las columnas entran vacías y
`fraccion_riego` sigue en 1.0 —reposición total, el comportamiento de
hoy— hasta que alguien mida.

── 2. Tres datos de catálogo confirmados ───────────────────────────────

VEIKONG VFD500-20T00150-PV: el inversor monofásico de 220 V que faltaba
para las bombas de 1.5 HP. 2 HP / 1.5 kW, 200-400 VDC, 4 A, $7,177.81,
7 en existencia (veikongstore.com.mx, 2026-08-28). Cierra el
controlador 94, que llevaba desde su alta sin modelo.

KOLOS4-60-150-11: la bomba que el proyecto de Valladolid instaló de
verdad y que el plan pedía dar de alta desde la fase 6. Tienda Solar la
lista como KS4-60-150-11 a $11,882.13.

Y una corrección de precio: la KOLOS3-47-40-4 estaba a $10,436.98 y
Tienda Solar la tiene a $8,248.75 — 21 % menos. Se añade el enlace; el
precio del producto no se pisa, que para eso está la comparación entre
tiendas.
"""
from alembic import op
import sqlalchemy as sa

revision = 'a15c8e3f7902'
down_revision = 'f83b1d02c7e4'
branch_labels = None
depends_on = None


def upgrade():
    # ── Geometría del riego, para que la fracción se calcule ──────
    op.add_column("parcela", sa.Column("separacion_cintas_m", sa.Numeric(5, 3)),
                  schema="parcelas")
    op.add_column("parcela", sa.Column("ancho_mojado_m", sa.Numeric(5, 3)),
                  schema="parcelas")

    # ── El inversor que faltaba ───────────────────────────────────
    op.execute(sa.text("""
        UPDATE catalogo.controlador
           SET marca = 'VEIKONG',
               modelo = 'VFD500-20T00150-PV',
               potencia_max_w = 1500,
               corriente_max_a = 4.0,
               voltaje_entrada_v = '200-400 VDC',
               voltaje_salida_v = '220 VAC',
               fases = '1',
               precio_mxn = 7177.81,
               proveedor = 'VEIKONG Mexico (Merida)',
               proveedor_telefono = '999 913 5844',
               proveedor_url = :url,
               ficha_tecnica_url = :url,
               specs_verificadas_en = NOW(),
               specs_fuente = :fuente
         WHERE id = 94
    """).bindparams(
        url=("https://veikongstore.com.mx/products/"
             "inversor-solar-trifasico-2-hp-vfd500-20t00150-pv-200-400-vdc-4-amp"),
        fuente=("Ficha VEIKONG (2026-08-28): 2 HP / 1.5 kW, salida MONOFASICA "
                "220 V, 200-400 VDC, 4 A, 7 en existencia. Es el escalon que "
                "mueve las bombas de 1.5 HP (AQUA PAK MAX15-H, HYUNDAI "
                "HYWP1500). Mostrador en Merida.")))
    op.execute(sa.text("""
        UPDATE catalogo.enlace_producto
           SET url = :url, es_ficha = true, precio_mxn = 7177.81,
               dias_entrega = 1, plaza = 'Merida, Yucatan',
               nota = 'Ficha con precio publico y existencias (2026-08-28).'
         WHERE tipo_producto = 'controlador' AND producto_id = 94
    """).bindparams(url=("https://veikongstore.com.mx/products/"
                         "inversor-solar-trifasico-2-hp-vfd500-20t00150-pv-200-400-vdc-4-amp")))

    # ── La bomba del proyecto ─────────────────────────────────────
    # `controlador_id` va en NULL y no en el `101` que traía esto
    # originalmente: ese número era el id de un controlador en la base
    # donde se escribió la migración, no una referencia reproducible —
    # en una base sembrada desde cero (`flask seed-db`, que borra y
    # reinserta el catálogo) ese id no tiene por qué existir, y de hecho
    # no existe: revienta con ForeignKeyViolation. Nullable a propósito en
    # el modelo (ver Bomba.controlador_id, ondelete=SET NULL) — mejor sin
    # controlador asignado que asignarle uno adivinado.
    op.execute(sa.text("""
        INSERT INTO catalogo.bomba
            (clave, marca, modelo, tipo_bomba, tipo_motor, potencia_hp, carga_max_m,
             profundidad_max_m, fv_min_kwp, fv_max_kwp, precio_mxn, proveedor,
             proveedor_url, activo, created_at, updated_at, specs_fuente,
             specs_verificadas_en, alimentacion, controlador_id)
        SELECT 'KOLOSAL | KOLOS4-60-150-11', 'KOLOSAL', 'KOLOS4-60-150-11',
               'sumergible', 'DC brushless', 2.0, 60.0,
               60.0, 2.00, 3.00, 11882.13, 'Tienda Solar', :url, true, NOW(),
               NOW(), :fuente, NOW(), '110 VDC', NULL
         WHERE NOT EXISTS (SELECT 1 FROM catalogo.bomba
                            WHERE modelo = 'KOLOS4-60-150-11')
    """).bindparams(
        url="https://www.tiendasolar.mx/menu-tienda/bombas-kolosal.html",
        fuente=("La bomba que el proyecto de Valladolid instalo. Ficha Connera "
                "Kolosal: 1500 W, 110 VDC (rango 60-135), 13.9 A, 4\" con "
                "descarga 2\", carga 10-60 m, arreglo FV minimo >=2000 Wp. "
                "Tienda Solar la lista como KS4-60-150-11 a $11,882.13 "
                "(2026-08-28). CAUDAL POR CONFIRMAR: la ficha del fabricante "
                "no publica la curva; un distribuidor la anuncia a 100 LPM a "
                "42 m, sin confirmar.")))

    # ── Otra tienda para la KOLOS3-47-40-4, 21 % mas barata ───────
    op.execute(sa.text("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             es_ficha, precio_mxn, created_at, nota)
        SELECT 'bomba', b.id, 'Tienda Solar', :url, false, true, 'manual',
               'en_linea', true, 5, 'MXN', false, 8248.75, NOW(), :nota
          FROM catalogo.bomba b
         WHERE b.modelo = 'KOLOS3-47-40-4' AND b.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM catalogo.enlace_producto e
              WHERE e.tipo_producto = 'bomba' AND e.producto_id = b.id
                AND e.tienda = 'Tienda Solar')
    """).bindparams(
        url="https://www.tiendasolar.mx/menu-tienda/bombas-kolosal.html",
        nota=("Listado de la serie Kolosal con precios (2026-08-28). "
              "$8,248.75 contra los $10,436.98 que traia el producto: 21 % "
              "menos. No es ficha por modelo, es la lista de la serie.")))


def downgrade():
    op.execute("DELETE FROM catalogo.enlace_producto "
               "WHERE tienda = 'Tienda Solar' AND tipo_producto = 'bomba'")
    op.execute("DELETE FROM catalogo.bomba WHERE modelo = 'KOLOS4-60-150-11'")
    op.drop_column("parcela", "ancho_mojado_m", schema="parcelas")
    op.drop_column("parcela", "separacion_cintas_m", schema="parcelas")
