"""Cuando ninguna bomba cumple, el aviso dice CUÁL regla las tumbó.

Reportado en producción: 0.64 ha por aspersión → 55.6 m, 6.85 m³/h,
5.73 kWp. El aviso decía "ninguna bomba cubre 55.6 m con 6.85 m³/h" y tres
bombas sí cubrían carga y caudal; lo que faltaba era una bomba que admita
un arreglo de 5.7 kWp. El agricultor se quedó sin bomba y sin saber por qué.
"""
from app.calculos.selector import diagnostico_sin_bomba, bombas_compatibles

BOMBAS = [
    {"marca": "EVANS", "modelo": "SD4100ME300G3", "activo": True, "tipo_bomba": "sumergible",
     "caudal_max_m3h": 22.71, "carga_max_m": 60.0, "fv_min_kwp": 1.5, "fv_max_kwp": 2.5},
    {"marca": "HYUNDAI", "modelo": "HYWP3020", "activo": True, "tipo_bomba": "sumergible",
     "caudal_max_m3h": 14.1, "carga_max_m": 80.0, "fv_min_kwp": 3.0, "fv_max_kwp": 5.0},
    {"marca": "ALTAMIRA", "modelo": "KOR4.5", "activo": True, "tipo_bomba": "sumergible",
     "caudal_max_m3h": 21.0, "carga_max_m": 40.0, "fv_min_kwp": 3.0, "fv_max_kwp": 6.0},
    {"marca": "IUSA", "modelo": "chica", "activo": True, "tipo_bomba": "sumergible",
     "caudal_max_m3h": 13.5, "carga_max_m": 7.0, "fv_min_kwp": 1.0, "fv_max_kwp": 2.0},
]
CTX = {"pfv_kwp": 5.726, "carga_requerida_m": 55.57, "caudal_requerido_m3h": 6.853,
       "profundidad_pozo_m": 21.1, "arreglos_kwp": [5.775, 5.83]}


def test_ninguna_cumple_y_el_diagnostico_dice_por_que():
    assert bombas_compatibles(BOMBAS, CTX) == []
    d = diagnostico_sin_bomba(BOMBAS, CTX)
    assert d["codigo"] == "sin_bomba"
    assert d["motivo_dominante"] == "potencia_fv_en_rango"
    # Las dos que SÍ dan carga y caudal aparecen como candidatas, con su regla.
    modelos = {c["modelo"]: c["regla"] for c in d["candidatas"]}
    assert modelos["SD4100ME300G3"] == "potencia_fv_en_rango"
    assert modelos["HYWP3020"] == "potencia_fv_en_rango"
    # La KOR4.5 falla carga (una regla): también candidata, con SU motivo.
    assert modelos["KOR4.5"] == "carga_alcanza"
    # La chica falla dos reglas: no es candidata.
    assert "chica" not in modelos
    assert "5.7 kWp" in d["mensaje"] and "la mayor llega a 5.0 kWp" in d["mensaje"]
    assert d["necesita"] == {"carga_m": 55.6, "caudal_m3h": 6.85, "kwp": 5.73}


def test_con_carga_como_cuello_el_mensaje_lo_dice():
    ctx = {**CTX, "pfv_kwp": 4.0, "arreglos_kwp": [4.0], "carga_requerida_m": 70.0}
    d = diagnostico_sin_bomba(BOMBAS, ctx)
    assert d["motivo_dominante"] == "carga_alcanza"
    assert "levanta 70.0 m" in d["mensaje"]
