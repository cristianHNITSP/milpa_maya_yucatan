"""`extraer_specs` para 'estructura' — lo mínimo que el bot necesita
sacar de un perfil metálico: el largo del tramo (lo único que
`calculos/tuberia.py::estructura()` de verdad usa para cotizar) y, si se
puede, qué forma es."""
import pytest

from app.scraping.extraccion_specs import extraer_specs


def test_tramo_de_seis_metros_se_reconoce():
    specs = extraer_specs("PTR 2x2 pulgadas, tramo de 6 m, entrega en Mérida.",
                          "estructura")
    assert specs["longitud_tramo_m"] == 6.0


def test_forma_ptr_se_reconoce():
    specs = extraer_specs("Vendo PTR calibre 14, tramo de 6 m.", "estructura")
    assert specs["forma_perfil"] == "ptr"


def test_forma_angulo_se_reconoce():
    specs = extraer_specs("Ángulo de acero de 1 1/2, tramo de 6 m.", "estructura")
    assert specs["forma_perfil"] == "angulo"


def test_sin_tramo_ni_forma_devuelve_vacio():
    assert extraer_specs("Perfil metálico, precio a consultar.", "estructura") == {}


# ── Tubería y cinta con goteros: el caso real de agrogomasonline.com ─────
from pathlib import Path

from app.scraping.busqueda_abierta import _texto_visible
from app.scraping.extraccion_specs import _precio_es_por_metro

_FIX = Path(__file__).parent / "fixtures" / "tiendas"


def test_titulo_real_de_agrogomasonline_da_caudal_separacion_diametro_y_rollo():
    specs = extraer_specs("TUB. C/GOTERO AUTOC. 2,2 l/h A 75 16mm (500mts)", "tuberia")
    assert specs["caudal_lph"] == 2.2
    assert specs["separacion_emisores_m"] == 0.75
    assert specs["diametro_nominal_mm"] == 16.0
    assert specs["longitud_tramo_m"] == 500.0
    assert specs["material"] == "cinta_goteo"


def test_pagina_real_de_agrogomasonline_da_las_mismas_specs():
    texto = _texto_visible((_FIX / "agrogomasonline_tuberia_75.html").read_text(encoding="utf-8"))
    specs = extraer_specs(texto, "tuberia")
    assert (specs["caudal_lph"], specs["separacion_emisores_m"],
            specs["diametro_nominal_mm"], specs["longitud_tramo_m"]) == (2.2, 0.75, 16.0, 500.0)


def test_024_euros_para_un_rollo_de_500_m_es_precio_por_metro():
    texto = _texto_visible((_FIX / "agrogomasonline_tuberia_75.html").read_text(encoding="utf-8"))
    # Sin la frase "por metro" cerca: lo delata que ningún rollo de 500 m cuesta 0,24.
    assert _precio_es_por_metro(texto, 0.24) is False
    assert _precio_es_por_metro(texto, 0.24, 500.0) is True
    assert _precio_es_por_metro(texto, 1450.0, 500.0) is False


def test_precio_por_metro_con_frase_y_coma_decimal():
    assert _precio_es_por_metro("Cinta 0,24 €/m IVA no incluido", 0.24) is True
    assert _precio_es_por_metro("Cinta 45.5 por metro", 45.5) is True
    assert _precio_es_por_metro("Rollo 1450", 1450.0) is False


@pytest.mark.parametrize("texto,metros", [
    ("goteros a 30 cm, 1.1 l/h", 0.3), ("goteros cada 20 cm 1.6 l/h", 0.2),
    ("emisores separados a 0,5 m, gotero 2 l/h", 0.5),
    ("goteo 4 l/h A 1,00 manguera", 1.0), ("gotero 2 l/h a 40 16mm", 0.4),
])
def test_separacion_de_emisores_en_cm_en_m_o_sin_unidad(texto, metros):
    assert extraer_specs(texto, "tuberia").get("separacion_emisores_m") == metros


def test_una_tuberia_sin_goteros_no_inventa_separacion():
    assert "separacion_emisores_m" not in extraer_specs("Tubo PVC 2 pulgadas RD-26 tramo de 6 m a 30 cm", "tuberia")


def test_el_espesor_en_mm_no_se_toma_por_diametro():
    assert "diametro_nominal_mm" not in extraer_specs("cinta goteo espesor 0,20 mm", "tuberia")


def test_el_nombre_decide_el_material_de_la_tuberia():
    """La página de una cinta menciona aspersores en sus menús; el nombre
    del producto manda (caso real: cinta de turiego guardada como aspersor)."""
    from app.scraping.extraccion_specs import material_de_tuberia
    assert material_de_tuberia("Cinta de riego AZUD SPRINT CPT Ø 16 mm") == "cinta_goteo"
    assert material_de_tuberia("TUB. C/GOTERO AUTOC. 2,2 l/h A 75 16mm (500mts)") == "cinta_goteo"
    assert material_de_tuberia("Cañón aspersor de riego 2 pulg") == "aspersor"
    assert material_de_tuberia("Tubo hidráulico 2 pulg") is None
    assert material_de_tuberia(None) is None


def test_rollo_con_punto_de_miles():
    """Caso real de turiego.es: «( 1.500 m.)» es un rollo de 1500 m, no de 1.5."""
    from app.scraping.extraccion_specs import extraer_specs
    s = extraer_specs("Se suministra en rollos de 0,15 cm. 1.500 m.", "tuberia")
    assert s["longitud_tramo_m"] == 1500


def test_tuberia_plana_es_manguera():
    """Caso real de turiego.es: la «Tubería plana FlexNET» de Netafim salía como
    aspersor porque el nombre no decía material y mandaba el texto de la página."""
    from app.scraping.extraccion_specs import material_de_tuberia
    assert material_de_tuberia('Tubería plana FlexNET de NETAFIM de Ø 2" a 4", con conectores rosca hembra 1/2" (Rollo 100 M.)') == "manguera"
    assert material_de_tuberia("Manguera plana lay flat 3 pulg") == "manguera"


def test_pe_100_y_pe_32_dan_material_por_el_nombre():
    from app.scraping.extraccion_specs import material_de_tuberia
    assert material_de_tuberia("Tubería PE 100 alimentario ø32mm 10atm. R:100m") == "pead"
    assert material_de_tuberia("Tubería PE 32 agrícola ø20mm 4atm. R:100m") == "poliducto"
    assert material_de_tuberia('Aspersor de impacto 3/4"') == "aspersor"
    assert material_de_tuberia("Estantería 100 tipe 100") != "pead"
