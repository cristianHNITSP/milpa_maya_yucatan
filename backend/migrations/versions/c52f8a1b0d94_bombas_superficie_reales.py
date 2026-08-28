"""catalogo: reactivar las de superficie y ponerles modelo real

Revision ID: c52f8a1b0d94
Revises: b91e4c7a2f38
Create Date: 2026-08-27 22:00:00.000000

Corrige un error de criterio de la migración a806f2d94b17, que desactivó
las cuatro bombas de superficie por tener el SKU sin confirmar.

Desactivarlas fue equivocarse de problema. Los datos de CONAGUA que
tenemos dicen que **158 de las 369 mediciones de nivel estático están por
debajo de 10 m**, y la mediana del estado es 12.6 m: el 43 % de los pozos
de Yucatán son someros. Para esos, una sumergible de 100 m de carga es
sobredimensionamiento puro — más cara, más grande y más difícil de
reponer que la bomba que el trabajo pide. Un catálogo sin bombas de
superficie no tiene qué ofrecerle a la mitad del estado.

El problema no era que fueran de superficie: era que el SKU estaba sin
confirmar. Así que se confirma.

── Los modelos reales, con ficha ───────────────────────────────────────

    AQUA PAK PET13/1127   1.3 HP · 1x127V · 52 LPM · 40 m · succión 8 m
                          $2,555 (de $3,245, 21% OFF en Aquatienda)
    AQUA PAK FIX15E/3230  1.5 HP · 3x230V · 45 LPM · 40 m · succión 9 m
                          $2,975 (de $3,778, 21% OFF en Aquatienda)
    EVANS 3HME100         1 HP · 127/220V · 168 LPM · 30 m
                          (Bedon, Bricomark, Ferrepat, Tauber, Amazon)

Las dos AQUA PAK sustituyen a "05N-H/111522F" y a "1 HP", que eran
marcadores sin SKU confirmado. La EVANS 3HME100 sustituye a "5 HP", que
era igual de genérico. La cuarta, "EVANS AQUA-7457W", se queda activa
pero sin especificaciones y marcada: no se pudo localizar su ficha, y sin
carga máxima el selector no la propone de todos modos.

── Ojo con qué significa cada límite en una de superficie ──────────────

En estas bombas hay DOS límites y no son el mismo:

  · la SUCCIÓN (8-9 m) es hasta dónde puede chupar el agua hacia arriba
    antes de que la presión atmosférica lo impida. No depende de la
    marca, es física.
  · la CARGA (30-40 m) es cuánto puede empujar el agua después.

`profundidad_max_m` guarda la succión y `carga_max_m` la carga. Meter la
succión en la carga —que fue lo que tentó hacer en la migración
d1f68c05b2ae— las habría excluido de todo proyecto con más de 7 m de
carga, o sea de todos.
"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = 'c52f8a1b0d94'
down_revision = 'b91e4c7a2f38'
branch_labels = None
depends_on = None

# clave vieja -> datos confirmados del modelo real
REEMPLAZOS = {
    "AQUA PAK | 05N-H/111522F": dict(
        clave="AQUA PAK | FIX15E/3230", modelo="FIX15E/3230",
        alimentacion="3 x 230 VAC", tipo_motor="AC trifásico",
        potencia_hp=1.5, caudal=2.70, carga=40.0, succion=9.0,
        precio=2975.00,
        url="https://aquatienda.mx/products/fix15e-3230",
        tienda="Aquatienda.mx",
        obs=" MODELO CONFIRMADO 2026-08-27: motobomba de superficie tipo JET, "
            "1.5 HP, 45 LPM, 40 m de carga, autocebado hasta 9 m. Acero "
            "inoxidable 304, garantía 2 años. Sustituye al SKU 05N-H/111522F, "
            "que nunca se pudo confirmar.",
    ),
    "AQUA PAK | 1 HP": dict(
        clave="AQUA PAK | PET13/1127", modelo="PET13/1127",
        alimentacion="1 x 127 VAC", tipo_motor="AC monofásico",
        potencia_hp=1.3, caudal=3.12, carga=40.0, succion=8.0,
        precio=2555.00,
        url="https://aquatienda.mx/products/pet13-1127",
        tienda="Aquatienda.mx",
        obs=" MODELO CONFIRMADO 2026-08-27: motobomba de superficie tipo JET, "
            "1.3 HP a 127 V, 52 LPM, 40 m de carga, autocebado hasta 8 mca. "
            "Monofásica de 127 V: la más fácil de alimentar con inversor "
            "senoidal en una instalación solar pequeña.",
    ),
    "EVANS | 5 HP": dict(
        clave="EVANS | 3HME100", modelo="3HME100",
        alimentacion="127/220 VAC", tipo_motor="AC monofásico",
        potencia_hp=1.0, caudal=10.08, carga=30.0, succion=7.0,
        precio=None,
        url="https://ferrepat.com/sku/bomba-de-agua-centrifuga-1hp-evans-md3me100-1hp-114x1pul/18466",
        tienda="Ferrepat",
        obs=" MODELO CONFIRMADO 2026-08-27: centrífuga de superficie 1 HP, "
            "168 LPM, 30 m de carga máxima, succión estándar (~7 m, límite "
            "atmosférico). Se consigue en Bedon, Bricomark, Ferrepat, Tauber "
            "y Amazon México: de las de mayor cobertura del catálogo. "
            "Sustituye al SKU genérico 'EVANS 5 HP'.",
    ),
}

PENDIENTE = (
    " REACTIVADA 2026-08-27: sin ficha localizable, se queda sin carga ni "
    "caudal. El selector no la propone mientras no los tenga, pero el "
    "catálogo necesita variedad de superficie —el 43 % de los pozos de "
    "Yucatán están por debajo de 10 m— así que no se retira: se investiga."
)


def upgrade():
    # 1. Deshacer la desactivación de a806f2d94b17.
    op.execute("""
        UPDATE catalogo.bomba SET activo = true
         WHERE tipo_bomba = 'superficie' AND deleted_at IS NULL
    """)

    # 2. Los tres modelos confirmados.
    for vieja, d in REEMPLAZOS.items():
        op.execute(sa.text("""
            UPDATE catalogo.bomba
               SET clave = :clave, modelo = :modelo,
                   alimentacion = :alim, tipo_motor = :motor,
                   potencia_hp = :hp,
                   caudal_max_m3h = :caudal,
                   carga_max_m = :carga,
                   profundidad_max_m = :succion,
                   precio_mxn = COALESCE(:precio, precio_mxn),
                   specs_fuente = :url,
                   specs_verificadas_en = CURRENT_DATE,
                   observaciones = COALESCE(observaciones, '') || :obs
             WHERE clave = :vieja
        """).bindparams(vieja=vieja, **{k: d[k] for k in
                        ("clave", "modelo")},
                        alim=d["alimentacion"], motor=d["tipo_motor"],
                        hp=d["potencia_hp"], caudal=d["caudal"],
                        carga=d["carga"], succion=d["succion"],
                        precio=d["precio"], url=d["url"], obs=d["obs"]))

        op.execute(sa.text("""
            UPDATE catalogo.enlace_producto e
               SET url = :url, tienda = :tienda,
                   precio_mxn = COALESCE(:precio, e.precio_mxn),
                   precio_verificado_en = NOW()
              FROM catalogo.bomba b
             WHERE b.clave = :clave AND e.producto_id = b.id
               AND e.tipo_producto = 'bomba' AND e.deleted_at IS NULL
        """).bindparams(url=d["url"], tienda=d["tienda"],
                        precio=d["precio"], clave=d["clave"]))

    # 3. La que sigue sin ficha, marcada pero viva.
    op.execute(sa.text("""
        UPDATE catalogo.bomba
           SET observaciones = COALESCE(observaciones, '') || :nota
         WHERE clave = 'EVANS | AQUA-7457W'
    """).bindparams(nota=PENDIENTE))


def downgrade():
    for vieja, d in REEMPLAZOS.items():
        op.execute(sa.text(
            "UPDATE catalogo.bomba SET clave = :vieja WHERE clave = :nueva"
        ).bindparams(vieja=vieja, nueva=d["clave"]))
