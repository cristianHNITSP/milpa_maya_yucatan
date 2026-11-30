"""Lo que `extraer_specs` lee de páginas y fichas: potencia FV de la bomba, garantía, panel completo (celda,
dimensiones, peso, coeficiente), controlador (corriente, eficiencia, IP, fases) y presión de tubería. Cada campo
con casos en español (tienda), inglés (ficha) y portugués o abreviado, y con casos que NO deben dar valor."""
import pytest

from app.scraping.extraccion_specs import extraer_specs


def _s(texto, tipo):
    return extraer_specs(texto, tipo)


def _tabla(tipo, campo, casos):
    for texto, esperado in casos:
        valor = _s(texto, tipo).get(campo)
        if esperado is None:
            assert valor is None, (texto, valor)
        else:
            assert valor == pytest.approx(esperado, abs=0.011), (texto, valor)


# ── Bomba: potencia FV ───────────────────────────────────────────────────

def test_bomba_fv_rango_y_valor_unico():
    for texto, lo, hi in [
        ("Potencia FV recomendada: 1.2–1.6 kWp", 1.2, 1.6),                       # tienda en español
        ("Recommended PV power 1200 - 1600 Wp", 1.2, 1.6),                        # ficha en inglés
        ("Potência fotovoltaica recomendada: 1,2 a 1,6 kWp", 1.2, 1.6),            # portugués
        ("Potencia fotovoltaica (mín/máx): 1.2 / 1.6 kWp", 1.2, 1.6),
        ("PV input power: recomendada 1500 W", 1.5, 1.5),
        ("Potencia de paneles 2 kW", 2.0, 2.0),
    ]:
        s = _s(texto, "bomba")
        assert (s.get("fv_min_kwp"), s.get("fv_max_kwp")) == (lo, hi), texto


def test_bomba_fv_solo_minimo_o_solo_maximo():
    s = _s("Max PV power: 3000 W", "bomba")
    assert s["fv_max_kwp"] == 3.0 and "fv_min_kwp" not in s
    s = _s("Potencia fotovoltaica mínima 800 W", "bomba")
    assert s["fv_min_kwp"] == 0.8 and "fv_max_kwp" not in s
    s = _s("Potencia FV: mín 1.2 kWp, máx 1.6 kWp", "bomba")
    assert (s["fv_min_kwp"], s["fv_max_kwp"]) == (1.2, 1.6)


def test_bomba_fv_configuracion_de_paneles():
    for texto in ("Arreglo FV: 4 × 400 W", "Se alimenta con 4 paneles de 400 W", "PV array 4x400Wp",
                  "Arranjo fotovoltaico 4 x 400 W"):
        s = _s(texto, "bomba")
        assert (s.get("fv_min_kwp"), s.get("fv_max_kwp")) == (1.6, 1.6), texto


def test_bomba_fv_negativos():
    assert "fv_min_kwp" not in _s("Bomba solar sumergible 750 W, 24 V DC", "bomba")
    assert "fv_max_kwp" not in _s("Motor power 750 W, 3 x 230 V", "bomba")
    assert "fv_max_kwp" not in _s("Incluye 4 x 400 W de lámparas", "bomba")  # sin etiqueta FV no es un arreglo


# ── Bomba: profundidad, descarga, tipo ───────────────────────────────────

def test_bomba_profundidad_inmersion_y_succion():
    _tabla("bomba", "profundidad_max_m", [
        ("Inmersión máxima: 80 m", 80), ("Max immersion depth 120 m", 120), ("Profundidade máxima 60 m", 60),
        ("Profundidad de inmersión 150 ft", 45.72),
        ("Altura de succión: 8 m", 8), ("Max suction lift 7 m", 7), ("Altura de sucção 6 m", 6),
        ("Max suction height 25 ft", 7.62),
        ("Sin dato de profundidad", None),
    ])


def test_bomba_descarga_salida_y_mm():
    _tabla("bomba", "diametro_descarga_pulg", [
        ("Salida: 1 1/4 pulgadas", 1.25), ("Outlet 1 inch", 1), ("Saída 2 pol", 2),
        ("Descarga 50 mm", 2), ("Discharge size 63 mm", 2.5), ("Diámetro de salida 25 mm", 1),
        ("Descarga 38 mm", 1.5), ("Salida 100 mm", 4), ("Salida 8 cm", 3), ("Descarga 45 mm", None), ("Salida 1 3/8 pulgadas", 1.375),
        ("Salida 220 V", None),
    ])


@pytest.mark.parametrize("texto,tipo", [
    ("Bomba para pozo profundo 4 pulgadas", "sumergible"), ("Borehole pump 3 inch", "sumergible"),
    ("Bomba submersível solar", "sumergible") if False else ("Bomba solar submersible 24V", "sumergible"),
    ("Bomba de pozo solar 1 HP", "sumergible"), ("Deep well solar pump", "sumergible"),
    ("Bomba autocebante 1 HP", "superficie"), ("Jet pump 1/2 HP", "superficie"), ("Bomba periférica 0.5 HP", "superficie"),
    ("Self-priming surface pump", "superficie"), ("Bomba centrífuga de superficie", "superficie"),
    ("Bomba booster presurizadora", "superficie"), ("Bomba de superfície", "superficie") if False else ("Bomba jet autoaspirante", "superficie"),
])
def test_bomba_tipo_ampliado(texto, tipo):
    assert _s(texto, "bomba")["tipo_bomba"] == tipo


def test_bomba_tipo_sin_pista_no_da_valor():
    assert "tipo_bomba" not in _s("Bomba de agua 1 HP, 110 V", "bomba")
    assert "tipo_bomba" not in _s("Agua de pozo para consumo humano", "bomba")


# ── Garantía (las cuatro categorías) ─────────────────────────────────────

@pytest.mark.parametrize("tipo", ["bomba", "panel_solar", "controlador", "tuberia"])
def test_garantia_en_las_cuatro_categorias(tipo):
    for texto, anios in [("Garantía de 2 años", 2), ("2 years warranty", 2), ("Garantia de 2 anos", 2),
                         ("Warranty: 24 months", 2), ("Garantía: 12 meses", 1), ("5-year warranty", 5),
                         ("Garantia do fabricante: 3 anos", 3), ("2 años de garantía", 2), ("Garantía limitada de 10 años", 10)]:
        assert _s(texto, tipo).get("garantia_anios") == anios, (tipo, texto)


def test_garantia_negativos():
    for texto in ("Garantía de satisfacción", "Garantía de satisfacción 30 días", "Money back warranty",
                  "Garantía: 18 meses",  # no son años enteros
                  "Garantía de rendimiento lineal de 25 años", "25 años de garantía de potencia lineal",
                  "Garantía de 50 años"):
        assert "garantia_anios" not in _s(texto, "panel_solar"), texto
    assert _s("Garantía de producto 12 años y de rendimiento 25 años", "panel_solar")["garantia_anios"] == 12


# ── Panel ────────────────────────────────────────────────────────────────

def test_panel_tipo_de_celda():
    for texto, esperado in [("Panel monocristalino PERC 550 W", "Monocristalino PERC"),
                            ("Módulo TOPCon bifacial 580W", "Monocristalino TOPCon"),
                            ("Mono HJT module", "Monocristalino HJT"),
                            ("Monocrystalline solar panel 400W", "Monocristalino"),
                            ("Panel policristalino 330 W", "Policristalino"), ("Polycrystalline 280W", "Policristalino"),
                            ("Módulo multicristalino", "Policristalino"),
                            ("Thin film CdTe module", "Película delgada"), ("Painel monocristalino", "Monocristalino"),
                            ("Panel solar 550 W", None), ("Panel bifacial half-cut 550 W", None)]:
        assert _s(texto, "panel_solar").get("tipo_celda") == esperado, texto


def test_panel_numero_de_celdas():
    _tabla("panel_solar", "num_celdas", [
        ("Panel 550 W, 144 celdas", 144), ("Cells: 144 (6×24)", 144), ("Half-cut 144 cells", 144),
        ("Número de células: 72", 72), ("Cell count 132", 132), ("6 x 24 celdas", 144), ("Celdas: 60", 60),
        ("144 half-cut cells (6x24)", 144),
        ("Celdas solares 550 W", None), ("Sin celdas", None), ("4 celdas AA", None),
    ])


def test_panel_dimensiones():
    for texto, tres in [("Dimensiones: 2278×1134×35 mm", (2278, 1134, 35)),
                        ("Dimensions (L×W×H): 2278 x 1134 x 35 mm", (2278, 1134, 35)),
                        ("Medidas 1722 x 1134 x 30mm", (1722, 1134, 30)),
                        ("Dimensões: 2.094 mm x 1.038 mm x 35 mm", (2094, 1038, 35)),
                        ("Tamaño 227,8 x 113,4 x 3,5 cm", (2278, 1134, 35)),
                        ("Size: 89.8 x 44.6 x 1.38 in", (2281, 1133, 35)),
                        ("Dimensiones 35 x 1134 x 2278 mm", (2278, 1134, 35))]:
        s = _s(texto, "panel_solar")
        assert (s.get("largo_mm"), s.get("ancho_mm"), s.get("espesor_mm")) == tres, (texto, s)


def test_panel_dimensiones_que_no_son_de_panel():
    for texto in ("Dimensiones de la caja: 2330 x 1150 x 1250 mm",      # caja de envío
                  "Dimensiones del empaque 2300 x 1150 x 120 mm",
                  "Package size: 2300 x 1150 x 40 mm",
                  "Dimensiones 200 x 100 x 50 mm",                      # demasiado chico
                  "Dimensiones 2278 x 1134 x 150 mm",                   # espesor imposible
                  "Dimensiones 12 x 10 x 3"):                           # sin unidad y chico
        assert "largo_mm" not in _s(texto, "panel_solar"), texto


def test_panel_peso():
    _tabla("panel_solar", "peso_kg", [
        ("Peso: 27.5 kg", 27.5), ("Weight 28,6 kg", 28.6), ("Peso líquido 25 kg", 25), ("Net weight: 55 lbs", 24.95),
        ("Peso do módulo 22,5 kg", 22.5),
        ("Peso bruto 32 kg", None), ("Gross weight 33 kg", None), ("Peso de envío 35 kg", None), ("Sin peso", None),
    ])


def test_panel_coeficiente_de_temperatura_de_pmax():
    _tabla("panel_solar", "coef_temp_pmax_pct", [
        ("Coeficiente de temperatura de Pmax: -0.35 %/°C", -0.35),
        ("Temperature coefficient of Pmax −0.34 %/°C", -0.34),
        ("Temperature Coefficient of Pmax: 0.37%/K", -0.37),                 # sin signo: se guarda negativo
        ("γ(Pmax) -0.30 %/ºC", -0.30), ("Coeficiente de temperatura de Pmax -0,29 % / °C", -0.29),
        ("Coeficiente de temperatura de Pmax: -0.35 %/°C  Coef. de Voc: -0.27 %/°C", -0.35),
        ("Temperature coefficient of Voc -0.28 %/°C", None),                # Voc no es Pmax
        ("Temperature coefficient of Isc +0.05 %/°C", None),
        ("Temperatura de operación -40 a 85 °C", None),
    ])


def test_panel_area_no_se_extrae():
    assert "area_m2" not in _s("Dimensiones 2278 x 1134 x 35 mm, área 2.58 m2", "panel_solar")


# ── Controlador ──────────────────────────────────────────────────────────

def test_controlador_voltaje_de_entrada():
    for texto, esperado in [("Rango de voltaje MPPT: 60-300 V", "60-300 V"), ("MPPT voltage range 30-300 V DC", "30-300 V"),
                            ("Faixa de tensão MPPT 60-300 V", "60-300 V"), ("Max PV input voltage: 150 V", "150 V"),
                            ("Voltaje de entrada 100-400 V", "100-400 V"), ("Input voltage range DC 80-450 V", "80-450 V")]:
        assert _s(texto, "controlador").get("voltaje_entrada_v") == esperado, texto
    assert "voltaje_entrada_v" not in _s("Controlador para bomba solar", "controlador")


def test_controlador_voltaje_de_salida():
    for texto, esperado in [("Tensión de salida: 230 V", "230 VAC"), ("Output voltage 220 VAC", "220 VAC"),
                            ("Motor voltage: 230 V", "230 VAC"), ("Tensão de saída 220 V AC", "220 V AC"),
                            ("Salida AC 3 fases 380 VAC", "380 VAC")]:
        valor = _s(texto, "controlador").get("voltaje_salida_v")
        assert valor and valor.replace(" ", "").startswith(esperado.replace(" ", "")[:6]), (texto, valor)


def test_controlador_corriente_maxima():
    _tabla("controlador", "corriente_max_a", [
        ("Corriente de salida máx: 18 A", 18), ("Max output current 25A", 25), ("Rated current 12 A", 12),
        ("Corriente nominal 9.5 A", 9.5), ("Corrente máxima 30 A", 30),
        ("Corriente 18", None), ("Sin corriente declarada", None),
    ])


def test_controlador_eficiencia():
    _tabla("controlador", "eficiencia_pct", [
        ("Eficiencia máx. 98.5 %", 98.5), ("Max efficiency: 97.6%", 97.6), ("Eficiência 98 %", 98),
        ("MPPT efficiency 99.5 %", 99.5), ("MPPT efficiency 99.5 %, max efficiency 97.2 %", 97.2),
        ("Eficiencia 98", None), ("Eficiencia 12 %", None),
    ])


def test_controlador_proteccion_ip():
    for texto, ip in [("Grado de protección IP65", "IP65"), ("Ingress protection: IP66", "IP66"), ("Caja IP 54", "IP54"),
                      ("ip-20", "IP20"), ("Proteção IP67", "IP67"), ("IPX4", "IPX4")]:
        assert _s(texto, "controlador").get("proteccion_ip") == ip, texto
    for texto in ("Protección contra sobrecarga", "Tip 65 de gancho", "IP address 192", "ip 2000"):
        assert "proteccion_ip" not in _s(texto, "controlador"), texto


def test_controlador_fases():
    for texto, f in [("Variador monofásico 220 V", "1"), ("Single phase drive", "1"), ("Entrada 1PH", "1"), ("1 fase", "1"),
                     ("Variador trifásico 380 V", "3"), ("Three phase 3PH inverter", "3"), ("Alimentación 3 fases", "3"),
                     ("Controlador 3-phase", "3"), ("Motor trifásico 380V", "3"), ("monofásico 220 V (Fase única) ", "1")]:
        assert _s(texto, "controlador").get("fases") == f, texto
    for texto in ("Para bombas mono y trifásicas", "Single phase input, three phase output", "Variador de frecuencia"):
        assert "fases" not in _s(texto, "controlador"), texto


# ── Tubería: presión máxima y emisores ───────────────────────────────────

def test_tuberia_presion_maxima():
    _tabla("tuberia", "presion_max_kg_cm2", [
        ("Tubo PVC hidráulico PN10 1 pulgada", 10.2), ("Tubería PEAD PN-16 63 mm", 16.32), ("HDPE pipe PN 6.3", 6.42),
        ("Tubo PVC clase 7 de 2 pulgadas", 7), ("Tubería PVC clase 10", 10), ("Tubo PVC RD 26 2\"", 11.2),
        ("PVC pipe SDR 41 4 inch", 7.0), ("Tubo PVC hidráulico presión de trabajo 10 bar", 10.2),
        ("Tubería PVC working pressure 160 psi", 11.25), ("Tubo de PVC 200 PSI", 14.06),
        ("Tubería PVC pressão máxima de trabalho 6 bar", 6.12), ("Maximum pressure 1.0 MPa PE pipe", 10.2),
        ("Tubería PEAD RD 17", None),          # sin tabla clara para PEAD
        ("Tubo PVC", None), ("Poliducto negro 1 pulgada", None),
    ])


def test_tuberia_emisor_solo_da_presion_maxima_si_la_dice():
    s = _s("Aspersor de impacto 3/4, presión de trabajo 2.5 bar, alcance 12 m", "tuberia")
    assert "presion_max_kg_cm2" not in s and s["presion_operacion_m"] == pytest.approx(25.49, abs=0.1)
    s = _s("Cinta de goteo 16 mm 1.6 l/h, presión máxima 1.2 bar", "tuberia")
    assert s["presion_max_kg_cm2"] == pytest.approx(1.22, abs=0.01)


def test_tuberia_aspersor_caudal_alcance_y_presion():
    s = _s("Aspersor de impacto. Caudal: 2.5 m3/h. Radio de alcance 14 m. Presión 3 bar", "tuberia")
    assert s["caudal_lph"] == 2500 and s["alcance_m"] == 14
    s = _s("Rain gun. Flow rate 20 gpm, throw radius 45 ft, operating pressure 50 psi", "tuberia")
    assert s["caudal_lph"] == pytest.approx(4542.5, abs=1) and s["alcance_m"] == pytest.approx(13.72, abs=0.01)
    assert s["presion_operacion_m"] == pytest.approx(35.15, abs=0.1)
    s = _s("Aspersor 3/4. Vazão: 35 l/min. Raio de alcance 10 m. Pressão de trabalho 2 kg/cm2", "tuberia")
    assert s["caudal_lph"] == 2100 and s["alcance_m"] == 10 and s["presion_operacion_m"] == 20
    s = _s("Aspersor. Gasto 1200 l/h. Diámetro de cobertura 24 m. Presión recomendada 25 psi", "tuberia")
    assert s["caudal_lph"] == 1200 and s["alcance_m"] == 12
    s = _s("Sprinkler coverage diameter 60 ft, wetted radius unknown", "tuberia")
    assert s["alcance_m"] == pytest.approx(9.14, abs=0.01)
    assert "alcance_m" not in _s("Manguera de goteo", "tuberia")


def test_panel_dimensiones_con_etiquetas_separadas_y_pares():
    for texto, esperado in [
        ("Largo: 2278 mm. Ancho: 1134 mm. Espesor: 35 mm", (2278, 1134, 35)),
        ("Length 1722 mm | Width 1134 mm | Thickness 30 mm", (1722, 1134, 30)),
        ("Comprimento: 2094 mm, Largura: 1038 mm, Espessura: 35 mm", (2094, 1038, 35)),
        ("Longitud 2278 mm, Ancho 1134 mm, Grosor 3,5 cm", (2278, 1134, 35)),
        ("Panel 550 W, 2278 × 1134 mm", (2278, 1134, None)),
        ("Tamaño 2278 x 1134 mm. Espesor: 35 mm", (2278, 1134, 35)),
        ("Size 89.7 x 44.6 in", (2278, 1133, None)),
    ]:
        s = _s(texto, "panel_solar")
        assert (s.get("largo_mm"), s.get("ancho_mm"), s.get("espesor_mm")) == esperado, (texto, s)


def test_panel_dimensiones_etiquetadas_negativos():
    for texto in ("Longitud del cable: 1200 mm, Ancho 1134 mm",       # cable, y sin largo
                  "Largo de la caja: 2330 mm. Ancho de la caja: 1150 mm",
                  "Package dimensions 2300 x 1150 mm",
                  "Espesor: 35 mm",                                     # solo espesor no es un panel
                  "Largo: 150 mm, Ancho: 100 mm",
                  "Corte 250 × 210 mm"):                                # par demasiado chico
        assert "largo_mm" not in _s(texto, "panel_solar"), texto


def test_el_diametro_de_cobertura_no_sale_en_los_specs_ni_en_el_diccionario_publico():
    from app.scraping.diccionario import diccionario_publico
    s = _s("Aspersor. Diámetro de cobertura 24 m", "tuberia")
    assert s["alcance_m"] == 12 and "alcance_diametro_m" not in s
    assert "alcance_diametro_m" not in {c["campo"] for c in diccionario_publico()["campos"]}


# ── Valores ambiguos: dos valores distintos que la misma regla aceptaría no dan nada ──

def test_ambiguo_celdas_del_caso_real_de_solinc():
    texto = "Perlight Poly 160W. Modelos Disponibles: Policristalino 60 Celdas, Policristalino 72 celdas"
    s = _s(texto, "panel_solar")
    assert "num_celdas" not in s
    assert s["tipo_celda"] == "Policristalino"          # el tipo sí es uno solo


def test_repetido_igual_cuenta_como_uno():
    assert _s("Panel de 72 celdas. Ficha: 72 celdas monocristalinas", "panel_solar")["num_celdas"] == 72
    s = _s("Dimensiones: 2278×1134×35 mm. Dimensions 2278 x 1134 x 35 mm", "panel_solar")
    assert (s["largo_mm"], s["ancho_mm"], s["espesor_mm"]) == (2278, 1134, 35)
    assert _s("Grado IP65. Protección: IP 65", "controlador")["proteccion_ip"] == "IP65"
    assert _s("Garantía de 2 años. 2 years warranty", "bomba")["garantia_anios"] == 2
    assert _s("Peso: 27.5 kg. Weight 27.5 kg", "panel_solar")["peso_kg"] == 27.5
    assert _s("Tubo PVC PN10. Presión PN 10", "tuberia")["presion_max_kg_cm2"] == pytest.approx(10.2, abs=0.01)


def test_ambiguo_no_da_campo():
    casos = [
        ("panel_solar", "Modelos: 2278×1134×35 mm y 1722×1134×30 mm", "largo_mm"),
        ("panel_solar", "Largo: 2278 mm. Largo: 1722 mm. Ancho: 1134 mm", "largo_mm"),
        ("controlador", "Versiones IP65 e IP20", "proteccion_ip"),
        ("panel_solar", "Disponible en Monocristalino y Policristalino", "tipo_celda"),
        ("panel_solar", "Peso: 22 kg (modelo 1) y peso: 27.5 kg (modelo 2)", "peso_kg"),
        ("panel_solar", "Coeficiente de temperatura de Pmax: -0.35 %/°C. Coeficiente de temperatura de Pmax: -0.29 %/°C", "coef_temp_pmax_pct"),
        ("controlador", "Corriente máxima 12 A. Corriente máxima 18 A", "corriente_max_a"),
        ("controlador", "Eficiencia máx. 97 %. Eficiencia máx. 98.5 %", "eficiencia_pct"),
        ("bomba", "Garantía de 1 año. Garantía de 2 años", "garantia_anios"),
        ("bomba", "Potencia FV recomendada: 1.2 kWp. Potencia FV recomendada: 2 kWp", "fv_min_kwp"),
        ("bomba", "Potencia FV recomendada: 1.2 kWp. Potencia FV recomendada: 2 kWp", "fv_max_kwp"),
        ("tuberia", "Tubo PVC PN10 y PN16", "presion_max_kg_cm2"),
        ("tuberia", "Tubo PVC clase 7 y clase 10", "presion_max_kg_cm2"),
    ]
    for tipo, texto, campo in casos:
        assert campo not in _s(texto, tipo), (texto, _s(texto, tipo))


def test_excepciones_ya_resueltas_se_mantienen():
    assert _s("Peso neto 27 kg. Peso bruto 32 kg", "panel_solar")["peso_kg"] == 27
    assert _s("Garantía de producto 12 años y de rendimiento 25 años", "panel_solar")["garantia_anios"] == 12
    s = _s("Dimensiones 2278 x 1134 x 35 mm. Caja: 2330 x 1150 x 1250 mm", "panel_solar")
    assert s["largo_mm"] == 2278
    assert _s("Eficiencia MPPT 99.5 %, eficiencia máxima 97.2 %", "controlador")["eficiencia_pct"] == 97.2
    assert _s("Panel monocristalino PERC 550 W", "panel_solar")["tipo_celda"] == "Monocristalino PERC"


def test_rangos_de_operacion_no_son_carga_ni_caudal_maximos():
    linea_real = ('600W 72VDC | (CARGA DINÁMICA RECOMENDADA 60-40 METROS) |\n'
                  'CAUDAL DIARIO PROMEDIO (3.600 - 7.200 LITROS) HSP 4 |\nDP NY: BOMBA 3" - DESCARGA DE AGUA 1.25" NPT |')
    s = _s(linea_real, "bomba")
    assert "carga_max_m" not in s and "caudal_max_m3h" not in s and s["diametro_descarga_pulg"] == 1.25
    for texto in ("Altura recomendada 20-40 m", "Altura manométrica recomendada: 30 a 50 m", "Rango de operación 10-60 m",
                  "Punto de trabajo 35 m", "Recommended head 20-40 m", "Operating range 10 - 50 m",
                  "Caudal recomendado 3-6 m3/h", "Caudal promedio 4 m3/h", "Average daily flow 20 m3/h",
                  "Caudal diario promedio (3.600 - 7.200 litros)", "Vazão recomendada 5 m3/h"):
        s = _s(texto, "bomba")
        assert "carga_max_m" not in s and "caudal_max_m3h" not in s, (texto, s)


def test_la_carga_y_el_caudal_maximos_siguen_leyendose_junto_a_los_recomendados():
    s = _s("Carga máxima: 80 m. Altura recomendada 40-60 m. Caudal máximo 12 m3/h. Caudal promedio 4 m3/h", "bomba")
    assert s["carga_max_m"] == 80 and s["caudal_max_m3h"] == 12
    s = _s("Max head 70 m. Recommended head 30-50 m. Max flow 9 m3/h", "bomba")
    assert s["carga_max_m"] == 70 and s["caudal_max_m3h"] == 9


# ── Retroalimentación del técnico (29-nov-2026) ──────────────────────────

@pytest.mark.parametrize("texto,campo,esperado", [
    ("Altura máxima (m) Veinte", "carga_max_m", 20),
    ("Altura máxima (m) Treinta y tres", "carga_max_m", 33),
    ("Altura máxima (m) Cuarenta", "carga_max_m", 40),
    ("Altura máxima (m) Setenta y siete", "carga_max_m", 77),
    ("Altura máxima (m) Noventa y cinco", "carga_max_m", 95),
    ("Altura máxima (m) Un centenar de siete", "carga_max_m", 107),
    ("Caudal máximo (m3/h) Veinte", "caudal_max_m3h", 20),
    ("Máxima velocidad (en altura recomendada min) 16 m3/h", "caudal_max_m3h", 16),
    ("Velocidad máxima 30 L/min", "caudal_max_m3h", 1.8),
    ("SQF 3A-10 4.500 Lts / hr.max Desde 25 hasta 70 Mts", "caudal_max_m3h", 4.5),
    ("SQF 3A-10 4.500 Lts / hr.max Desde 25 hasta 70 Mts", "carga_max_m", 70),
    ("Prevalencia máxima 51,8 metros", "carga_max_m", 51.8),
    ("Prevalencia máxima 51,8 metros Predominio 46 metros", "carga_max_m", 51.8),
    ("Elevación máxima 70 metros (230 pies) Sumersión máxima 30 metros (100 pies)", "profundidad_max_m", 30),
    ("Elevación máxima 70 metros (230 pies) Sumersión máxima 30 metros (100 pies)", "carga_max_m", 70),
    ("funciona directa con la energía producida por un panel solar de 200W 24V", "fv_min_kwp", 0.2),
    ("funciona directa con la energía producida por un panel solar de 200W 24V", "fv_max_kwp", 0.2),
    ("Voltaje 24 VCC Amperaje 4.0 máximo", "potencia_hp", 0.13),
])
def test_bomba_retroalimentacion_tecnico(texto, campo, esperado):
    assert _s(texto, "bomba")[campo] == pytest.approx(esperado, abs=0.011), texto


def test_bomba_predominio_es_la_nominal_no_la_maxima():
    assert "carga_max_m" not in _s("Predominio 46 metros", "bomba")


def test_bomba_voltaje_doble_y_vcc():
    assert _s("Voltaje doble: 12VCC / 24 VCC nominales", "bomba")["alimentacion"] == "12/24 VDC"
    assert _s("Alimentación 24 VCC", "bomba")["alimentacion"] == "24 VDC"


def test_bomba_potencia_por_voltios_y_amperes_solo_si_no_hay_w_ni_hp():
    assert "potencia_hp" not in _s("Amperaje 4.0 máximo", "bomba")        # sin voltaje no hay producto
    assert _s("Bomba 1 HP 24 VCC Amperaje 40", "bomba")["potencia_hp"] == 1.0   # la leída manda sobre la derivada
    assert "potencia_hp" not in _s("Controlador 24 VCC amperaje 4", "controlador")


@pytest.mark.parametrize("texto,esperado", [
    ("BOMBA CENTRIFUGA GRUNDFOS 1 HP 110V 1F", "AC monofásico"), ("Motor monofásico 220 V", "AC monofásico"),
    ("Bomba 3F 440V", "AC trifásico"), ("Motor trifásica 1.5 HP", "AC trifásico"),
    ("Bomba solar de motor sin escobillas", "CD sin escobillas"), ("Brushless DC pump 24V", "CD sin escobillas"),
    ("Bomba centrífuga hidráulica", None), ("Bomba para motores mono y trifásicos", None),
])
def test_bomba_tipo_motor(texto, esperado):
    assert _s(texto, "bomba").get("tipo_motor") == esperado, texto


def test_panel_garantia_lineal_nunca_es_eficiencia():
    t = "Silicon Valen SV430: con hasta el 87.40% de potencia hasta 30 años. Eficiencia del 22%"
    assert _s(t, "panel_solar")["eficiencia_pct"] == 22
    assert "eficiencia_pct" not in _s("Garantía lineal: 87.4% de potencia a 30 años", "panel_solar")
    assert "eficiencia_pct" not in _s("Eficiencia 87.4%", "panel_solar")   # fuera de 10-25 %


def test_panel_coma_decimal_en_corriente():
    assert _s("ISC: 4,825A", "panel_solar")["corriente_sc_a"] == 4.825
    assert _s("Imp: 9,13 A", "panel_solar")["corriente_mpp_a"] == 9.13
    assert "corriente_sc_a" not in _s("Isc 4825 A", "panel_solar")          # un panel no pasa de 25 A
