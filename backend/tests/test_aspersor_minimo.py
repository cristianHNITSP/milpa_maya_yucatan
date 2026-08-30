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
