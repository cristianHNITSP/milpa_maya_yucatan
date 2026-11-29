"""`puntaje_pagina_producto`: la ficha de un producto suma, un listado no."""
from bs4 import BeautifulSoup

from app.scraping.extractor import (
    enlaces_relacionados, nombre_marca_desde_jsonld, parece_perfil_metalico_con_precio,
    puntaje_pagina_producto, url_es_ficha,
)

_HTML_FICHA_JSONLD = """
<html><head>
<script type="application/ld+json">
{"@type": "Product", "name": "Bomba X", "offers": {"@type": "Offer", "price": "4999", "priceCurrency": "MXN"}}
</script>
</head><body><button class="add-to-cart">Agregar al carrito</button></body></html>
"""

_HTML_BLOG_CON_PRECIO_SUELTO = """
<html><head><title>Guia de bombas solares</title></head>
<body><p>Estas son buenas opciones y algunas cuestan desde $4,999 en tiendas locales.</p></body></html>
"""

_HTML_TIENDA_SIN_JSONLD = """
<html><body>
<h1>Bomba solar 1 HP</h1>
<button class="btn-comprar">Agregar a mi carrito</button>
</body></html>
"""


def test_ficha_con_jsonld_boton_y_url_de_producto_suma_maximo():
    assert puntaje_pagina_producto(
        _HTML_FICHA_JSONLD, "https://tienda.mx/producto/bomba-x") == 4


def test_blog_sin_estructura_ni_boton_solo_suma_por_la_url():
    # Sin JSON-LD ni botón de compra: la única señal posible es la forma de
    # la URL, y una URL de blog no tiene marca de listado/búsqueda, así que
    # el puntaje queda en 1 (no en 0) — la señal fuerte que SÍ falta es la
    # estructural, que es lo que el umbral en `busqueda_abierta.py` exige
    # cuando no hay precio detectado (`puntaje >= 2`).
    assert puntaje_pagina_producto(
        _HTML_BLOG_CON_PRECIO_SUELTO, "https://blog.mx/guia-bombas-solares") == 1


def test_tienda_chica_sin_jsonld_pero_con_boton_y_url_de_ficha_pasa_el_umbral():
    puntaje = puntaje_pagina_producto(
        _HTML_TIENDA_SIN_JSONLD, "https://tiendachica.mx/producto/bomba-solar-1hp")
    assert puntaje >= 2


def test_url_de_listado_no_es_ficha():
    assert url_es_ficha("https://tienda.mx/collections/bombas-solares") is False


def test_url_de_busqueda_no_es_ficha():
    assert url_es_ficha("https://tienda.mx/s?q=bomba+solar") is False


def test_url_de_producto_es_ficha():
    assert url_es_ficha("https://tienda.mx/producto/bomba-solar-1hp") is True


def test_nombre_marca_desde_jsonld_con_brand_objeto():
    soup = BeautifulSoup(_HTML_FICHA_JSONLD, "lxml")
    marca, nombre = nombre_marca_desde_jsonld(soup)
    assert marca is None  # este fixture no trae "brand", solo offers/price
    assert nombre == "Bomba X"


def test_nombre_marca_desde_jsonld_con_brand_texto_plano():
    html = """
    <script type="application/ld+json">
    {"@type": "Product", "name": "Panel 550W", "brand": "Jinko"}
    </script>
    """
    marca, nombre = nombre_marca_desde_jsonld(BeautifulSoup(html, "lxml"))
    assert marca == "Jinko"
    assert nombre == "Panel 550W"


def test_nombre_marca_desde_jsonld_con_brand_en_lista():
    # Así lo publica mundoriego.es: antes quedaba "[{'@type': 'Brand', ...}]" como marca.
    html = """
    <script type="application/ld+json">
    {"@type": "Product", "name": "Tubería PE 100 ø25mm",
     "brand": [{"@type": "Brand", "name": "CAUDAL"}]}
    </script>"""
    assert nombre_marca_desde_jsonld(BeautifulSoup(html, "lxml")) == ("CAUDAL", "Tubería PE 100 ø25mm")


def test_nombre_marca_desde_jsonld_sin_product_devuelve_nada():
    html = '<script type="application/ld+json">{"@type": "WebPage"}</script>'
    assert nombre_marca_desde_jsonld(BeautifulSoup(html, "lxml")) == (None, None)


def test_enlaces_relacionados_desde_jsonld():
    html = """
    <script type="application/ld+json">
    {"@type": "Product", "name": "Bomba X",
     "isRelatedTo": [{"@type": "Product", "url": "https://tienda.mx/producto/bomba-y"}]}
    </script>
    """
    assert enlaces_relacionados(html, "https://tienda.mx/producto/bomba-x") == [
        "https://tienda.mx/producto/bomba-y",
    ]


def test_enlaces_relacionados_desde_seccion_por_clase():
    html = """
    <html><body>
    <div class="productos-relacionados">
        <a href="/producto/panel-y">Panel Y</a>
        <a href="/producto/panel-z">Panel Z</a>
    </div>
    <div class="otra-cosa"><a href="/no-deberia-salir">no</a></div>
    </body></html>
    """
    rel = enlaces_relacionados(html, "https://tienda.mx/producto/panel-x")
    assert rel == [
        "https://tienda.mx/producto/panel-y",
        "https://tienda.mx/producto/panel-z",
    ]


def test_enlaces_relacionados_ignora_otro_dominio():
    html = """
    <div class="you-may-also-like">
        <a href="https://otra-tienda.mx/producto/ajeno">ajeno</a>
    </div>
    """
    assert enlaces_relacionados(html, "https://tienda.mx/producto/x") == []


def test_enlaces_relacionados_sin_seccion_no_falla():
    html = "<html><body><p>Nada por aquí</p></body></html>"
    assert enlaces_relacionados(html, "https://tienda.mx/producto/x") == []


# ─────────────────────────────────────────────────────────────
# `parece_perfil_metalico_con_precio` — la vía alterna de 'estructura'
#
# El perfil metálico se compra en una ferretería de barrio o un grupo de
# compraventa, no en una tienda que se declara `Product` — así que aquí
# el criterio no es la estructura de la página, es que el texto junte
# precio, término de perfil y unidad de largo.
# ─────────────────────────────────────────────────────────────

def test_precio_perfil_y_largo_juntos_pasa():
    texto = "Vendo PTR 2x2 pulgadas, tramo de 6 m, $850 cada uno. Entrega en Mérida."
    assert parece_perfil_metalico_con_precio(texto, 850)


def test_sin_termino_de_perfil_no_pasa_aunque_haya_precio_y_largo():
    texto = "Vendo tinaco de 1100 litros, tramo de manguera de 6 m incluido, $850."
    assert not parece_perfil_metalico_con_precio(texto, 850)


def test_sin_unidad_de_largo_no_pasa_aunque_mencione_perfil_y_precio():
    texto = "Vendemos ángulo de acero de varias medidas, pregunte precios."
    assert not parece_perfil_metalico_con_precio(texto, 300)


def test_sin_precio_extraido_no_pasa_aunque_el_texto_sea_perfecto():
    texto = "PTR 2x2, tramo de 6 m, precio a consultar por WhatsApp."
    assert not parece_perfil_metalico_con_precio(texto, None)


def test_reconoce_varias_formas_de_perfil():
    for frase in ["ángulo de acero estructural", "canal estructural de acero",
                  "solera de acero", "tubo cuadrado de acero"]:
        texto = f"Vendo {frase}, tramo de 6 m, $500."
        assert parece_perfil_metalico_con_precio(texto, 500), frase


# ─────────────────────────────────────────────────────────────
# Precio multimoneda, país, listados y ficha enlazada, contra páginas REALES
# guardadas una sola vez en tests/fixtures/tiendas.
# ─────────────────────────────────────────────────────────────
from pathlib import Path

import pytest

from app.scraping.extractor import (
    a_numero, enlace_ficha_pdf, enlaces_pdf, enlaces_de_productos, es_listado, extraer_precio,
    extraer_precio_con_moneda, pais_de_tienda,
)

_FIX = Path(__file__).parent / "fixtures" / "tiendas"
_URL_AGRO = "https://agrogomasonline.com/tuberias-de-goteo/8344-tub-c-gotero-autoc-2-2-l-h-a-75-16mm-500mts-.html"
_URL_LISTADO = "https://www.turiego.es/cinta-riego-por-goteo-1354-c.html"
_URL_FICHA = "https://www.turiego.es/cinta-de-riego-azud-sprint-cpt-o-16-mm-en-12-mil-espesor-0-30-mm-43495-p.html"


def _leer(nombre):
    return (_FIX / nombre).read_text(encoding="utf-8")


@pytest.mark.parametrize("texto,esperado", [
    ("0,24", 0.24), ("1.234,56", 1234.56), ("1,234.56", 1234.56), ("2.499,00", 2499.0),
    ("$ 2.499,00", 2499.0), ("US$ 1,234.56", 1234.56), ("0.245", 0.245), ("0,245", 0.245),
    ("1,234", 1234.0), ("1.234.567", 1234567.0), ("24.500", 24.5), ("2,5", 2.5),
    ("abc", None), ("", None), (None, None),
])
def test_a_numero_lee_el_decimal_con_coma_sin_multiplicar_por_cien(texto, esperado):
    assert a_numero(texto) == esperado


def test_a_numero_humano_lee_un_punto_de_tres_digitos_como_miles():
    assert a_numero("24.500", humano=True) == 24500.0
    assert a_numero("0.245", humano=True) == 0.245


def test_precio_real_de_agrogomasonline_es_024_euros_por_jsonld():
    assert extraer_precio_con_moneda(_leer("agrogomasonline_tuberia_75.html"), _URL_AGRO) == (0.24, "EUR", "jsonld")


@pytest.mark.parametrize("texto,precio,moneda", [
    ("<p>Precio 0,24 € IVA no incluido</p>", 0.24, "EUR"),
    ("<p>Total 1.234,56 EUR</p>", 1234.56, "EUR"),
    ("<p>Price US$ 1,234.56 each</p>", 1234.56, "USD"),
    ("<p>Precio £ 12.50</p>", 12.5, "GBP"),
    ("<p>Precio $ 2.499,00 MXN</p>", 2499.0, "MXN"),
    ("<p>Precio $2,499.00</p>", 2499.0, None),
])
def test_precio_en_texto_con_simbolo_y_decimal_de_cada_formato(texto, precio, moneda):
    p, m, metodo = extraer_precio_con_moneda(f"<html><body>{texto}</body></html>", "https://tienda.com/x")
    assert (p, m, metodo) == (precio, moneda, "texto")


def test_el_precio_de_jsonld_trae_la_moneda_de_su_oferta():
    html = ('<script type="application/ld+json">{"@type":"Product","name":"X","offers":'
            '{"price":"0,24","priceCurrency":"eur"}}</script>')
    assert extraer_precio_con_moneda(html, "https://tienda.com/x") == (0.24, "EUR", "jsonld")


def test_el_precio_en_meta_con_otra_moneda_no_es_pesos():
    html = ('<meta property="product:price:amount" content="0.24">'
            '<meta property="product:price:currency" content="EUR">')
    assert extraer_precio_con_moneda(html, "https://tienda.com/x") == (0.24, "EUR", "meta")
    assert extraer_precio(html) == (None, None)  # la ruta solo-pesos no lo acepta


def test_listado_real_de_turiego_es_listado_y_la_ficha_real_no():
    assert es_listado(_leer("turiego_cinta_goteo_listado.html"), _URL_LISTADO) is True
    assert es_listado(_leer("turiego_cinta_azud_ficha.html"), _URL_FICHA) is False
    assert es_listado(_leer("agrogomasonline_tuberia_75.html"), _URL_AGRO) is False


def test_enlaces_del_listado_real_son_los_12_productos_sin_duplicados():
    enlaces = enlaces_de_productos(_leer("turiego_cinta_goteo_listado.html"), _URL_LISTADO, 12)
    assert len(enlaces) == 12 == len(set(enlaces))
    assert all(e.startswith("https://www.turiego.es/") and e.endswith("-p.html") for e in enlaces)
    assert len(enlaces_de_productos(_leer("turiego_cinta_goteo_listado.html"), _URL_LISTADO, 5)) == 5


def test_itemlist_de_jsonld_es_listado_y_da_sus_enlaces_del_mismo_dominio():
    html = """<script type="application/ld+json">{"@type":"ItemList","itemListElement":[
      {"@type":"ListItem","position":1,"url":"https://t.mx/producto/a"},
      {"@type":"ListItem","position":2,"url":"/producto/b"},
      {"@type":"ListItem","position":3,"url":"https://otra.mx/producto/c"}]}</script>"""
    assert es_listado(html, "https://t.mx/buscar?q=x") is True
    assert enlaces_de_productos(html, "https://t.mx/buscar?q=x") == [
        "https://t.mx/producto/a", "https://t.mx/producto/b"]


def test_un_breadcrumb_no_es_un_listado():
    html = """<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[
      {"@type":"ListItem","position":1,"name":"a"},{"@type":"ListItem","position":2,"name":"b"}]}</script>"""
    assert es_listado(html, "https://t.mx/producto/x") is False


def test_una_ficha_que_se_declara_product_no_es_listado_aunque_traiga_relacionados():
    assert es_listado(_HTML_FICHA_JSONLD + '<div><a href="/producto/otro">x</a></div>',
                      "https://tienda.mx/producto/bomba-x") is False


@pytest.mark.parametrize("url,html,esperado", [
    ("https://agrogomasonline.com/x", _leer("agrogomasonline_tuberia_75.html"), "ES"),  # TLD no, pero lang es-ES
    ("https://tienda.com.mx/x", None, "MX"),
    ("https://tienda.pe/x", None, "PE"),
    ("https://www.turiego.es/x", None, "ES"),
    ("https://tienda.com/x", None, None),
    ("https://tienda.com/x", "<html><body>Llámanos al +52 999 123 4567</body></html>", "MX"),
    ("https://tienda.com/x", '<script type="application/ld+json">{"@type":"Organization",'
                             '"address":{"addressCountry":"PE"}}</script>', "PE"),
    ("https://tienda.com/x", '<script type="application/ld+json">{"@type":"Product","name":"x",'
                             '"offers":{"price":"10","priceCurrency":"MXN"}}</script>', "MX"),
    ("https://tienda.com/x", "<html><body>Total 10 USD</body></html>", None),
])
def test_pais_de_tienda_por_jsonld_dominio_telefono_y_moneda(url, html, esperado):
    assert pais_de_tienda(url, html) == esperado


def test_la_ficha_real_de_turiego_enlaza_su_pdf_de_ficha_tecnica():
    assert enlace_ficha_pdf(_leer("turiego_cinta_azud_ficha.html"), _URL_FICHA) == (
        "https://www.turiego.es/media/fichas_tecnicas/azud/CINTA_GOTEO_AZUD_SPRINT.pdf")
    assert enlace_ficha_pdf(_leer("agrogomasonline_tuberia_75.html"), _URL_AGRO) is None


def test_un_pdf_que_no_es_ficha_no_se_toma():
    html = '<a href="/docs/garantia.pdf">Garantía</a><a href="/docs/manual.pdf">Manual</a>'
    assert enlace_ficha_pdf(html, "https://t.mx/producto/x") is None
    html = '<a href="/docs/a.pdf">Descargar ficha técnica</a>'
    assert enlace_ficha_pdf(html, "https://t.mx/producto/x") == "https://t.mx/docs/a.pdf"


def test_boton_descargar_dentro_de_la_pestana_ficha_tecnica_es_una_ficha():
    from app.scraping.extractor import enlaces_pdf
    html = """<ul class="tabs" role="tablist">
      <li id="tab-title-description" role="tab" aria-controls="tab-description"><a href="#tab-description">Descripción</a></li>
      <li id="tab-title-wcpoa_product_tab" role="tab" aria-controls="tab-wcpoa_product_tab"><a href="#tab-wcpoa_product_tab">Ficha técnica</a></li></ul>
    <div class="panel" id="tab-wcpoa_product_tab" role="tabpanel" aria-labelledby="tab-title-wcpoa_product_tab">
      <h4 class="wcpoa_attachment_name">TUBERIA PE100 ALIMENTARIA CAUDAL</h4>
      <a class="wcpoa_attachmentbtn" href="https://mundoriego.es/producto/x/?attachment_id=63191&amp;download_file=5d1c91023e1a4"> Descargar</a></div>"""
    docs = enlaces_pdf(html, "https://mundoriego.es/producto/x/")
    assert [(d["tipo"], d["url"]) for d in docs] == [
        ("ficha", "https://mundoriego.es/producto/x/?attachment_id=63191&download_file=5d1c91023e1a4")]
    assert "TUBERIA PE100" in docs[0]["titulo"]


def test_enlace_descargar_sin_contexto_de_ficha_no_entra():
    from app.scraping.extractor import enlaces_pdf
    html = '<div id="p"><h4>Envíos</h4><a href="/x/?download_file=abc">Descargar</a></div>'
    assert enlaces_pdf(html, "https://t.mx/x/") == []


# ── ¿ESTA página nombra un producto? ─────────────────────────────────────
from app.scraping.extractor import marca_es_la_tienda, nombre_de_producto, puntaje_pagina_producto

_URL_NO_ENCONTRADO = "https://www.turiego.es/riego-jardineria/goteo-jardineria/tuberias-goteo/cinta-riego-por-goteo"


def test_la_pagina_real_de_no_encontrado_suma_puntos_pero_no_nombra_ningun_producto():
    html = _leer("turiego_no_encontrado.html")
    # El defecto: botón de compra + URL con forma de ficha bastan para 2 puntos.
    assert puntaje_pagina_producto(html, _URL_NO_ENCONTRADO) >= 2
    assert nombre_de_producto(html, _URL_NO_ENCONTRADO) is None


def test_las_fichas_reales_nombran_su_producto():
    assert nombre_de_producto(_leer("turiego_cinta_azud_ficha.html"), _URL_FICHA).startswith("Cinta de riego AZUD")
    assert nombre_de_producto(_leer("agrogomasonline_tuberia_75.html"), _URL_AGRO) == (
        "TUB. C/GOTERO AUTOC. 2,2 l/h A 75 16mm (500mts)")


def test_un_h1_o_og_title_que_es_solo_el_nombre_del_sitio_no_cuenta():
    html = ('<html><head><title>Mi Tienda</title><meta property="og:site_name" content="Mi Tienda">'
            '<meta property="og:title" content="Mi Tienda"></head><body><h1>Mi Tienda</h1></body></html>')
    assert nombre_de_producto(html, "https://www.mitienda.mx/p/x") is None
    # El dominio también es el nombre del sitio.
    assert nombre_de_producto("<h1>MiTienda</h1>", "https://www.mitienda.mx/p/x") is None
    assert nombre_de_producto("<h1>Bomba solar 1 HP</h1>", "https://www.mitienda.mx/p/x") == "Bomba solar 1 HP"


def test_el_name_del_product_jsonld_manda_sobre_og_title_y_h1():
    html = ('<meta property="og:title" content="Otro"><h1>Otro h1</h1>'
            '<script type="application/ld+json">{"@type":"Product","name":"Panel 550W"}</script>')
    assert nombre_de_producto(html, "https://t.mx/p/x") == "Panel 550W"


def test_la_marca_que_es_la_tienda_se_reconoce_por_og_site_name_dominio_o_vendedor():
    agro = _leer("agrogomasonline_tuberia_75.html")
    assert marca_es_la_tienda("Agro Gomas Sevilla", agro, _URL_AGRO) is True
    assert marca_es_la_tienda("Netafim", agro, _URL_AGRO) is False
    assert marca_es_la_tienda("Pedrollo", "<html></html>", "https://www.pedrollo.com.mx/x") is True  # el dominio
    vendedor = ('<script type="application/ld+json">{"@type":"Product","name":"x","offers":'
                '{"price":"1","seller":{"@type":"Organization","name":"Solar Total"}}}</script>')
    assert marca_es_la_tienda("Solar Total", vendedor, "https://t.mx/x") is True
    assert marca_es_la_tienda(None, vendedor, "https://t.mx/x") is False


def test_enlace_aqui_toma_como_titulo_el_encabezado_de_su_seccion():
    html = ('<section><h3>Ficha técnica</h3><p>Descárgala <a href="/x/?download_file=a1">aquí</a></p></section>')
    assert enlaces_pdf(html, "https://t.com/p") == [
        {"url": "https://t.com/x/?download_file=a1", "tipo": "ficha", "titulo": "Ficha técnica"}]
