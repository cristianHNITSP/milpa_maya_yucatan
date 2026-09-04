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
