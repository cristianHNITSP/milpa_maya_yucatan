"""Tablas de fichas técnicas: una fila por modelo (Aguatec FIX) y una columna por modelo (JA Solar). Los textos
de `tests/fixtures/tablas/` son la salida REAL de `extract_text(extraction_mode="layout")` de pypdf sobre las
fichas publicadas."""
import io
from pathlib import Path

import pytest

from app.scraping.extraccion_specs import extraer_specs
from app.scraping.pdf import texto_layout_de_pdf
from app.scraping.tablas import fila_del_modelo

_FIX = Path(__file__).parent / "fixtures" / "tablas"
AGUATEC = (_FIX / "aguatec_fix_layout.txt").read_text(encoding="utf-8")
JASOLAR = (_FIX / "jasolar_jam72s30_560_585_es_layout.txt").read_text(encoding="utf-8")


def _specs(texto, modelo, tipo):
    return extraer_specs(fila_del_modelo(texto, modelo, tipo), tipo)


# ── Fila por modelo: Aguatec FIX ─────────────────────────────────────────

def test_fix10e_da_potencia_y_descarga():
    s = _specs(AGUATEC, "FIX10E", "bomba")
    assert s["potencia_hp"] == 1 and s["diametro_descarga_pulg"] == 1


def test_fix05e_y_fix15e_dan_su_propia_potencia():
    assert _specs(AGUATEC, "FIX05E", "bomba")["potencia_hp"] == 0.5
    assert _specs(AGUATEC, "FIX15E", "bomba")["potencia_hp"] == 1.5


def test_celda_combinada_no_se_hereda_de_la_fila_de_arriba():
    sintetico = fila_del_modelo(AGUATEC, "FIX15E/3230", "bomba")
    assert "Potencia" not in sintetico                      # el HP está en una celda combinada, vacía en esta fila
    assert "Corriente: 3.5 A" in sintetico and "FASES: 3" in sintetico and "Voltaje: 230 V" in sintetico
    assert "potencia_hp" not in extraer_specs(sintetico, "bomba")


def test_el_codigo_se_normaliza():
    assert fila_del_modelo(AGUATEC, "fix 10e", "bomba") == fila_del_modelo(AGUATEC, "FIX10E", "bomba") != ""
    assert fila_del_modelo(AGUATEC, "FIX-15E/3230", "bomba") == fila_del_modelo(AGUATEC, "FIX15E 3230", "bomba") != ""


def test_modelo_que_no_esta_o_sin_tabla_da_vacio():
    assert fila_del_modelo(AGUATEC, "FIX99E", "bomba") == ""
    assert fila_del_modelo(AGUATEC, "FIX1", "bomba") == ""          # un prefijo no es el modelo
    assert fila_del_modelo("Bomba sumergible 1 HP, 110 V", "FIX10E", "bomba") == ""
    assert fila_del_modelo("", "FIX10E", "bomba") == "" and fila_del_modelo(AGUATEC, "", "bomba") == ""


def test_dos_celdas_en_la_misma_columna_no_dan_dato():
    tabla = ("  CÓDIGO       HP        kW       AMP.\n"
             "  AB100        1         0.75     9  12\n")
    # «12» cae en la columna AMP. igual que «9»: ninguno de los dos se toma
    sintetico = fila_del_modelo(tabla, "AB100", "bomba")
    assert "Potencia: 1 HP" in sintetico and "Corriente" not in sintetico


def test_modelo_repetido_en_la_tabla_no_se_adivina():
    tabla = ("  CÓDIGO       HP        kW       AMP.\n"
             "  AB100        1         0.75     9\n"
             "  AB100        2         1.5      14\n")
    assert fila_del_modelo(tabla, "AB100", "bomba") == ""


# ── Columna por modelo: JA Solar ─────────────────────────────────────────

def test_panel_columna_del_modelo_por_posicion():
    for modelo, w, voc, vmp, isc, imp, ef in [
        ("JAM72S30-560/LR", 560, 49.59, 41.49, 14.25, 13.50, 21.2),
        ("JAM72S30-575/LR", 575, 50.13, 42.05, 14.44, 13.67, 21.7),
        ("JAM72S30-585/LR", 585, 50.49, 42.42, 14.56, 13.79, 22.1),
    ]:
        s = _specs(JASOLAR, modelo, "panel_solar")
        assert (s["potencia_w"], s["voltaje_oc_v"], s["voltaje_mpp_v"], s["corriente_sc_a"], s["corriente_mpp_a"],
                s["eficiencia_pct"]) == (w, voc, vmp, isc, imp, ef), modelo


def test_panel_celda_combinada_vale_para_todos_los_modelos():
    for modelo in ("JAM72S30-560/LR", "JAM72S30-575/LR", "JAM72S30-585/LR"):
        assert _specs(JASOLAR, modelo, "panel_solar")["coef_temp_pmax_pct"] == -0.35, modelo


def test_panel_modelo_sin_sufijo_o_sin_la_serie():
    assert _specs(JASOLAR, "JAM72S30-565", "panel_solar")["potencia_w"] == 565
    assert _specs(JASOLAR, "jam72s30 570 lr", "panel_solar")["potencia_w"] == 570
    assert fila_del_modelo(JASOLAR, "JAM72S30-590/LR", "panel_solar") == ""
    assert fila_del_modelo(JASOLAR, "JAM72S30", "panel_solar") == ""      # sin potencia no se sabe cuál columna


def test_panel_no_mezcla_la_tabla_noct():
    # la segunda tabla (NOCT) repite los modelos con otra potencia: la de CPE es la primera
    assert _specs(JASOLAR, "JAM72S30-560/LR", "panel_solar")["potencia_w"] == 560


def _fila(*celdas):
    """Una línea con cada texto en su columna de carácter: ((3, "Modelo"), (40, "A-1"), ...)."""
    linea = ""
    for col, texto in celdas:
        linea = linea.ljust(col) + texto
    return linea


def test_encabezado_con_sufijos_sueltos():
    tabla = "\n".join([
        _fila((3, "Modelo"), (40, "JAM72S30-545"), (56, "-550"), (68, "-555")),
        _fila((3, "Potencia máxima (Pmax) [W]"), (43, "545"), (57, "550"), (69, "555")),
        _fila((3, "Tensión en máxima potencia (Vmp) [V]"), (43, "41,80"), (57, "41,96"), (69, "42,12")),
    ])
    s = _specs(tabla, "JAM72S30-550", "panel_solar")
    assert s["potencia_w"] == 550 and s["voltaje_mpp_v"] == 41.96
    assert _specs(tabla, "JAM72S30-555", "panel_solar")["potencia_w"] == 555


def test_celda_vacia_en_la_columna_del_modelo_no_hereda():
    tabla = "\n".join([
        _fila((3, "TIPO"), (40, "M-540"), (56, "M-545"), (72, "M-550")),
        _fila((3, "Potencia máxima (Pmax) [W]"), (42, "540"), (74, "550")),
        _fila((3, "Voltaje de circuito abierto (Voc) [V]"), (41, "49,5"), (57, "49,6"), (73, "49,7")),
    ])
    s = _specs(tabla, "M-545", "panel_solar")
    assert "potencia_w" not in s and s["voltaje_oc_v"] == 49.6


# ── texto_layout_de_pdf ──────────────────────────────────────────────────

def test_texto_layout_conserva_las_columnas():
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(595, 842), pageCompression=0)
    for y, fila in ((800, ("CODIGO", "HP", "kW", "AMP.")), (780, ("AB100", "1", "0.75", "9"))):
        for x, t in zip((40, 160, 260, 360), fila):
            c.drawString(x, y, t)
    c.drawString(40, 700, "Bomba de superficie para riego " * 3)
    c.save()
    texto = texto_layout_de_pdf(buf.getvalue())
    assert texto and specs_de(texto, "AB100")["potencia_hp"] == 1


def specs_de(texto, modelo):
    return _specs(texto, modelo, "bomba")


def test_texto_layout_de_algo_que_no_es_pdf_es_none():
    assert texto_layout_de_pdf(b"no soy un pdf") is None
