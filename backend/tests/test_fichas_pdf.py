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


# ── Retroalimentación del técnico (29-nov-2026) ──────────────────────────

LONGI = ("Longi Hi-MO X6 LR5-54HTH 430 W panel solar monocristalino. Potencia maxima 430 W. Voltaje de circuito abierto "
         "37.5 V. Corriente de cortocircuito 14.5 A. Dimensiones 1722 x 1134 x 30 mm. Garantia de 12 anos.")


def test_un_pdf_de_pura_imagen_se_guarda_si_el_ocr_da_texto(entorno, monkeypatch):
    """Riel Aluminext NXT-RX: ficha PDF de imagen. Con OCR es una ficha válida; se guarda el original, sin comprimir."""
    crudo = _pdf(texto=None)
    entorno.respuesta = crudo
    monkeypatch.setattr("app.scraping.pdf.texto_de_pdf_con_ocr", lambda c: ("Riel Aluminext NXT-RX 4.2 m", "Riel"))
    nombre = fichas.guardar_ficha("https://tienda.example/riel.pdf")
    assert nombre == hashlib.sha256(crudo).hexdigest() + ".pdf"
    assert (entorno.dir / nombre).read_bytes() == crudo


def test_un_pdf_de_imagen_sin_ocr_ni_texto_sigue_sin_guardarse(entorno, monkeypatch):
    entorno.respuesta = _pdf(texto=None)
    monkeypatch.setattr("app.scraping.pdf.texto_de_pdf_con_ocr", lambda c: None)
    assert fichas.guardar_ficha("https://tienda.example/vacio.pdf") is None
    monkeypatch.setattr("app.scraping.pdf.texto_de_pdf_con_ocr", lambda c: (_ for _ in ()).throw(RuntimeError("sin tesseract")))
    assert fichas.guardar_ficha("https://tienda.example/vacio.pdf") is None


def test_ficha_que_no_nombra_la_marca_ni_el_modelo_no_es_del_producto(entorno):
    entorno.respuesta = _pdf(texto=LONGI, imagen=False)
    nombre = fichas.guardar_ficha("https://tienda.example/longi.pdf")
    assert fichas.ficha_es_del_producto(nombre, "Longi", "LR5-54HTH")
    assert fichas.ficha_es_del_producto(nombre, "Otra", "LR5 54HTH")      # el modelo basta (sin espacios ni guiones)
    assert not fichas.ficha_es_del_producto(nombre, "Austa", "AU-410")
    assert fichas.ficha_es_del_producto(nombre, None, None)               # nada con qué comparar


def _producto_y_pagina(app, monkeypatch, enlace):
    from app import db
    from app.catalogo.models import CandidatoDocumento
    monkeypatch.setattr("app.scraping.cliente.obtener_html",
                        lambda u: (f'<a href="{enlace}">Ficha técnica</a>' if enlace else "<p>sin enlaces</p>", None))
    with app.app_context():
        CandidatoDocumento.query.filter_by(producto_tipo="panel_solar", producto_id=987654).delete()
        db.session.commit()


def test_anexar_ficha_ajena_no_se_anexa_salvo_que_la_tienda_la_enlace(app, entorno, monkeypatch):
    from app import db
    from app.catalogo.models import CandidatoDocumento
    url = "https://tienda.example/longi.pdf"
    entorno.respuesta = _pdf(texto=LONGI, imagen=False)
    # la base local puede no tener aún la migración que admite candidato_id NULL: no se escribe la fila
    monkeypatch.setattr(db.session, "add", lambda fila: None)
    monkeypatch.setattr(db.session, "flush", lambda: None)
    with app.app_context():
        try:
            _producto_y_pagina(app, monkeypatch, None)
            # sin enlace de la tienda: ni marca ni modelo del producto en el PDF → no se anexa
            assert fichas.anexar_documento_a_producto("panel_solar", 987654, url, "Ficha", "ficha", marca="Austa",
                                                      modelo="AU-410", pagina_tienda="https://tienda.example/p") is None
            assert CandidatoDocumento.query.filter_by(producto_tipo="panel_solar", producto_id=987654).count() == 0
            assert not list(entorno.dir.glob("*.pdf"))                    # y el archivo huérfano se borra
            # la tienda enlaza ese PDF como su ficha → sí
            _producto_y_pagina(app, monkeypatch, url)
            doc = fichas.anexar_documento_a_producto("panel_solar", 987654, url, "Ficha", "ficha", marca="Austa",
                                                     modelo="AU-410", pagina_tienda="https://tienda.example/p")
            assert doc is not None and doc.tipo == "ficha"
            # una ficha que sí nombra el modelo pasa sin necesidad de la tienda
            db.session.rollback()
            assert fichas.anexar_documento_a_producto("panel_solar", 987655, url, "Ficha", "ficha", marca="Longi",
                                                      modelo="LR5-54HTH") is not None
        finally:
            db.session.rollback()
            CandidatoDocumento.query.filter(CandidatoDocumento.producto_id.in_([987654, 987655])).delete(synchronize_session=False)
            db.session.commit()
