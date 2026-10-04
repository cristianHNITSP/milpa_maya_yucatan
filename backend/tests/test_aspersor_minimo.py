"""Un mecate pequeño no necesita MENOS de un aspersor: necesita uno.

Los aspersores se reparten en marco cuadrado y se conservan los que caen
dentro de la superficie. Si el mecate mide menos que la separación entre
aspersores, ningún punto de la rejilla cae dentro y la lista salía vacía: ese
trozo se quedaba sin aspersor en el mapa y sin regar en el cálculo.
"""
from shapely.geometry import Polygon

from app.calculos.trazado import _puntos_de_aspersor

LAT = 21.0          # Yucatán
M_LAT, M_LNG = 111132.0, 104000.0


def _cuadrado(lado_m):
    return Polygon([
        (0, 0), (lado_m / M_LNG, 0),
        (lado_m / M_LNG, lado_m / M_LAT), (0, lado_m / M_LAT),
    ])


def test_un_mecate_mas_chico_que_el_marco_lleva_un_aspersor():
    """8 m de lado con aspersores cada 12: cabe uno, no cero."""
    puntos = _puntos_de_aspersor(_cuadrado(8), 12.0, LAT)
    assert len(puntos) == 1


def test_una_superficie_grande_sigue_llevando_su_rejilla():
    """El caso normal no cambia: el marco manda cuando hay sitio."""
    puntos = _puntos_de_aspersor(_cuadrado(60), 12.0, LAT)
    assert len(puntos) == 25


def test_el_aspersor_de_respaldo_cae_DENTRO_del_mecate():
    """En una parcela en L el centroide queda fuera del terreno.

    Por eso se usa `representative_point` y no el centroide: un aspersor
    colocado en el centroide de una L estaría regando la parcela del vecino.
    """
    ele = Polygon([
        (0, 0), (30 / M_LNG, 0), (30 / M_LNG, 10 / M_LAT),
        (10 / M_LNG, 10 / M_LAT), (10 / M_LNG, 30 / M_LAT), (0, 30 / M_LAT),
    ])
    assert not ele.contains(ele.centroid), "la L elegida debe tener el centroide fuera"

    puntos = _puntos_de_aspersor(ele, 40.0, LAT)
    assert len(puntos) == 1
    assert ele.contains(puntos[0])


def test_cada_pieza_suelta_lleva_SU_aspersor():
    """Dos mecates del mismo cultivo en esquinas opuestas son DOS piezas.

    La superficie que llega aquí es la unión de las celdas de un cultivo, y
    esa unión puede tener trozos inconexos. Con un solo punto de respaldo para
    todo el conjunto, una de las piezas se quedaba sin aspersor y el otro caía
    en la que tocara — que desde fuera se ve como un aspersor puesto en un
    sitio cualquiera. Es lo que pasa en la parcela de prueba, que tiene celdas
    de 5 x 5 m sueltas.
    """
    lejos = Polygon([
        (60 / M_LNG, 60 / M_LAT), (65 / M_LNG, 60 / M_LAT),
        (65 / M_LNG, 65 / M_LAT), (60 / M_LNG, 65 / M_LAT),
    ])
    # `.union` y no `unary_union`: hace lo mismo y no pasa por la ruta de
    # numpy que en esta versión de shapely no acepta una lista de geometrías.
    dos = _cuadrado(5).union(lejos)
    assert dos.geom_type == "MultiPolygon", "las dos piezas deben quedar sueltas"

    puntos = _puntos_de_aspersor(dos, 12.0, LAT)
    assert len(puntos) == 2
    for pieza in dos.geoms:
        assert any(pieza.contains(p) for p in puntos), "cada pieza, su aspersor"


def test_una_pieza_con_rejilla_no_gana_aspersores_de_mas():
    """Lo que ya tiene los suyos se deja en paz."""
    puntos = _puntos_de_aspersor(_cuadrado(60), 12.0, LAT)
    assert len(puntos) == 25


def test_la_cobertura_alcanza_para_toda_la_pieza():
    """Los aspersores que salen tienen que CUBRIR la superficie.

    El marco es la distancia a la que dos aspersores se solapan, no el área
    que riega cada uno por su cuenta. Contando hacia abajo salía un aspersor
    para una pieza de 15 x 15 m: uno solo en el centro deja las esquinas a
    10.6 m, más lejos de lo que alcanza, y ahí no llega el agua.
    """
    import math

    MARCO = 12.0
    for lado in (5, 15, 25, 60):
        pieza = _cuadrado(lado)
        puntos = _puntos_de_aspersor(pieza, MARCO, LAT)
        esperado = max(1, math.ceil(lado / MARCO)) ** 2
        assert len(puntos) == esperado, f"{lado} m de lado"
        # Y la cobertura cierra: nunca menos superficie regada que terreno.
        assert len(puntos) * MARCO * MARCO >= lado * lado
        for p in puntos:
            assert pieza.contains(p), "ninguno fuera del terreno"


def test_un_lado_multiplo_del_marco_no_pide_una_fila_de_mas():
    """60 m con marco de 12 son cinco columnas, aunque el paso a grados deje
    el lado en 60.0003 m.

    Los mecates miden múltiplos de 20 m y así salen de la base de datos: un
    cuadro de 3 x 3 mecates daba 6 x 5 = 30 aspersores en vez de 25 (medido
    en «el apra»). Pero un lado que se pasa de verdad —61 m— sí pide su fila,
    o el borde se queda seco.
    """
    from app.calculos.trazado import metros_por_grado

    m_lat, m_lng = metros_por_grado(LAT)

    def rect(ancho_m, alto_m):
        return Polygon([(0, 0), (ancho_m / m_lng, 0),
                        (ancho_m / m_lng, alto_m / m_lat), (0, alto_m / m_lat)])

    assert len(_puntos_de_aspersor(rect(60.0003, 60.0), 12.0, LAT)) == 25
    assert len(_puntos_de_aspersor(rect(61.0, 60.0), 12.0, LAT)) == 30
