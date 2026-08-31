"""Pruebas de la estimación de costo — `calculos/estimacion.py`.

Ninguna toca la base: son funciones puras sobre listas de precios. Los datos
de los casos grandes son los precios REALES del catálogo el día en que se
escribió el módulo, para que la prueba demuestre el problema que motivó el
cambio y no uno inventado.
"""
import math

import pytest

from app.calculos.estimacion import (
    atipicos,
    mad,
    mediana,
    resumen,
    sigma_robusta,
    sumar,
)

# Los 26 precios de bomba del catálogo. Cinco de gama alta al final: son los
# que rompen el promedio y los que la mediana ignora.
BOMBAS = [1735, 1799, 2555, 2682, 2699, 2975, 3199, 3955, 4540, 5400, 6026,
          6649.24, 7600, 7917, 10436.98, 11130.20, 11882.13, 12965, 17899,
          18000, 27374.05, 45630, 45630, 45630, 45900, 49060.60]

# Los 11 de controlador.
CONTROLADORES = [3200, 4500, 5500, 5800, 6800, 7177.81, 7271.57, 7765.10,
                 8500, 9500, 17128.80]


# ─────────────────────────────────────────────────────────────
# Lo que motivó el módulo
# ─────────────────────────────────────────────────────────────

def test_la_media_miente_y_la_mediana_no():
    """El caso que obligó a cambiar de estadístico.

    Con los 26 precios reales, el promedio dice que una bomba cuesta
    $15,433 cuando la bomba de en medio cuesta $7,758. Un presupuesto
    construido sobre esa media le pediría al agricultor el doble del dinero
    que necesita.
    """
    media = sum(BOMBAS) / len(BOMBAS)
    centro = mediana(BOMBAS)

    assert media == pytest.approx(15433.43, abs=0.01)
    assert centro == pytest.approx(7758.50, abs=0.01)
    # No es un matiz: la media casi duplica a la mediana.
    assert media / centro > 1.9


def test_las_cinco_de_gama_alta_salen_marcadas():
    """Se señalan, no se quitan. Quitarlas sería volver a elegir."""
    fuera = atipicos(BOMBAS)

    assert sorted(fuera) == [45630, 45630, 45630, 45900, 49060.60]
    # Y siguen dentro de la muestra: la mediana se calcula sobre las 26.
    assert resumen(BOMBAS)["n"] == 26


def test_mover_el_extremo_no_mueve_la_mediana():
    """La propiedad por la que se eligió la mediana.

    Se encarece la bomba más cara diez veces. La media se dispara; la
    mediana no se entera, porque no se calcula sumando.
    """
    caro = BOMBAS[:-1] + [BOMBAS[-1] * 10]

    assert mediana(caro) == mediana(BOMBAS)
    assert sum(caro) / len(caro) > sum(BOMBAS) / len(BOMBAS) * 1.5


def test_controladores_reales():
    """El otro catálogo, con un solo producto muy por encima del resto."""
    r = resumen(CONTROLADORES, etiqueta="Controladores")

    assert r["n"] == 11
    assert r["mediana_mxn"] == pytest.approx(7177.81, abs=0.01)
    assert r["minimo_mxn"] == 3200
    assert r["maximo_mxn"] == pytest.approx(17128.80, abs=0.01)
    assert r["atipicos_mxn"] == [pytest.approx(17128.80, abs=0.01)]


# ─────────────────────────────────────────────────────────────
# Las reglas por tamaño de muestra
# ─────────────────────────────────────────────────────────────

def test_sin_productos_no_hay_estimacion():
    """`n = 0` no es "cuesta cero": es "no hay con qué estimar"."""
    r = resumen([], etiqueta="Bombas")

    assert r["n"] == 0
    assert r["mediana_mxn"] is None
    assert r["sigma_mxn"] is None
    assert r["unico"] is False


def test_un_solo_producto_es_un_precio_no_una_estimacion():
    """El caso REAL de varios proyectos del piloto: `bombas = 1`.

    `unico` existe para que la pantalla diga "sólo uno cumple, cuesta X" en
    vez de fingir un rango que no se puede calcular con un dato.
    """
    r = resumen([9500], etiqueta="Bombas")

    assert r["n"] == 1
    assert r["unico"] is True
    assert r["mediana_mxn"] == 9500
    assert r["sigma_mxn"] == 0.0
    assert r["minimo_mxn"] == r["maximo_mxn"] == 9500


def test_dos_productos_punto_medio_y_media_amplitud():
    r = resumen([1000, 3000], etiqueta="Paneles")

    assert r["n"] == 2
    assert r["unico"] is False
    assert r["mediana_mxn"] == 2000
    assert r["sigma_mxn"] == 1000  # media amplitud
    # Con dos, cada uno sería el "atípico" del otro: no aplica.
    assert r["atipicos_mxn"] == []


def test_tres_o_mas_usan_mad_escalada():
    valores = [100, 200, 300, 400, 500]
    r = resumen(valores)

    assert r["mediana_mxn"] == 300
    # MAD = mediana(|x-300|) = mediana([200,100,0,100,200]) = 100
    assert mad(valores) == 100
    assert r["sigma_mxn"] == pytest.approx(148.26, abs=0.01)


# ─────────────────────────────────────────────────────────────
# Datos sucios
# ─────────────────────────────────────────────────────────────

def test_sin_precio_no_es_precio_cero():
    """Un producto al que nadie le capturó precio no vale cero pesos.

    Si contara como cero arrastraría la mediana hacia abajo y el
    presupuesto saldría barato por un hueco en la ficha, no por el mercado.
    """
    r = resumen([1000, None, 3000, None], etiqueta="Cinta")

    assert r["n"] == 2
    assert r["sin_precio"] == 2
    assert r["mediana_mxn"] == 2000


def test_los_negativos_se_descartan():
    """Sólo pueden venir de un dato mal metido."""
    assert resumen([-500, 1000, 2000, 3000])["n"] == 3


def test_todos_al_mismo_precio_no_tiene_atipicos():
    """La MAD sale cero. Sin el respaldo por desviación media, esto dividía
    entre cero."""
    r = resumen([500, 500, 500, 500])

    assert r["mediana_mxn"] == 500
    assert r["sigma_mxn"] == 0.0
    assert r["atipicos_mxn"] == []


def test_mad_cero_con_un_precio_lejano():
    """La mayoría comparte precio y uno se va lejos.

    La MAD es cero (la mediana de las desviaciones es cero), así que la
    fórmula normal dividiría entre cero. El respaldo por desviación media
    absoluta sí lo detecta.
    """
    valores = [500, 500, 500, 500, 500, 99000]

    assert mad(valores) == 0
    assert atipicos(valores) == [99000]


# ─────────────────────────────────────────────────────────────
# La suma
# ─────────────────────────────────────────────────────────────

def test_las_medianas_se_suman_y_las_desviaciones_se_propagan():
    """Chapra capítulo 4: para una suma de variables independientes la
    incertidumbre va como la raíz de la suma de cuadrados, no como la suma.
    """
    categorias = [
        resumen([100, 200, 300], etiqueta="Bombas"),      # mediana 200
        resumen([1000, 2000, 3000], etiqueta="Paneles"),  # mediana 2000
    ]
    t = sumar(categorias)

    assert t["total_mxn"] == 2200

    s1 = categorias[0]["sigma_mxn"]
    s2 = categorias[1]["sigma_mxn"]
    assert t["sigma_mxn"] == pytest.approx(math.sqrt(s1 ** 2 + s2 ** 2), abs=0.01)
    # Y es MENOR que sumarlas a secas, que es el punto.
    assert t["sigma_mxn"] < s1 + s2


def test_una_categoria_vacia_no_suma_pero_se_denuncia():
    """Un total al que le falta la bomba no es el costo del sistema."""
    t = sumar([
        resumen([1000, 2000, 3000], etiqueta="Paneles"),
        resumen([], etiqueta="Bombas"),
    ])

    assert t["total_mxn"] == 2000
    assert t["categorias_sin_datos"] == ["Bombas"]


def test_el_rango_nunca_baja_de_cero():
    """Con una sola categoría muy dispersa la resta se iba a negativo."""
    t = sumar([resumen([10, 20, 5000], etiqueta="Cinta")])

    assert t["rango_bajo_mxn"] >= 0


def test_suma_sin_categorias():
    t = sumar([])

    assert t["total_mxn"] == 0
    assert t["sigma_mxn"] == 0
    assert t["categorias_sin_datos"] == []
