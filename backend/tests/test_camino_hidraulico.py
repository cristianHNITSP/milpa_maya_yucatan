"""El camino que el agua recorre, que no es la red que se compra.

La fricción se calculaba sobre la SUMA de todos los tramos y a caudal
completo: metros que el agua nunca recorre seguidos, cobrados todos al
gasto máximo.

Las coordenadas de estas pruebas se construyen en metros y se convierten a
grados con `metros_por_grado`, la misma función que usa el trazado. Así el
ancla es una longitud DECLARADA (10, 20, 30 m) y no un número que salga
del propio módulo.
"""

import pytest

from app.calculos.trazado import camino_hidraulico_mas_largo, metros_por_grado

LAT = 20.69
M_LAT, M_LNG = metros_por_grado(LAT)


def p(x_m, y_m):
    """(metros al este, metros al norte) → [lng, lat]."""
    return [x_m / M_LNG, LAT + y_m / M_LAT]


def test_los_ramales_encadenados_se_suman():
    """LA prueba de este PR, y la que cazó un error de planteamiento.

    La red NO es un tronco con ramas colgando. `red_conduccion` cuelga
    cada mecate del nodo ya tendido más cercano —que suele ser el mecate
    de al lado—, así que los ramales se ENCADENAN.

    Tronco de 10, ramal de 20 colgado de su punta, ramal de 30 colgado de
    la punta de ese: el camino son 60 m. No 40 (tronco + el ramal mayor)
    ni 30 (solo el mayor).
    """
    red = {"tramos": [
        [p(0, 0), p(0, 10)],        # tronco, 10 m
        [p(0, 10), p(20, 10)],      # cuelga del tronco, 20 m
        [p(20, 10), p(20, 40)],     # cuelga del anterior, 30 m
    ]}
    assert camino_hidraulico_mas_largo(red) == pytest.approx(60.0, abs=0.5)


def test_un_ramal_que_sale_a_media_polilinea_solo_hereda_esa_mitad():
    """Dónde engancha importa, no solo de quién cuelga.

    Un ramal que sale a la mitad del tronco no arrastra el tronco entero.
    Si se contara la longitud completa del padre, este caso daría 40.
    """
    red = {"tramos": [
        [p(0, 0), p(0, 20)],        # tronco, 20 m
        [p(0, 10), p(20, 10)],      # sale a los 10 m, mide 20
    ]}
    assert camino_hidraulico_mas_largo(red) == pytest.approx(30.0, abs=0.5)


def test_el_camino_es_el_mas_largo_y_no_el_ultimo():
    """Con dos hojas, manda la más lejana, venga en el orden que venga."""
    red = {"tramos": [
        [p(0, 0), p(0, 10)],        # tronco, 10 m
        [p(0, 10), p(50, 10)],      # rama larga, 50 m
        [p(0, 10), p(-5, 10)],      # rama corta, 5 m, y va DESPUÉS
    ]}
    assert camino_hidraulico_mas_largo(red) == pytest.approx(60.0, abs=0.5)


def test_las_cotas_se_cumplen():
    """`max(ramal) ≤ camino ≤ longitud_m`, por definición.

    Estas mismas cotas se comprueban en producción, no solo aquí: si la
    reconstrucción del árbol da algo incoherente, `_longitud_hidraulica`
    se cae al total de siempre. Quedarse corto de fricción es quedarse
    corto de bomba.
    """
    red = {"tramos": [
        [p(0, 0), p(0, 10)],
        [p(0, 10), p(20, 10)],
        [p(20, 10), p(20, 40)],
        [p(0, 10), p(-8, 10)],
    ]}
    camino = camino_hidraulico_mas_largo(red)
    total = 10 + 20 + 30 + 8
    assert 30.0 <= camino <= total + 0.5


def test_con_un_solo_tramo_el_camino_es_ese_tramo():
    """Sin ramificación no hay nada que reconstruir: comportamiento idéntico.

    Es el caso de la mayoría de las parcelas chicas, y tiene que salir
    exactamente igual que antes de este cambio.
    """
    red = {"tramos": [[p(0, 0), p(0, 24)]]}
    assert camino_hidraulico_mas_largo(red) == pytest.approx(24.0, abs=0.5)


def test_sin_red_no_se_inventa_un_numero():
    """`None` para que el llamador aplique SU respaldo.

    Devolver 0.0 sería peor que no saber: 0 m de tubería es 0 m de
    fricción, o sea una bomba más chica de la que hace falta.
    """
    assert camino_hidraulico_mas_largo(None) is None
    assert camino_hidraulico_mas_largo({}) is None
    assert camino_hidraulico_mas_largo({"tramos": []}) is None
    assert camino_hidraulico_mas_largo({"tramos": [[p(0, 0)]]}) is None


def test_un_tramo_suelto_se_cuelga_de_la_raiz():
    """Si un tramo no engancha con nadie, se le cobra el camino largo.

    Es la salida conservadora: un trozo suelto no puede costar MENOS
    fricción que si llegara desde la bomba.
    """
    red = {"tramos": [
        [p(0, 0), p(0, 10)],           # tronco
        [p(500, 500), p(500, 520)],    # suelto, lejísimos
    ]}
    assert camino_hidraulico_mas_largo(red) == pytest.approx(30.0, abs=0.5)
