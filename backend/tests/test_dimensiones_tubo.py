"""Las tablas de app/scraping/dimensiones_tubo.py contra el texto de las fichas de Amanco Wavin
(tests/fixtures/fabricantes/*.txt), fila por fila, y lo que de ellas sale: interior, variantes de clase, extracción."""
import pytest

import _tablas_fabricante as ficha
from app.scraping import dimensiones_tubo as dt
from app.scraping.diccionario import diccionario_publico
from app.scraping.extraccion_specs import extraer_specs

_FILAS = {
    "pvc_ingles": ficha.pvc_ingles, "pvc_irrigacion_ingles": ficha.pvc_irrigacion_ingles,
    "pvc_metrico": ficha.pvc_metrico, "pvc_metrico_irrigacion": ficha.pvc_metrico_irrigacion,
}


def _plano(filas):
    return {(c, n): tuple(v) for c, por in filas.items() for n, v in por.items()}


@pytest.mark.parametrize("tabla", list(_FILAS))
def test_las_tablas_de_pvc_son_las_del_pdf_fila_por_fila(tabla):
    assert _plano(dt.TABLAS[tabla]["filas"]) == _FILAS[tabla]()


def test_la_tabla_de_pead_es_la_del_pdf_fila_por_fila():
    filas, pulgadas = ficha.pead()
    assert _plano(dt.TABLAS["pead"]["filas"]) == filas
    assert {mm: dt._MM_A_PULG[mm] for mm in pulgadas} == {mm: float(eval(p.replace(" ", "+"))) for mm, p in pulgadas.items()}


def test_la_cedula_40_es_la_del_pdf_fila_por_fila():
    pdf = {p: v for p, v in ficha.pvc_sch40().items()}
    ya = {p: dt.TABLAS["pvc_cedula_40"]["filas"]["Cédula 40"][dt._PULG_A_MM[float(eval(p.replace(" ", "+")))]] for p in pdf}
    assert {p: (v[0], v[2]) for p, v in ya.items()} == pdf
    assert len(pdf) == 13


@pytest.mark.parametrize("material,clase,nominal,de,pared,interior,aprox", [
    ("pvc", "RD 26", 50, 60.3, 2.55, 55.2, False),
    ("pvc", "RD 26", '2"', 60.3, 2.55, 55.2, False),
    ("pvc", "RD 13.5", "1/2", 21.3, 1.85, 17.6, False),
    ("pvc", "Irr", 50, 60.3, 1.9, 56.5, False),
    ("pvc", "RD 51", 75, 89.1, 1.7, 85.7, False),
    ("pvc", "Clase 7", 160, 160.25, 4.75, 150.75, False),
    ("pvc", "Clase 3.5", 315, 315.5, 4.2, 307.1, False),
    ("pvc", "Cédula 40", '2"', 60.32, 3.91, 52.5, False),
    ("pvc", "Cédula 40", "1 1/2", 48.26, 3.68, 40.9, False),
    ("pead", "RD 11", '2"', 60.3, 5.5, 49.3, True),
    ("pead", "RD 41", 4, 114.3, 2.8, 108.7, True),
])
def test_casos_verificados_a_mano(material, clase, nominal, de, pared, interior, aprox):
    r = dt.diametro_interior_mm(material, clase, nominal)
    assert (r["exterior_mm"], r["pared_mm"], r["interior_mm"], r["aproximado"]) == (de, pared, interior, aprox)
    assert r["fuente"].startswith("https://") and r["fabricante"] == "Amanco Wavin" and r["tabla"]


@pytest.mark.parametrize("escrito", ["RD 26", "RD-26", "rd26", "SDR 26", "sdr-26", "Rd. 26"])
def test_la_clase_rd_se_normaliza(escrito):
    assert dt.normalizar_clase(escrito) == "RD 26"


@pytest.mark.parametrize("escrito,esperada", [
    ("Cédula 40", "Cédula 40"), ("cedula40", "Cédula 40"), ("Ced. 40", "Cédula 40"), ("Sch 40", "Cédula 40"),
    ("SCH-40", "Cédula 40"), ("Schedule 40", "Cédula 40"), ("Clase 7", "Clase 7"), ("C-7", "Clase 7"),
    ("clase 3.5", "Clase 3.5"), ("Irr", "Irr"), ("RD 51", "RD 51"), ("SDR 32,5", "RD 32.5"),
])
def test_las_demas_grafias_de_clase(escrito, esperada):
    assert dt.normalizar_clase(escrito) == esperada


@pytest.mark.parametrize("clase", [None, "", "26", "PN-10", "alta presión"])
def test_sin_clase_reconocible_no_se_adivina(clase):
    assert dt.normalizar_clase(clase) is None
    assert dt.diametro_interior_mm("pvc", clase, 50) is None


def test_fuera_de_tabla_es_none():
    assert dt.diametro_interior_mm("pvc", "RD 26", 13) is None  # el 13 mm solo existe en RD 13.5
    assert dt.diametro_interior_mm("pvc", "RD 26", 63) is None
    assert dt.diametro_interior_mm("pvc", "RD 6", '2"') is None  # RD 6 es de PEAD
    assert dt.diametro_interior_mm("poliducto", "RD 26", 50) is None
    assert dt.diametro_interior_mm("pvc", "Clase 7", '2"') is None  # el sistema métrico no tiene pulgadas
    assert dt.diametro_interior_mm("pvc", "RD 26", None) is None


@pytest.mark.parametrize("nominal", [2, "2", '2"', "2 pulg", 50, "50 mm", "2 in"])
def test_el_nominal_en_pulgadas_o_en_mm(nominal):
    assert dt.diametro_interior_mm("pvc", "RD 26", nominal)["interior_mm"] == 55.2


@pytest.mark.parametrize("nominal", ["1 1/2", "1-1/2", '1 1/2"', "1.5", 1.5, 38])
def test_el_nominal_con_fracciones(nominal):
    assert dt.diametro_interior_mm("pvc", "RD 26", nominal)["exterior_mm"] == 48.3


def test_el_medio_pulgada_con_fraccion_unicode():
    assert dt.diametro_interior_mm("pvc", "RD 13.5", "½")["exterior_mm"] == 21.3


def test_la_extraccion_de_un_nombre_real():
    s = extraer_specs('Tubo PVC hidráulico 2" RD-26 6 m', "tuberia")
    assert (s["material"], s["clase_presion"], s["diametro_nominal_pulg"]) == ("pvc", "RD-26", 2.0)
    assert s["diametro_interior_mm"] == 55.2
    assert "Amanco Wavin" in s["diametro_interior_origen"] and "https://" in s["diametro_interior_origen"]


def test_la_extraccion_en_pead_dice_que_es_aproximado():
    s = extraer_specs('Tubería de polietileno PEAD 2" SDR 11', "tuberia")
    assert s["material"] == "pead" and s["diametro_interior_mm"] == 49.3
    assert "aproximado" in s["diametro_interior_origen"]


def test_la_extraccion_sin_clase_no_inventa_interior():
    s = extraer_specs('Tubo PVC hidráulico 2" 6 m', "tuberia")
    assert "diametro_interior_mm" not in s and "diametro_interior_origen" not in s


def test_la_extraccion_con_interior_escrito_manda_sobre_la_tabla():
    s = extraer_specs('Tubo PVC hidráulico 2" RD-26. Diámetro interior: 54 mm', "tuberia")
    assert s["diametro_interior_mm"] == 54.0 and s["diametro_interior_origen"] == "la página del producto"


def test_la_extraccion_no_aplica_a_otros_materiales():
    assert "diametro_interior_mm" not in extraer_specs('Cinta de goteo 16 mm RD-26', "tuberia")


def test_el_diccionario_publico_trae_las_tablas_con_su_fuente():
    tablas = {t["id"]: t for t in diccionario_publico()["tablas_tubo"]}
    assert set(tablas) == set(dt.TABLAS)
    for t in tablas.values():
        assert t["fuente"].startswith("https://") and t["fabricante"] == "Amanco Wavin" and t["consultada"] == "2026-11-26"
        assert t["norma"] and t["filas"]
    fila = next(f for f in tablas["pvc_ingles"]["filas"] if f["clase"] == "RD 26" and f["nominal_pulg"] == 2)
    assert (fila["nominal_mm"], fila["interior_mm"]) == (50, 55.2)
    assert tablas["pead"]["aproximado"] is True
