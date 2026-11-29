"""Cada dato se escribe de mil formas y en distintas unidades: tablas de
grafías reales por campo (español, inglés y portugués), más las páginas
reales de tests/fixtures. Todo el módulo es puro: sin red ni base."""
from pathlib import Path

import pytest

from app.scraping import unidades
from app.scraping.busqueda_abierta import _texto_visible
from app.scraping.extraccion_specs import extraer_specs, presion_operacion_de_texto

_FIX = Path(__file__).parent / "fixtures" / "tiendas"


def _spec(texto, tipo, campo):
    return extraer_specs(texto, tipo).get(campo)


def _tabla(tipo, campo, casos):
    for texto, esperado in casos:
        valor = _spec(texto, tipo, campo)
        if esperado is None:
            assert valor is None, (texto, valor)
        else:
            assert valor == pytest.approx(esperado, rel=0.01), (texto, valor, esperado)


# ── unidades.py ──────────────────────────────────────────────────────────

@pytest.mark.parametrize("texto,clave", [
    ("Amperios", "amperios"), ("M.C.A.", "mca"), ("m c a", "mca"), ("Litros por hora", "litros/hora"), ("L / min", "l/min"),
    ("m³/h", "m3/h"), ("m^3/hr", "m3/hr"), ("H.P.", "hp"), ("Kg/cm²", "kg/cm2"), ("Pies", "pies"),
])
def test_las_grafias_se_comparan_sin_acentos_mayusculas_espacios_ni_puntos(texto, clave):
    assert unidades.clave_de_unidad(texto) == clave


@pytest.mark.parametrize("valor,unidad,magnitud,destino,esperado", [
    (60, "l/min", "caudal", "m3/h", 3.6), (1, "m3/h", "caudal", "l/h", 1000), (10, "gpm", "caudal", "m3/h", 2.271),
    (1, "l/s", "caudal", "m3/h", 3.6), (100, "lpm", "caudal", "l/h", 6000),
    (10, "ft", "largo", "m", 3.048), (30, "pies", "largo", "m", 9.144),
    (1, "kW", "potencia", "hp", 1.341), (1, "CV", "potencia", "hp", 0.986), (550, "Wp", "potencia", "w", 550),
    (100, "kPa", "presion", "mca", 10.197), (0.1, "MPa", "presion", "mca", 10.197), (1, "atm", "presion", "mca", 10.33),
    (2, "pulg", "pulgadas", "pulg", 2), (1.5, "in", "diametro", "mm", 38.1), (1.6, "cm", "diametro_mm", "mm", 16),
    (500, "mA", "corriente", "a", 0.5),
])
def test_conversiones(valor, unidad, magnitud, destino, esperado):
    assert unidades.convertir(valor, unidad, magnitud, destino) == pytest.approx(esperado, rel=0.01)


def test_el_caudal_diario_no_se_convierte_a_caudal_horario():
    """NOTAS del glosario: «Q [m3/day]» de una curva solar depende de la irradiación; dividir entre 24 da un
    número sin sentido. Se conserva aparte (caudal_diario) y nadie lo lee como caudal."""
    assert unidades.convertir(144, "m3/día", "caudal", "m3/h") is None
    assert unidades.convertir(144, "m3/día", "caudal_diario", "m3/dia") == 144
    for texto in ("Caudal 144 m3/día", "Q [m³/day]: 144", "Tägliche Fördermenge 144 m3/Tag", "volumen de agua diario 144 m3/día"):
        assert _spec(texto, "bomba", "caudal_max_m3h") is None, texto


def test_unidad_de_otra_magnitud_o_desconocida_no_convierte():
    assert unidades.convertir(1, "kg", "caudal", "m3/h") is None
    assert unidades.convertir(1, "psi", "caudal", "m3/h") is None


def test_sin_unidad_no_hay_medida():
    assert unidades.medida("caudal 6", "caudal", "caudal", "m3/h") is None


def test_un_rango_toma_el_maximo_o_el_minimo():
    assert unidades.medida("Voltaje 30-300 V", "voltaje", "voltaje", "v") == 300
    assert unidades.medida("Voltaje 30 a 300 V", "voltaje", "voltaje", "v", rango="min") == 30
    assert unidades.medida("presión 30 psi a 90 psi", "presion", "presion", "mca", rango="min") == pytest.approx(21.09, rel=0.01)


def test_la_unidad_entre_parentesis_antes_del_numero():
    assert unidades.medida("Caudal (l/min): 50", "caudal", "caudal", "m3/h") == 3.0
    assert unidades.medida("Voltage (V): 24", "voltage", "voltaje", "v") == 24


def test_mm_no_se_lee_como_metros_ni_m3_como_metros():
    assert unidades.medida("profundidad 16 mm", "profundidad", "largo", "m") is None
    assert unidades.medida("profundidad 3 m3/h", "profundidad", "largo", "m") is None


# ── Bomba ────────────────────────────────────────────────────────────────

def test_bomba_caudal_en_todas_sus_unidades():
    _tabla("bomba", "caudal_max_m3h", [
        ("Caudal máximo: 6 m³/h", 6), ("Caudal 6 m3/h", 6), ("Flow rate: 6 m3/hr", 6),
        ("Caudal: 100 l/min", 6), ("Flow 100 L/min", 6), ("Vazão máxima 100 lpm", 6),
        ("Caudal 1.5 l/s", 5.4), ("Qmax: 26.4 gpm", 6), ("Max flow 26.4 US gpm", 6),
        ("Caudal 6000 litros por hora", 6), ("Capacity: 6000 l/h", 6),
        ("Q: 6 m3/h", 6), ("Q (m3/h): 2-6", 6), ("Caudal 6.0 m 3 / h", 6), ("Caudal 26 gal/min", 5.9),
    ])


def test_bomba_carga_en_todas_sus_unidades():
    _tabla("bomba", "carga_max_m", [
        ("Carga máxima: 70 m", 70), ("Altura manométrica 70 mts", 70), ("Total head 70 m", 70),
        ("Max head: 70 metros", 70), ("CDT 70 m.c.a.", 70), ("Carga dinámica total 70 mca", 70),
        ("TDH: 230 ft", 70.1), ("Head 230 feet", 70.1), ("Altura manométrica 100 pies", 30.5),
        ("Maximum head 7 bar", 71.4), ("Discharge head 700 kPa", 71.4), ("Carga 7 kgf/cm2", 70),
        ("H: 70 m", 70), ("Hmax 70m", 70), ("Altura manométrica total: 30-70 m", 70),
    ])


def test_bomba_profundidad_en_todas_sus_unidades():
    _tabla("bomba", "profundidad_max_m", [
        ("Profundidad máxima: 100 m", 100), ("Profundidad de instalación 100 metros", 100),
        ("Installation depth 100 m", 100), ("Max depth 330 ft", 100.6), ("Borehole depth: 100 m", 100),
        ("Depth 100 mts", 100), ("Profundidade máxima 100 m", 100), ("Sumergencia 5 m", 5),
        ("Profundidad 328 pies", 100), ("Immersion depth 20 m", 20), ("Profundidad: 50-150 m", 150),
    ])


def test_bomba_potencia_en_hp_desde_cualquier_unidad():
    _tabla("bomba", "potencia_hp", [
        ("Potencia: 1 HP", 1), ("Potencia 1.5 hp", 1.5), ("Potencia 750 W", 1.01), ("Power: 0.75 kW", 1.01),
        ("Potência 1 CV", 0.99), ("Rated power 1.1 kW", 1.48), ("Potencia 1,5 kW", 2.01),
        ("Bomba solar sumergible 1/2 HP", 0.5), ("Bomba 3 H.P. sumergible", 3), ("Bomba 2 CV", 1.97),
        ("Potencia: 1 1/2 HP", 1.5), ("Potencia 3/4 HP", 0.75), ("Motor power 2.2 kW (3 HP)", 2.95),
    ])


def test_bomba_prefiere_p2_sobre_p1():
    assert _spec("Power input P1: 1.4 kW. Rated power P2: 1.1 kW", "bomba", "potencia_hp") == pytest.approx(1.48, rel=0.01)
    assert _spec("P1 1.4 kW  P2 1.1 kW", "bomba", "potencia_hp") == pytest.approx(1.48, rel=0.01)
    assert _spec("Power input - P1: 1.4 kW", "bomba", "potencia_hp") == pytest.approx(1.88, rel=0.01)


# «Descarga 50 mm» ya no es None: los mm se pasan a pulgadas y se ajustan a la medida comercial más cercana
# (1.97" -> 2") si quedan a ±8 %; lo que no cae en ninguna se descarta.
def test_bomba_diametro_de_descarga_en_pulgadas():
    _tabla("bomba", "diametro_descarga_pulg", [
        ('Descarga 1 1/2"', 1.5), ("Salida: 2 pulgadas", 2), ("Outlet 1-1/4 in", 1.25), ("Discharge 1 inch", 1),
        ("Conexión de descarga 3/4 pulg", 0.75), ("Rosca de salida 1.5 in", 1.5), ("Descarga 50 mm", 2.0),
    ])


def test_bomba_alimentacion_con_sus_variantes():
    _tabla("bomba", "alimentacion", [])
    for texto, esperado in [("Alimentación 110 VDC", "110 VDC"), ("48 V DC", "48 VDC"), ("24 volts dc", "24 VDC"),
                            ("220 VAC", "220 VAC"), ("110 Vcc", "110 VDC"), ("24 voltios cd", "24 VDC")]:
        assert _spec(texto, "bomba", "alimentacion") == esperado, texto


# ── Panel ────────────────────────────────────────────────────────────────

def test_panel_potencia_en_w_desde_cualquier_grafia():
    _tabla("panel_solar", "potencia_w", [
        ("Panel solar 550W monocristalino", 550), ("Panel 550 W", 550), ("Potencia máxima: 550 Wp", 550),
        ("Pmax: 550 W", 550), ("Maximum power 550 watts", 550), ("Potencia nominal 550 vatios", 550),
        ("Potência máxima 550 Wp", 550), ("Rated power: 0.55 kW", 550), ("Panel 450Wp", 450),
        ("Pmpp 410 W", 410), ("Power at STC 405 W", 405), ("Potencia de pico 330 Wp", 330),
    ])


def test_panel_voltajes_y_corrientes_con_sus_etiquetas():
    base = "Panel 550W. "
    _tabla("panel_solar", "voltaje_mpp_v", [
        (base + "Vmp: 41.5 V", 41.5), (base + "Vmpp 41.5V", 41.5), (base + "Voltaje mpp 41.5 V", 41.5),
        (base + "Voltage at Pmax (Vmp) 41.5 V", 41.5), (base + "Tensión en máxima potencia 41,5 V", 41.5),
        (base + "Tensão de máxima potência 41.5 V", 41.5), (base + "Vpm 41.5 V", 41.5),
        (base + "Operating voltage 41.5 V", 41.5), (base + "V mp 41.5 V", 41.5), (base + "Voltaje nominal: 41.5 voltios", 41.5),
    ])
    _tabla("panel_solar", "corriente_mpp_a", [
        (base + "Imp: 13.25 A", 13.25), (base + "Impp 13.25A", 13.25), (base + "Corriente mpp 13.25 A", 13.25),
        (base + "Current at Pmax 13.25 A", 13.25), (base + "Corriente en máxima potencia 13,25 A", 13.25),
        (base + "Corrente de máxima potência 13.25 A", 13.25), (base + "Ipm 13.25 A", 13.25),
        (base + "Operating current 13.25 A", 13.25), (base + "I mp 13.25 amperios", 13.25), (base + "Imp 13250 mA", 13.25),
    ])
    _tabla("panel_solar", "voltaje_oc_v", [
        (base + "Voc: 49.7 V", 49.7), (base + "Open circuit voltage 49.7 V", 49.7), (base + "Open-circuit voltage 49,7 V", 49.7),
        (base + "Voltaje de circuito abierto 49.7 V", 49.7), (base + "Voltaje circuito abierto: 49.7 V", 49.7),
        (base + "Tensión de circuito abierto 49,7 V", 49.7), (base + "Tensão de circuito aberto 49.7 V", 49.7),
        (base + "V oc 49.7 V", 49.7), (base + "Uoc 49.7 V", 49.7), (base + "Voc 49.7 voltios", 49.7),
    ])
    _tabla("panel_solar", "corriente_sc_a", [
        (base + "Isc: 14.0 A", 14), (base + "Short circuit current 14.0 A", 14), (base + "Short-circuit current 14 A", 14),
        (base + "Corriente de cortocircuito 14.0 A", 14), (base + "Corriente de corto circuito 14,0 A", 14),
        (base + "Corriente corto circuito 14 A", 14), (base + "Corrente de curto-circuito 14 A", 14),
        (base + "Corrente de curto circuito 14 A", 14), (base + "I sc 14 A", 14), (base + "Isc 14 amperes", 14),
    ])


def test_panel_eficiencia():
    _tabla("panel_solar", "eficiencia_pct", [
        ("Eficiencia del módulo: 21.3 %", 21.3), ("Efficiency 21,3%", 21.3), ("Eficiência 21.3 %", 21.3),
    ])


# ── Controlador ──────────────────────────────────────────────────────────

def test_controlador_potencia_en_w():
    _tabla("controlador", "potencia_max_w", [
        ("Controlador MPPT 1500 W", 1500), ("Potencia máxima: 1.5 kW", 1500), ("Max output power 2200 W", 2200),
        ("Variador solar 3 HP", 2237), ("Variador 5 CV", 3677), ("Rated power 4 kW", 4000),
        ("Potência máxima 750 W", 750), ("Potencia nominal 0.75 kW", 750), ("Capacidad 1100 vatios", 1100),
        ("Inversor solar para bomba 2.2 kW", 2200),
    ])


def test_controlador_voltajes_de_entrada_y_salida():
    s = extraer_specs("VFD solar. Input voltage: 30-300 VDC. Output voltage: 220 VAC trifásico", "controlador")
    assert s["tipo"] == "vfd" and s["voltaje_entrada_v"].startswith("30-300") and s["voltaje_salida_v"].startswith("220")
    s = extraer_specs("Tensão de entrada 100-400 Vcc, tensão de saída 220 Vac", "controlador")
    assert s["voltaje_entrada_v"].startswith("100-400") and s["voltaje_salida_v"].startswith("220")


def test_controlador_voltaje_a_secas_es_la_salida_al_motor():
    # Ficha real de autosolar.es (Fuji 230V): el 230 es de la bomba, no de los paneles.
    s = extraer_specs("Potenciar una bomba de agua trifásica. Ficha técnica: Potencia de bomba: 3-4kWp "
                      "Voltaje: 230 V", "controlador")
    assert s["voltaje_salida_v"] == "230 VAC" and "voltaje_entrada_v" not in s and s["fases"] == "3"
    # Un voltaje que no es de motor (48 V de baterías) no se adivina.
    assert "voltaje_salida_v" not in extraer_specs("Voltaje: 48 V", "controlador")
    # Si nombra las dos fases, no se escoge ninguna.
    assert "fases" not in extraer_specs("Para bombas monofásicas y trifásicas", "controlador")


# ── Tubería y emisores ───────────────────────────────────────────────────

def test_emisor_caudal_en_l_h_desde_cualquier_unidad():
    _tabla("tuberia", "caudal_lph", [
        ("Cinta de goteo, caudal 1.6 l/h", 1.6), ("Gotero 2,2 L/H", 2.2), ("Cinta goteo 4 lph", 4),
        ("Emisor de goteo con caudal 0.5 l/min", 30), ("Dripper flow 2 liters per hour", 2),
        ("Gotero 8 litros por hora", 8), ("Caudal 1.14 L/hr", 1.14), ("Aspersor caudal 2 m3/h", 2000),
        ("Aspersor de impacto, caudal 10 gpm", 2271), ("Cañón de riego, caudal 30 l/min", 1800),
        ("Aspersor vazão 20 l/min", 1200), ("Gotero autocompensante 3 lts/h", 3), ("Cinta drip tape 1 l/h", 1),
        ("Aspersor caudal 0.5 l/s", 1800),
    ])


def test_tuberia_lisa_solo_acepta_caudal_en_l_h():
    # Una tubería PVC no tiene caudal propio: "caudal máximo 100 m3/h" no es dato del tubo.
    assert _spec("Tubo PVC hidráulico 2 pulgadas caudal máximo 100 m3/h", "tuberia", "caudal_lph") is None


def test_tuberia_diametro_en_pulgadas_y_mm():
    _tabla("tuberia", "diametro_nominal_pulg", [
        ('Tubo PVC 2"', 2), ("Tubo PVC 2 pulgadas", 2), ('Tubo PVC 1 1/2"', 1.5), ("Tubo 1-1/2 in", 1.5),
        ("Tubería 3/4 pulg", 0.75), ("Manguera 1 inch", 1), ("Tubo PVC 1½ pulg", 1.5), ("Tubo 2 inches", 2),
        ("Tubo 1,25 pulgadas", 1.25), ("Tubería 2 polegadas", 2), ('Tubo 1 1/4" RD-26', 1.25), ("Tubo 3 in", 3),
    ])
    _tabla("tuberia", "diametro_nominal_mm", [
        ("Manguera 16mm", 16), ("Cinta Ø 16 mm", 16), ("Cinta Ø16", 16), ("Tubo DN50", 50), ("Tubo DN 63", 63),
        ("Tubo diámetro 25 mm", 25), ("Diámetro: 2.0 cm", 20), ("Tubo diameter 32 mm", 32), ("Poliducto ⌀ 20 mm", 20),
        ("Cinta de goteo 20 mm 8 mil", 20), ("Tubo diametro 1.6 cm", 16), ("Cinta espesor 0,20 mm", None),
    ])


def test_tuberia_longitud_del_rollo_en_m_o_pies():
    _tabla("tuberia", "longitud_tramo_m", [
        ("Rollo de 100 m", 100), ("Rollo de 100 metros", 100), ("Rollos de 500 mts", 500), ("Tramo de 6 m", 6),
        ("Bobina 330 ft", 100.6), ("Roll of 1000 ft", 304.8), ("Rolo de 200 m", 200), ("Rollo 300 metros", 300),
        ("Carrete 100 m", 100), ("Manguera (500mts)", 500), ("Longitud: 50 m", 50), ("Spool 2000 feet", 609.6),
        ("Rollo de 1.500 m", 1500),
    ])


def test_alcance_del_aspersor_en_m_o_pies():
    _tabla("tuberia", "alcance_m", [
        ("Aspersor alcance 12 m", 12), ("Alcance máximo: 25 metros", 25), ("Radio de alcance 18 m", 18),
        ("Throw radius 40 ft", 12.2), ("Radius 30 feet", 9.1), ("Cañón alcance 60 mts", 60),
        ("Radio de riego 15 m", 15), ("Alcance 80 pies", 24.4), ("Alcance 1 m", 1), ("Raio 20 m", 20),
    ])


def test_presion_de_operacion_en_m_c_a_desde_cualquier_unidad():
    for texto, esperado in [
        ("presión nominal 1.0 bar", 10.2), ("Presión de trabajo 30 a 90 psi", 21.1), ("presión de operación 0.7-1.0 bar", 7.1),
        ("Presión de trabajo 100 kPa", 10.2), ("Presión de servicio 0.1 MPa", 10.2), ("Presión recomendada 1 atm", 10.3),
        ("Presión de trabajo: 1 kg/cm2", 10), ("Working pressure 14 psi", 9.8), ("Operating pressure 1 bar", 10.2),
        ("Pressão de trabalho 1 bar", 10.2), ("presión de trabajo 15 m.c.a.", 15), ("Presión de trabajo 2 kgf/cm²", 20),
        ("Presión de trabajo 2000 mbar", 20.4),
    ]:
        assert presion_operacion_de_texto(texto) == pytest.approx(esperado, rel=0.02), texto
    assert presion_operacion_de_texto("presión máxima 10 bar") is None
    assert presion_operacion_de_texto("presión de trabajo 500 bar") is None  # fuera de lo que trabaja un emisor


def test_nominal_manda_sobre_el_rango():
    assert presion_operacion_de_texto("presión de trabajo 30 a 90 psi. Presión nominal 1 bar") == pytest.approx(10.2, rel=0.01)


# ── Estructura ───────────────────────────────────────────────────────────

def test_estructura_tramo_en_m_o_pies():
    _tabla("estructura", "longitud_tramo_m", [
        ("PTR 2x2, tramo de 6 m", 6), ("Ángulo, tira de 6 metros", 6), ("Perfil pieza de 3 mts", 3),
        ("PTR barra de 20 ft", 6.1), ("Canal, longitud 6 m", 6),
    ])


# ── Páginas reales ───────────────────────────────────────────────────────

def test_las_paginas_reales_siguen_dando_lo_mismo():
    agro = _texto_visible((_FIX / "agrogomasonline_tuberia_75.html").read_text(encoding="utf-8"))
    s = extraer_specs(agro, "tuberia")
    assert (s["caudal_lph"], s["separacion_emisores_m"], s["diametro_nominal_mm"], s["longitud_tramo_m"]) == (
        2.2, 0.75, 16.0, 500.0)
    azud = _texto_visible((_FIX / "turiego_cinta_azud_ficha.html").read_text(encoding="utf-8"))
    s = extraer_specs(azud, "tuberia")
    assert s["diametro_nominal_mm"] in (16.0, 20.0)
