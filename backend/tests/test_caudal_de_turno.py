"""El caudal de la bomba no puede quedar por debajo de lo que pide un aspersor.

Caso real que lo destapó: una zona de 0.12 ha por aspersión salía con la
bomba a 1.54 m³/h (volumen/HSP), siete aspersores de 1.59 y 2.7 m³/h, y diez
turnos — más turnos que aspersores, y ninguno recibiendo su caudal.
"""
from app.calculos.engine import calcular_potencia_bombeo
from app.calculos.tuberia import caudal_minimo_de_turno, distribucion

CHICO = {"material": "aspersor", "activo": True, "marca": "T", "modelo": "chico",
         "alcance_m": 10.8, "caudal_lph": 1590.0, "precio_mxn": 305.0}
GRANDE = {"material": "aspersor", "activo": True, "marca": "T", "modelo": "grande",
          "alcance_m": 12.2, "caudal_lph": 2700.0, "precio_mxn": 512.5}


def test_el_piso_es_el_aspersor_de_menor_caudal():
    assert caudal_minimo_de_turno([CHICO, GRANDE], ["aspersion"]) == 1.59


def test_el_goteo_no_pone_piso():
    assert caudal_minimo_de_turno([CHICO, GRANDE], ["goteo"]) is None


def test_nunca_hay_mas_turnos_que_aspersores():
    d = distribucion([CHICO, GRANDE], area_ha=0.12, separacion_cintas_m=0.75,
                     caudal_bomba_m3h=1.59, metodo_riego="aspersion")
    for c in d["cumplen"]:
        assert c["sectores"] <= c["piezas"]
    assert d["sectores"] <= d["piezas"]


def test_el_aspersor_que_la_bomba_no_alimenta_no_cumple():
    d = distribucion([CHICO, GRANDE], area_ha=0.12, separacion_cintas_m=0.75,
                     caudal_bomba_m3h=1.59, metodo_riego="aspersion")
    assert [c["modelo"] for c in d["cumplen"]] == ["chico"]
    assert [a["modelo"] for a in d["no_caben"]] == ["grande"]
    assert d["caudal_insuficiente"] is False


def test_con_bomba_holgada_se_abren_varios_por_turno():
    d = distribucion([CHICO], area_ha=0.12, separacion_cintas_m=0.75,
                     caudal_bomba_m3h=3.3, metodo_riego="aspersion")
    fila = d["cumplen"][0]
    assert fila["aspersores_por_turno"] == 2
    assert fila["sectores"] == -(-fila["piezas"] // 2)


def test_sin_piso_la_potencia_es_la_de_siempre():
    comun = dict(demanda_m3_dia=9.86, cdt_m=35.59, hsp=6.4035,
                 eta_bomba=0.3, eta_transporte=0.8, eta_panel=0.7545)
    assert calcular_potencia_bombeo(**comun) == calcular_potencia_bombeo(**comun, caudal_m3h=None)
    # Un piso por debajo de volumen/HSP tampoco cambia nada.
    assert calcular_potencia_bombeo(**comun) == calcular_potencia_bombeo(**comun, caudal_m3h=1.0)


def test_con_piso_la_potencia_sigue_al_caudal():
    comun = dict(demanda_m3_dia=9.86, cdt_m=35.59, hsp=6.4035,
                 eta_bomba=0.3, eta_transporte=0.8, eta_panel=0.7545)
    _, sin = calcular_potencia_bombeo(**comun)
    _, con = calcular_potencia_bombeo(**comun, caudal_m3h=1.59)
    # Potencia proporcional al caudal a igual carga.
    assert abs(con / sin - 1.59 / (9.86 / 6.4035)) < 0.01
