"""Con cero resultados porque los buscadores bloquearon al servidor, no se dice «sin novedades»."""
from unittest import mock

from app.scraping import motores


class _Resp:
    status_code = 200

    def __init__(self, datos):
        self._d = datos

    def json(self):
        return self._d


def test_searxng_sin_resultados_por_bloqueo_queda_anotado(app, monkeypatch):
    monkeypatch.setenv("SEARXNG_URL", "http://searx")
    datos = {"results": [], "unresponsive_engines": [["brave", "too many requests"], ["duckduckgo", "CAPTCHA"]]}
    with app.app_context(), mock.patch("requests.get", return_value=_Resp(datos)), \
         mock.patch.object(motores, "motores_habilitados", return_value=["searxng"]):
        assert motores.buscar_multi_motor("bomba solar") == []
    assert motores.bloqueados() == ["brave", "duckduckgo"]


def test_sin_bloqueo_la_lista_queda_vacia(app, monkeypatch):
    monkeypatch.setenv("SEARXNG_URL", "http://searx")
    with app.app_context(), mock.patch("requests.get", return_value=_Resp({"results": [{"url": "https://t.mx/b", "title": "b"}]})), \
         mock.patch.object(motores, "motores_habilitados", return_value=["searxng"]):
        assert len(motores.buscar_multi_motor("bomba solar")) == 1
    assert motores.bloqueados() == []
