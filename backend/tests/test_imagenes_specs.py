"""Especificaciones publicadas como IMAGEN: selección de las <img>, OCR real de la tabla de Solarmat y guardado."""
import shutil
from pathlib import Path

import pytest

from app.scraping import cliente, imagenes_specs as m
from app.scraping.tablas import fila_del_modelo

F = Path(__file__).parent / "fixtures" / "imagenes"
BASE = "https://solarmat.es/es/Bombas-de-agua-sumergibles/electrobomba-sumergible-4-triton-sqi-18-75cv-trifasica-400v.html"
CURVAS = "http://solarmat.es/img/cms/Nuevos/sqi-curvas.jpg"
con_tesseract = pytest.mark.skipif(not shutil.which("tesseract"), reason="sin tesseract")


@pytest.fixture(scope="module")
def html():
    return (F / "solarmat_sqi18.html").read_text(errors="replace")


def test_solarmat_toma_las_imagenes_de_la_descripcion(html):
    urls = m.imagenes_de_especificaciones(html, BASE)
    assert CURVAS in urls
    assert "http://solarmat.es/img/cms/Nuevos/electrobomba-sumergible-triton-rendimiento.jpg" in urls


def test_solarmat_deja_fuera_logos_pagos_relacionados_y_galeria(html):
    urls = m.imagenes_de_especificaciones(html, BASE)
    for malo in ("logo", "formas-de-pago", "whatsapp", "mapamundi", "16880-home_default", "17110-medium_default",
                 "17110-large_default"):
        assert not any(malo in u for u in urls), malo


def test_excluye_svg_gif_chicas_y_relacionados_y_resuelve_srcset():
    h = """<div id="product-description"><img src="/a/tabla.svg"><img src="/a/b.gif"><img src="/a/ficha-chica.png" width="120" height="90">
    <img data-src="/a/datos.png" srcset="/a/datos-400.png 400w, /a/datos-1200.png 1200w"></div>
    <div class="related-products"><img src="/a/otro-tabla.png"></div><img src="/img/logo-tabla.png"><img src="/x/curva-bomba.png">"""
    assert m.imagenes_de_especificaciones(h, "https://t.mx/p") == ["https://t.mx/a/datos-1200.png", "https://t.mx/x/curva-bomba.png"]


def test_tope_de_imagenes():
    h = "".join(f'<div class="rte"><img src="/i/{n}.png"></div>' for n in range(20))
    assert len(m.imagenes_de_especificaciones(h, "https://t.mx/", 5)) == 5


# Encabezado de varias líneas (l/min, m3/h) con las alturas por caudal: una tabla de selección leída por OCR.
TABLA = """\
 TIPO         MOTOR - MOTEUR                 CAUDAL - CAPACITY - DEBIT
 TYPE         CV        KW        l/min.   0     100    150    200    233    267    300    333
                                  m3/h     0      6      9     12     14     16     18     20
 SQI 7         3        2,2                45     35     32     30     28     25     22     19
 SQI 18        7,5      5,5                98     89     81     78     71     63     55     46
 SQI 24        10       7,5               145    130    118    110    104     91     84     72
"""


def test_fila_de_tabla_de_seleccion_con_encabezado_de_varias_lineas():
    t = fila_del_modelo(TABLA, "SQI 18", "bomba")
    assert "Carga máxima: 98 m" in t and "Potencia: 7,5 CV" in t


def test_tabla_de_seleccion_dudosa_da_vacio():
    assert fila_del_modelo(TABLA, "SQI 99", "bomba") == ""
    assert fila_del_modelo(TABLA.replace("98     89", "98     xx"), "SQI 18", "bomba") == ""
    # alturas que suben con el caudal: no es una curva de bomba
    assert fila_del_modelo(TABLA.replace("98     89     81     78     71     63     55     46",
                                         "98     89     81     78     71     63     55     99"), "SQI 18", "bomba") == ""


@con_tesseract
def test_ocr_real_de_la_tabla_de_solarmat(html, monkeypatch):
    crudo = (F / "sqi-curvas.jpg").read_bytes()
    monkeypatch.setattr(cliente, "obtener_bytes", lambda url, bytes_max=0: (crudo, None))
    r = m.specs_de_imagenes(html, BASE, "bomba", "SQI 18")
    assert r["specs"]["carga_max_m"] == pytest.approx(98)
    assert r["specs"]["potencia_hp"] == pytest.approx(7.4, abs=0.1)  # 7,5 CV en HP
    assert r["imagenes"] and all(o["chars"] > 0 for o in r["ocr"])


def test_guardar_imagen_como_documento_del_producto(tmp_path, monkeypatch):
    from app.catalogo import fichas
    monkeypatch.setenv("FICHAS_DIR", str(tmp_path))
    monkeypatch.setattr(fichas, "_url_publica", lambda u: True)
    crudo = (F / "sqi-curvas.jpg").read_bytes()
    monkeypatch.setattr(cliente, "obtener_bytes", lambda url, bytes_max=0: (crudo, None))
    nombre = fichas.guardar_ficha(CURVAS)
    assert nombre and nombre.endswith(".jpg") and (tmp_path / nombre).read_bytes() == crudo
    assert fichas.ruta_absoluta(nombre) is not None and fichas.tipo_mime(nombre) == "image/jpeg"
    assert fichas.guardar_ficha(CURVAS) == nombre
