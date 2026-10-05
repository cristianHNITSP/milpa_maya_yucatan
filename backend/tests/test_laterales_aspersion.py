"""Los laterales de aspersión: la manguera de cada fila hasta su cabezal, la
misma cuenta para el plano del documento y para el presupuesto."""
import pytest

from app.calculos.trazado import laterales_de_aspersores, marco_de_rejilla
from app.calculos.tuberia import laterales_que_cumplen


def _rejilla(filas, columnas, marco=12.0, lng0=-89.6, lat0=21.0):
    """Aspersores en una rejilla regular, en grados, como los deja el trazado."""
    _, a_lnglat = marco_de_rejilla(lng0, lat0, 0.0)
    return [{"type": "Feature",
             "geometry": {"type": "Point",
                          "coordinates": list(a_lnglat(c * marco, f * marco))},
             "properties": {"tipo": "aspersor", "marco_m": marco, "cultivo_id": 1}}
            for f in range(filas) for c in range(columnas)]


def test_una_linea_por_fila_y_un_cabezal_hasta_la_principal():
    emisores = _rejilla(3, 5)  # 3 filas de 5, a 12 m: filas de 48 m
    _, a_lnglat = marco_de_rejilla(-89.6, 21.0, 0.0)
    # La principal llega por abajo justo a la columna del medio (x = 24 m).
    tuberia = [[list(a_lnglat(24, -30)), list(a_lnglat(24, -12))]]
    r = laterales_de_aspersores(emisores, tuberia, 0.0)
    assert r["filas"] == 3 and r["cabezales"] == 1
    # 3 laterales de 48 m + cabezal de la fila de arriba (24 m) a la principal (-12 m).
    assert r["longitud_m"] == pytest.approx(3 * 48 + 36, abs=0.5)


def test_dos_mecates_separados_no_se_unen_con_un_lateral():
    a = _rejilla(2, 3)
    b = _rejilla(2, 3, lng0=-89.5)  # ~10 km al este: otra pieza
    r = laterales_de_aspersores(a + b, [], 0.0)
    assert r["filas"] == 4 and r["cabezales"] == 2


def test_sin_aspersores_no_hay_laterales():
    assert laterales_de_aspersores([], [], 0.0) is None


def test_se_cotiza_por_rollo_con_el_poliducto_del_catalogo():
    catalogo = [{"id": 1, "material": "poliducto", "longitud_tramo_m": 100,
                 "precio_referencia_mxn": 1784.0},
                {"id": 2, "material": "pvc", "longitud_tramo_m": 6, "precio_mxn": 133.0}]
    r = laterales_que_cumplen(506.5, catalogo)
    assert [c["id"] for c in r["cumplen"]] == [1]  # solo poliducto
    assert r["cumplen"][0]["piezas"] == 6
    assert r["cumplen"][0]["costo_total_mxn"] == pytest.approx(6 * 1784.0)
    # Sin poliducto no se inventa un precio: la partida va vacía (y el total
    # avisa que ese gasto no está sumado).
    assert laterales_que_cumplen(506.5, catalogo[1:])["cumplen"] == []
    assert laterales_que_cumplen(0, catalogo) is None


def test_el_diametro_del_lateral_sale_de_su_caudal():
    catalogo = [
        {"id": 1, "material": "poliducto", "diametro_interior_mm": 25.4,
         "longitud_tramo_m": 100, "precio_mxn": 1784.0, "diametro_nominal_pulg": 1},
        {"id": 2, "material": "pvc", "diametro_interior_mm": 51.0,
         "longitud_tramo_m": 6, "precio_mxn": 277.92, "diametro_nominal_pulg": 2},
        {"id": 3, "material": "poliducto", "diametro_interior_mm": 50.8,
         "longitud_tramo_m": 50, "precio_mxn": None, "diametro_nominal_pulg": 2},
    ]
    # Dos aspersores chicos a la vez (2.6 m³/h): cabe en 1".
    chico = laterales_que_cumplen(100, catalogo, 2.6, 1.5)
    assert [c["id"] for c in chico["cumplen"]] == [1]
    # Un cañón (7.5 m³/h) en 1" iría a ~4 m/s: el de 2" CON precio.
    canon = laterales_que_cumplen(100, catalogo, 7.5, 1.5)
    assert [c["id"] for c in canon["cumplen"]] == [2] and canon["cumplen"][0]["piezas"] == 17
    # Nada que lo mueva con precio: vacía, no un tubo que no sirve.
    assert laterales_que_cumplen(100, catalogo[:1], 7.5, 1.5)["cumplen"] == []


def _cuadro(lado_m, lng0=-89.6, lat0=21.0):
    from shapely.geometry import Polygon
    _, a_lnglat = marco_de_rejilla(lng0, lat0, 0.0)
    return Polygon([a_lnglat(0, 0), a_lnglat(lado_m, 0), a_lnglat(lado_m, lado_m), a_lnglat(0, lado_m)])


def _aspersor(x, y, alcance, lng0=-89.6, lat0=21.0):
    _, a_lnglat = marco_de_rejilla(lng0, lat0, 0.0)
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": list(a_lnglat(x, y))},
            "properties": {"tipo": "aspersor", "alcance_m": alcance, "cultivo_id": 1}}


def test_un_aspersor_grande_en_un_terreno_chico_moja_casi_todo_fuera():
    from app.calculos.trazado import fraccion_mojada_dentro
    # Cañón de 25 m en un cuadro de 20 m: dentro cae 400 de ~1963 m².
    chico = fraccion_mojada_dentro([_aspersor(10, 10, 25)], {1: _cuadro(20)})
    assert chico == pytest.approx(400 / (3.1416 * 25 ** 2), abs=0.02)
    # El mismo en 100 m de lado, al centro: todo dentro.
    assert fraccion_mojada_dentro([_aspersor(50, 50, 25)], {1: _cuadro(100)}) == pytest.approx(1.0)
    assert fraccion_mojada_dentro([], {1: _cuadro(20)}) is None


# ── "Aspersores pesados": cuándo se ofrecen ─────────────────────────────

def _resultado(lado_m, alcance, marco, hay_bomba=True):
    """Un resultado mínimo con su rejilla de aspersores en un cuadro."""
    import math
    n = max(1, math.ceil(lado_m / marco))
    emisores = [_aspersor(lado_m * (i + .5) / n, lado_m * (j + .5) / n, alcance)
                for i in range(n) for j in range(n)]
    return {"distribucion": {"metodo": "aspersion", "piezas": n * n, "sectores": n * n,
                             "aspersores_por_turno": 1, "marco_m": marco, "cumplen": []},
            "trazado": {"emisores": {"features": emisores}},
            "hidraulica": {}, "propuesta": {"cumplen": {"bombas": [{}] if hay_bomba else []}}}


def _ofrecer(lado_m, hay_bomba=True, pesada=False):
    from app.calculos.desde_parcela import aspersores_pesados
    siempre, pesados = _resultado(lado_m, 10, 12), _resultado(lado_m, 24, 28.8, hay_bomba)

    def calcular(alta, pes=False):
        return pesados if pes else siempre
    actual = pesados if pesada else siempre
    return aspersores_pesados(actual, calcular, pesada, "neutro", lado_m ** 2 / 1e4,
                              {1: _cuadro(lado_m)})


def test_los_pesados_se_ofrecen_en_terreno_grande_y_no_en_uno_chico(app):
    with app.app_context():
        grande = _ofrecer(200)
        assert grande and grande["usando"] is False and grande["otra"]["piezas"] < grande["actual"]["piezas"]
        assert _ofrecer(30) is None                    # moja sobre todo fuera
        assert _ofrecer(200, hay_bomba=False) is None  # ninguna bomba los mueve
        assert _ofrecer(30, pesada=True)["usando"] is True  # elegidos: siempre se puede volver
