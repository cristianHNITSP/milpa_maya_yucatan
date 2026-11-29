import pytest

from app.scraping.clasificar import clasificar, como_kit


@pytest.mark.parametrize("nombre,tipo,accion,motivo,nuevo", [
    ("Inversor de bomba solar vs. VFD: ¿cuál es la diferencia?", "controlador", "descartar", "articulo_o_listado", "controlador"),
    ("Productos", "controlador", "descartar", "articulo_o_listado", "controlador"),
    ("Results for controlador de riego solar", "controlador", "descartar", "articulo_o_listado", "controlador"),
    ("Riego solar en explotaciones agrícolas: guía técnica 2026", "panel_solar", "descartar", "articulo_o_listado", "panel_solar"),
    ("Controlador de carga solar 20A MPPT 12/24V", "controlador", "descartar", "controlador_de_baterias", "controlador"),
    ("Regulador de carga PWM 30A", "controlador", "descartar", "controlador_de_baterias", "controlador"),
    ("Controlador de bomba solar 2HP", "controlador", "nada", None, "controlador"),
    ("Equipo de riego solar 250 LPM", "controlador", "kit", "kit", "bomba"),
    ("Kit solar 1/2 HP 50L panel 500W", "bomba", "kit", "kit", "bomba"),
    ("Bomba solar 1.5 HP 60 LPM", "controlador", "reclasificar", "tipo_por_nombre", "bomba"),
    ("Panel solar monocristalino 550W", "controlador", "reclasificar", "tipo_por_nombre", "panel_solar"),
    ("Supermercado Solar - Placas Solares, baterías, Inversores", "panel_solar", "descartar", "articulo_o_listado", "panel_solar"),
    ("Controladores de carga Fotovoltaicos MPPT y PWM", "controlador", "descartar", "controlador_de_baterias", "controlador"),
    ("Perfil PTR 2x2 para estructura", "estructura", "nada", None, "estructura"),
    ("LR5-72HTH 560~580M LONGi", "panel_solar", "nada", None, "panel_solar"),
])
def test_reglas_por_nombre(nombre, tipo, accion, motivo, nuevo):
    r = clasificar(nombre, tipo)
    assert (r["accion"], r["motivo"], r["tipo"]) == (accion, motivo, nuevo)


def test_kit_sin_precio_y_con_referencia():
    c = {"precio_mxn": 5000, "precio_original": 280, "moneda": "USD", "tipo_cambio": 17.8, "specs_detectadas": {"x": 1}}
    como_kit(c)
    assert c["precio_mxn"] is None and c["moneda"] is None
    assert c["specs_detectadas"] == {"x": 1, "kit": True, "precio_kit_referencia_mxn": 5000,
                                     "precio_kit_original": 280, "precio_kit_moneda": "USD"}


def test_un_producto_con_la_categoria_de_la_tienda_pegada_no_es_listado():
    from app.scraping.clasificar import clasificar
    r = clasificar("Bomba Evans SOLAR-POWER-100 - JarDepotAgricola - Bombas de superficie y paneles", "bomba")
    assert r["accion"] != "descartar"
