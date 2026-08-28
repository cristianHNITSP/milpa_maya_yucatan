"""catalogo: se cierran los cuatro huecos — dos con dato, dos con relevo

Revision ID: c04a7e19b358
Revises: b83f60d2a147
Create Date: 2026-08-29 06:00:00.000000

Investigación a fondo de lo que quedaba sin precio o sin ficha.

── 1. Solarever: se desactiva tras revisar siete fuentes ───────────────

Buscado en: el sitio del fabricante (no publica lista), PGI Energy (era
su distribuidor y ya no lista la marca), Tienda Solar, Intercompras,
La Bodega Solar, Acomee y Mercado Libre (bloquea lectura automática).

El único precio localizable es de un artículo del blog de PGI del **21
de noviembre de 2025**: $2,461.59 con IVA para el de 555 W. Es un precio
real y de una fuente seria, pero de un distribuidor que YA NO VENDE la
marca — o sea, exactamente la clase de número que costó caro con los
paneles de PGI: un listado viejo que se lee como si fuera vigente.

Se desactivan los cuatro, con esa referencia anotada por si vuelve a
aparecer. La ficha oficial y las medidas se conservan.

── 2. Un relevo vivo para esa potencia ─────────────────────────────────

Sin los Solarever el catálogo perdía la banda de 545-560 W. Entra un
producto con precio verificado hoy:

  ET Solar Elite Plus PERC ET-M772BH550WW — 550 W, 21.50 %,
  2274 × 1113 × 35 mm, 144 medias celdas, **$2,805.67 con IVA**
  en Tienda Solar. Son $5.10/W, dentro de la banda de los verificados.

── 3. El caudal de la KOLOS4-60-150-11 ─────────────────────────────────

Se encontró la ficha del fabricante (FICHA-KOLOSAL-2022-1.pdf) y de ahí
salieron dos cosas.

La primera: **la nomenclatura del código**, que la ficha explica.

    KOLOS 3 - 35 - 30 - 2
          │   │    │    └─ voltaje: 2=24, 4=48, 7=72, 11=110 Vcd
          │   │    └────── potencia máxima (W): 30 = 300 W
          │   └─────────── CARGA MÁXIMA (m)
          └─────────────── diámetro nominal (pulgadas)

Con eso se detectaron DOS cargas mal capturadas en nuestro catálogo:

    KOLOS3-47-40-4   decía 45 m,  son 47
    KOLOS3-80-60-7   decía 70 m,  son 80

No es cosmético: `carga_alcanza` compara esa columna contra la CDT, así
que una bomba con 10 m de menos se descartaba de propuestas que sí podía
cubrir.

La segunda: la curva sigue siendo una IMAGEN dentro del PDF, no se puede
leer. Pero sus ejes sí: el gráfico de la serie KOLOS4 va de 0 a 120 lpm
y de 0 a 60 m. Hidro Green anuncia el modelo como "100 lpm @ 42 m", que
cae dentro de ese rango y cerca de nuestra CDT de trabajo. Se guarda
**6.0 m³/h** con la fuente diciendo que es el punto de operación que
declara un distribuidor, contrastado contra los ejes del fabricante —
no un valor leído de la curva.

Y lo que sí es de ficha: 1500 W, 110 Vcd (rango 60-135, máx 150),
13.9 A, 55.6 A de arranque, descarga 2" NPT, 8.9 kg, 4000 RPM, arreglo
FV ≥2000 Wp.

── 4. El poliducto de 2", relevado ─────────────────────────────────────

Torke lo quitó (404 en las dos URLs). En su lugar entra una manguera
plana, que es otro producto y hay que decirlo: se aplana cuando se
vacía, va en superficie y aguanta 4 bar, no se entierra.

  Power Hunt ML24ECON50 — 2", rollo 50 m, 4 bar, **$670.00** en
  Ferrepat (de $952, 30 % menos), 4 en existencia, exenta de IVA.

A $13.40/m es lo más barato del catálogo por metro. Para la conducción
del pozo sirve solo si va tendida en superficie; la presión de trabajo
en la parcela (unos 2 bar) le cabe.

── 5. La estructura sigue solo en línea ────────────────────────────────

Buscado mostrador en Mérida y no aparece: CITSolar e Intercompras son
los dos en línea. Se deja como está, con su enlace y su precio en
dólares. Es el único renglón del catálogo sin opción presencial.
"""
from alembic import op
import sqlalchemy as sa

revision = 'c04a7e19b358'
down_revision = 'b83f60d2a147'
branch_labels = None
depends_on = None

URL_ET = "https://tiendasolar.mx/paneles-solares-fotovoltaicos/etsolar-550w-detail.html"
URL_PH = ("https://www.ferrepat.com/sku/"
          "manguera-plana-riego-agricola-2-pulg-power-hunt-ml24econ50-5/19753")
URL_FICHA = "https://biosolarenergy.com.co/wp-content/uploads/FICHA-KOLOSAL-2022-1.pdf"


def upgrade():
    # ── 1. Solarever fuera ────────────────────────────────────────
    op.execute("""
        UPDATE catalogo.panel_solar
           SET activo = false,
               specs_fuente = LEFT(COALESCE(specs_fuente,'') ||
                 ' DESACTIVADO 2026-08-29: sin precio vigente en 7 fuentes. '
                 'Unica referencia, blog PGI 2025-11-21: $2,461.59 el de '
                 '555 W, distribuidor que ya no lo vende. Ver migracion '
                 'c04a7e19b358.', 500)
         WHERE marca = 'Solarever' AND deleted_at IS NULL
    """)

    # ── 2. El relevo de esa banda ─────────────────────────────────
    op.execute(sa.text("""
        INSERT INTO catalogo.panel_solar
            (marca, modelo, potencia_w, eficiencia_pct, largo_mm, ancho_mm,
             espesor_mm, precio_mxn, proveedor, proveedor_url,
             ficha_tecnica_url, specs_fuente, specs_verificadas_en,
             activo, created_at)
        SELECT 'ET Solar', 'ET-M772BH550WW', 550, 21.50, 2274, 1113, 35,
               2805.67, 'Tienda Solar', :url, :url, :f, NOW(), true, NOW()
         WHERE NOT EXISTS (SELECT 1 FROM catalogo.panel_solar
                            WHERE modelo = 'ET-M772BH550WW')
    """).bindparams(url=URL_ET, f=(
        "Ficha Tienda Solar (2026-08-29): Elite Plus PERC, 144 medias "
        "celdas, 21.50 %, 2274x1113x35 mm, Voc 49.90 V, Isc 14.0 A, "
        "$2,805.67 con IVA (base $2,545.98). Entra para cubrir la banda de "
        "545-560 W que dejaron los Solarever.")))
    op.execute(sa.text("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             es_ficha, precio_mxn, created_at, nota)
        SELECT 'panel_solar', p.id, 'Tienda Solar', :url, true, true,
               'manual', 'en_linea', true, 5, 'MXN', true, 2805.67, NOW(),
               'Ficha con precio publico con IVA (2026-08-29).'
          FROM catalogo.panel_solar p WHERE p.modelo = 'ET-M772BH550WW'
    """).bindparams(url=URL_ET))

    # ── 3. La KOLOS4: caudal, specs, y DOS cargas mal capturadas ──
    op.execute(sa.text("""
        UPDATE catalogo.bomba
           SET caudal_max_m3h = 6.0, diametro_descarga_pulg = 2.0,
               ficha_tecnica_url = :ficha, specs_verificadas_en = NOW(),
               specs_fuente = LEFT(COALESCE(specs_fuente,'') || :f, 500)
         WHERE modelo = 'KOLOS4-60-150-11' AND deleted_at IS NULL
    """).bindparams(ficha=URL_FICHA, f=(
        " Ficha FICHA-KOLOSAL-2022 (2026-08-29): 1500 W, 110 Vcd (60-135, "
        "max 150), 13.9 A, arranque 55.6 A, descarga 2\" NPT, 8.9 kg, "
        "4000 RPM, FV >=2000 Wp. CAUDAL 6.0 m3/h = punto que declara Hidro "
        "Green (100 lpm @ 42 m); la curva del PDF es imagen y no se puede "
        "leer, sus ejes van 0-120 lpm y 0-60 m. No es valor leido.")))

    # La nomenclatura del codigo la explica la propia ficha:
    #   KOLOS <diametro> - <carga max m> - <potencia W/10> - <voltaje>
    for modelo, carga in (("KOLOS3-47-40-4", 47.0), ("KOLOS3-80-60-7", 80.0)):
        op.execute(sa.text("""
            UPDATE catalogo.bomba
               SET carga_max_m = :c, profundidad_max_m = :c,
                   specs_fuente = LEFT(COALESCE(specs_fuente,'') || :f, 500)
             WHERE modelo = :m AND deleted_at IS NULL
        """).bindparams(c=carga, m=modelo, f=(
            f" CARGA CORREGIDA a {carga:.0f} m (2026-08-29): el segundo "
            "numero del codigo ES la carga maxima, segun la ficha del "
            "fabricante. Estaba capturada de menos.")))

    # ── 4. Relevo del poliducto de 2" ─────────────────────────────
    op.execute(sa.text("""
        INSERT INTO catalogo.tuberia
            (modelo, marca, material, diametro_nominal_pulg,
             diametro_interior_mm, clase_presion, presion_max_kg_cm2,
             rugosidad_mm, longitud_tramo_m, precio_mxn, proveedor,
             proveedor_url, ficha_tecnica_url, specs_fuente,
             specs_verificadas_en, activo, created_at)
        VALUES ('Manguera plana Power Hunt ML24ECON50', 'Power Hunt',
                'manguera', 2.0, 50.8, '4 bar', 4.08, 0.0015, 50, 670.00,
                'Ferrepat', :url, :url, :f, NOW(), true, NOW())
        ON CONFLICT (modelo) DO NOTHING
    """).bindparams(url=URL_PH, f=(
        "Ficha Ferrepat (2026-08-29): 2\", rollo 50 m, 4 bar maximos, "
        "11.32 kg, exenta de IVA, 4 en existencia. $670.00 (de $952, "
        "30 % menos). ES MANGUERA PLANA, no poliducto: se aplana al "
        "vaciarse, va TENDIDA EN SUPERFICIE y no se entierra. Sustituye al "
        "poliducto de 2\" que Torke retiro.")))
    op.execute(sa.text("""
        INSERT INTO catalogo.enlace_producto
            (tipo_producto, producto_id, tienda, url, principal, activo,
             origen, tipo_tienda, envia_peninsula, dias_entrega, moneda,
             es_ficha, precio_mxn, descuento_pct, descuento_precio_antes_mxn,
             descuento_metodo, created_at, nota)
        SELECT 'tuberia', t.id, 'Ferrepat', :url, true, true, 'manual',
               'ambas', true, 5, 'MXN', true, 670.00, 30, 952.00, 'ficha',
               NOW(), 'Ficha con precio publico, 4 en existencia. Oferta: '
               'de $952 a $670 (2026-08-29).'
          FROM catalogo.tuberia t
         WHERE t.modelo = 'Manguera plana Power Hunt ML24ECON50'
    """).bindparams(url=URL_PH))


def downgrade():
    op.execute("UPDATE catalogo.panel_solar SET activo = true "
               "WHERE marca = 'Solarever'")
    op.execute("""DELETE FROM catalogo.enlace_producto WHERE tipo_producto='panel_solar'
                  AND producto_id IN (SELECT id FROM catalogo.panel_solar
                  WHERE modelo = 'ET-M772BH550WW')""")
    op.execute("DELETE FROM catalogo.panel_solar WHERE modelo = 'ET-M772BH550WW'")
    op.execute("""DELETE FROM catalogo.enlace_producto WHERE tipo_producto='tuberia'
                  AND producto_id IN (SELECT id FROM catalogo.tuberia
                  WHERE modelo = 'Manguera plana Power Hunt ML24ECON50')""")
    op.execute("DELETE FROM catalogo.tuberia "
               "WHERE modelo = 'Manguera plana Power Hunt ML24ECON50'")
    op.execute("UPDATE catalogo.bomba SET caudal_max_m3h = NULL "
               "WHERE modelo = 'KOLOS4-60-150-11'")
    op.execute("UPDATE catalogo.bomba SET carga_max_m = 45, profundidad_max_m = 45 "
               "WHERE modelo = 'KOLOS3-47-40-4'")
    op.execute("UPDATE catalogo.bomba SET carga_max_m = 70, profundidad_max_m = 70 "
               "WHERE modelo = 'KOLOS3-80-60-7'")
