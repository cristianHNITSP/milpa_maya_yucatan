"""catalogo: tuberías como producto, y los paneles con sus medidas

Revision ID: e92c5a71f80d
Revises: d71a4e0c85b3
Create Date: 2026-08-28 13:00:00.000000

Dos huecos que salieron de la misma auditoría.

── 1. La tubería no existía como producto ──────────────────────────────

El motor calculaba fricción con Darcy-Weisbach sobre una conducción de
24 m y 2" que estaba escrita en el código. Ya se movió a
`calculos.parametro`, pero seguía sin ser algo que se pudiera COMPRAR:
sin marca, sin precio, sin proveedor y sin ficha, a diferencia de las
bombas, los paneles y los controladores.

`catalogo.tuberia` la pone al mismo nivel que los demás, con el mismo
patrón completo: enlaces de compra, soft delete, versionado, riesgo de
stock, contador de visitas agotado y campos de ficha.

El caudal NO se guarda. Una tubería no tiene caudal máximo: tiene un
diámetro interior, y el caudal sale de qué velocidad se acepte dentro.
Guardarlo sería meter otra constante justo después de haber sacado tres.
Se guarda `diametro_interior_mm` —el dato físico, que además no aparece
en el nombre comercial: un tubo de 2" no mide 50.8 mm por dentro— y el
caudal se deriva con `velocidad_max_m_s`, que entra como parámetro de
escenario:

    neutro    1.5 m/s   prudente; por encima el golpe de ariete cuenta
    estudio   2.0 m/s   el límite alto de la literatura de riego

── 2. Los paneles no tenían medidas ────────────────────────────────────

Se puede calcular cuántos paneles hacen falta pero no cuánta superficie
ocupan ni cuánta estructura piden. El costo de montaje entró como un
peso por módulo, que sirve para comparar alternativas pero no para
cotizar: no es lo mismo montar un módulo de 1.6 m² que uno de 2.6 m².

Se añaden largo, ancho, espesor y peso, y el área queda derivada. Las
medidas cargadas son las de las fichas ya verificadas en este catálogo.

── Precios que SÍ se verificaron ───────────────────────────────────────

    PVC hidráulico RD-26 1"  (25 mm)   $133.13 / 6 m   Cresco, Bedon
    PVC hidráulico RD-26 2"  (51 mm)   $277.92 / 6 m   Casa Myers

$22.19 y $46.32 por metro: coherentes entre sí y con el mercado. Se
descartó a propósito la lista de otro distribuidor cuyos precios no eran
monótonos con el diámetro ($2,957 el de 1½" contra $1,411 el de 2"):
son precios de bulto o mal leídos, y cargarlos habría repetido el
problema de los paneles con precio de listado viejo.

Los diámetros que no traen precio quedan con sus medidas y su clase de
presión —que son de norma y no cambian— y `precio_mxn` en NULL, para que
el bot los complete. Un hueco declarado es mejor entrada que un número
inventado.
"""
from alembic import op
import sqlalchemy as sa

revision = 'e92c5a71f80d'
down_revision = 'd71a4e0c85b3'
branch_labels = None
depends_on = None

# Diámetro interior real de PVC RD-26 (serie inglesa). El nominal es el
# nombre comercial; el interior es el que entra en Darcy.
# (modelo, marca, material, nom_pulg, int_mm, clase, kg/cm2, tramo,
#  precio, proveedor, url, fuente)
TUBERIAS = [
    ("Tubo PVC hidraulico RD-26 1\"", "Cresco", "pvc", 1.0, 25.0, "RD-26", 11.1,
     6, 133.13, "Bedon", "https://bedon.mx/producto/tubo-pvc-hidraulico-rd-26-x-6-metros-de-1/",
     "Ficha Bedon (2026-08-28): 25 mm, 11.1 kg/cm2, tramo 6 m, 2.5 kg."),
    ("Tubo PVC hidraulico RD-26 1-1/4\"", "Cresco", "pvc", 1.25, 31.75, "RD-26", 11.2,
     6, None, None, None,
     "Medidas de norma (serie inglesa RD-26). PRECIO POR VERIFICAR."),
    ("Tubo PVC hidraulico RD-26 1-1/2\"", "Cresco", "pvc", 1.5, 38.1, "RD-26", 11.2,
     6, None, None, None,
     "Medidas de norma (serie inglesa RD-26). PRECIO POR VERIFICAR."),
    ("Tubo PVC hidraulico RD-26 2\"", "Amanco", "pvc", 2.0, 51.0, "RD-26", 11.2,
     6, 277.92, "Casa Myers", "https://www.casamyers.com.mx/tubo-pvc-hidra-rd-26-2-x-6mts-160-20",
     "Ficha Casa Myers (2026-08-28): 51 mm interior, tramo 6 m, IVA incluido. "
     "Es el diametro que usa el informe de Valladolid."),
    ("Tubo PVC hidraulico RD-26 3\"", "Amanco", "pvc", 3.0, 76.2, "RD-26", 11.2,
     6, None, None, None,
     "Medidas de norma (serie inglesa RD-26). PRECIO POR VERIFICAR."),
    ("Tubo PVC hidraulico RD-26 4\"", "Amanco", "pvc", 4.0, 101.6, "RD-26", 11.2,
     6, None, None, None,
     "Medidas de norma (serie inglesa RD-26). PRECIO POR VERIFICAR."),
    ("Poliducto reforzado 1\" rollo 100 m", None, "poliducto", 1.0, 25.4, "100 PSI", 7.0,
     100, None, "Hydro Environment",
     "https://hydroenv.com.mx/producto/rollo-de-manguera-o-poliducto-de-1-pulgada-de-100-m/",
     "Polietileno, 25.4 mm interior, 100 PSI maximos. PRECIO POR VERIFICAR."),
    ("Poliducto reforzado 2\" rollo 50 m", None, "poliducto", 2.0, 50.8, "125 PSI", 8.8,
     50, None, "Hydro Environment",
     "https://hydroenv.com.mx/producto/rollo-de-manguera-o-poliducto-de-2-pulgadas-de-50-m/",
     "Polietileno, 50.8 mm interior, 125 PSI maximos. PRECIO POR VERIFICAR. "
     "Torke lo lista a $3,539 el rollo de 50 m pero agotado."),
]

# Medidas de ficha de los paneles ya verificados en este catálogo.
# (marca, potencia_w, largo_mm, ancho_mm, espesor_mm, peso_kg, fuente)
PANELES = [
    ("Solarever", 545, 2278, 1134, 35, 27.5, "Ficha SOLAREVER-MONO-182-545560W"),
    ("Solarever", 550, 2278, 1134, 35, 27.5, "Ficha SOLAREVER-MONO-182-545560W"),
    ("Solarever", 555, 2278, 1134, 35, 27.5, "Ficha SOLAREVER-MONO-182-545560W"),
    ("Solarever", 560, 2278, 1134, 35, 27.5, "Ficha SOLAREVER-MONO-182-545560W"),
]


def upgrade():
    op.create_table(
        "tuberia",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("marca", sa.String(100)),
        sa.Column("modelo", sa.String(200), nullable=False, unique=True),
        sa.Column("material", sa.String(20), nullable=False),
        sa.Column("diametro_nominal_pulg", sa.Numeric(5, 2)),
        sa.Column("diametro_interior_mm", sa.Numeric(6, 2), nullable=False),
        sa.Column("clase_presion", sa.String(30)),
        sa.Column("presion_max_kg_cm2", sa.Numeric(5, 2)),
        sa.Column("rugosidad_mm", sa.Numeric(6, 4)),
        sa.Column("longitud_tramo_m", sa.Numeric(7, 2), nullable=False,
                  server_default="6"),
        sa.Column("precio_mxn", sa.Numeric(10, 2)),
        sa.Column("proveedor", sa.String(200)),
        sa.Column("proveedor_telefono", sa.String(50)),
        sa.Column("proveedor_url", sa.String(500)),
        sa.Column("riesgo_stock", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("visitas_agotado", sa.SmallInteger, nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean, nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False,
                  server_default=sa.text("NOW()")),
        sa.Column("ficha_tecnica_url", sa.String(500)),
        sa.Column("garantia_anios", sa.Integer),
        sa.Column("specs_fuente", sa.String(500)),
        sa.Column("specs_verificadas_en", sa.DateTime(timezone=True)),
        sa.Column("descontinuado", sa.Boolean, nullable=False, server_default="false"),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("material IN ('pvc','pead','poliducto','manguera','cinta_goteo')",
                           name="ck_tuberia_material"),
        sa.CheckConstraint("diametro_interior_mm > 0", name="ck_tuberia_diametro"),
        sa.CheckConstraint("longitud_tramo_m > 0", name="ck_tuberia_tramo"),
        schema="catalogo",
    )
    for col in ("marca", "material", "activo", "deleted_at"):
        op.create_index(f"ix_tuberia_{col}", "tuberia", [col], schema="catalogo")

    # PVC y PEAD son tuberías lisas: 0.0015 mm de rugosidad absoluta. Es
    # justo la hipótesis con la que el informe justifica usar Churchill.
    for (modelo, marca, material, nom, interior, clase, presion, tramo,
         precio, prov, url, fuente) in TUBERIAS:
        op.execute(sa.text("""
            INSERT INTO catalogo.tuberia
                (modelo, marca, material, diametro_nominal_pulg,
                 diametro_interior_mm, clase_presion, presion_max_kg_cm2,
                 rugosidad_mm, longitud_tramo_m, precio_mxn, proveedor,
                 proveedor_url, ficha_tecnica_url, specs_fuente,
                 specs_verificadas_en, activo, created_at)
            VALUES (:m, :ma, :mat, :nom, :int, :cl, :pr, 0.0015, :tr, :pre,
                    :prov, :url, :url, :f,
                    CASE WHEN :pre IS NULL THEN NULL ELSE NOW() END, true, NOW())
        """).bindparams(m=modelo, ma=marca, mat=material, nom=nom, int=interior,
                        cl=clase, pr=presion, tr=tramo, pre=precio, prov=prov,
                        url=url, f=fuente))

    # Las tres tablas que cuelgan de un producto llevan el mismo
    # CheckConstraint sobre `tipo_producto`, con los tres tipos que había.
    # Sin ampliarlas, un enlace o una version de tuberia no entra.
    for tabla, restr in (("enlace_producto", "ck_enlace_producto_tipo_producto"),
                         ("historial_precio", "ck_historial_precio_tipo_producto"),
                         ("version_producto", "ck_version_producto_tipo_producto")):
        op.drop_constraint(restr, tabla, schema="catalogo", type_="check")
        op.create_check_constraint(
            restr, tabla,
            "tipo_producto IN ('bomba','panel_solar','controlador','tuberia')",
            schema="catalogo")

    # Enlace de compra para los dos que tienen precio verificado.
    op.execute("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             es_ficha, precio_mxn, created_at, nota)
        SELECT 'tuberia', t.id, t.proveedor, t.proveedor_url, true, true,
               'manual', 'ambas', true, 3, 'MXN', true, t.precio_mxn, NOW(),
               'Ficha del proveedor con precio publico (2026-08-28).'
          FROM catalogo.tuberia t
         WHERE t.precio_mxn IS NOT NULL AND t.proveedor_url IS NOT NULL
    """)

    # ── Paneles: sus medidas ──────────────────────────────────────
    # Las columnas (largo_mm, ancho_mm, espesor_mm, peso_kg) ya las creó
    # c2f8b34e7a91 (campos de ficha técnica) — aquí solo se CARGAN los
    # valores reales para los paneles ya verificados. Volver a
    # `add_column`-earlas revienta con DuplicateColumn: c2f8b34e7a91 es
    # ancestro de esta migración en la cadena de Alembic.
    for marca, pot, largo, ancho, esp, peso, fuente in PANELES:
        op.execute(sa.text("""
            UPDATE catalogo.panel_solar
               SET largo_mm = :l, ancho_mm = :a, espesor_mm = :e, peso_kg = :p
             WHERE marca = :m AND potencia_w = :w AND deleted_at IS NULL
        """).bindparams(l=largo, a=ancho, e=esp, p=peso, m=marca, w=pot))

    # Velocidad máxima admisible en la conducción, por escenario.
    for escenario, valor in (("neutro", 1.5), ("estudio", 2.0)):
        op.execute(sa.text("""
            INSERT INTO calculos.parametro
                (clave, escenario, valor, unidad, fuente, descripcion, actualizado_en)
            VALUES ('velocidad_max_m_s', :e, :v, 'm/s', :f, :d, NOW())
            ON CONFLICT (clave, escenario) DO UPDATE SET valor = EXCLUDED.valor
        """).bindparams(e=escenario, v=valor,
            f="Literatura de riego: 0.6-2.0 m/s en conduccion; sobre 1.5 el "
              "golpe de ariete deja de ser despreciable.",
            d="Velocidad maxima admisible dentro de la tuberia. Con ella se "
              "deriva que caudal admite cada diametro; NO se guarda un caudal "
              "por tubo porque no es propiedad del tubo sino una decision."))


def downgrade():
    op.execute("DELETE FROM calculos.parametro WHERE clave = 'velocidad_max_m_s'")
    for tabla in ("enlace_producto", "historial_precio", "version_producto"):
        op.execute(f"DELETE FROM catalogo.{tabla} WHERE tipo_producto = 'tuberia'")
    for tabla, restr in (("enlace_producto", "ck_enlace_producto_tipo_producto"),
                         ("historial_precio", "ck_historial_precio_tipo_producto"),
                         ("version_producto", "ck_version_producto_tipo_producto")):
        op.drop_constraint(restr, tabla, schema="catalogo", type_="check")
        op.create_check_constraint(
            restr, tabla,
            "tipo_producto IN ('bomba','panel_solar','controlador')",
            schema="catalogo")
    for marca, pot, largo, ancho, esp, peso, fuente in PANELES:
        op.execute(sa.text("""
            UPDATE catalogo.panel_solar
               SET largo_mm = NULL, ancho_mm = NULL, espesor_mm = NULL, peso_kg = NULL
             WHERE marca = :m AND potencia_w = :w AND deleted_at IS NULL
        """).bindparams(m=marca, w=pot))
    op.drop_table("tuberia", schema="catalogo")
