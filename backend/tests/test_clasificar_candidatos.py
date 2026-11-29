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
    ("What is the Difference Between a Solar Pump Inverter and a VFD", "controlador", "descartar", "articulo_o_listado", "controlador"),
    ("How Solar Pump Inverters Can Efficiently Run Water Pumps", "controlador", "descartar", "articulo_o_listado", "controlador"),
    ("Ficha técnica sugerida para Sun Pumps PCA-30M1D", "controlador", "nada", None, "controlador"),
    ("GRUNDFOS 96625360 Unidad de control CU 200 CU200SQFLEX", "controlador", "nada", None, "controlador"),
    ("Estructura para Paneles Solares - 10 paneles a 20°", "tuberia", "nada", None, "tuberia"),
    ("Serie HMI | Panel táctil industrial", "controlador", "nada", None, "controlador"),
    ("CONECTOR PLACA SOLAR MC4", "panel_solar", "nada", None, "panel_solar"),
    ("Compresor de aire 2 HP", "bomba", "nada", None, "bomba"),
    ("Kit compresor solar 1 HP", "bomba", "nada", None, "bomba"),
    ("Sistema Ahorro Ontility 12 kWh con 8 paneles", "panel_solar", "nada", None, "panel_solar"),
    ("Ecoflow Delta 3", "controlador", "nada", None, "controlador"),
    ("Sistema de Bombeo Solar de Superficie con 2 Paneles de 555 W", "panel_solar", "kit", "kit", "bomba"),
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


def test_precios_manuales_y_controles_de_presion():
    from app.scraping.clasificar import clasificar
    assert clasificar("Cuánto cuesta un sistema de bombeo solar: precios 2026", "bomba")["motivo"] == "articulo_o_listado"
    assert clasificar("Manual de Instalacion Bombas Solares CONNERA", "controlador")["motivo"] == "articulo_o_listado"
    assert clasificar("PM START Presscontrol gestor de presión básico para bombas", "controlador")["accion"] == "nada"


def test_kit_con_precios_decimal_queda_serializable():
    import json
    from decimal import Decimal
    from app.scraping.clasificar import como_kit
    c = {"precio_mxn": Decimal("10739.00"), "precio_original": Decimal("500.00"), "moneda": "EUR", "specs_detectadas": {}}
    como_kit(c)
    json.dumps(c["specs_detectadas"])  # antes: TypeError por Decimal
    assert c["specs_detectadas"]["precio_kit_original"] == 500.0 and c["precio_mxn"] is None
