"""`app/scraping/cliente.py`, `divisas.py` y `pdf.py`: robots.txt según RFC 9309,
tiempos que no castigan, descarga con tope, pausa por dominio, destinos no
públicos y PDF sin texto. Todo sin red: `requests.get` se sustituye por una
respuesta falsa; los robots.txt y el PDF son los reales de tests/fixtures."""
import io
import time
from datetime import date
from pathlib import Path

import pytest
import requests
from celery.exceptions import SoftTimeLimitExceeded

from app.scraping import cliente, divisas
from app.scraping.pdf import texto_legible_de_pdf

FIXTURES = Path(__file__).parent / "fixtures" / "tiendas"
UA = "Mozilla/5.0 (X11; Linux x86_64) Chrome/124.0.0.0 Safari/537.36"


class _Resp:
    """Lo mínimo de `requests.Response` que usa el cliente."""

    def __init__(self, status=200, cuerpo=b"", headers=None):
        self.status_code = status
        self.headers = headers or {}
        self.encoding = "utf-8"
        self._cuerpo = cuerpo

    @property
    def is_redirect(self):
        return self.status_code in (301, 302, 303, 307, 308) and "Location" in self.headers

    def iter_content(self, trozo):
        for i in range(0, len(self._cuerpo), trozo):
            yield self._cuerpo[i:i + trozo]

    def close(self):
        pass


@pytest.fixture(autouse=True)
def _limpio(monkeypatch):
    cliente._robots_cache.clear()
    cliente._ultima_peticion.clear()
    divisas._cache.clear()
    divisas._fallos.clear()
    # Sin DNS ni pausas reales; las pruebas de destino y de pausa lo
    # sobrescriben.
    monkeypatch.setattr(cliente, "_destino_publico", lambda url: True)
    monkeypatch.setattr(cliente.time, "sleep", lambda s: None)


def _servidor(monkeypatch, respuestas: dict, visto: list | None = None):
    """`requests.get` falso: `respuestas` es {url: _Resp | Exception}; lo no
    listado es un 404."""
    def falso(url, **kw):
        if visto is not None:
            visto.append((url, kw))
        r = respuestas.get(url, _Resp(404))
        if isinstance(r, Exception):
            raise r
        return r
    monkeypatch.setattr(cliente.requests, "get", falso)


# ── robots.txt, RFC 9309 ─────────────────────────────────────────────────

def _grupos(nombre):
    return cliente._parsear_robots((FIXTURES / nombre).read_text(encoding="utf-8"))


def test_robots_real_de_turiego_prohibe_el_carrito_y_los_parametros():
    g = _grupos("robots_turiego.txt")
    assert not cliente._robots_permite(g, UA, "https://www.turiego.es/carrito.html")
    assert not cliente._robots_permite(g, UA, "https://www.turiego.es/cinta-1354-c.html?precio=3")
    assert cliente._robots_permite(g, UA, "https://www.turiego.es/cinta-riego-por-goteo-1354-c.html")


def test_robots_gana_la_regla_mas_larga_no_la_primera():
    # Allow: /*?page= (8) le gana a Disallow: /*? (3), como dice el RFC.
    g = _grupos("robots_turiego.txt")
    assert cliente._robots_permite(g, UA, "https://www.turiego.es/cinta-1354-c.html?page=2")


def test_robots_real_de_agrogomasonline_entiende_comodines():
    g = _grupos("robots_agrogomasonline.txt")
    assert not cliente._robots_permite(g, UA, "https://agrogomasonline.com/x/8344-t.html?id_currency=2")
    assert not cliente._robots_permite(g, UA, "https://agrogomasonline.com/es/carrito")
    assert cliente._robots_permite(g, UA, "https://agrogomasonline.com/tuberias-de-goteo/8344-t.html")


def test_un_allow_antes_de_un_disallow_no_deja_pasar_lo_prohibido():
    # La stdlib se quedaba con la PRIMERA regla (Allow: /) y dejaba pasar el carrito.
    g = cliente._parsear_robots("User-agent: *\nAllow: /\nDisallow: /carrito\n")
    assert not cliente._robots_permite(g, UA, "https://t.mx/carrito/ver")
    assert cliente._robots_permite(g, UA, "https://t.mx/producto/x")


def test_robots_con_fin_de_ruta_y_empate_gana_allow():
    g = cliente._parsear_robots("User-agent: *\nDisallow: /*.pdf$\nAllow: /fichas/*.pdf$\n")
    assert not cliente._robots_permite(g, UA, "https://t.mx/otro/x.pdf")
    assert cliente._robots_permite(g, UA, "https://t.mx/fichas/x.pdf")
    assert cliente._robots_permite(g, UA, "https://t.mx/otro/x.pdf?v=2")  # el $ ancla el final


def test_disallow_vacio_no_prohibe_nada_y_un_agente_propio_manda_sobre_el_asterisco():
    g = cliente._parsear_robots("User-agent: *\nDisallow:\n\nUser-agent: Mozilla\nDisallow: /privado\n")
    assert not cliente._robots_permite(g, UA, "https://t.mx/privado/a")
    assert cliente._robots_permite(g, UA, "https://t.mx/publico")


@pytest.mark.parametrize("estado", [401, 403, 404, 410])
def test_un_4xx_en_robots_es_sin_restricciones(monkeypatch, estado):
    _servidor(monkeypatch, {"https://cdn.t.pe/robots.txt": _Resp(estado)})
    assert cliente._permitido_por_robots("https://cdn.t.pe/ficha.pdf", UA) is True
    # Definitivo: se recuerda un día, no unos minutos.
    assert cliente._robots_cache["https://cdn.t.pe"][1] - time.monotonic() > 3600


@pytest.mark.parametrize("falla", [_Resp(503), requests.ConnectionError("caído")])
def test_5xx_o_red_caida_permite_pero_con_cache_corta(monkeypatch, falla):
    _servidor(monkeypatch, {"https://t.mx/robots.txt": falla})
    assert cliente._permitido_por_robots("https://t.mx/p", UA) is True
    assert cliente._robots_cache["https://t.mx"][1] - time.monotonic() <= cliente._ROBOTS_TTL_FALLO_S


def test_un_2xx_se_respeta_tal_cual(monkeypatch):
    cuerpo = b"User-agent: *\nDisallow: /privado/\n"
    _servidor(monkeypatch, {"https://t.mx/robots.txt": _Resp(200, cuerpo)})
    assert cliente._permitido_por_robots("https://t.mx/privado/x", UA) is False
    assert cliente._permitido_por_robots("https://t.mx/publico", UA) is True


def test_descargar_no_pide_la_pagina_si_robots_la_prohibe(monkeypatch):
    visto = []
    _servidor(monkeypatch, {"https://t.mx/robots.txt": _Resp(200, b"User-agent: *\nDisallow: /\n")}, visto)
    html, error = cliente.obtener_html("https://t.mx/producto")
    assert html is None and "robots.txt" in error
    assert [u for u, _ in visto] == ["https://t.mx/robots.txt"]


# ── Tiempos y descarga ───────────────────────────────────────────────────

def test_las_peticiones_usan_conexion_10_lectura_30(monkeypatch):
    visto = []
    _servidor(monkeypatch, {"https://t.mx/p": _Resp(200, b"<html>hola</html>")}, visto)
    html, _ = cliente.obtener_html("https://t.mx/p")
    assert html == "<html>hola</html>"
    assert all(kw["timeout"] == (10, 30) for _, kw in visto)
    assert all(kw["allow_redirects"] is False and kw["stream"] is True for _, kw in visto)


def test_soft_time_limit_no_se_traga_en_la_descarga(monkeypatch):
    _servidor(monkeypatch, {"https://t.mx/p": SoftTimeLimitExceeded()})
    with pytest.raises(SoftTimeLimitExceeded):
        cliente.obtener_html("https://t.mx/p")


def test_soft_time_limit_no_se_traga_al_leer_robots(monkeypatch):
    _servidor(monkeypatch, {"https://t.mx/robots.txt": SoftTimeLimitExceeded()})
    with pytest.raises(SoftTimeLimitExceeded):
        cliente._permitido_por_robots("https://t.mx/p", UA)


def test_soft_time_limit_no_se_traga_en_el_tipo_de_cambio(monkeypatch):
    def revienta(*a, **k):
        raise SoftTimeLimitExceeded()
    monkeypatch.setattr(divisas.urllib.request, "urlopen", revienta)
    with pytest.raises(SoftTimeLimitExceeded):
        divisas.a_pesos(10, "EUR")


def test_un_archivo_mas_grande_que_el_tope_se_descarta_y_dice_por_que(monkeypatch):
    _servidor(monkeypatch, {"https://t.mx/f.pdf": _Resp(200, b"x" * 100, {"Content-Length": str(5 * 1024 * 1024)})})
    datos, error = cliente.obtener_bytes("https://t.mx/f.pdf", bytes_max=1024 * 1024)
    assert datos is None and cliente.es_pesado(error) and "1 MB" in error
    assert cliente.motivo_de_error(error) == "muy_pesado"


def test_sin_content_length_el_tope_corta_a_mitad_del_stream(monkeypatch):
    _servidor(monkeypatch, {"https://t.mx/f.pdf": _Resp(200, b"x" * (3 * 1024 * 1024))})
    datos, error = cliente.obtener_bytes("https://t.mx/f.pdf", bytes_max=1024 * 1024)
    assert datos is None and cliente.es_pesado(error)


def test_un_archivo_que_cabe_se_devuelve_tal_cual(monkeypatch):
    crudo = bytes(range(256)) * 10
    _servidor(monkeypatch, {"https://t.mx/f.pdf": _Resp(200, crudo)})
    assert cliente.obtener_bytes("https://t.mx/f.pdf") == (crudo, None)


def test_403_y_429_son_bloqueo_y_no_se_reintentan(monkeypatch):
    for estado in (403, 429):
        visto = []
        _servidor(monkeypatch, {"https://t.mx/p": _Resp(estado)}, visto)
        cliente._robots_cache.clear()
        html, error = cliente.obtener_html("https://t.mx/p")
        assert html is None and cliente.es_bloqueo(error)
        assert cliente.motivo_de_error(error) == "bloqueada"
        assert [u for u, _ in visto].count("https://t.mx/p") == 1


def test_el_texto_respeta_la_codificacion_declarada(monkeypatch):
    cuerpo = "<html>Tubería de riego</html>".encode("latin-1")
    r = _Resp(200, cuerpo, {"Content-Type": "text/html; charset=iso-8859-1"})
    r.encoding = "iso-8859-1"
    _servidor(monkeypatch, {"https://t.mx/p": r})
    assert cliente.obtener_html("https://t.mx/p")[0] == "<html>Tubería de riego</html>"


# ── Pausa por dominio ────────────────────────────────────────────────────

def test_la_pausa_es_por_dominio_no_entre_dominios_distintos(monkeypatch):
    dormidas = []
    monkeypatch.setattr(cliente.time, "sleep", dormidas.append)
    monkeypatch.setattr(cliente.time, "monotonic", lambda: 1000.0)
    monkeypatch.setattr(cliente.random, "uniform", lambda a, b: 3.0)

    cliente._pausa_por_dominio("a.mx")   # primera vez en ese dominio: sin pausa
    cliente._pausa_por_dominio("b.mx")   # otro dominio: sin pausa
    assert dormidas == []
    cliente._pausa_por_dominio("a.mx")   # mismo dominio de inmediato: se espera
    assert dormidas == [3.0]


# ── Destinos no públicos ─────────────────────────────────────────────────

@pytest.mark.parametrize("url", [
    "http://127.0.0.1/", "http://localhost:6379/", "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.5/", "http://[::1]/", "file:///etc/passwd", "ftp://t.mx/x",
])
def test_destinos_no_publicos_no_se_abren(monkeypatch, url):
    monkeypatch.undo()  # el `_destino_publico` real
    assert cliente._destino_publico(url) is False


def test_una_redireccion_a_una_red_interna_se_corta(monkeypatch):
    visto = []
    _servidor(monkeypatch, {
        "https://t.mx/p": _Resp(302, headers={"Location": "http://127.0.0.1:6379/"}),
    }, visto)
    monkeypatch.setattr(cliente, "_destino_publico", lambda u: "127.0.0.1" not in u)
    html, error = cliente.obtener_html("https://t.mx/p")
    assert html is None and "no pública" in error
    assert not any("127.0.0.1" in u for u, _ in visto)


def test_una_redireccion_normal_se_sigue(monkeypatch):
    _servidor(monkeypatch, {
        "https://t.mx/p": _Resp(301, headers={"Location": "/nuevo"}),
        "https://t.mx/nuevo": _Resp(200, b"<html>ok</html>"),
    })
    assert cliente.obtener_html("https://t.mx/p") == ("<html>ok</html>", None)


# ── Tipo de cambio ───────────────────────────────────────────────────────

def test_el_tipo_de_cambio_se_pide_una_vez_al_dia(monkeypatch):
    llamadas = []

    class _R:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b'{"rates": {"MXN": 21.5}}'

    monkeypatch.setattr(divisas.urllib.request, "urlopen",
                        lambda req, timeout: llamadas.append(req.full_url) or _R())
    assert divisas.a_pesos(0.24, "EUR") == (5.16, 21.5, date.today())
    assert divisas.a_pesos(10, "EUR")[0] == 215.0
    assert len(llamadas) == 1


def test_sin_tipo_de_cambio_no_se_inventa_y_no_se_vuelve_a_preguntar_en_cada_producto(monkeypatch):
    llamadas = []

    def cae(req, timeout):
        llamadas.append(1)
        raise OSError("sin red")

    monkeypatch.setattr(divisas.urllib.request, "urlopen", cae)
    assert divisas.a_pesos(10, "EUR") == (None, None, None)
    assert divisas.a_pesos(20, "EUR") == (None, None, None)
    assert len(llamadas) == 1


def test_una_moneda_rara_nunca_llega_a_la_url_de_la_fuente(monkeypatch):
    monkeypatch.setattr(divisas.urllib.request, "urlopen",
                        lambda *a, **k: pytest.fail("no debía consultar"))
    assert divisas.a_pesos(1, "../../etc") == (None, None, None)
    assert divisas.a_pesos(1, "eu") == (None, None, None)


# ── PDF sin texto ────────────────────────────────────────────────────────

def test_un_pdf_escaneado_real_no_pasa_como_legible():
    # La ficha real de Azud (tests/fixtures) no trae capa de texto: antes
    # `"\n".join` de páginas vacías era un texto "no vacío".
    crudo = (FIXTURES / "azud_sprint_ficha.pdf").read_bytes()
    assert texto_legible_de_pdf(crudo) is None


def test_un_pdf_con_texto_real_si_se_lee():
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    for i, linea in enumerate(["Ficha tecnica de la cinta de goteo Sprint",
                               "Diametro 16 mm, espesor 8 mil, caudal 1.14 l/h",
                               "Presion de trabajo 1.0 bar, rollo de 2200 m",
                               "Separacion entre goteros 30 cm, goteo plano turbulento"]):
        c.drawString(40, 800 - 20 * i, linea)
    c.save()
    texto = texto_legible_de_pdf(buf.getvalue())
    assert texto and "caudal 1.14 l/h" in texto


def test_un_pdf_roto_o_vacio_es_none():
    assert texto_legible_de_pdf(b"no es un pdf") is None
    assert texto_legible_de_pdf(b"") is None
