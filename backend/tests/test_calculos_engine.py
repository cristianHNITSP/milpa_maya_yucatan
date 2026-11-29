"""Pruebas del núcleo de ingeniería — funciones puras de `calculos/engine.py`.

Casi ninguna toca la base: las eficiencias y las pérdidas ya no viven dentro
del motor, entran como argumento, y eso es justo lo que hace que se puedan
probar sin levantar nada.

Las OCHO que sí —las marcadas `@pytest.mark.integracion`— llaman a
`dimensionar_proyecto(municipio_id=...)` o `dimensionar_proyecto(lat=...,
lng=...)`, que en los dos casos van a buscar la climatología a Postgres
(`obtener_clima_coordenadas` → `interpolar_et0`). Se quedaron aquí porque
prueban el mismo motor, pero no son unitarias: en CI, que no levanta base,
fallaban con `connection refused`. Ahora se deseleccionan ahí y siguen
corriendo en local. Ver pytest.ini.

Las cuatro últimas (origen de la fracción mojada y memoria de cálculo) se
sumaron sin la marca y CI se quedó en rojo hasta que se detectó: llaman a
`dimensionar_proyecto` con lat/lng igual que las otras, así que el mismo
motivo aplica.
"""
import math

import pytest

from app.calculos.engine import (
    calcular_cdt,
    calcular_deficit_hidrico,
    calcular_potencia_bombeo,
    perdidas_por_friccion,
)
from app.calculos.parametros import eficiencia_panel
from app.calculos.selector import (
    bombas_compatibles, equipo_que_cumple, paneles_compatibles)

# Los del escenario neutro (calculos.parametro), para no repetirlos.
NEUTRO = {
    "perdida_temperatura": 0.10, "perdida_espectral": 0.03,
    "perdida_suciedad": 0.10, "perdida_ohmica": 0.01,
    "perdida_controlador": 0.03,
}
ESTUDIO = {**NEUTRO, "perdida_suciedad": 0.04}


# ── Balance hídrico ────────────────────────────────────────────────────

def test_deficit_sin_lluvia_es_la_etc_entera():
    etc, deficit, demanda = calcular_deficit_hidrico(
        et0_mm_dia=100.0, kc=1.2, precipitacion_mm_dia=0.0, area_ha=1.0,
        eficiencia_riego=0.9, lluvia_efectiva=0.5,
    )
    assert etc == 120.0
    assert deficit == 120.0
    # 120 mm sobre una hectárea son 1200 m³ netos; con 90 % de eficiencia,
    # hay que bombear 1333.33.
    assert demanda == pytest.approx(1333.33, abs=0.01)


def test_la_lluvia_efectiva_cambia_el_deficit():
    """El parámetro que separa nuestro criterio del informe de Valladolid."""
    _, prudente, _ = calcular_deficit_hidrico(
        100.0, 1.2, 40.0, 1.0, eficiencia_riego=0.9, lluvia_efectiva=0.50)
    _, optimista, _ = calcular_deficit_hidrico(
        100.0, 1.2, 40.0, 1.0, eficiencia_riego=0.9, lluvia_efectiva=0.90)
    assert prudente == 100.0    # 120 − 20
    assert optimista == 84.0    # 120 − 36
    assert prudente > optimista


def test_riego_de_auxilio_pide_menos_agua():
    _, total, _ = calcular_deficit_hidrico(
        100.0, 1.2, 0.0, 1.0, eficiencia_riego=0.9, lluvia_efectiva=0.5)
    _, auxilio, _ = calcular_deficit_hidrico(
        100.0, 1.2, 0.0, 1.0, eficiencia_riego=0.9, lluvia_efectiva=0.5,
        fraccion_riego=0.55)
    assert auxilio == pytest.approx(total * 0.55, abs=0.01)


def test_lluvia_mayor_que_la_demanda_no_da_deficit_negativo():
    _, deficit, demanda = calcular_deficit_hidrico(
        50.0, 0.8, 300.0, 1.0, eficiencia_riego=0.9, lluvia_efectiva=0.5)
    assert deficit == 0.0
    assert demanda == 0.0


# ── Pérdidas de carga: Darcy-Weisbach con Churchill ───────────────────

def test_darcy_en_la_instalacion_de_valladolid():
    """La instalación real de Valladolid: 24 m de 2" a 43.86 L/min.

    ── Esta prueba afirmaba algo falso ─────────────────────────────────

    Decía "el informe calcula 0.483 m" y fijaba ese número. El informe
    calcula 0.1083 m. Los 0.483 eran el resultado de ESTE código con el
    1.8 de Churchill fuera del corchete (ver `perdidas_por_friccion`), o
    sea que la prueba no contrastaba contra el informe: repetía el error
    del código y lo dejaba clavado. Una prueba escrita desde la salida
    del programa en vez de desde la física no prueba nada.

    Ahora el valor esperado se sostiene solo: con el factor correcto,
    f ≈ 0.0264 a Re ≈ 18 300, que es lo que da Blasius (0.0272) como
    fuente independiente. La fricción sale 0.083 m.

    Contra los 0.1083 m del informe quedan 0.025 m de diferencia — el
    informe usa un f implícito de 0.0319, un 17 % por encima de Blasius.
    Sobre una CDT de ~46 m eso es 0.05 %: se deja documentado, no se
    persigue.
    """
    caudal_m3_h = 43.86 * 60 / 1000        # L/min -> m³/h
    r = perdidas_por_friccion(caudal_m3_h, longitud_m=24.0, diametro_pulg=2.0,
                              accesorios={})
    assert r["friccion_m"] == pytest.approx(0.083, abs=0.005)
    assert r["velocidad_ms"] == pytest.approx(0.361, abs=0.005)
    assert r["reynolds"] == pytest.approx(18322, rel=0.01)
    # Y el factor mismo, contra Blasius: es lo que ata esta prueba a la
    # física en vez de a la salida del programa.
    blasius = 0.316 * r["reynolds"] ** -0.25
    assert r["factor_friccion"] == pytest.approx(blasius, rel=0.05)


def test_churchill_coincide_con_blasius_en_todo_el_rango_liso():
    """El contraste que habría cazado el paréntesis mal puesto.

    Blasius (0.316·Re^-0.25) es válida para pared lisa entre Re 4·10³ y
    10⁵ y no depende de Churchill: si las dos coinciden en todo el rango,
    la implementación está bien. Con el 1.8 fuera del corchete, a Re = 10⁵
    esto daba 0.1043 contra 0.0178 — casi seis veces.
    """
    import math
    for reynolds in (5_000, 10_000, 18_322, 50_000, 100_000):
        churchill = (1.8 * math.log10(reynolds / 7.0)) ** -2
        blasius = 0.316 * reynolds ** -0.25
        assert churchill == pytest.approx(blasius, rel=0.06), reynolds


def test_los_accesorios_suman_su_carga_de_velocidad():
    """K·v²/2g — la Te del informe vale 1.7."""
    caudal_m3_h = 43.86 * 60 / 1000
    sin_te = perdidas_por_friccion(caudal_m3_h, 24.0, 2.0, accesorios={})
    con_te = perdidas_por_friccion(caudal_m3_h, 24.0, 2.0, accesorios={"te": 1})
    v = sin_te["velocidad_ms"]
    assert con_te["accesorios_m"] == pytest.approx(1.7 * v * v / (2 * 9.8), abs=0.001)
    assert con_te["total_m"] > sin_te["total_m"]


def test_regimen_laminar_usa_la_solucion_exacta():
    """Por debajo de Re 2300, Churchill no aplica: f = 64/Re."""
    r = perdidas_por_friccion(0.05, longitud_m=24.0, diametro_pulg=2.0, accesorios={})
    assert r["reynolds"] < 2300
    assert r["factor_friccion"] == pytest.approx(64.0 / r["reynolds"], rel=0.01)


def test_sin_caudal_no_hay_perdidas():
    r = perdidas_por_friccion(0.0)
    assert r["total_m"] == 0.0
    assert r["velocidad_ms"] == 0.0


def test_una_tuberia_mas_delgada_pierde_mucha_mas_carga():
    """La pérdida va con v², y v con 1/D²: el diámetro manda."""
    caudal = 2.6
    dos_pulgadas = perdidas_por_friccion(caudal, 24.0, 2.0, accesorios={})
    una_pulgada = perdidas_por_friccion(caudal, 24.0, 1.0, accesorios={})
    assert una_pulgada["friccion_m"] > dos_pulgadas["friccion_m"] * 10


# ── Carga dinámica total ──────────────────────────────────────────────

def test_cdt_suma_sus_cuatro_terminos():
    cdt = calcular_cdt(profundidad_pozo_m=20.43, presion_riego_m=21.12,
                       abatimiento_m=1.0, perdidas_m=0.88)
    assert cdt == pytest.approx(43.43, abs=0.01)


def test_el_abatimiento_entra_en_la_carga():
    """Faltaba por completo: el espejo de agua baja con la bomba trabajando."""
    sin_abatimiento = calcular_cdt(20.0, 21.0, abatimiento_m=0.0, perdidas_m=0.5)
    con_abatimiento = calcular_cdt(20.0, 21.0, abatimiento_m=3.0, perdidas_m=0.5)
    assert con_abatimiento - sin_abatimiento == pytest.approx(3.0, abs=0.01)


# ── Eficiencia del panel ──────────────────────────────────────────────

def test_eficiencia_panel_reproduce_el_0805_del_informe():
    assert eficiencia_panel(ESTUDIO) == pytest.approx(0.805, abs=0.001)


def test_mas_suciedad_baja_la_eficiencia():
    assert eficiencia_panel(NEUTRO) == pytest.approx(0.7545, abs=0.001)
    assert eficiencia_panel(NEUTRO) < eficiencia_panel(ESTUDIO)


# ── Potencia ──────────────────────────────────────────────────────────

def test_potencia_con_los_valores_del_informe():
    """Las entradas del informe de Valladolid tienen que dar sus 3.21 paneles.

    V = 14 m³/día, CDT = 45.98 m, HSP = 5.32 h, η del estudio.
    """
    # 14 m³/día tal cual los da el informe: antes había que multiplicarlos
    # por 30 para que la función volviera a dividirlos.
    _, pfv_kwp = calcular_potencia_bombeo(
        demanda_m3_dia=14.0, cdt_m=45.98, hsp=5.32,
        eta_bomba=0.30, eta_transporte=0.80,
        eta_panel=eficiencia_panel(ESTUDIO),
    )
    paneles = pfv_kwp * 1000 / 530
    assert paneles == pytest.approx(3.21, abs=0.05)


def test_el_escenario_neutro_pide_mas_panel_que_el_del_estudio():
    comun = dict(demanda_m3_dia=30.0, cdt_m=43.43, hsp=6.24,
                 eta_bomba=0.30, eta_transporte=0.80)
    _, prudente = calcular_potencia_bombeo(**comun, eta_panel=eficiencia_panel(NEUTRO))
    _, optimista = calcular_potencia_bombeo(**comun, eta_panel=eficiencia_panel(ESTUDIO))
    assert prudente > optimista


def test_sin_sol_no_hay_sistema():
    ph_w, pfv_kwp = calcular_potencia_bombeo(
        30.0, 30.5, hsp=0.0, eta_bomba=0.30, eta_transporte=0.80, eta_panel=0.8)
    assert ph_w == 0.0
    assert pfv_kwp == 0.0


# ── Curva de Kc (FAO-56) ──────────────────────────────────────────────

from datetime import date

from app.calculos.engine import kc_del_dia, kc_del_mes

# Maíz: los Kc de la base y las duraciones de FAO-56 tabla 11.
MAIZ = {
    "kc_inicial": 0.30, "kc_medio": 1.20, "kc_final": 0.35,
    "dias_inicial": 20, "dias_desarrollo": 35, "dias_media": 40, "dias_final": 30,
}


def test_kc_en_cada_etapa():
    assert kc_del_dia(5, **MAIZ) == 0.30            # inicial
    assert kc_del_dia(60, **MAIZ) == 1.20           # media
    # A mitad del desarrollo, justo entre los dos.
    assert kc_del_dia(20 + 17, **MAIZ) == pytest.approx((0.30 + 1.20) / 2, abs=0.02)
    # A mitad de la etapa final, entre el medio y el final.
    assert kc_del_dia(95 + 15, **MAIZ) == pytest.approx((1.20 + 0.35) / 2, abs=0.02)


def test_fuera_del_ciclo_no_hay_transpiracion():
    """Ni antes de sembrar ni después de cosechar hay planta que riegue.

    Es lo que rompía el cálculo anual: aplicar kc_medio los doce meses pone
    al maíz a pleno desarrollo en enero, cuando la milpa se siembra con las
    lluvias de junio.
    """
    assert kc_del_dia(-1, **MAIZ) == 0.0
    assert kc_del_dia(125, **MAIZ) == 0.0     # el ciclo son 20+35+40+30
    assert kc_del_dia(300, **MAIZ) == 0.0


def test_la_curva_es_continua_en_las_fronteras():
    """Sin saltos: el último día del desarrollo ya vale casi kc_medio."""
    assert kc_del_dia(54, **MAIZ) == pytest.approx(1.20, abs=0.03)
    assert kc_del_dia(55, **MAIZ) == 1.20


def test_kc_mensual_es_el_promedio_de_los_dias():
    """Se promedia el mes entero, no se toma el día 15 como atajo.

    Milpa sembrada el 15 de junio: junio sale bajo porque media hectárea
    del mes no tiene planta, agosto es el pico y de noviembre a mayo no hay
    cultivo.
    """
    siembra = date(2026, 6, 15)
    junio = kc_del_mes(6, siembra, MAIZ)
    agosto = kc_del_mes(8, siembra, MAIZ)
    enero = kc_del_mes(1, siembra, MAIZ, anio=2026)

    assert 0.0 < junio < 0.30      # medio mes sin sembrar
    assert agosto == pytest.approx(1.17, abs=0.03)
    assert enero == 0.0
    assert agosto > kc_del_mes(7, siembra, MAIZ) > junio


def test_el_pastizal_ya_tiene_kc():
    """Se ofrecía en el pintor con kc_medio nulo y dimensionar daba 400."""
    from app.parcelas.models import Cultivo  # noqa: F401  (solo documenta dónde vive)
    # El dato es de la migración a3d7f0b91c25; aquí se fija el criterio:
    # un cultivo que se puede pintar tiene que poder calcularse.
    pastizal = {"kc_inicial": 0.40, "kc_medio": 0.85, "kc_final": 0.85,
                "dias_inicial": 10, "dias_desarrollo": 20,
                "dias_media": 300, "dias_final": 35}
    assert kc_del_dia(100, **pastizal) == 0.85


# ─────────────────────────────────────────────────────────────
# Selección: lo que se puede comprar, y lo que sale barato de verdad
# ─────────────────────────────────────────────────────────────

def _bomba(marca, carga, caudal, precio, tipo="sumergible"):
    """Una bomba de catálogo con lo justo para pasar las reglas."""
    return {
        "id": abs(hash(marca)) % 10_000, "marca": marca, "modelo": f"M-{marca}",
        "activo": True, "tipo_bomba": tipo,
        "carga_max_m": carga, "caudal_max_m3h": caudal,
        "profundidad_max_m": carga, "precio_mxn": precio,
        "fv_min_kwp": 0.1, "fv_max_kwp": 50.0,
        "enlaces": VENDIDO,
    }


def _panel(marca, potencia_w, precio, enlaces=None):
    p = {"marca": marca, "potencia_w": potencia_w, "precio_mxn": precio,
         "activo": True}
    if enlaces is not None:
        p["enlaces"] = enlaces
    return p


VENDIDO = [{"activo": True, "tienda": "una tienda"}]


def test_no_tener_tienda_es_una_marca_y_nada_mas():
    """El proveedor no decide nada: deciden las specs y el precio.

    Esta regla se aflojó dos veces. Primero excluía de la LISTA, y era
    demasiado grueso —las specs bastan para calcular—. Luego excluía solo
    de la ELECCIÓN, y seguía sobrando: lo que impide poner una cifra en el
    presupuesto es no tener PRECIO, no no tener tienda, y de eso ya se
    encarga `_minimo_costo`. Un producto con specs y precio se cotiza; que
    haya que llamar para conseguirlo se avisa, no se castiga.
    """
    # Precios CERCANOS a propósito. La lista de compatibles descarta lo
    # desproporcionado (ver `_sin_desproporcionados`), así que con 1000
    # contra 5000 el segundo se caía por caro y esta prueba fallaba por un
    # motivo que no tiene nada que ver con lo que comprueba. Lo que se
    # verifica aquí es la marca de PROVEEDOR; el precio solo tiene que
    # dejar que ambos lleguen a la lista.
    paneles = [
        _panel("SinTienda", 400, 2600.0, enlaces=[]),
        _panel("ConTienda", 400, 3100.0, enlaces=VENDIDO),
    ]
    ctx = {"pfv_kwp": 1.0}
    listados = paneles_compatibles(paneles, ctx)
    assert {p["marca"] for p in listados} == {"SinTienda", "ConTienda"}
    # Pero la falta de proveedor viaja con la opción, para que se advierta.
    assert {p["marca"]: p["sin_proveedor"] for p in listados} == {
        "SinTienda": True, "ConTienda": False}


def test_sin_precio_entra_en_la_lista_pero_no_en_la_cuenta():
    """Un producto sin precio SÍ cumple; lo que no puede es cotizarse.

    Antes se le excluía de la elección. Ya no hay elección, así que la
    distinción se mueve a donde de verdad estaba: cumplir es técnico, y
    tener precio es otra cosa. La lista lo enseña con su hueco y la
    estimación lo cuenta aparte (`sin_precio`), en vez de tratarlo como si
    costara cero.
    """
    paneles = [
        _panel("SinPrecio", 400, None, enlaces=VENDIDO),
        _panel("ConPrecio", 400, 5000.0, enlaces=VENDIDO),
    ]
    listados = paneles_compatibles(paneles, {"pfv_kwp": 1.0})

    assert {p["marca"] for p in listados} == {"SinPrecio", "ConPrecio"}
    sin = next(p for p in listados if p["marca"] == "SinPrecio")
    assert sin["costo_arreglo_mxn"] is None
    assert sin["piezas"] == 3


def test_sin_ninguna_tienda_el_sistema_no_se_queda_mudo():
    """Si NADA se consigue, se propone igual y se advierte.

    Devolver nada dejaría al agricultor sin propuesta, que es peor que
    una propuesta con una advertencia encima.
    """
    paneles = [_panel("Fantasma", 400, 1000.0, enlaces=[])]
    listados = paneles_compatibles(paneles, {"pfv_kwp": 1.0})
    assert [p["marca"] for p in listados] == ["Fantasma"]
    assert listados[0]["sin_proveedor"] is True


def test_un_enlace_dado_de_baja_no_cuenta_como_proveedor():
    """Una tienda que cerró no surte: la marca lo dice (aunque no excluya)."""
    # Precios cercanos, por lo mismo que en la prueba de arriba: aquí se
    # comprueba la marca de proveedor, no el filtro de precio.
    paneles = [_panel("Retirado", 400, 2600.0,
                      enlaces=[{"activo": False, "tienda": "cerró"}]),
               _panel("Real", 400, 3100.0, enlaces=VENDIDO)]
    marcas = {p["marca"]: p["sin_proveedor"]
              for p in paneles_compatibles(paneles, {"pfv_kwp": 1.0})}
    assert marcas == {"Retirado": True, "Real": False}


def test_sin_la_clave_enlaces_el_panel_pasa():
    """La regla filtra ausencia PROBADA de proveedor, no falta de datos.

    Quien llame sin cargar los enlaces no debe quedarse sin candidatos.
    """
    paneles = [_panel("SinDatos", 400, 100.0)]
    assert [p["marca"] for p in paneles_compatibles(paneles, {"pfv_kwp": 1.0})] \
        == ["SinDatos"]


def test_gana_el_arreglo_barato_no_el_modulo_barato():
    """El caso medido que destapó el defecto, con las cifras reales.

    Para 2.382 kWp el ERDM de 310 W es el más barato por watt ($5.93) y
    en módulos ($14,701 contra $15,514), pero pide ocho estructuras en
    vez de cinco y el arreglo termina $3,387 más caro.
    """
    paneles = [_panel("ERDM", 310, 1837.70, enlaces=VENDIDO),
               _panel("TRINA", 505, 3102.99, enlaces=VENDIDO)]
    ctx = {"pfv_kwp": 2.382, "costo_montaje_por_panel_mxn": 1400.0}
    por_marca = {p["marca"]: p for p in paneles_compatibles(paneles, ctx)}

    # El módulo más barato da el arreglo MÁS CARO, y ahora eso se ve en la
    # lista en vez de decidirse por detrás. 8 x (1837.70 + 1400) = 25,901.60
    # contra 5 x (3102.99 + 1400) = 22,514.95.
    assert por_marca["ERDM"]["piezas"] == 8
    assert por_marca["ERDM"]["costo_arreglo_mxn"] == 25_901.60
    assert por_marca["TRINA"]["piezas"] == 5
    assert por_marca["TRINA"]["costo_arreglo_mxn"] == 22_514.95


def test_sin_costo_de_montaje_la_cuenta_es_solo_de_modulos():
    """Sin el parámetro, el costo del arreglo es módulos y nada más."""
    paneles = [_panel("ERDM", 310, 1837.70, enlaces=VENDIDO)]
    p = paneles_compatibles(paneles, {"pfv_kwp": 2.382})[0]
    assert p["costo_arreglo_mxn"] == round(8 * 1837.70, 2)


def test_el_orden_de_la_lista_es_alfabetico():
    """Ordenar por precio pone uno primero, y el primero se lee como el
    elegido aunque nadie lo diga. El orden no debe decir nada de nadie."""
    paneles = [_panel("Zeta", 400, 1000.0, enlaces=VENDIDO),
               _panel("Alfa", 400, 9000.0, enlaces=VENDIDO)]
    marcas = [p["marca"] for p in paneles_compatibles(paneles, {"pfv_kwp": 1.0})]
    assert marcas == ["Alfa", "Zeta"]


def test_la_bomba_se_elige_contra_el_arreglo_QUE_SE_MONTA():
    """No contra la potencia requerida: los paneles vienen en piezas enteras.

    El caso medido de la parcela de 1600 m² de Valladolid — 0.749 kWp
    requeridos, 2 x 400 W = 0.800 kWp instalados. Con 0.749 la bomba
    barata queda fuera por 51 W.
    """
    paneles = [_panel("ERDM", 400, 3021.35, enlaces=VENDIDO)]
    bombas = [
        {"marca": "KOLOSAL", "modelo": "KOLOS3-47-40-4", "activo": True,
         "fv_min_kwp": 0.80, "fv_max_kwp": 2.00, "carga_max_m": 45.0,
         "caudal_max_m3h": 2.76, "precio_mxn": 10436.98, "enlaces": VENDIDO},
    ]
    ctx = {"pfv_kwp": 0.749, "carga_requerida_m": 42.67,
           "caudal_requerido_m3h": 1.37}

    # Contra la potencia REQUERIDA la KOLOSAL queda fuera por 51 W: su rango
    # empieza en 0.80 y se le pregunta por 0.749.
    assert bombas_compatibles(bombas, ctx) == []

    # Pero el arreglo que de verdad se monta son 2 x 400 W = 0.800 kWp,
    # porque los módulos vienen en piezas enteras. Preguntando por los
    # arreglos POSIBLES, entra.
    arreglos = [p["kwp_instalado"] for p in paneles_compatibles(paneles, ctx)]
    assert arreglos == [0.8]
    entran = bombas_compatibles(bombas, {**ctx, "arreglos_kwp": arreglos})
    assert [b["marca"] for b in entran] == ["KOLOSAL"]


def test_una_bomba_entra_si_ALGUN_arreglo_la_admite():
    """El predicado que sustituyó a elegir la pareja.

    Caso medido, 1600 m² de Valladolid: con módulos de 310 W el arreglo da
    0.620 kWp y sólo cabe una GRUNDFOS SQF; con los de 505 W da 1.010 kWp y
    cabe una HYUNDAI. Antes se recorrían las parejas y ganaba la más barata
    del conjunto, que es elegir.

    Ahora entran LAS DOS, porque las dos cumplen con algún arreglo posible.
    Cuál montar depende de qué módulo se compre, y esa decisión es del
    agricultor, no del sistema.
    """
    paneles = [_panel("ERDM", 310, 1837.70, enlaces=VENDIDO),
               _panel("TRINA", 505, 3102.99, enlaces=VENDIDO)]
    bombas = [
        {"marca": "GRUNDFOS", "modelo": "40 SQF 5", "activo": True,
         "fv_min_kwp": 0.50, "fv_max_kwp": 2.50, "carga_max_m": 100.0,
         "caudal_max_m3h": 9.09, "precio_mxn": 45630.00, "enlaces": VENDIDO},
        {"marca": "HYUNDAI", "modelo": "HYWP500G", "activo": True,
         "fv_min_kwp": 1.00, "fv_max_kwp": 1.50, "carga_max_m": 56.0,
         "caudal_max_m3h": 4.20, "precio_mxn": 2682.00, "enlaces": VENDIDO},
    ]
    r = equipo_que_cumple(
        bombas=bombas, paneles=paneles, controladores=[],
        potencia_hidraulica_w=400.0, potencia_fv_kwp=0.545,
        carga_requerida_m=42.63, caudal_requerido_m3h=1.06,
        costo_montaje_por_panel_mxn=900.0,
    )
    assert [b["marca"] for b in r["cumplen"]["bombas"]] == ["GRUNDFOS", "HYUNDAI"]
    # Y NADA de equipo elegido en la respuesta.
    assert not {"bomba", "panel", "controlador", "num_paneles"} & set(r)


def test_el_costo_es_la_mediana_no_el_mas_barato():
    """La consecuencia de no elegir: el presupuesto sale del conjunto.

    Con dos bombas de $2,682 y $45,630 el costo de la bomba es $24,156, el
    punto medio. Ni el más barato (que sería seguir eligiendo) ni el
    promedio de una muestra rota.
    """
    paneles = [_panel("TRINA", 505, 3102.99, enlaces=VENDIDO)]
    bombas = [
        {"marca": "GRUNDFOS", "modelo": "40 SQF 5", "activo": True,
         "fv_min_kwp": 0.50, "fv_max_kwp": 2.50, "carga_max_m": 100.0,
         "caudal_max_m3h": 9.09, "precio_mxn": 45630.00, "enlaces": VENDIDO},
        {"marca": "HYUNDAI", "modelo": "HYWP500G", "activo": True,
         "fv_min_kwp": 1.00, "fv_max_kwp": 1.50, "carga_max_m": 56.0,
         "caudal_max_m3h": 4.20, "precio_mxn": 2682.00, "enlaces": VENDIDO},
    ]
    r = equipo_que_cumple(
        bombas=bombas, paneles=paneles, controladores=[],
        potencia_hidraulica_w=400.0, potencia_fv_kwp=0.545,
        carga_requerida_m=42.63, caudal_requerido_m3h=1.06,
    )
    categoria = next(c for c in r["costo_estimado"]["categorias"]
                     if c["etiqueta"] == "Bomba")
    assert categoria["n"] == 2
    assert categoria["mediana_mxn"] == 24_156.0
    assert categoria["minimo_mxn"] == 2_682.0
    assert categoria["maximo_mxn"] == 45_630.0


def test_controlador_sin_rango_de_entrada_avisa_que_no_se_comprobo():
    """Antes la revisión MPPT se saltaba callada si faltaba el rango."""
    panel = {**_panel("TRINA", 505, 3102.99, enlaces=VENDIDO), "voltaje_oc_v": 45.0}
    bomba = {"marca": "GRUNDFOS", "modelo": "40 SQF 5", "activo": True, "controlador_id": 7,
             "fv_min_kwp": 0.50, "fv_max_kwp": 2.50, "carga_max_m": 100.0,
             "caudal_max_m3h": 9.09, "precio_mxn": 45630.00, "enlaces": VENDIDO}
    ctrl = {"id": 7, "marca": "Fuji", "modelo": "230V", "tipo": "mppt", "voltaje_entrada_v": None}
    r = equipo_que_cumple(
        bombas=[bomba], paneles=[panel], controladores=[ctrl],
        potencia_hidraulica_w=400.0, potencia_fv_kwp=0.545,
        carga_requerida_m=42.63, caudal_requerido_m3h=1.06,
    )
    assert [a["controlador_id"] for a in r["avisos"] if a["codigo"] == "mppt_sin_dato"] == [7]


def _caso_estimados(bomba_extra=None, ctrl_extra=None):
    panel = {**_panel("TRINA", 505, 3102.99, enlaces=VENDIDO), "voltaje_oc_v": 45.0}
    bomba = {"id": 11, "marca": "GRUNDFOS", "modelo": "40 SQF 5", "activo": True, "controlador_id": 7,
             "fv_min_kwp": 0.50, "fv_max_kwp": 2.50, "carga_max_m": 100.0,
             "caudal_max_m3h": 9.09, "precio_mxn": 45630.00, "enlaces": VENDIDO,
             **(bomba_extra or {})}
    ctrl = {"id": 7, "marca": "Fuji", "modelo": "230V", "tipo": "mppt",
            "voltaje_entrada_v": "100-400 VDC", **(ctrl_extra or {})}
    return equipo_que_cumple(
        bombas=[bomba], paneles=[panel], controladores=[ctrl],
        potencia_hidraulica_w=400.0, potencia_fv_kwp=0.545,
        carga_requerida_m=42.63, caudal_requerido_m3h=1.06,
    )


def test_bomba_con_estimados_da_aviso_datos_estimados():
    est = {"carga_max_m": {"valor": 100.0, "n": 4, "metodo": "mediana de 4 bombas parecidas del catálogo"}}
    r = _caso_estimados(bomba_extra={"estimados": est})
    avisos = [a for a in r["avisos"] if a["codigo"] == "datos_estimados"]
    assert [a["producto"]["id"] for a in avisos] == [11]
    assert avisos[0]["producto"]["tipo"] == "bomba"
    assert avisos[0]["campos"] == ["carga_max_m"]
    assert "mediana de 4 bombas parecidas" in avisos[0]["mensaje"]
    assert "GRUNDFOS" in avisos[0]["mensaje"]
    assert "—" not in avisos[0]["mensaje"] and "·" not in avisos[0]["mensaje"]


def test_controlador_con_estimados_nombra_el_campo_en_espanol():
    est = {"voltaje_entrada_v": {"valor": "100-400 VDC", "n": 4, "metodo": "mediana de 4 controladores parecidos"}}
    r = _caso_estimados(ctrl_extra={"estimados": est})
    (a,) = [a for a in r["avisos"] if a["codigo"] == "datos_estimados"]
    assert a["producto"]["tipo"] == "controlador"
    assert "el rango de voltaje de entrada" in a["mensaje"] and "Fuji 230V" in a["mensaje"]


def test_producto_sin_estimados_o_sin_la_clave_no_da_aviso_ni_revienta():
    assert not [a for a in _caso_estimados()["avisos"] if a["codigo"] == "datos_estimados"]
    r = _caso_estimados(bomba_extra={"estimados": {}}, ctrl_extra={"estimados": None})
    assert not [a for a in r["avisos"] if a["codigo"] == "datos_estimados"]


def test_los_requisitos_publican_el_rango_completo():
    """El tope va con el mínimo. Sin él no se puede comprobar por qué una
    bomba que "alcanza de sobra" no aparece en la lista, y un criterio que
    no se puede comprobar no sirve de criterio."""
    r = equipo_que_cumple(
        bombas=[], paneles=[], controladores=[],
        potencia_hidraulica_w=400.0, potencia_fv_kwp=0.545,
        carga_requerida_m=40.0, caudal_requerido_m3h=2.0,
    )
    req = r["requisitos"]
    assert req["carga_min_m"] == 40.0
    assert req["carga_max_m"] == 40.0 * req["holgura_maxima"]
    assert req["caudal_min_m3h"] == 2.0
    assert req["caudal_max_m3h"] == 2.0 * req["holgura_maxima"]


# ─────────────────────────────────────────────────────────────
# Conducción
# ─────────────────────────────────────────────────────────────

def test_el_caudal_de_una_tuberia_sale_del_diametro():
    """No se guarda: una tubería no tiene caudal, tiene diámetro."""
    from app.calculos.tuberia import caudal_admisible_m3h
    # 2" RD-26 = 51 mm interior. A 1.5 m/s: pi*(0.0255)^2*1.5*3600
    assert caudal_admisible_m3h(51.0, 1.5) == pytest.approx(11.03, abs=0.02)
    # El mismo tubo admite un tercio más si se acepta un tercio más de
    # velocidad: la relación es lineal, no hay tope físico del tubo.
    assert (caudal_admisible_m3h(51.0, 2.0)
            == pytest.approx(caudal_admisible_m3h(51.0, 1.5) * 2.0 / 1.5, rel=1e-9))


def test_los_tramos_son_enteros():
    """Nadie vende 24 m de tubo: vende cuatro tramos de seis."""
    from app.calculos.tuberia import tramos_necesarios
    assert tramos_necesarios(24.0, 6.0) == 4
    assert tramos_necesarios(25.0, 6.0) == 5      # sobra tubo, no falta
    assert tramos_necesarios(24.0, 100.0) == 1


def test_solo_pasan_las_tuberias_que_mueven_el_caudal():
    from app.calculos.tuberia import candidatas
    tubos = [
        {"modelo": "1 pulgada", "material": "pvc", "diametro_interior_mm": 25.0,
         "activo": True, "precio_mxn": 133.13, "longitud_tramo_m": 6},
        {"modelo": "2 pulgadas", "material": "pvc", "diametro_interior_mm": 51.0,
         "activo": True, "precio_mxn": 277.92, "longitud_tramo_m": 6},
    ]
    # 5 m³/h no caben en 1" a 1.5 m/s (admite 2.65) pero sí en 2" (11.03).
    assert [c[2]["modelo"] for c in candidatas(tubos, 5.0, 1.5)] == ["2 pulgadas"]
    # A 1 m³/h caben las dos, y salen ordenadas de menor a mayor diámetro.
    assert [c[2]["modelo"] for c in candidatas(tubos, 1.0, 1.5)] == \
        ["1 pulgada", "2 pulgadas"]


def test_la_fraccion_mojada_sale_de_la_geometria():
    """No es una perilla: es una medida con cinta métrica.

    Es el parámetro más sensible del modelo —el que reconcilia nuestro
    resultado con el informe de Valladolid— así que tiene que poder
    decirse de dónde salió.
    """
    from app.calculos.desde_parcela import fraccion_mojada

    class P:
        def __init__(s, sep, ancho):
            s.separacion_cintas_m, s.ancho_mojado_m = sep, ancho

    # Lo que implicaría el informe: banda de 0.40 m con cintas cada 0.75.
    assert fraccion_mojada(P(0.75, 0.40)) == pytest.approx(0.533, abs=0.001)
    # Milpa más abierta: la misma banda, cintas cada 1.20 m.
    assert fraccion_mojada(P(1.20, 0.40)) == pytest.approx(0.333, abs=0.001)
    # Bandas que se tocan: se moja todo, y la fracción es 1.0, no más.
    assert fraccion_mojada(P(0.50, 0.60)) == 1.0
    # Sin medir no se inventa: manda lo que haya capturado.
    assert fraccion_mojada(P(None, 0.40)) is None
    assert fraccion_mojada(P(0.75, None)) is None


def test_el_aspersor_de_mas_alcance_puede_ser_el_peor():
    """Medido: llegar más lejos también es tragar más agua.

    Con la bomba como límite —no la superficie— el emisor grande sale
    más caro Y con más sectores. Es el tercer caso en este motor del
    mismo error: optimizar una pieza sin mirar lo que le hace al resto.
    """
    from app.calculos.tuberia import distribucion

    grande = {"material": "aspersor", "activo": True, "alcance_m": 12.2,
              "caudal_lph": 2700.0, "traslape": 0.60, "precio_mxn": 512.50,
              "modelo": "ASP-1BR"}
    chico = {"material": "aspersor", "activo": True, "alcance_m": 10.8,
             "caudal_lph": 1590.0, "traslape": 0.60, "precio_mxn": 305.00,
             "modelo": "ASP-3/4BR"}
    r = distribucion([grande, chico], area_ha=0.5, separacion_cintas_m=0.75,
                     caudal_bomba_m3h=4.374, metodo_riego="aspersion")

    # Los dos se enseñan, cada uno con SU cuenta: cuál conviene depende de
    # si pesa más el precio o el número de sectores, y esa es una decisión
    # del agricultor. Lo que el sistema aporta son las dos columnas.
    por_modelo = {c["modelo"]: c for c in r["cumplen"]}
    assert set(por_modelo) == {"ASP-1BR", "ASP-3/4BR"}
    # El de MÁS alcance pide menos piezas y aun así sale más caro y con más
    # sectores, porque también traga más agua. Era el hallazgo que antes
    # quedaba enterrado en un `min(...)`; ahora se puede ver.
    assert por_modelo["ASP-1BR"]["piezas"] < por_modelo["ASP-3/4BR"]["piezas"]
    assert por_modelo["ASP-1BR"]["costo_total_mxn"] > por_modelo["ASP-3/4BR"]["costo_total_mxn"]
    assert por_modelo["ASP-1BR"]["sectores"] > por_modelo["ASP-3/4BR"]["sectores"]


def test_la_cinta_no_se_le_cobra_a_la_aspersion():
    """Una propuesta de aspersión venía con 6 667 m de cinta de goteo."""
    from app.calculos.tuberia import distribucion
    cinta = {"material": "cinta_goteo", "activo": True, "precio_mxn": 3195.0,
             "longitud_tramo_m": 3050, "precio_por_metro_mxn": 1.047}
    assert distribucion([cinta], area_ha=0.5, separacion_cintas_m=0.75,
                        metodo_riego="aspersion") is None
    assert distribucion([cinta], area_ha=0.5, separacion_cintas_m=0.75,
                        metodo_riego="goteo") is not None


def test_la_manguera_plana_no_sirve_para_conducir():
    """Era la más barata por metro y el selector la eligió.

    Cumplía diámetro y velocidad —lo único que la regla miraba— pero una
    manguera plana se aplana al vaciarse y va tendida en superficie: no
    es la conducción de un pozo.
    """
    from app.calculos.tuberia import candidatas
    plana = {"modelo": "plana", "material": "manguera", "activo": True,
             "diametro_interior_mm": 50.8, "precio_mxn": 670.0,
             "longitud_tramo_m": 50, "precio_por_metro_mxn": 13.40}
    pvc = {"modelo": "pvc 2", "material": "pvc", "activo": True,
           "diametro_interior_mm": 51.0, "precio_mxn": 277.92,
           "longitud_tramo_m": 6, "precio_por_metro_mxn": 46.32}
    modelos = [c[2]["modelo"] for c in candidatas([plana, pvc], 3.6, 1.5)]
    assert modelos == ["pvc 2"]


@pytest.mark.integracion  # necesita la climatología del municipio en la base
def test_el_agua_no_se_recalcula_por_cada_diametro(app, monkeypatch):
    """El balance hídrico no depende del diámetro y se calculaba en cada vuelta.

    La fricción sí depende del diámetro, así que hay que recorrer los
    candidatos; el agua que pide el cultivo, no. Estaban en el mismo
    bucle y la curva de Kc se evaluaba una vez por diámetro.
    """
    from datetime import date
    from app.calculos import brain, engine

    veces = {"kc_del_dia": 0, "darcy": 0}
    kc_original = engine.kc_del_dia
    darcy_original = brain.perdidas_por_friccion

    def kc_contado(*a, **k):
        veces["kc_del_dia"] += 1
        return kc_original(*a, **k)

    def darcy_contado(*a, **k):
        veces["darcy"] += 1
        return darcy_original(*a, **k)

    monkeypatch.setattr(engine, "kc_del_dia", kc_contado)
    monkeypatch.setattr(brain, "perdidas_por_friccion", darcy_contado)

    # Toca la base (clima y catálogo), así que necesita el contexto.
    with app.app_context():
        brain.dimensionar_proyecto(
            municipio_id=102, area_ha=0.5, kc=1.1, tipo_riego="goteo",
            escenario="neutro", fecha_siembra=date(2026, 6, 15),
            etapas_cultivo={"kc_inicial": 0.3, "kc_medio": 1.2,
                            "kc_final": 0.35, "dias_inicial": 20,
                            "dias_desarrollo": 35, "dias_media": 40,
                            "dias_final": 30},
        )

    # Un año de curva, una sola vez: 365 días, no 365 por cada diámetro.
    assert veces["kc_del_dia"] == 365
    # Darcy SÍ se repite por diámetro — es lo único que depende de él.
    assert veces["darcy"] >= 24            # al menos tanteo + una candidata
    assert veces["darcy"] % 12 == 0        # doce meses por pasada


# ─────────────────────────────────────────────────────────────
# Balance con varios cultivos
# ─────────────────────────────────────────────────────────────

class _Cultivo:
    """Lo mínimo que `balance_por_cultivo` necesita de un CultivoEnParcela."""
    def __init__(s, nombre, area_ha, kc_medio, etapas=None, fecha=None):
        s.cultivo_id = abs(hash(nombre)) % 1000
        s.nombre, s.area_ha, s.kc_medio = nombre, area_ha, kc_medio
        s.etapas, s.fecha_siembra = etapas, fecha


def test_un_solo_cultivo_da_exactamente_lo_mismo_que_el_camino_escalar():
    """Blindaje: con N=1 el reparto no puede diferir ni en un decimal."""
    from app.calculos.engine import balance_por_cultivo

    et0, lluvia, area, kc = 130.74, 42.0, 0.5, 1.1
    esperado = calcular_deficit_hidrico(
        et0, kc, lluvia, area, eficiencia_riego=0.9, lluvia_efectiva=0.5)
    etc, deficit, demanda, _ = balance_por_cultivo(
        et0, lluvia, 4, [_Cultivo("uno", area, kc)],
        eficiencia_riego=0.9, lluvia_efectiva=0.5)

    assert (etc, deficit, demanda) == esperado


def test_en_el_mes_critico_el_reparto_y_el_promedio_coinciden():
    """Sin lluvia todos están en déficit y el clamp no muerde.

    Es el resultado que reordena el plan: el mes que dimensiona el
    equipo —marzo a mayo en Yucatán, con Pe casi cero— es justo donde
    repartir por cultivo NO cambia nada. El valor del reparto está en el
    área sembrada y en las fenologías, no en el Kc medio.
    """
    from app.calculos.engine import balance_por_cultivo

    maiz = _Cultivo("maíz", 0.4, 1.2)
    calabaza = _Cultivo("calabaza", 0.2, 1.0)
    kc_pond = (1.2 * 0.4 + 1.0 * 0.2) / 0.6          # 1.1333

    _, _, con_reparto, _ = balance_por_cultivo(
        130.74, 0.0, 4, [maiz, calabaza],
        eficiencia_riego=0.9, lluvia_efectiva=0.5)
    *_, con_promedio = calcular_deficit_hidrico(
        130.74, kc_pond, 0.0, 0.6, eficiencia_riego=0.9, lluvia_efectiva=0.5)

    assert con_reparto == pytest.approx(con_promedio, abs=0.02)


def test_con_lluvia_intermedia_el_promedio_se_queda_corto():
    """El clamp no es lineal: promediar deja que un cultivo preste lluvia.

    Con la lluvia entre los dos ETc, el que no necesita riego "subsidia"
    al que sí en el promedio. Esa agua no se mueve de un mecate a otro.
    """
    from app.calculos.engine import balance_por_cultivo

    # ETc: maíz 60 mm, calabaza 25 mm. Pe = 40 mm (lluvia 80 × ke 0.5).
    seco = _Cultivo("seco", 0.5, 1.2)      # 50 × 1.2 = 60
    humedo = _Cultivo("húmedo", 0.5, 0.5)  # 50 × 0.5 = 25
    _, _, con_reparto, _ = balance_por_cultivo(
        50.0, 80.0, 8, [seco, humedo],
        eficiencia_riego=1.0, lluvia_efectiva=0.5)
    *_, con_promedio = calcular_deficit_hidrico(
        50.0, 0.85, 80.0, 1.0, eficiencia_riego=1.0, lluvia_efectiva=0.5)

    # El promedio da 0.85×50 − 40 = 2.5 mm; el reparto da (60−40)/2 = 10.
    assert con_promedio < con_reparto
    assert con_reparto == pytest.approx(100.0, abs=0.5)   # 10 mm sobre 0.5 ha
    assert con_promedio == pytest.approx(25.0, abs=0.5)


def test_cada_cultivo_usa_su_propia_curva():
    """Maíz con curva y calabaza con Kc fijo, en la misma parcela.

    Hoy `usa_curva` es un booleano de la PARCELA: con fecha de siembra se
    descarta el Kc ponderado y manda la curva del cultivo dominante.
    """
    from datetime import date
    from app.calculos.engine import balance_por_cultivo

    MAIZ = {"kc_inicial": 0.30, "kc_medio": 1.20, "kc_final": 0.35,
            "dias_inicial": 20, "dias_desarrollo": 35,
            "dias_media": 40, "dias_final": 30}
    con_curva = _Cultivo("maíz", 0.5, 1.2, etapas=MAIZ)
    sin_curva = _Cultivo("calabaza", 0.5, 1.0)     # sin etapas

    _, _, _, desglose = balance_por_cultivo(
        130.0, 0.0, 1, [con_curva, sin_curva],       # enero: maíz fuera de ciclo
        eficiencia_riego=1.0, lluvia_efectiva=0.5,
        fecha_siembra_defecto=date(2026, 6, 15))

    por_nombre = {d["nombre"]: d for d in desglose}
    assert por_nombre["maíz"]["origen_kc"] == "curva"
    assert por_nombre["maíz"]["kc"] == 0.0          # sembrado en junio
    assert por_nombre["calabaza"]["origen_kc"] == "kc_medio"
    assert por_nombre["calabaza"]["kc"] == 1.0      # sigue pidiendo agua


@pytest.mark.integracion  # necesita la climatología del municipio en la base
def test_los_mecates_en_barbecho_no_piden_agua(app):
    """El sesgo de área: se regaba el trazo entero, no lo sembrado.

    `area_ha` es el polígono completo, pero el Kc solo pesaba las celdas
    CON cultivo. Los mecates sin pintar consumían agua en el modelo.
    """
    from app.calculos.brain import dimensionar_proyecto
    from app.calculos.reparto import CultivoEnParcela

    # Trazo de 0.8 ha con 0.6 sembradas: 25 % en barbecho.
    reparto = [
        CultivoEnParcela(cultivo_id=1, clave="maiz", nombre="Maíz",
                         area_ha=0.4, kc_medio=1.2, metodo_riego_clave="goteo"),
        CultivoEnParcela(cultivo_id=6, clave="calabaza", nombre="Calabaza",
                         area_ha=0.2, kc_medio=1.0, metodo_riego_clave="goteo"),
    ]
    kc_pond = (1.2 * 0.4 + 1.0 * 0.2) / 0.6

    with app.app_context():
        comun = dict(municipio_id=102, area_ha=0.8, kc=kc_pond,
                     tipo_riego="goteo", escenario="neutro")
        trazo = dimensionar_proyecto(**comun)
        sembrado = dimensionar_proyecto(**comun, reparto=reparto)

    agua_trazo = trazo["ingenieria"]["demanda_max_m3_dia"]
    agua_sembrado = sembrado["ingenieria"]["demanda_max_m3_dia"]

    # 0.6/0.8 = 0.75 exacto: el mes crítico no tiene lluvia efectiva que
    # rompa la proporción (ver test_en_el_mes_critico_...).
    assert agua_sembrado == pytest.approx(agua_trazo * 0.75, rel=0.01)

    area = sembrado["supuestos"]["area"]
    assert area == {"parcela_ha": 0.8, "sembrada_ha": 0.6,
                    "efectiva_ha": 0.6, "origen": "reparto", "cultivos": 2}
    # Y sin reparto se declara que se usó el trazo, no un silencio.
    assert trazo["supuestos"]["area"]["origen"] == "trazo"


@pytest.mark.integracion  # necesita la climatología del municipio en la base
def test_con_ciclos_disjuntos_el_mes_critico_se_mueve(app):
    """El fin del ciclo del dominante apagaba la demanda de toda la parcela.

    Con la curva de un solo cultivo, los meses en que ESE está cosechado
    dan cero aunque el otro siga en pie. Con reparto, cada uno vive su
    calendario — y el mes que dimensiona puede dejar de ser el mismo.
    """
    from datetime import date
    from app.calculos.brain import dimensionar_proyecto
    from app.calculos.reparto import CultivoEnParcela

    MAIZ = {"kc_inicial": 0.30, "kc_medio": 1.20, "kc_final": 0.35,
            "dias_inicial": 20, "dias_desarrollo": 35,
            "dias_media": 40, "dias_final": 30}
    CALA = {"kc_inicial": 0.50, "kc_medio": 1.00, "kc_final": 0.80,
            "dias_inicial": 20, "dias_desarrollo": 30,
            "dias_media": 25, "dias_final": 20}

    # Maíz en junio (temporal) y calabaza en enero (la seca, con riego).
    reparto = [
        CultivoEnParcela(1, "maiz", "Maíz", 0.5, 1.2, etapas=MAIZ,
                         fecha_siembra=date(2026, 6, 15), metodo_riego_clave="goteo"),
        CultivoEnParcela(6, "calabaza", "Calabaza", 0.5, 1.0, etapas=CALA,
                         fecha_siembra=date(2026, 1, 15), metodo_riego_clave="goteo"),
    ]
    comun = dict(municipio_id=102, area_ha=1.0, tipo_riego="goteo",
                 escenario="neutro", fecha_siembra=date(2026, 6, 15))

    with app.app_context():
        solo_dominante = dimensionar_proyecto(kc=1.1, etapas_cultivo=MAIZ, **comun)
        con_reparto = dimensionar_proyecto(kc=1.1, reparto=reparto, **comun)

    def demanda_de(r, mes):
        return next(m["demanda_m3_dia"] for m in r["agronomia"]["desglose_mensual"]
                    if m["mes"] == mes)

    # Marzo: el maíz está cosechado, la calabaza en plena etapa media y la
    # seca no perdona. El dominante dice cero; el reparto, no.
    assert demanda_de(solo_dominante, 3) == 0
    assert demanda_de(con_reparto, 3) > 0

    # Y por eso el mes que dimensiona deja de ser el mismo.
    assert (con_reparto["agronomia"]["mes_critico"]["mes"]
            != solo_dominante["agronomia"]["mes_critico"]["mes"])
    assert con_reparto["supuestos"]["kc"] == "reparto por cultivo (2)"


@pytest.mark.integracion  # necesita la climatología del municipio en la base
def test_la_mojada_y_la_de_auxilio_van_por_caminos_distintos(app):
    """Eran un solo número multiplicado, y no debían serlo.

    Siguen siendo dos cosas distintas —la mojada es física, el auxilio es
    una decisión— y las dos se capturan. Lo que cambió es que ya NO se
    multiplican entre sí para recortar la demanda de los doce meses:

      · el auxilio se queda en `fraccion_riego`, que es manejo y aplica
        todo el año: si se decide reponer el 60 %, se repone el 60 %;
      · la mojada viaja aparte y corrige la CURVA de Kc, y solo en la
        etapa inicial y el desarrollo, que es donde FAO-56 (ec. 60) dice
        que corrige — mojar menos superficie reduce la evaporación del
        suelo, no la transpiración de la planta.

    Lo que esta prueba vigilaba sigue vigilado: la geometría medida NO se
    ignora cuando el criterio es reposición total. Solo que ahora se ve en
    `fraccion_mojada`, no escondida dentro del producto.
    """
    from app import db
    from app.parcelas.models import Parcela, MetodoRiego
    from app.calculos.desde_parcela import contexto

    with app.app_context():
        # Por los CULTIVOS, no por la parcela: `Parcela.metodo_riego_id` ya
        # no existe (una parcela es geometría y no siembra nada), así que
        # "esta parcela riega por goteo" es una pregunta sobre sus mecates.
        from app.parcelas.models import ParcelaCultivo

        goteo = MetodoRiego.query.filter_by(clave="goteo").first()
        parcela = (Parcela.query.filter(Parcela.deleted_at.is_(None))
                   .filter(Parcela.id.in_(
                       db.session.query(ParcelaCultivo.parcela_id)
                       .filter(ParcelaCultivo.metodo_riego_id.isnot(None))))
                   .first())
        if parcela is None or goteo is None:
            pytest.skip("no hay parcela con método de riego por cultivo en la base")
        # Todos sus cultivos a goteo, que es lo que esta prueba mide.
        ParcelaCultivo.query.filter_by(parcela_id=parcela.id).update(
            {"metodo_riego_id": goteo.id})
        db.session.flush()

        def con(criterio, sep, ancho, auxilio):
            parcela.criterio_riego = criterio
            parcela.separacion_cintas_m = sep
            parcela.ancho_mojado_m = ancho
            parcela.fraccion_auxilio = auxilio
            # La TEXTURA también manda aquí, y esta prueba no la controlaba.
            # De ella sale un ancho mojado SUGERIDO, así que una parcela con
            # tipo de suelo elegido va por geometría aunque no haya medido
            # nada — y "sin medir" dejaba de significar lo que la prueba
            # decía. Se descubrió cuando alguien eligió un suelo desde la
            # aplicación y esta prueba se puso roja sin que el código
            # cambiara: la premisa estaba incompleta, no el motor.
            parcela.textura_suelo_id = None
            # Y sin elegir, la tierra la estima el mapa de suelos (automática):
            # aquí se apaga para seguir midiendo "sin dato de tierra".
            parcela.textura_efectiva = lambda: (None, None)
            c = contexto(parcela)
            return (c["fraccion_riego"], c["origen_fraccion_riego"],
                    c["fraccion_mojada"])

        try:
            # La geometría medida se captura, y con reposición total NO
            # recorta `fraccion_riego`: 0.40/0.75 sale como fracción
            # mojada, aparte, para entrar en la curva.
            assert con("reposicion_total", 0.75, 0.40, None) == (
                1.0, "reposicion_total", 0.5333)

            # Sin medir no hay mojada que aplicar, y el riego sigue entero.
            assert con("reposicion_total", None, None, None) == (
                1.0, "reposicion_total", None)

            # El auxilio, solo, sigue siendo manejo y sigue en su sitio.
            assert con("auxilio", None, None, 0.6) == (0.6, "auxilio", None)

            # Y las dos juntas ya NO se multiplican: 0.6 de manejo y
            # 0.5333 de geometría, cada una por su camino. El producto
            # (0.32) recortaba la transpiración de la etapa media, que es
            # justo lo que no debe recortarse.
            riego, origen, mojada = con("auxilio", 0.75, 0.40, 0.6)
            assert (riego, origen) == (0.6, "auxilio")
            assert mojada == pytest.approx(0.5333)
            assert riego != pytest.approx(0.6 * 0.5333)
        finally:
            db.session.rollback()


def test_el_override_por_cultivo_pondera_la_fraccion_mojada():
    """Un bloque de maíz cada 0.75 m y otro de calabaza cada 1.20.

    Lo normal es un solo sistema de cintas y que esta tabla esté vacía;
    con override, la fracción del conjunto es la media pesada por
    superficie, que es lo que significa: qué parte del total se moja.
    """
    from app.calculos.reparto import CultivoEnParcela, fraccion_mojada_ponderada

    maiz = CultivoEnParcela(1, "maiz", "Maíz", 0.4, 1.2)          # hereda
    cala = CultivoEnParcela(6, "calabaza", "Calabaza", 0.2, 1.0,
                            separacion_cintas_m=1.20)             # override

    fw = fraccion_mojada_ponderada([maiz, cala], 0.75, 0.40)
    esperado = (0.40 / 0.75 * 0.4 + 0.40 / 1.20 * 0.2) / 0.6
    assert fw == pytest.approx(esperado, abs=1e-4)

    # Sin geometría en ningún lado devuelve None, no un 1.0 que parecería
    # medido: quien llame tiene que poder decir «no se midió».
    sin_override = CultivoEnParcela(6, "calabaza", "Calabaza", 0.2, 1.0)
    assert fraccion_mojada_ponderada([maiz, sin_override], None, None) is None


def test_una_parcela_demasiado_grande_dice_por_que_no_hay_arreglo():
    """Una lista de paneles vacía parece una falla; es un tope de diseño.

    La parcela 9 (10.4 ha) pide más kWp de los que caben en 16 módulos,
    así que ningún panel pasa la regla. Antes se devolvía None y nada
    más, y quien lo leía no podía saber si era un error del programa o
    una decisión. Ahora viene el motivo con la cifra que lo explica.
    """
    paneles = [_panel("TRINA", 505, 3102.99, enlaces=VENDIDO)]
    sel = equipo_que_cumple(
        bombas=[], paneles=paneles, controladores=[],
        potencia_hidraulica_w=9000.0,
        potencia_fv_kwp=20.0,          # 20 kWp / 0.505 kW = 40 módulos
        carga_requerida_m=32.0,
    )

    assert sel["cumplen"]["paneles"] == []
    codigos = {a["codigo"] for a in sel["avisos"]}
    assert "supera_tope_de_paneles" in codigos

    aviso = next(a for a in sel["avisos"]
                 if a["codigo"] == "supera_tope_de_paneles")
    assert aviso["num_paneles_max"] == 16
    assert aviso["paneles_necesarios"] == 40
    assert "divide la parcela" in aviso["mensaje"]


def test_cuando_todo_cierra_no_hay_avisos():
    """La lista vacía es la señal de que la propuesta está completa."""
    paneles = [_panel("TRINA", 505, 3102.99, enlaces=VENDIDO)]
    paneles[0].update(largo_mm=2100, voltaje_oc_v=45.0)  # sus datos completos: sin aviso por investigar
    sel = equipo_que_cumple(
        bombas=[], paneles=paneles, controladores=[],
        potencia_hidraulica_w=300.0, potencia_fv_kwp=1.0,
        carga_requerida_m=30.0,
    )
    assert sel["cumplen"]["paneles"][0]["piezas"] == 2
    # Sin bombas en el catálogo sí queda el aviso de bomba, pero no el
    # del arreglo: el arreglo cerró.
    assert {a["codigo"] for a in sel["avisos"]} == {"sin_bomba"}


def test_no_se_listan_bombas_groseramente_sobradas():
    """La lista de alternativas no puede incluir disparates.

    Las reglas de compatibilidad solo miran si el equipo ALCANZA, así que
    una bomba de 150 m de carga «cumple» para una parcela que pide 36. Y
    así el documento listaba, junto a una propuesta de $21,033, bombas de
    $45,630 con cuatro veces la carga necesaria.

    Eso no es una alternativa: es ruido que hace desconfiar del documento
    entero, y además es mal consejo — una bomba tan sobrada trabaja lejos
    de su mejor rendimiento y pide más paneles para mover el mismo agua.
    """
    from app.calculos.selector import bombas_compatibles

    ctx = {"pfv_kwp": 1.0, "carga_requerida_m": 36.0,
           "caudal_requerido_m3h": 1.9, "potencia_hidraulica_w": 300.0}
    justa = _bomba("JUSTA", carga=56, caudal=4.2, precio=2682.0)
    sobrada = _bomba("SOBRADA", carga=150, caudal=5.7, precio=45630.0)

    listadas = [b["marca"] for b in bombas_compatibles([justa, sobrada], ctx)]
    assert "JUSTA" in listadas
    assert "SOBRADA" not in listadas, (
        "una bomba de 150 m para un pozo que pide 36 no es una alternativa")


def test_si_todas_sobran_se_enseñan_igual():
    """Quedarse sin ninguna opción es peor que enseñar una sobrada.

    Con un catálogo donde lo único disponible está sobredimensionado, la
    respuesta correcta es enseñarlo —y que el agricultor decida— no
    devolver una lista vacía que parece que no hay nada que sirva.
    """
    from app.calculos.selector import bombas_compatibles

    ctx = {"pfv_kwp": 1.0, "carga_requerida_m": 36.0,
           "caudal_requerido_m3h": 1.9, "potencia_hidraulica_w": 300.0}
    solo_sobradas = [_bomba("A", carga=150, caudal=9.0, precio=45630.0),
                     _bomba("B", carga=200, caudal=8.0, precio=49060.0)]

    assert len(bombas_compatibles(solo_sobradas, ctx)) == 2


def test_un_panel_carisimo_se_lista_pero_no_mueve_la_mediana():
    """Aquí había un filtro que lo escondía, y se quitó a propósito.

    El JINKO de $45,521 lleva el arreglo de $5,611 a $136,565 — veinticuatro
    veces—, y por eso se le excluía de la lista: hacía desconfiar del
    documento entero.

    Pero era una exclusión POR PRECIO, y sacar del catálogo público de un
    programa de gobierno a un fabricante por caro es exactamente el trato
    desigual que hay que evitar. Ya no hace falta esconderlo: el costo sale
    de la mediana, y a la mediana un producto caro no la mueve. Se lista,
    se marca como atípico, y el presupuesto no se entera.
    """
    from app.calculos.selector import estimar_costo
    ctx = {"pfv_kwp": 1.033, "costo_montaje_por_panel_mxn": 0.0}
    baratos = [_panel(f"ETSOLAR{i}", 550, 2805.67 + i, enlaces=VENDIDO)
               for i in range(3)]
    absurdo = _panel("JINKO", 465, 45521.74, enlaces=VENDIDO)

    listados = paneles_compatibles(baratos + [absurdo], ctx)
    assert "JINKO" in [p["marca"] for p in listados]

    categoria = estimar_costo({"paneles": listados})["categorias"][0]
    assert categoria["n"] == 4
    # La mediana se queda con los baratos; el caro sale señalado aparte.
    assert categoria["mediana_mxn"] < 10_000
    assert categoria["atipicos_mxn"] == [round(45521.74 * 3, 2)]


def test_un_panel_sin_precio_no_se_esconde():
    """Sin dato no se puede juzgar.

    Descartarlo por caro sería tratar una falta de información como si
    fuera un veredicto: puede ser el más barato del catálogo y nadie lo
    sabría.
    """
    ctx = {"pfv_kwp": 1.033, "costo_montaje_por_panel_mxn": 0.0}
    barato = _panel("ETSOLAR", 550, 2805.67, enlaces=VENDIDO)
    sin_precio = _panel("DESCONOCIDO", 500, None, enlaces=VENDIDO)

    listados = [p["marca"] for p in paneles_compatibles([barato, sin_precio], ctx)]
    assert "DESCONOCIDO" in listados


# ── El origen de la fracción mojada tiene que llegar al documento ────────

def test_la_formula_de_la_fraccion_mojada_vive_en_un_solo_sitio():
    """Estaba escrita tres veces y las tres podían divergir.

    `desde_parcela`, `reparto` y —traducida a JS— el panel del frontend
    calculaban cada uno su `fw`. No es una fórmula complicada; el problema
    es que este número MULTIPLICA la demanda de agua, así que dos copias
    que se separen dimensionan dos bombas distintas para la misma parcela
    según por dónde entre el cálculo.
    """
    from app.data import FW_MAX, FW_MIN, fraccion_mojada

    # Banda de 0.75 m entre cintas a 0.80 m: casi se tocan.
    assert fraccion_mojada(0.75, 0.80) == pytest.approx(0.9375)
    # Calabaza, con las hileras al doble de distancia.
    assert fraccion_mojada(0.75, 1.50) == pytest.approx(0.50)

    # Que las bandas se toquen significa que se moja TODO, no más de todo.
    assert fraccion_mojada(1.10, 0.80) == FW_MAX
    assert fraccion_mojada(0.10, 3.00) == FW_MIN

    # Y sin dato NO se inventa un 1.0, que se leería como medido.
    assert fraccion_mojada(None, 0.80) is None
    assert fraccion_mojada(0.75, None) is None
    assert fraccion_mojada(0.75, 0) is None


@pytest.mark.integracion  # necesita la climatología del municipio en la base
def test_el_origen_de_la_fraccion_mojada_sobrevive_hasta_los_supuestos(app):
    """La cadena que estaba rota, comprobada de punta a punta.

    `origen_fraccion_mojada` se calculaba en `desde_parcela.contexto()` y
    NO lo leía nadie: la respuesta de la API publicaba solo el compuesto
    `origen_fraccion_riego` ("geometria-auxilio"), que no dice lo único
    que importa —si esa geometría se midió con cinta métrica o se estimó
    del catálogo—, y el anexo del PDF ni siquiera sabía traducir sus
    valores.

    Es el dato que más mueve el agua y era el único cuyo origen no
    llegaba a ninguna parte. Esta prueba existe para que no se vuelva a
    caer en silencio: romperlo no rompe ningún cálculo, solo deja de
    poder auditarse, que es exactamente cómo pasó desapercibido.
    """
    from app.calculos.brain import dimensionar_proyecto

    with app.app_context():
        resultado = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5,
            tipo_riego="goteo", fraccion_riego=0.9375,
            fraccion_mojada=0.9375, origen_fraccion_mojada="estimada",
        )

    supuestos = resultado["supuestos"]
    assert supuestos["fraccion_mojada"] == pytest.approx(0.9375)
    assert supuestos["origen_fraccion_mojada"] == "estimada"

    # Y el documento sabe decirlo en palabras, no con la clave cruda.
    from app.reportes.generador import _origen

    for clave in ("medida", "estimada", "sin_dato"):
        assert _origen(clave) != clave


@pytest.mark.integracion  # necesita la climatología del municipio en la base
def test_la_fraccion_mojada_no_entra_en_el_calculo_por_esta_via(app):
    """Publicarla NO puede cambiar ningún número.

    `fraccion_mojada` y su origen viajan solo para poder contarlos; el
    producto ya viene hecho en `fraccion_riego`. Si alguna vez empiezan a
    multiplicar por su cuenta, el agua se recortaría DOS veces.
    """
    from app.calculos.brain import dimensionar_proyecto

    comunes = dict(lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5,
                   tipo_riego="goteo", fraccion_riego=0.9375)
    with app.app_context():
        con = dimensionar_proyecto(fraccion_mojada=0.9375,
                                   origen_fraccion_mojada="estimada", **comunes)
        sin = dimensionar_proyecto(**comunes)

    assert (con["agronomia"]["mes_critico"]["demanda_m3_dia"]
            == sin["agronomia"]["mes_critico"]["demanda_m3_dia"])


# ── La memoria de cálculo ───────────────────────────────────────────────

@pytest.mark.integracion  # necesita la climatología del municipio en la base
def test_la_memoria_reconstruye_el_calculo_entero(app):
    """Un resultado sin su derivación no se puede auditar, solo creer.

    La memoria tiene que traer las doce iteraciones mensuales Y cada
    fórmula con sus valores sustituidos — no un resumen, sino el camino
    que lleva de los datos de la parcela a los paneles.
    """
    from app.calculos.brain import dimensionar_proyecto
    from app.calculos.memoria import construir

    with app.app_context():
        resultado = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="goteo")

    memoria = construir(resultado)
    claves = [s["clave"] for s in memoria["secciones"]]

    # El camino completo, no un extracto.
    for esperada in ("entradas", "meses", "critico", "cdt", "friccion", "energia"):
        assert esperada in claves, esperada

    # Las DOCE iteraciones, con el mes crítico señalado.
    meses = next(s for s in memoria["secciones"] if s["clave"] == "meses")
    assert len(meses["tabla"]["filas"]) == 12
    assert 0 <= meses["tabla"]["destacar"] < 12

    # Y cada paso lleva su sustitución, que es lo que lo hace comprobable:
    # una fórmula sin los números es un apunte, no una auditoría.
    for seccion in memoria["secciones"]:
        for paso in seccion.get("pasos") or []:
            assert paso["formula"], seccion["clave"]
            assert paso["sustitucion"], f"{seccion['clave']}: {paso['concepto']}"
            assert paso["resultado"] is not None, paso["concepto"]


@pytest.mark.integracion  # necesita la climatología del municipio en la base
def test_la_memoria_no_deja_pasar_claves_internas(app):
    """Lo que se enseña son palabras, no los identificadores del código.

    Ya pasó con el anexo del PDF: imprimía «bd» y «metodo_riego» porque
    nadie los traducía. Un documento que enseña claves internas obliga a
    conocer el código para leerlo, que es justo lo contrario de auditable.
    """
    from app.calculos.brain import dimensionar_proyecto
    from app.calculos.memoria import construir

    with app.app_context():
        resultado = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="goteo",
            fraccion_mojada=0.9375, origen_fraccion_mojada="estimada")

    texto = " ".join(
        f"{p['concepto']} {p['formula']} {p['sustitucion']} {p['resultado']}"
        for s in construir(resultado)["secciones"]
        for p in (s.get("pasos") or []))

    for clave in ("metodo_riego", "sin_dato", "kc_medio", "nasa_power"):
        assert clave not in texto, clave


def test_la_memoria_sobrevive_a_un_resultado_incompleto():
    """Un proyecto viejo o a medias no puede tumbar la pantalla.

    La memoria se arma sobre lo que haya; si falta, lo dice con una raya.
    Reventar aquí dejaría sin abrir el detalle de una parcela por un dato
    que ni siquiera se está mirando.
    """
    from app.calculos.memoria import construir

    assert construir({})["secciones"]
    assert construir(None)["secciones"] == []
    assert construir({"agronomia": {}})["secciones"]


def test_un_ciclo_que_cruza_el_anio_no_pierde_enero():
    """Sembrar en noviembre: enero es pleno desarrollo (año típico), no
    «antes de la siembra». Antes salía 0 justo en la seca."""
    siembra = date(2001, 11, 15)
    assert kc_del_mes(1, siembra, MAIZ) > 0.5
    # Y lo de antes sigue igual: junio con siembra de junio no cambia.
    assert kc_del_mes(1, date(2026, 6, 15), MAIZ, anio=2026) == 0.0


def test_las_fechas_de_una_temporada_cubren_la_ventana():
    from app.calculos.engine import fechas_de_temporada
    temporal = fechas_de_temporada({"inicio": (5, 1), "fin": (6, 30)})
    assert temporal[0] == date(2001, 5, 1) and temporal[-1] == date(2001, 6, 30)
    assert all((b - a).days <= 7 for a, b in zip(temporal, temporal[1:]))
    # Cruza el año: de octubre a marzo del siguiente.
    secas = fechas_de_temporada({"inicio": (10, 1), "fin": (3, 31)})
    assert secas[0] == date(2001, 10, 1) and secas[-1] == date(2002, 3, 31)
    # Un día que no existe se lleva al último del mes.
    assert fechas_de_temporada({"inicio": (6, 31), "fin": (6, 31)}) == [date(2001, 6, 30)]
