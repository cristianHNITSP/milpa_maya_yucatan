"""estimar(): función pura. Una prueba por regla de C2."""
from app.catalogo.estimador import estimar


def _asp(n, **extra):
    return {"material": "aspersor", "alcance_m": 10 + n, "presion_operacion_m": 20 + n,
            "caudal_lph": 500 + 100 * n, "estimados": {}, **extra}


def test_aspersor_sin_alcance_ni_presion_usa_la_mediana_de_vecinos():
    cat = [_asp(n) for n in (1, 2, 3, 4, 5)]
    r = estimar("tuberia", {"material": "aspersor"}, cat)
    assert r["alcance_m"]["valor"] == 13 and r["alcance_m"]["n"] == 5
    assert r["presion_operacion_m"]["valor"] == 23
    assert "mediana de 5 aspersores" in r["alcance_m"]["metodo"]


def test_menos_de_3_vecinos_no_estima():
    r = estimar("tuberia", {"material": "aspersor"}, [_asp(1), _asp(2)])
    assert "alcance_m" not in r and "presion_operacion_m" not in r


def test_un_vecino_estimado_no_cuenta_como_base():
    cat = [_asp(1), _asp(2), _asp(3, estimados={"alcance_m": {"valor": 13}})]
    assert "alcance_m" not in estimar("tuberia", {"material": "aspersor"}, cat)


def test_nunca_toca_un_campo_con_valor():
    cat = [_asp(n) for n in (1, 2, 3)]
    r = estimar("tuberia", {"material": "aspersor", "alcance_m": 99}, cat)
    assert "alcance_m" not in r and "presion_operacion_m" in r


def test_con_caudal_usa_los_3_mas_cercanos_en_caudal():
    cat = [_asp(n) for n in (1, 2, 3, 4, 5)]
    r = estimar("tuberia", {"material": "aspersor", "caudal_lph": 1000}, cat)
    # caudales 600..1000: los 3 mas cercanos a 1000 son n=5,4,3 -> alcance 15,14,13
    assert r["alcance_m"]["valor"] == 14 and r["alcance_m"]["n"] == 3


def test_diametro_de_tuberia_sale_de_la_tabla_del_fabricante():
    r = estimar("tuberia", {"material": "pvc", "clase_presion": "RD 26", "diametro_nominal_pulg": 2}, [])
    assert r["diametro_interior_mm"]["valor"] > 0
    assert "tabla del fabricante" in r["diametro_interior_mm"]["metodo"]


def test_diametro_sin_tabla_usa_vecinos_del_mismo_material_y_nominal():
    cat = [{"material": "poliducto", "diametro_nominal_pulg": 1, "diametro_interior_mm": d, "estimados": {}}
           for d in (24, 25, 26)]
    r = estimar("tuberia", {"material": "poliducto", "diametro_nominal_pulg": 1}, cat)
    assert r["diametro_interior_mm"]["valor"] == 25


def test_longitud_es_el_valor_mas_frecuente():
    cat = [{"material": "pvc", "longitud_tramo_m": v, "estimados": {}} for v in (6, 6, 6, 100)]
    r = estimar("tuberia", {"material": "pvc"}, cat)
    assert r["longitud_tramo_m"]["valor"] == 6


def _ctrl(vmin, vmax, w=1000, tipo="MPPT"):
    return {"tipo": tipo, "voltaje_entrada_v": f"{vmin}-{vmax} VDC", "potencia_max_w": w, "estimados": {}}


def test_controlador_rango_con_tope_bajo():
    cat = [_ctrl(30, 100), _ctrl(40, 120), _ctrl(50, 140), _ctrl(60, 160)]
    r = estimar("controlador", {"tipo": "MPPT", "potencia_max_w": 1000}, cat)
    # mediana de minimos = 45; p25 inclusivo de maximos [100,120,140,160] = 115
    assert r["voltaje_entrada_v"]["valor"] == "45-115 VDC"
    assert "sobrevoltaje" in r["voltaje_entrada_v"]["metodo"]


def test_controlador_con_menos_de_3_vecinos_no_estima():
    assert estimar("controlador", {"tipo": "MPPT"}, [_ctrl(30, 100), _ctrl(40, 120)]) == {}


def test_controlador_descarta_vecinos_de_otra_potencia():
    cat = [_ctrl(30, 100, w=1000), _ctrl(40, 120, w=1100), _ctrl(50, 140, w=9000)]
    assert estimar("controlador", {"tipo": "MPPT", "potencia_max_w": 1000}, cat) == {}


import pytest


@pytest.mark.parametrize("nombre,esperado", [
    ("Variador de frecuencia 2HP", "vfd"), ("VFD solar 3kW", "vfd"), ("Inversor de bomba 5HP", "vfd"),
    ("Frequency drive X", "vfd"), ("Controlador MPPT 60A", "mppt"), ("Controlador directo DC", "directo_dc"),
    ("Controlador directo CD", "directo_dc"), ("Controlador de bomba XYZ", "mppt"), ("", "mppt"),
])
def test_tipo_de_controlador_por_el_nombre(nombre, esperado):
    r = estimar("controlador", {"modelo": nombre}, [])["tipo"]
    assert r["valor"] == esperado and r["metodo"]


def test_tipo_de_controlador_sin_pista_avisa_que_se_asume():
    assert "se asume MPPT" in estimar("controlador", {"modelo": "Caja X"}, [])["tipo"]["metodo"]


def test_tipo_de_controlador_con_valor_no_se_toca():
    assert "tipo" not in estimar("controlador", {"tipo": "vfd", "modelo": "MPPT"}, [])


def test_bomba_por_vecinos_del_mismo_tipo_y_potencia():
    cat = [{"tipo_bomba": "sumergible", "potencia_hp": hp, "carga_max_m": c, "estimados": {}}
           for hp, c in ((1, 40), (1.5, 50), (1.2, 60), (10, 300))]
    r = estimar("bomba", {"tipo_bomba": "sumergible", "potencia_hp": 1.2, "alimentacion": "CD", "tipo_motor": "x"}, cat)
    assert r["carga_max_m"]["valor"] == 50 and r["carga_max_m"]["n"] == 3
    assert "1 a 1.5 HP" in r["carga_max_m"]["metodo"]


def test_bomba_sin_potencia_no_estima_pero_marca_por_confirmar():
    cat = [{"tipo_bomba": "sumergible", "potencia_hp": 1, "carga_max_m": 40, "estimados": {}}] * 3
    r = estimar("bomba", {"tipo_bomba": "sumergible"}, cat)
    assert "carga_max_m" not in r
    assert r["alimentacion"]["valor"] == "por confirmar" and r["tipo_motor"]["valor"] == "por confirmar"


def test_panel_voc_desde_mpp_y_dimensiones_por_vecinos():
    r = estimar("panel_solar", {"potencia_w": 400, "voltaje_mpp_v": 30}, [])
    assert r["voltaje_oc_v"]["valor"] == 36
    cat = [{"potencia_w": w, "ancho_mm": a, "estimados": {}} for w, a in ((390, 1000), (400, 1050), (410, 1100))]
    r = estimar("panel_solar", {"potencia_w": 400}, cat)
    assert r["ancho_mm"]["valor"] == 1050 and isinstance(r["ancho_mm"]["valor"], int)


def test_tipo_desconocido_devuelve_vacio():
    assert estimar("otra_cosa", {}, []) == {}


def test_aspersor_sin_nominal_estima_el_interior_por_su_material_y_un_pvc_no():
    from app.catalogo.estimador import estimar
    asp = [{"id": i, "material": "aspersor", "diametro_interior_mm": d} for i, d in enumerate((19, 20, 21), 1)]
    pvc = [{"id": i, "material": "pvc", "diametro_interior_mm": d} for i, d in enumerate((40, 50, 60), 10)]
    r = estimar("tuberia", {"material": "aspersor"}, asp + pvc)
    assert r["diametro_interior_mm"]["valor"] == 20
    assert "diametro_interior_mm" not in estimar("tuberia", {"material": "pvc"}, asp + pvc)


def test_marca_del_nombre_con_limite_de_palabra_y_sin_acentos():
    cat = [{"marca": "Grundfos", "estimados": {}}, {"marca": "Pedrollo", "estimados": {}}, {"marca": "Pedro", "estimados": {}}]
    r = estimar("bomba", {"nombre": "Bomba sumergible PEDROLLO 4SR", "potencia_hp": 1}, cat)["marca"]
    assert r["valor"] == "Pedrollo" and r["metodo"] == "marca tomada del nombre del producto"
    cat = [{"marca": "Solarévolt", "estimados": {}}]
    assert estimar("panel_solar", {"modelo": "Panel SOLAREVOLT 550W"}, cat)["marca"]["valor"] == "Solarévolt"


def test_marca_sin_pista_o_con_valor():
    r = estimar("bomba", {"nombre": "Bomba genérica"}, [{"marca": "Grundfos", "estimados": {}}])["marca"]
    assert r["valor"] == "Sin marca publicada" and r["metodo"] == "la tienda no publica la marca"
    assert "marca" not in estimar("panel_solar", {"marca": "X", "nombre": "Grundfos"}, [{"marca": "Grundfos"}])
    # "Pedro" no es marca dentro de "Pedrollo": límite de palabra
    assert estimar("bomba", {"nombre": "Pedrollo"}, [{"marca": "Pedro", "estimados": {}}])["marca"]["valor"] == "Sin marca publicada"


def test_no_se_estima_profundidad_ni_caudal_de_bomba():
    from app.catalogo.estimador import estimar
    vecinos = [{"tipo_bomba": "sumergible", "potencia_hp": 2, "profundidad_max_m": 130, "caudal_max_m3h": 6} for _ in range(5)]
    e = estimar("bomba", {"tipo_bomba": "sumergible", "potencia_hp": 2, "marca": "X", "modelo": "Y"}, vecinos)
    assert "profundidad_max_m" not in e and "caudal_max_m3h" not in e
