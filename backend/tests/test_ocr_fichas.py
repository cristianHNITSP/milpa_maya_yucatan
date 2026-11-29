"""OCR de fichas escaneadas: tolerante a la falta de binarios, con topes de tamaño y de tiempo."""
import io
import shutil

import pytest

from app.scraping import ocr
from app.scraping.pdf import texto_de_pdf_con_ocr

HAY_TESSERACT = bool(shutil.which("tesseract") and shutil.which("pdftoppm"))


def _pdf_imagen(texto="BOMBA SOLAR KOLOS3 1 HP 24 V\nCaudal 6 m3/h\nCarga 40 m"):
    """PDF escaneado de mentira: una imagen con texto y ninguna capa de texto."""
    from PIL import Image, ImageDraw, ImageFont
    img = Image.new("L", (1400, 500), 255)
    d = ImageDraw.Draw(img)
    fuente = ImageFont.load_default(size=48)
    for n, linea in enumerate(texto.split("\n")):
        d.text((40, 40 + n * 100), linea, fill=0, font=fuente)
    buf = io.BytesIO()
    img.save(buf, "PDF", resolution=200)
    return buf.getvalue(), img


def test_sin_binarios_devuelve_none(monkeypatch):
    monkeypatch.setattr(ocr, "_binario", lambda nombre: None)
    assert ocr.texto_ocr_de_pdf(b"%PDF-1.4 cualquier cosa") is None
    assert ocr.texto_ocr_de_imagen(b"\x89PNG\r\n\x1a\n" + b"0" * 50) is None


def test_el_tope_de_tamano_corta_antes_de_lanzar_nada(monkeypatch):
    monkeypatch.setattr(ocr, "_binario", lambda nombre: "/usr/bin/" + nombre)
    monkeypatch.setattr(ocr, "_correr", lambda *a, **k: pytest.fail("no debió lanzar ningún proceso"))
    grande = b"%PDF-" + b"0" * ocr.MAX_BYTES
    assert ocr.texto_ocr_de_pdf(grande) is None
    assert ocr.texto_ocr_de_imagen(b"\x89PNG\r\n\x1a\n" + b"0" * ocr.MAX_BYTES) is None
    assert ocr.texto_ocr_de_pdf(b"") is None


def test_un_proceso_que_se_pasa_del_tiempo_da_none(monkeypatch):
    monkeypatch.setattr(ocr, "_binario", lambda nombre: "/usr/bin/" + nombre)

    def _lento(args, timeout):
        raise ocr._Sobrepasado
    monkeypatch.setattr(ocr, "_correr", _lento)
    assert ocr.texto_ocr_de_pdf(b"%PDF-1.4 x") is None


def test_un_binario_que_no_se_puede_ejecutar_da_none(monkeypatch):
    monkeypatch.setattr(ocr, "_binario", lambda nombre: "/no/existe/" + nombre)
    assert ocr.texto_ocr_de_pdf(b"%PDF-1.4 x") is None


def test_los_argumentos_son_una_lista_y_nunca_shell(monkeypatch):
    llamadas = []

    class _R:
        returncode = 1
        stdout = b""
    monkeypatch.setattr(ocr, "_binario", lambda nombre: "/usr/bin/" + nombre)
    monkeypatch.setattr(ocr.subprocess, "run", lambda args, **kw: llamadas.append((args, kw)) or _R())
    ocr.texto_ocr_de_pdf(b"%PDF-1.4 x; rm -rf /")
    args, kw = llamadas[0]
    assert isinstance(args, list) and not kw.get("shell") and kw["timeout"] <= ocr.TOPE_RASTER
    assert args[0] == "/usr/bin/pdftoppm" and "-r" in args and "300" in args and "-gray" in args


def test_resultado_con_poco_texto_es_none():
    assert ocr._resultado(["", "  \n"]) is None
    plano, layout = ocr._resultado(["Bomba   solar    KOLOS3 de 1 HP a 24 V de corriente directa\n"])
    assert "  " not in plano and "  " in layout


def test_pdf_con_texto_no_lanza_ocr(monkeypatch):
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(595, 842), pageCompression=0)
    for n in range(12):
        c.drawString(40, 800 - n * 14, f"Bomba solar sumergible modelo X{n} potencia 1 HP caudal 6 m3/h")
    c.save()
    monkeypatch.setattr(ocr, "texto_ocr_de_pdf", lambda *a, **k: pytest.fail("tenía texto: no hace falta OCR"))
    plano, layout = texto_de_pdf_con_ocr(buf.getvalue())
    assert "sumergible" in plano and "sumergible" in layout


def test_pdf_sin_texto_cae_al_ocr(monkeypatch):
    pdf, _ = _pdf_imagen()
    monkeypatch.setattr(ocr, "texto_ocr_de_pdf", lambda crudo, paginas=4: ("plano ocr", "layout ocr"))
    assert texto_de_pdf_con_ocr(pdf) == ("plano ocr", "layout ocr")


@pytest.mark.skipif(not HAY_TESSERACT, reason="tesseract/pdftoppm no están instalados en este entorno")
def test_ocr_real_de_un_pdf_imagen():
    pdf, _ = _pdf_imagen()
    plano, layout = ocr.texto_ocr_de_pdf(pdf)
    assert "KOLOS3" in plano.upper() and "caudal" in plano.lower()
    assert texto_de_pdf_con_ocr(pdf)[0] == plano


@pytest.mark.skipif(not HAY_TESSERACT, reason="tesseract no está instalado en este entorno")
def test_ocr_real_de_una_imagen_png():
    _, img = _pdf_imagen()
    buf = io.BytesIO()
    img.save(buf, "PNG")
    plano, _layout = ocr.texto_ocr_de_imagen(buf.getvalue())
    assert "KOLOS3" in plano.upper()


def test_dos_pasadas_psm4_primero_y_topes(monkeypatch):
    assert (ocr.TOPE_PAGINA, ocr.TOPE_TOTAL, ocr.DPI, ocr._PASADAS) == (45, 180, "300", ("4", "6"))
    llamadas = []

    class _R:
        def __init__(self, salida=b""):
            self.returncode, self.stdout = 0, salida

    def _falso(args, timeout):
        llamadas.append(args)
        if "pdftoppm" in args[0]:
            from pathlib import Path
            Path(args[-1] + "-1.png").write_bytes(b"png")
            return _R()
        return _R(("texto de la pasada psm " + args[args.index("--psm") + 1] + " con suficientes letras y numeros 12345").encode())
    monkeypatch.setattr(ocr, "_binario", lambda nombre: "/usr/bin/" + nombre)
    monkeypatch.setattr(ocr, "_correr", _falso)
    pasadas = ocr.textos_ocr_por_pasada(b"%PDF-1.4 x")
    assert [p.split("psm ")[1][:1] for p in pasadas] == ["4", "6"]
    plano, layout = ocr.texto_ocr_de_pdf(b"%PDF-1.4 x")
    assert plano.index("psm 4") < plano.index("psm 6") and layout == pasadas[0] and "psm 6" not in layout


def test_la_segunda_pasada_solo_completa_lo_que_la_primera_no_dio():
    # 1.25 en una pasada y 1.2 por ruido en la otra: leídas juntas serían ambiguas; por separado manda la primera
    pasadas = ['BOMBA 3" - DESCARGA DE AGUA 1.25" NPT', 'DESCARGA DE AGUA 1.2" NPT. Potencia 1 HP']
    assert ocr.extraer_specs_ocr(pasadas, "bomba") == {"diametro_descarga_pulg": 1.25, "potencia_hp": 1.0}
    juntas = "\n".join(pasadas)
    from app.scraping.extraccion_specs import extraer_specs
    assert extraer_specs(juntas, "bomba").get("potencia_hp") == 1.0


def test_descarga_de_agua_y_salida_npt():
    from app.scraping.extraccion_specs import extraer_specs
    for texto, esperado in [('BOMBA 3" - DESCARGA DE AGUA 1.25" NPT', 1.25), ('Salida 1.5" NPT', 1.5),
                            ('Descarga de agua 2" NPT', 2), ('Salida de agua 3/4" NPT', 0.75)]:
        assert extraer_specs(texto, "bomba").get("diametro_descarga_pulg") == esperado, texto
