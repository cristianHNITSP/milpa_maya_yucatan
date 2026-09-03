"""Compatibilidad eléctrica panel↔controlador — SIMDES.

`voltaje_entrada_v` es texto de scraping, no un número limpio — estas
pruebas fijan qué formatos se saben leer y cuáles se dejan pasar sin
inventar un rango (mejor no avisar que avisar mal).
"""
from app.calculos.electrico import rango_voltaje_de, series_compatibles


def test_lee_rangos_con_guion_normal_y_en_dash():
    assert rango_voltaje_de("48–96 VDC") == (48.0, 96.0)
    assert rango_voltaje_de("200-400 VDC") == (200.0, 400.0)
    assert rango_voltaje_de("30 - 300 VDC") == (30.0, 300.0)


def test_sin_dos_numeros_no_hay_rango():
    """"N/A (interno)", vacío o un solo número: no se inventa nada."""
    assert rango_voltaje_de("N/A (interno)") is None
    assert rango_voltaje_de("") is None
    assert rango_voltaje_de(None) is None
    assert rango_voltaje_de("48 VDC") is None


def test_series_compatibles_encuentra_los_que_caben():
    # Voc 48, ventana 48-96: 1 y 2 en serie caben (48 y 96), 3 se pasa (144).
    assert series_compatibles(48.0, (48.0, 96.0)) == [1, 2]


def test_series_compatibles_vacio_si_ninguno_cabe():
    # Un panel de 500 V no cabe en ninguna cantidad dentro de 48-96 V.
    assert series_compatibles(500.0, (48.0, 96.0)) == []


def test_voc_invalido_no_revienta():
    assert series_compatibles(0, (48.0, 96.0)) == []
    assert series_compatibles(None, (48.0, 96.0)) == []
