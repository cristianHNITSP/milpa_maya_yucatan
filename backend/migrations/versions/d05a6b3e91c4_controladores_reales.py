"""catalogo: los cinco controladores genéricos pasan a ser modelos reales

Revision ID: d05a6b3e91c4
Revises: c94b2d7e186f
Create Date: 2026-08-28 05:10:00.000000

Cinco filas de `catalogo.controlador` no eran productos sino categorías:
"Inversor senoidal 127V", "220V", "230V", "VFD solar 230V trifásico" y
"Controlador MPPT 24VDC". Cuatro de ellas SÍ pesan —siete bombas las
referencian por `controlador_id`, y el selector las propone junto con la
bomba— así que no bastaba con marcarlas: había que darles modelo.

── El hallazgo del día: VEIKONG está en Mérida ─────────────────────────

VEIKONG MÉXICO S.A. DE C.V., Periférico de Mérida Lic. Manuel Berzunza
33, C.P. 97288, tel. 999 913 5844, lun-vie 9-18. Vende la serie VFD500-PV
con ficha, manual y certificados descargables, y con precio público.

Es el primer proveedor de electrónica de bombeo con MOSTRADOR EN LA
PENÍNSULA — hasta ahora todo lo de esta categoría era envío desde el
centro del país. Para el criterio 6 (dos caminos para comprarlo) esto
vale más que otro enlace en línea: una falla de variador en plena
temporada de riego se resuelve el mismo día en vez de en cinco.

Nomenclatura de la serie, que hay que leer bien porque el sitio se
contradice entre título y tabla: `20T` = salida TRIFÁSICA 220 V,
`20S` = MONOFÁSICA 220 V, `40T` = trifásica 380-440 V. La escalera de
200-400 VDC (leída 2026-08-27):

    VFD500-20T00075-PV   1 HP  0.75 kW  2.3 A   $ 6 897.66
    VFD500-20T00150-PV   2 HP  1.5  kW  4.0 A   $ 7 177.81
    VFD500-20T00220-PV   3 HP  2.2  kW 10.6 A   $ 7 271.57
    VFD500-20S00400-PV   5 HP  4.0  kW 17.0 A   $10 117.17  (sin stock)

── Qué se hace con cada fila ───────────────────────────────────────────

97  VFD trifásico  → VEIKONG VFD500-20T00220-PV. Es el que mueve la
    ALTAMIRA KOR2. La KOR4.5 pide el escalón de 5 HP, que en 220 V solo
    existe monofásico (20S) y está agotado: queda anotado, no inventado.

94  Senoidal 220V  → VEIKONG como proveedor con su escalera completa.
    No se le fija modelo: las bombas que cuelgan de aquí (AQUA PAK
    MAX15-H, HYUNDAI HYWP1500, 1.5 HP) son monofásicas, y el 20S de esa
    potencia no aparece en el catálogo publicado. Mejor un proveedor con
    teléfono y un pendiente escrito que un modelo supuesto.

98  MPPT 24VDC     → EPEVER Tracer2210AN: 20 A, 12/24 V con
    reconocimiento automático, 100 V máx de campo FV, 260 W a 12 V y
    520 W a 24 V, seguimiento ≥99.5 %, conversión 98 %. Es el modelo
    concreto detrás de lo que decía "EPEVER/Lorentz".

93  Senoidal 127V  → se retira y sus dos bombas (AQUA PAK PET13/1127 e
    IUSA XKS-750PW) pasan al 92, que es EPEVER IP2000-21PLUS: 1600 W,
    120/127 V, ya con tres enlaces verificados. Era la misma cosa escrita
    dos veces, una con nombre y otra sin él.

95  Senoidal 230V  → ninguna bomba lo usa. Se retira.
"""
from alembic import op
import sqlalchemy as sa

revision = 'd05a6b3e91c4'
down_revision = 'c94b2d7e186f'
branch_labels = None
depends_on = None

VEIKONG_TEL = "999 913 5844"
VEIKONG_DIR = ("VEIKONG MEXICO S.A. de C.V. — Periferico de Merida Lic. Manuel "
               "Berzunza 33, C.P. 97288, Merida, Yucatan. Tel. 999 913 5844. "
               "Mostrador en la peninsula.")

URL_97 = ("https://veikongstore.com.mx/products/"
          "inversor-solar-trifasico-3-hp-vfd500-20t00220-pv-200-400-vdc-7-amp")
URL_COL = ("https://veikongstore.com.mx/collections/"
           "inversor-solar-hibrido-para-bombeo-200-400-vdc")
URL_98 = "https://enertik.com/mx/marca/epever/"


def upgrade():
    # 97 — el VFD trifásico, con modelo, precio y ficha.
    op.execute(sa.text("""
        UPDATE catalogo.controlador
           SET marca = 'VEIKONG',
               modelo = 'VFD500-20T00220-PV',
               potencia_max_w = 2200,
               corriente_max_a = 10.6,
               voltaje_entrada_v = '200-400 VDC',
               voltaje_salida_v = '220 VAC',
               fases = '3',
               precio_mxn = 7271.57,
               proveedor = 'VEIKONG Mexico (Merida)',
               proveedor_telefono = :tel,
               proveedor_url = :url,
               ficha_tecnica_url = :url,
               specs_verificadas_en = NOW(),
               specs_fuente = :fuente
         WHERE id = 97
    """).bindparams(
        tel=VEIKONG_TEL, url=URL_97,
        fuente=("Ficha VEIKONG (2026-08-27): 3 HP / 2.2 kW, salida trifasica "
                "220 V. Mueve la ALTAMIRA KOR2. Para la KOR4.5 (4.5 HP) el "
                "escalon de 5 HP solo existe monofasico (VFD500-20S00400-PV) "
                "y el sitio lo da agotado: falta confirmar variador para esa "
                "bomba. " + VEIKONG_DIR)))

    # 94 — proveedor sí, modelo no: el 20S de 1.5 kW no está publicado.
    op.execute(sa.text("""
        UPDATE catalogo.controlador
           SET proveedor = 'VEIKONG Mexico (Merida)',
               proveedor_telefono = :tel,
               proveedor_url = :url,
               voltaje_entrada_v = '200-400 VDC',
               fases = '1',
               specs_fuente = :fuente
         WHERE id = 94
    """).bindparams(
        tel=VEIKONG_TEL, url=URL_COL,
        fuente=("SIN MODELO CONFIRMADO (2026-08-27). Las bombas que cuelgan "
                "de aqui son monofasicas de 1.5 HP; en la serie VFD500-PV la "
                "salida monofasica 220 V es la 20S y solo aparece publicado "
                "el escalon de 5 HP, agotado. Preguntar por el 20S de 1.5 kW. "
                + VEIKONG_DIR)))

    # 98 — el MPPT, con modelo concreto.
    op.execute(sa.text("""
        UPDATE catalogo.controlador
           SET marca = 'EPEVER',
               modelo = 'Tracer2210AN',
               corriente_max_a = 20,
               voltaje_entrada_v = '100 VDC max (campo FV)',
               voltaje_salida_v = '12/24 VDC (auto)',
               potencia_max_w = 520,
               eficiencia_pct = 98.0,
               proveedor = 'Enertik Mexico (distribuidor EPEVER)',
               proveedor_url = :url,
               specs_verificadas_en = NOW(),
               specs_fuente = :fuente
         WHERE id = 98
    """).bindparams(
        url=URL_98,
        fuente=("Ficha EPEVER Tracer-AN (2026-08-27): 20 A, 12/24 V con "
                "reconocimiento automatico, 100 V maximos de campo FV, "
                "260 W a 12 V y 520 W a 24 V, seguimiento >=99.5 %, "
                "conversion 98 %. `potencia_max_w` guarda el caso de 24 V, "
                "que es el que usa la RS2460.")))

    # 93 y 95 — duplicado sin nombre y huérfano. Las bombas del 93 al 92.
    op.execute("UPDATE catalogo.bomba SET controlador_id = '92' "
               "WHERE controlador_id::text = '93'")
    op.execute("UPDATE catalogo.controlador SET deleted_at = NOW(), "
               "activo = false WHERE id IN (93, 95) AND deleted_at IS NULL")

    # Enlaces de compra.
    for cid, tienda, url, tel, tipo, plaza, ficha, nota in [
        (97, 'VEIKONG Mexico', URL_97, VEIKONG_TEL, 'ambas', 'Merida, Yucatan',
         True, 'Ficha, manual y certificados descargables. Precio publico '
               '$7,271.57 (2026-08-27). Mostrador en Merida.'),
        (94, 'VEIKONG Mexico', URL_COL, VEIKONG_TEL, 'ambas', 'Merida, Yucatan',
         False, 'Escalera completa de la serie VFD500-PV 200-400 VDC. '
                'Listado, no ficha: falta el modelo monofasico de 1.5 kW.'),
        (98, 'Enertik Mexico', URL_98, None, 'en_linea', None,
         False, 'Distribuidor EPEVER en Mexico. Listado de marca, no ficha '
                'del Tracer2210AN.'),
    ]:
        op.execute(sa.text("""
            INSERT INTO catalogo.enlace_producto
                (tipo_producto, producto_id, tienda, url, telefono, principal,
                 activo, origen, tipo_tienda, plaza, envia_peninsula,
                 dias_entrega, moneda, es_ficha, created_at, nota)
            VALUES ('controlador', :cid, :tienda, :url, :tel, true, true,
                    'manual', :tipo, :plaza, true, :dias, 'MXN', :ficha,
                    NOW(), :nota)
        """).bindparams(cid=cid, tienda=tienda, url=url, tel=tel, tipo=tipo,
                        plaza=plaza, ficha=ficha, nota=nota,
                        dias=1 if plaza else 7))


def downgrade():
    op.execute("DELETE FROM catalogo.enlace_producto "
               "WHERE tipo_producto = 'controlador' AND producto_id IN (94,97,98)")
    op.execute("UPDATE catalogo.controlador SET deleted_at = NULL, activo = true "
               "WHERE id IN (93, 95)")
    op.execute("UPDATE catalogo.bomba SET controlador_id = '93' "
               "WHERE id IN (192, 202)")
    op.execute("""
        UPDATE catalogo.controlador SET marca = NULL,
               modelo = 'VFD solar 230V trifásico', potencia_max_w = NULL,
               corriente_max_a = NULL, voltaje_entrada_v = NULL,
               voltaje_salida_v = '230 VAC 3φ', fases = NULL, precio_mxn = NULL,
               proveedor = NULL, proveedor_telefono = NULL, proveedor_url = NULL,
               ficha_tecnica_url = NULL, specs_verificadas_en = NULL,
               specs_fuente = NULL
         WHERE id = 97
    """)
    op.execute("""
        UPDATE catalogo.controlador SET marca = 'EPEVER/Lorentz',
               modelo = 'Controlador MPPT 24VDC', corriente_max_a = NULL,
               voltaje_entrada_v = NULL, voltaje_salida_v = '24 VDC',
               potencia_max_w = NULL, eficiencia_pct = NULL, proveedor = NULL,
               proveedor_url = NULL, specs_verificadas_en = NULL,
               specs_fuente = NULL
         WHERE id = 98
    """)
    op.execute("UPDATE catalogo.controlador SET proveedor = NULL, "
               "proveedor_telefono = NULL, proveedor_url = NULL, "
               "voltaje_entrada_v = NULL, fases = NULL, specs_fuente = NULL "
               "WHERE id = 94")
