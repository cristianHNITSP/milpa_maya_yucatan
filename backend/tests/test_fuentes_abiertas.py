"""app/scraping/fuentes_abiertas.py con respuestas simuladas (sin red)."""
import json

import pytest

from app.scraping import fuentes_abiertas as fa


@pytest.fixture(autouse=True)
def _aislado(monkeypatch, tmp_path):
    monkeypatch.setenv("COMPLETAR_DIR", str(tmp_path))
    monkeypatch.setattr(fa, "dominios_tiendas", lambda: [])
    monkeypatch.setattr(fa.time, "sleep", lambda s: None)


def _servidor(monkeypatch, rutas: dict):
    """Simula `_get`: `rutas` = {fragmento_de_url: (status, bytes|dict|list)}."""
    def falso(url, timeout, params=None):
        for frag, (status, cuerpo) in rutas.items():
            if frag in url:
                if not isinstance(cuerpo, (bytes, type(None))):
                    cuerpo = json.dumps(cuerpo).encode()
                return status, cuerpo
        return 404, None
    monkeypatch.setattr(fa, "_get", falso)


def test_woo_detecta_y_filtra_por_coincide_producto(monkeypatch):
    monkeypatch.setattr(fa, "dominios_tiendas", lambda: ["woo.mx"])
    _servidor(monkeypatch, {
        "woo.mx/wp-json/wc/store/v1/products": (200, [
            {"name": "Bomba Grundfos 6 SQF-3", "permalink": "https://woo.mx/p/sqf3",
             "prices": {"price": "1234500", "currency_minor_unit": 2}},
            {"name": "Tubo PVC 2 pulgadas", "permalink": "https://woo.mx/p/tubo", "prices": {"price": "100"}},
        ]),
        "woo.mx/wp-json/": (200, {"namespaces": ["wp/v2", "wc/store/v1"]}),
    })
    r = fa.buscar_fuentes("Grundfos", "6 SQF-3", "bomba")
    assert [(x["url"], x["origen"], x["precio"]) for x in r] == [("https://woo.mx/p/sqf3", "tienda_woo", 12345.0)]


def test_shopify_precio_y_url_absoluta(monkeypatch):
    monkeypatch.setattr(fa, "dominios_tiendas", lambda: ["shop.mx"])
    _servidor(monkeypatch, {
        "shop.mx/search/suggest.json": (200, {"resources": {"results": {"products": [
            {"title": "Controlador EPEVER Tracer2210AN", "url": "/products/tracer?_pos=1", "price": "2500.00"}]}}}),
        "shop.mx/products.json": (200, {"products": []}),
    })
    r = fa.buscar_fuentes("EPEVER", "Tracer2210AN", "controlador")
    assert r == [{"url": "https://shop.mx/products/tracer", "titulo": "Controlador EPEVER Tracer2210AN",
                  "origen": "tienda_shopify", "es_pdf": False, "precio": 2500.0}]


def test_plataforma_ninguna_y_cacheada(monkeypatch):
    llamadas = []
    monkeypatch.setattr(fa, "_get", lambda u, t, p=None: (llamadas.append(u), (404, None))[1])
    assert fa.plataforma("nada.mx") == "ninguna"
    n = len(llamadas)
    assert fa.plataforma("nada.mx") == "ninguna" and len(llamadas) == n


def test_sitemap_anidado_prioriza_pdf_y_ficha(monkeypatch):
    monkeypatch.setitem(fa.FABRICANTES, "marcax", ["fab.com"])
    _servidor(monkeypatch, {
        "fab.com/robots.txt": (200, b"User-agent: *\nSitemap: https://fab.com/index.xml\n"),
        "fab.com/index.xml": (200, b"<sitemapindex><sitemap><loc>https://fab.com/blog.xml</loc></sitemap>"
                                   b"<sitemap><loc>https://fab.com/product-sitemap.xml</loc></sitemap></sitemapindex>"),
        "fab.com/product-sitemap.xml": (200, b"<urlset><url><loc>https://fab.com/p/ABC-123</loc></url>"
                                              b"<url><loc>https://fab.com/docs/abc123-datasheet.pdf</loc></url>"
                                              b"<url><loc>https://fab.com/p/otro</loc></url></urlset>"),
        "fab.com/blog.xml": (200, b"<urlset><url><loc>https://fab.com/blog/abc-123-review</loc></url></urlset>"),
    })
    r = fa.buscar_fuentes("MarcaX", "ABC 123", "bomba")
    assert [x["url"] for x in r][:2] == ["https://fab.com/docs/abc123-datasheet.pdf", "https://fab.com/p/ABC-123"]
    assert r[0]["es_pdf"] and r[0]["origen"] == "sitemap"


def test_sitemap_ignora_otros_dominios(monkeypatch):
    monkeypatch.setitem(fa.FABRICANTES, "marcax", ["fab.com"])
    _servidor(monkeypatch, {
        "fab.com/robots.txt": (200, b"Sitemap: https://evil.net/sm.xml\n"),
        "evil.net": (200, b"<urlset><url><loc>https://evil.net/abc123</loc></url></urlset>"),
    })
    assert fa._urls_sitemap("fab.com") == []


def test_common_crawl_filtro_pdf_primero_y_reintento_503(monkeypatch):
    monkeypatch.setitem(fa.FABRICANTES, "marcax", ["fab.com"])
    monkeypatch.setattr(fa, "_fuente_sitemap", lambda m, mo: [])
    _servidor(monkeypatch, {"collinfo.json": (200, [{"id": "CC-MAIN-2026-40",
                                                      "cdx-api": "https://index.commoncrawl.org/CC-MAIN-2026-40-index"}])})

    class R:
        def __init__(self, code, text=""):
            self.status_code, self.text = code, text
    respuestas = [R(503), R(200,
        json.dumps({"url": "https://fab.com/p/abc-123", "mime": "text/html", "status": "200"}) + "\n" +
        json.dumps({"url": "https://fab.com/f/abc-123.pdf", "mime": "application/pdf", "status": "200"}) + "\n")]
    visto = {}

    def get(api, params=None, **kw):
        visto["params"] = params
        return respuestas.pop(0)
    monkeypatch.setattr(fa.requests, "get", get)
    r = fa.buscar_fuentes("MarcaX", "ABC-123", "panel")
    assert [x["url"] for x in r] == ["https://fab.com/f/abc-123.pdf", "https://fab.com/p/abc-123"]
    assert r[0]["origen"] == "common_crawl" and r[0]["es_pdf"] and not respuestas
    assert visto["params"]["url"] == "fab.com/*" and "=status:200" in visto["params"]["filter"]


def test_max_urls_y_sin_duplicados(monkeypatch):
    monkeypatch.setattr(fa, "_fuente_tiendas", lambda m, mo: [
        {"url": f"https://t.mx/{i % 3}", "titulo": "", "origen": "tienda_woo", "es_pdf": False, "precio": None}
        for i in range(10)])
    assert len(fa.buscar_fuentes("X", "ABC123", "bomba", max_urls=2)) == 2
    assert len(fa.buscar_fuentes("X", "ABC123", "bomba")) == 3


def test_modelo_vacio():
    assert fa.buscar_fuentes("X", "  ", "bomba") == []
