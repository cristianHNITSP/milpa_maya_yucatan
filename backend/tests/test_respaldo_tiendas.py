"""Respaldo de «Buscar en más tiendas» cuando los buscadores web fallan."""
from unittest import mock

from app.scraping import busqueda_abierta as ba
from app.scraping import tiendas

HD = [{"sku": "1", "nombre": "Bomba Truper BOS-1/2", "url": "https://www.homedepot.com.mx/p/bos",
       "marca": "Truper", "descripcion": "", "precio_mxn": 1.0}]
FICHA = {"url": "x", "marca": "Truper", "modelo": "BOS-1/2"}


def _correr(bloq, web, monkeypatch):
    monkeypatch.setattr(tiendas, "TIENDAS", {"t": {"nombre": "T", "base": "https://t.mx", "sitemap": "https://t.mx/s.xml"}})
    monkeypatch.setattr(tiendas, "_CACHE_INDICE", {})
    sitemap = "<loc>https://t.mx/truper-bos-1-2</loc><loc>https://t.mx/otra-cosa</loc>"
    b = ba.Bitacora()
    with mock.patch("app.scraping.motores.buscar_multi_motor", return_value=web), \
         mock.patch("app.scraping.motores.bloqueados", return_value=bloq), \
         mock.patch("app.scraping.homedepot.buscar", return_value=HD) as hd, \
         mock.patch.object(tiendas, "obtener_html", return_value=(sitemap, None)) as oh, \
         mock.patch.object(ba, "_procesar_pagina", return_value=FICHA) as pp:
        out = ba.buscar_mas_tiendas("Truper", "BOS-1/2", "bomba", bitacora=b)
    return out, b, hd, oh, pp


def test_bloqueados_consulta_home_depot_y_tiendas(monkeypatch):
    out, b, hd, oh, pp = _correr(["bing"], [], monkeypatch)
    urls = {c.args[0] for c in pp.call_args_list}
    assert urls == {"https://www.homedepot.com.mx/p/bos", "https://t.mx/truper-bos-1-2"}
    assert len(out) == 2 and b.encontrados == 2 and b.motivos["via_tiendas_directas"] == 1
    assert "directo en 1 tiendas" in " ".join(b.resumen()["explicacion"])


def test_buscadores_sanos_no_usan_respaldo(monkeypatch):
    web = [{"href": "https://x.mx/a", "title": "a"}]
    out, b, hd, oh, pp = _correr([], web, monkeypatch)
    hd.assert_not_called()
    oh.assert_not_called()
    assert "via_tiendas_directas" not in b.motivos


def test_indice_de_sitemap_se_cachea(monkeypatch):
    _correr(["bing"], [], monkeypatch)
    with mock.patch.object(tiendas, "obtener_html", return_value=("", "x")) as oh:
        assert tiendas.indice_cacheado("t")
    oh.assert_not_called()
