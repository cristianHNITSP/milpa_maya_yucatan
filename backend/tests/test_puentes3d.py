"""scripts/puentes3d.py: la ingeniería que convierte una línea de OSM en puente.

Sin base de datos ni red: funciones puras y un puente sintético con las
medidas de un paso del Periférico de Mérida (vía de 10 m cruzando por
debajo, rampas a 5 %).
"""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import puentes3d as P  # noqa: E402


def test_distancia_de_parada_crece_con_la_velocidad_y_la_bajada():
    # Db = 0.278·V·t + V²/(254·(f+A)): a 60 km/h, 41.7 m de reacción + frenado.
    db60 = P.distancia_parada(60)
    assert db60 == pytest.approx(0.278 * 60 * 2.5 + 60 ** 2 / (254 * P._interp(P._FRICCION, 60)))
    assert P.distancia_parada(90) > db60
    assert P.distancia_parada(60, pendiente=-0.05) > db60 > P.distancia_parada(60, pendiente=0.05)


def test_curva_vertical_es_la_parabola_de_la_norma():
    # Y = Y_PCV + i1·x + (i2 − i1)/(2L)·x²: empieza en la cota del PCV con la
    # pendiente de entrada y acaba con la de salida.
    y = lambda x: P.cota_curva_vertical(10.0, 0.05, -0.05, 100.0, x)  # noqa: E731
    assert y(0) == 10.0
    assert (y(0.01) - y(0)) / 0.01 == pytest.approx(0.05, abs=1e-3)
    assert (y(100) - y(99.99)) / 0.01 == pytest.approx(-0.05, abs=1e-3)
    assert y(50) == pytest.approx(10.0 + 0.05 * 50 - 0.1 / 200 * 2500)


def test_perfil_continuo_y_sin_saltos():
    pvis, medias = P.alineamiento([(0.0, 60.0, 7.4)], 0.05, 90)
    cota = P.perfil(pvis, medias)
    xs = [pvis[0][0] + k * 0.5 for k in range(int((pvis[-1][0] - pvis[0][0]) / 0.5) + 1)]
    ys = [cota(x) for x in xs]
    assert max(ys) <= 7.4 + 1e-9
    assert min(ys) >= -1e-9
    # Pendiente nunca mayor que la de diseño y sin escalones.
    for a, b in zip(ys, ys[1:]):
        assert abs(b - a) <= 0.05 * 0.5 + 1e-6
    assert cota(pvis[0][0]) == pytest.approx(0.0)
    assert cota(pvis[-1][0]) == pytest.approx(0.0)


def test_peralte_de_trabe_sigue_al_claro():
    assert P.peralte_trabe(12) == 0.9
    assert P.peralte_trabe(30) == pytest.approx(30 / 18)
    assert P.peralte_trabe(60) == 1.8


def test_ninguna_pila_cae_dentro_de_la_via_de_abajo():
    # Puente de 120 m; dos calzadas cruzan en s=50 y s=62 ocupando ±7 m.
    ocupados = [(50.0, 7.0), (62.0, 7.0)]
    pilas = P.colocar_pilas(120.0, 30.0, ocupados)
    assert pilas, "un puente de 120 m necesita apoyos intermedios"
    for p in pilas:
        for s, semi in ocupados:
            assert abs(p - s) >= semi - 1e-6, (p, s)
    # Apoyo a los dos lados del cruce, y separación mínima entre pilas.
    assert any(p <= 43.0 for p in pilas) and any(p >= 69.0 for p in pilas)
    assert all(b - a >= 6.0 for a, b in zip(pilas, pilas[1:]))


def test_clasificacion():
    assert P.clasificar({"highway": "trunk"}, 80, 1, False) == "paso"
    assert P.clasificar({"highway": "footway"}, 48, 2, False) == "peatonal"
    assert P.clasificar({"highway": "footway", "bridge": "boardwalk"}, 200, 0, True) == "andador"
    assert P.clasificar({"railway": "rail", "bridge": "viaduct"}, 5700, 0, False) == "ferroviario"
    # Calle sobre vía abandonada: sigue siendo calle.
    assert P.clasificar({"highway": "residential", "railway": "abandoned"}, 8, 0, False) == "bajo"
    assert P.clasificar({"highway": "secondary"}, 300, 0, True) == "agua"


def _way(id_, coords, nodos, **tags):
    return {"type": "way", "id": id_, "nodes": nodos, "tags": tags,
            "geometry": [{"lon": x, "lat": y} for x, y in coords]}


def test_paso_superior_sintetico_de_extremo_a_extremo():
    # Periférico (E-O) sobre una calle (N-S) en Mérida, con sus vías de acceso.
    lat = 21.0
    d = 0.0003  # ~31 m de longitud a esta latitud
    puente = _way(1, [(-89.6 - d, lat), (-89.6 + d, lat)], [10, 11], highway="trunk", bridge="yes", layer="1")
    acceso_o = _way(2, [(-89.6 - 0.003, lat), (-89.6 - d, lat)], [20, 10], highway="trunk")
    acceso_e = _way(3, [(-89.6 + d, lat), (-89.6 + 0.003, lat)], [11, 21], highway="trunk")
    calle = _way(4, [(-89.6, lat - 0.001), (-89.6, lat + 0.001)], [30, 31], highway="secondary")
    fc = P.construir({"elements": [puente, acceso_o, acceso_e, calle]})
    assert len(fc["features"]) == 1
    f = fc["features"][0]["properties"]
    assert f["tipo"] == "paso"
    eje = [v.split(",") for v in f["eje"].split(";")]
    hs = [float(v[2]) for v in eje]
    es = [int(v[3]) for v in eje]
    # Gálibo sobre la calle: rasante ≥ 5.5 m + trabe + losa.
    assert max(hs) == pytest.approx(P.GALIBO_VIAL_M + f["trabe"] + P.LOSA_M, abs=0.02)
    # Rampas: el eje empieza y acaba a nivel de suelo, sobre las vías de acceso.
    assert hs[0] == pytest.approx(0, abs=0.05) and hs[-1] == pytest.approx(0, abs=0.05)
    assert es[0] == 0 and es[-1] == 0
    assert float(eje[0][0]) < -89.6 - d and float(eje[-1][0]) > -89.6 + d
    # La pila (si la hay) nunca sobre la calle de abajo (±(8.5/2+1.5) m).
    for v, e in zip(eje, es):
        if e == 2:
            dx_m = abs(float(v[0]) + 89.6) * 103_900
            assert dx_m >= 4.25 + 1.5 - 0.3


def test_envolvente_une_capas_sin_bajar_a_tierra():
    # Viaducto con un tramo en layer=2 (salta otro puente): la rasante sube de
    # 7.4 a 14.8 m con la pendiente de diseño y NO baja a cero entre tramos.
    pvis, medias = P.alineamiento([(0.0, 300.0, 7.4), (120.0, 160.0, 14.8)], 0.05, 60)
    cota = P.perfil(pvis, medias)
    assert cota(140) == pytest.approx(14.8, abs=0.05)
    assert min(cota(x) for x in range(0, 301, 2)) >= 7.4 - 0.3  # nunca cae entre tramos
    ys = [cota(x / 2) for x in range(-400, 1400)]
    for a, b in zip(ys, ys[1:]):
        assert abs(b - a) <= 0.05 * 0.5 + 1e-6


def test_rampa_no_sigue_recta_donde_hay_otra_via():
    # Extremo que desemboca en una calle perpendicular (glorieta): la rampa no
    # se prolonga recta por donde no hay vía.
    lat = 21.0
    d = 0.0003
    puente = _way(1, [(-89.6 - d, lat), (-89.6 + d, lat)], [10, 11], highway="secondary", bridge="yes", layer="1")
    acceso = _way(2, [(-89.6 - 0.003, lat), (-89.6 - d, lat)], [20, 10], highway="secondary")
    perpendicular = _way(3, [(-89.6 + d, lat - 0.002), (-89.6 + d, lat + 0.002)], [30, 11, 31], highway="secondary")
    # (el nodo 11 está en medio de la perpendicular: gira 90°)
    perpendicular["geometry"] = [{"lon": -89.6 + d, "lat": lat - 0.002}, {"lon": -89.6 + d, "lat": lat}, {"lon": -89.6 + d, "lat": lat + 0.002}]
    calle = _way(4, [(-89.6, lat - 0.001), (-89.6, lat + 0.001)], [40, 41], highway="tertiary")
    fc = P.construir({"elements": [puente, acceso, perpendicular, calle]})
    eje = [v.split(",") for v in fc["features"][0]["properties"]["eje"].split(";")]
    lon_max = max(float(v[0]) for v in eje)
    # Nada más allá de la perpendicular hacia el este (antes: 150 m de terraplén recto).
    assert lon_max <= -89.6 + d + 1e-6


def test_rampa_se_detiene_en_el_primer_cruce_y_se_empina():
    # Viaducto de la Calle 80 en Progreso: el acceso cruza una calle a 100 m del
    # estribo. La rampa no puede pasar ese cruce a media altura: acaba en él
    # (a nivel de suelo) y, para alcanzar la rasante, se empina.
    lat = 21.0
    d = 0.0003
    x_cruce = -89.6 - d - 100 / 103_900
    puente = _way(1, [(-89.6 - d, lat), (-89.6 + d, lat)], [10, 11], highway="secondary", bridge="yes", layer="1")
    acceso_o = _way(2, [(-89.6 - 0.003, lat), (x_cruce, lat), (-89.6 - d, lat)], [20, 25, 10], highway="secondary")
    cruce = _way(3, [(x_cruce, lat - 0.001), (x_cruce, lat), (x_cruce, lat + 0.001)], [30, 25, 31], highway="residential")
    acceso_e = _way(4, [(-89.6 + d, lat), (-89.6 + 0.003, lat)], [11, 21], highway="secondary")
    calle = _way(5, [(-89.6, lat - 0.001), (-89.6, lat + 0.001)], [40, 41], highway="tertiary")
    fc = P.construir({"elements": [puente, acceso_o, cruce, acceso_e, calle]})
    eje = [v.split(",") for v in fc["features"][0]["properties"]["eje"].split(";")]
    lon_min = min(float(v[0]) for v in eje)
    assert lon_min >= x_cruce - 1e-7, "la rampa pasó del cruce"
    # En el cruce, a nivel de suelo.
    en_cruce = min(eje, key=lambda v: abs(float(v[0]) - x_cruce))
    assert float(en_cruce[2]) == pytest.approx(0, abs=0.05)
    # Y la otra punta también baja a tierra, sobre su vía de acceso. (La
    # pendiente es una para las dos rampas: si una se empina, las dos.)
    assert float(eje[-1][2]) == pytest.approx(0, abs=0.05) and int(eje[-1][3]) == 0
    assert float(eje[-1][0]) > -89.6 + d


def test_rampa_que_no_cabe_antes_del_cruce_lo_cierra_y_sigue():
    # El cruce está a 8 m del estribo (el extremo norte del mismo viaducto):
    # ni al 10 % cabe la rampa. Detenerla ahí dejaba un muro de 6 m en medio
    # de la calle; el terraplén cierra el cruce y sigue hasta el suelo.
    lat = 21.0
    d = 0.0003
    x_cruce = -89.6 - d - 8 / 103_900
    puente = _way(1, [(-89.6 - d, lat), (-89.6 + d, lat)], [10, 11], highway="secondary", bridge="yes", layer="1")
    acceso_o = _way(2, [(-89.6 - 0.003, lat), (x_cruce, lat), (-89.6 - d, lat)], [20, 25, 10], highway="secondary")
    cruce = _way(3, [(x_cruce, lat - 0.001), (x_cruce, lat), (x_cruce, lat + 0.001)], [30, 25, 31], highway="residential")
    acceso_e = _way(4, [(-89.6 + d, lat), (-89.6 + 0.003, lat)], [11, 21], highway="secondary")
    calle = _way(5, [(-89.6, lat - 0.001), (-89.6, lat + 0.001)], [40, 41], highway="tertiary")
    fc = P.construir({"elements": [puente, acceso_o, cruce, acceso_e, calle]})
    eje = [v.split(",") for v in fc["features"][0]["properties"]["eje"].split(";")]
    assert float(eje[0][2]) == pytest.approx(0, abs=0.05), f"la punta oeste acaba a {eje[0][2]} m: un muro"
    assert min(float(v[0]) for v in eje) < x_cruce


def test_rampa_no_sigue_vias_que_el_mapa_no_dibuja():
    # El acceso del puente es una vía de servicio (Ciudad 3D no la pinta): la
    # rampa no puede ir por ahí.
    lat = 21.0
    d = 0.0003
    puente = _way(1, [(-89.6 - d, lat), (-89.6 + d, lat)], [10, 11], highway="secondary", bridge="yes", layer="1")
    servicio = _way(2, [(-89.6 - 0.003, lat), (-89.6 - d, lat)], [20, 10], highway="service")
    calle = _way(4, [(-89.6, lat - 0.001), (-89.6, lat + 0.001)], [40, 41], highway="tertiary")
    fc = P.construir({"elements": [puente, servicio, calle]})
    eje = [v.split(",") for v in fc["features"][0]["properties"]["eje"].split(";")]
    assert min(float(v[0]) for v in eje) >= -89.6 - d - 1e-6


def test_tramo_a_nivel_dentro_del_puente_de_osm_se_marca_aparte():
    # Puente de OSM largo (≈ 700 m, como la gaza o la Mérida–Progreso) con un
    # solo cruce en medio: sus extremos bajan a tierra DENTRO del propio way.
    # Esos tramos son e=3 (el mapa no los dibuja como calle, los pinta el 3D);
    # las rampas sobre vías vecinas siguen siendo e=0.
    lat = 21.0
    d = 0.0034
    puente = _way(1, [(-89.6 - d, lat), (-89.6, lat), (-89.6 + d, lat)], [10, 12, 11], highway="secondary", bridge="yes", layer="1")
    calle = _way(4, [(-89.6, lat - 0.001), (-89.6, lat + 0.001)], [40, 41], highway="tertiary")
    acceso = _way(2, [(-89.6 - 0.01, lat), (-89.6 - d, lat)], [20, 10], highway="secondary")
    fc = P.construir({"elements": [puente, calle, acceso]})
    es = [v.split(",")[3] for v in fc["features"][0]["properties"]["eje"].split(";")]
    assert "3" in es and "1" in es
    # Nada de rampa sobre la vía vecina: el perfil ya llegó a tierra dentro del puente.
    assert "0" not in es


def test_enlace_que_nace_sobre_otro_puente_arranca_a_su_cota():
    # Como el Libramiento Progreso–Chicxulub: un enlace (bridge) que sale a
    # media losa de otro puente. Su nodo de arranque no toca ninguna vía, y
    # antes la rampa se prolongaba RECTA desde el suelo hacia fuera (un tablero
    # que no llevaba a nada). Ahora arranca a la cota del puente principal.
    lat = 21.0
    d = 0.0034
    principal = _way(1, [(-89.6 - d, lat), (-89.6, lat), (-89.6 + d, lat)], [10, 12, 11], highway="secondary", bridge="yes", layer="1")
    calle = _way(4, [(-89.6, lat - 0.001), (-89.6, lat + 0.001)], [40, 41], highway="tertiary")
    # El enlace sale del nodo 12 (sobre la calle de abajo) hacia el noreste.
    enlace = _way(5, [(-89.6, lat), (-89.6 + 0.0006, lat + 0.0006), (-89.6 + 0.004, lat + 0.004)], [12, 50, 51],
                  highway="secondary_link", bridge="yes", layer="1")
    salida = _way(6, [(-89.6 + 0.004, lat + 0.004), (-89.6 + 0.01, lat + 0.01)], [51, 52], highway="secondary_link")
    fc = P.construir({"elements": [principal, calle, enlace, salida]})
    por_id = {f["properties"]["id"]: f["properties"] for f in fc["features"]}
    h_principal = max(float(v.split(",")[2]) for v in por_id[1]["eje"].split(";"))
    eje = [v.split(",") for v in por_id[5]["eje"].split(";")]
    # Arranca en el nodo de empalme, en alto, y no hay rampa antes de él.
    assert float(eje[0][0]) == pytest.approx(-89.6, abs=1e-6) and float(eje[0][1]) == pytest.approx(lat, abs=1e-6)
    assert float(eje[0][2]) == pytest.approx(h_principal, abs=0.05)
    assert eje[0][3] in ("1", "2")
    # Y baja a tierra por su otro extremo.
    assert float(eje[-1][2]) == pytest.approx(0, abs=0.05)


def test_muelles_salen_a_escala_como_area_o_linea_con_ancho():
    """Los `man_made=pier` se descargaban y se tiraban: el muelle largo de
    Progreso (un ÁREA en OSM) y los dedos de la marina no salían en 3D."""
    from puentes3d import muelles
    from shapely.geometry import shape
    from shapely.ops import transform
    from puentes3d import _A_UTM

    # Un área de ~10 x 300 m mar adentro y una línea de 50 m sin `width`.
    lon, lat = -89.666, 21.288
    area = [(lon, lat), (lon + 0.0001, lat), (lon + 0.0001, lat + 0.0027), (lon, lat + 0.0027), (lon, lat)]
    linea = [(lon + 0.01, lat), (lon + 0.01, lat + 0.00045)]
    els = [
        {"type": "way", "id": 1, "tags": {"man_made": "pier", "area": "yes"},
         "geometry": [{"lon": x, "lat": y} for x, y in area]},
        {"type": "way", "id": 2, "tags": {"man_made": "pier", "surface": "wood"},
         "geometry": [{"lon": x, "lat": y} for x, y in linea]},
        {"type": "way", "id": 3, "tags": {"highway": "footway"},
         "geometry": [{"lon": x, "lat": y} for x, y in linea]},
    ]
    salida = {f["properties"]["id"]: f for f in muelles(els)}
    assert set(salida) == {1, 2}, "solo los muelles"
    a = transform(_A_UTM.transform, shape(salida[1]["geometry"]))
    assert 2500 < a.area < 3500, a.area           # ~10 x 300 m, su forma real
    assert salida[1]["properties"]["cota_m"] == 2.0  # largo: más alto, por el oleaje
    b = transform(_A_UTM.transform, shape(salida[2]["geometry"]))
    assert 110 < b.area < 140, b.area             # 50 m x 2.5 m por omisión
    assert salida[2]["properties"]["material"] == "madera"
    assert salida[2]["properties"]["base_m"] < salida[2]["properties"]["cota_m"]


def test_peatonales_y_correccion_de_ancho_de_osm():
    """Malecones, andadores y plazas no salían en Ciudad 3D; el Andador
    Turístico de Progreso salía con 2 m (OSM no trae su ancho)."""
    from puentes3d import CORRECCIONES_OSM, peatonales
    lon, lat = -89.66, 21.285
    plaza = [(lon, lat), (lon + 0.0002, lat), (lon + 0.0002, lat + 0.0002), (lon, lat + 0.0002), (lon, lat)]
    els = [
        {"type": "way", "id": 10, "tags": {"highway": "pedestrian", "area": "yes"},
         "geometry": [{"lon": x, "lat": y} for x, y in plaza]},
        {"type": "way", "id": 11, "tags": {"highway": "pedestrian", "name": "Malecón"},
         "geometry": [{"lon": lon, "lat": lat}, {"lon": lon + 0.001, "lat": lat}]},
        {"type": "way", "id": 12, "tags": {"highway": "pedestrian", "bridge": "yes"},
         "geometry": [{"lon": lon, "lat": lat}, {"lon": lon + 0.001, "lat": lat}]},
    ]
    salida = {f["properties"]["id"]: f["properties"] for f in peatonales(els)}
    assert salida[10]["tipo"] == "plaza" and salida[11]["tipo"] == "peatonal"
    assert salida[11]["ancho"] == 4.0
    assert 12 not in salida, "un puente peatonal es estructura, no suelo"
    assert CORRECCIONES_OSM[1331678692]["width"] == "8"
