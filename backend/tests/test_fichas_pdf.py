"""Fichas PDF guardadas: descarga, deduplicación, compresión que conserva el texto."""
import hashlib
import io

import pytest

from app.catalogo import fichas

TEXTO = ("Bomba solar sumergible. Potencia 750 W. Altura maxima 40 m. Caudal 3.5 m3/h. "
         "Voltaje 24 a 120 V de corriente continua. Diametro de salida 1 pulgada y media. "
         "Garantia de dos anos contra defectos de fabrica.")


def _pdf(texto=TEXTO, imagen=True):
    """Un PDF chico de fixture: una página de 4 pulgadas con texto y, si se pide,
    una imagen de 1200 px (300 ppp, por encima de los 200 que se conservan)."""
    from PIL import Image
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(288, 288), pageCompression=0)
    if texto:
        c.setFont("Helvetica", 4)
        c.drawString(4, 280, texto)
    if imagen:
        ruido = Image.effect_noise((1200, 1200), 60).convert("RGB")
        c.drawImage(ImageReader(ruido), 0, 0, 288, 260)
    c.save()
    return buf.getvalue()


@pytest.fixture
def entorno(monkeypatch, tmp_path):
    monkeypatch.setenv("FICHAS_DIR", str(tmp_path / "fichas"))
    monkeypatch.setattr(fichas, "_url_publica", lambda url: True)
    monkeypatch.setattr("app.catalogo.capacidad.capacidad_actual",
                        lambda: {"bytes_max_pdf": 25 * 1024 * 1024})
    e = type("E", (), {})()
    e.descargas = []
    e.respuesta = None

    def obtener(url):
        e.descargas.append(url)
        return e.respuesta, None
    monkeypatch.setattr("app.scraping.cliente.obtener_bytes", obtener)
    e.dir = tmp_path / "fichas"
    return e


def _texto(crudo):
    from app.tasks import _texto_de_pdf
    return _texto_de_pdf(crudo)


def test_guarda_con_el_sha256_como_nombre_y_comprime_conservando_el_texto(entorno):
    original = _pdf()
    entorno.respuesta = original
    nombre = fichas.guardar_ficha("https://tienda.example/ficha.pdf")

    assert nombre == hashlib.sha256(original).hexdigest() + ".pdf"
    guardado = (entorno.dir / nombre).read_bytes()
    assert len(guardado) < len(original) / 2, (len(guardado), len(original))
    assert "Potencia 750 W" in _texto(guardado)
    # La imagen quedó a ≤ 200 ppp (4 pulgadas de ancho → ≤ 800 px).
    from pypdf import PdfReader
    imagenes = list(PdfReader(io.BytesIO(guardado)).pages[0].images)
    assert imagenes and max(i.image.width for i in imagenes) <= 801


def test_la_misma_ficha_no_se_guarda_ni_se_comprime_dos_veces(entorno, monkeypatch):
    entorno.respuesta = _pdf()
    primero = fichas.guardar_ficha("https://tienda-a.example/f.pdf")
    monkeypatch.setattr(fichas, "_comprimir",
                        lambda crudo: (_ for _ in ()).throw(AssertionError("no debía comprimir otra vez")))
    segundo = fichas.guardar_ficha("https://tienda-b.example/otra-url.pdf")
    assert primero == segundo
    assert len(list(entorno.dir.glob("*.pdf"))) == 1


def test_un_pdf_sin_texto_no_se_guarda(entorno):
    """El escaneado: pasaba por legible porque «\\n\\n» es verdadero."""
    entorno.respuesta = _pdf(texto=None)
    assert fichas.guardar_ficha("https://tienda.example/escaneada.pdf") is None
    assert not entorno.dir.exists() or not list(entorno.dir.glob("*.pdf"))


def test_texto_de_pdf_sin_texto_es_none_no_saltos_de_linea():
    assert _texto(_pdf(texto=None, imagen=False)) is None
    assert "Potencia" in _texto(_pdf(imagen=False))


def test_si_la_copia_comprimida_perdiera_texto_se_guarda_el_original(entorno, monkeypatch):
    original = _pdf(imagen=False)
    entorno.respuesta = original
    monkeypatch.setattr(fichas, "_comprimir", lambda crudo: _pdf(texto="x", imagen=False)[:len(crudo) - 1])
    nombre = fichas.guardar_ficha("https://tienda.example/f.pdf")
    assert (entorno.dir / nombre).read_bytes() == original


def test_si_comprimir_revienta_se_guarda_el_original(entorno, monkeypatch):
    original = _pdf(imagen=False)
    entorno.respuesta = original
    monkeypatch.setattr(fichas, "_comprimir", lambda crudo: (_ for _ in ()).throw(ValueError("raro")))
    nombre = fichas.guardar_ficha("https://tienda.example/f.pdf")
    assert (entorno.dir / nombre).read_bytes() == original


def test_no_se_guarda_lo_que_no_es_pdf_ni_lo_vacio_ni_lo_que_no_cabe(entorno, monkeypatch):
    for malo in (b"<html>no soy pdf</html>", b"", None):
        entorno.respuesta = malo
        assert fichas.guardar_ficha("https://tienda.example/x.pdf") is None
    entorno.respuesta = _pdf()
    monkeypatch.setattr("app.catalogo.capacidad.capacidad_actual",
                        lambda: {"bytes_max_pdf": 1024})
    assert fichas.guardar_ficha("https://tienda.example/grande.pdf") is None


def test_no_se_baja_de_direcciones_internas(monkeypatch):
    llamadas = []
    monkeypatch.setattr("socket.getaddrinfo",
                        lambda host, port, *a, **k: [(2, 1, 6, "", (llamadas.append(host) or {
                            "localhost": "127.0.0.1", "metadatos": "169.254.169.254",
                            "red-interna": "10.0.0.5", "publico": "93.184.216.34"}[host], port))])
    assert fichas._url_publica("https://publico/f.pdf") is True
    for malo in ("http://localhost/f.pdf", "http://metadatos/latest", "http://red-interna/x",
                 "file:///etc/passwd", "ftp://publico/f.pdf", "http:///sin-host", ""):
        assert fichas._url_publica(malo) is False, malo


def test_una_ficha_a_una_direccion_interna_ni_se_descarga(monkeypatch, tmp_path):
    monkeypatch.setenv("FICHAS_DIR", str(tmp_path))
    monkeypatch.setattr(fichas, "_url_publica", lambda u: False)
    monkeypatch.setattr("app.scraping.cliente.obtener_bytes",
                        lambda u: (_ for _ in ()).throw(AssertionError("no debía descargar")))
    assert fichas.guardar_ficha("http://10.0.0.5/f.pdf") is None


def test_ruta_absoluta_solo_resuelve_nombres_propios(monkeypatch, tmp_path):
    monkeypatch.setenv("FICHAS_DIR", str(tmp_path))
    bueno = "ab" * 32 + ".pdf"
    (tmp_path / bueno).write_bytes(b"%PDF-")
    assert fichas.ruta_absoluta(bueno) == (tmp_path / bueno).resolve()
    for malo in (None, "", "../x.pdf", "x.pdf", bueno + "/..", "/" + bueno, "AB" * 32 + ".pdf",
                 ("cd" * 32) + ".pdf"):  # el último no existe
        assert fichas.ruta_absoluta(malo) is None, malo


# ── La tarea ─────────────────────────────────────────────────────────────

def test_la_tarea_llena_la_ruta_del_candidato(app, entorno):
    from app import db, tasks
    from app.catalogo.models import ProductoCandidato

    entorno.respuesta = _pdf(imagen=False)
    fila = ProductoCandidato(tipo_producto="bomba", url="https://fichas-prueba.example/p/1",
                             ficha_pdf_url="https://fichas-prueba.example/f.pdf")
    db.session.add(fila)
    db.session.commit()
    try:
        r = tasks.guardar_ficha_candidato(fila.id)
        assert r["estado"] == "guardada"
        db.session.refresh(fila)
        assert fila.ficha_pdf_ruta == r["ruta"] and (entorno.dir / fila.ficha_pdf_ruta).is_file()
        # Ya guardada: no vuelve a bajar nada.
        entorno.descargas.clear()
        assert tasks.guardar_ficha_candidato(fila.id)["estado"] == "nada_que_hacer"
        assert entorno.descargas == []
        assert tasks.guardar_ficha_candidato(99999999)["estado"] == "nada_que_hacer"
    finally:
        db.session.delete(fila)
        db.session.commit()


def test_una_ficha_que_falla_no_tumba_la_tarea_ni_llena_la_ruta(app, entorno, monkeypatch):
    from app import db, tasks
    from app.catalogo.models import ProductoCandidato

    fila = ProductoCandidato(tipo_producto="bomba", url="https://fichas-prueba.example/p/2",
                             ficha_pdf_url="https://fichas-prueba.example/f2.pdf")
    db.session.add(fila)
    db.session.commit()
    try:
        monkeypatch.setattr("app.catalogo.fichas.guardar_ficha",
                            lambda u: (_ for _ in ()).throw(OSError("disco lleno")))
        assert tasks.guardar_ficha_candidato(fila.id)["estado"] == "error"
        entorno.respuesta = b"no es pdf"
        monkeypatch.undo()
        assert tasks.guardar_ficha_candidato(fila.id)["estado"] in ("sin_ficha", "error")
        db.session.refresh(fila)
        assert fila.ficha_pdf_ruta is None
    finally:
        db.session.delete(fila)
        db.session.commit()
