"""La tabla de la ficha es un DATO aparte: el cálculo de siempre no cambia.

`al_punto_alto` da el mismo aspersor a la presión más alta de su ficha, para
comparar "más separados y con más bomba" contra lo que se propone hoy.
"""
from app.calculos.tuberia import _por_aspersion, al_punto_alto

ASP_1BR = {"material": "aspersor", "marca": "Truper", "modelo": "ASP-1BR",
           "alcance_m": 12.0, "caudal_lph": 2700.0, "presion_operacion_m": 28.12,
           "traslape": 0.6, "precio_mxn": 512.5}
CURVA = [{"presion_m": 28.12, "alcance_m": 12.0, "caudal_lph": 2700.0},
         {"presion_m": 63.28, "alcance_m": 15.0, "caudal_lph": 4350.0},
         {"presion_m": 42.19, "alcance_m": 14.0, "caudal_lph": 3400.0}]


def _cuenta(r):
    return [(c["piezas"], c["marco_m"], c["costo_total_mxn"], c["sectores"]) for c in r["cumplen"]]


def test_con_la_tabla_el_calculo_de_siempre_no_se_mueve():
    sin = _por_aspersion([ASP_1BR], 1.0, 10.0, 0.6)
    con = _por_aspersion([{**ASP_1BR, "curva_operacion": CURVA}], 1.0, 10.0, 0.6)
    assert _cuenta(con) == _cuenta(sin)
    assert con["piezas"] == sin["piezas"] == 49      # marco 14.4 → ceil(10000/207.36)


def test_el_punto_alto_es_el_de_mas_presion_aunque_no_vaya_al_final():
    alto = al_punto_alto({**ASP_1BR, "curva_operacion": CURVA})
    assert (alto["presion_operacion_m"], alto["alcance_m"], alto["caudal_lph"]) == (63.28, 15.0, 4350.0)
    r = _por_aspersion([alto], 1.0, 10.0, 0.6)
    assert r["marco_m"] == 18.0 and r["piezas"] == 31   # menos piezas, más agua cada una


def test_sin_tabla_el_punto_alto_es_el_mismo():
    assert al_punto_alto(ASP_1BR) is ASP_1BR
