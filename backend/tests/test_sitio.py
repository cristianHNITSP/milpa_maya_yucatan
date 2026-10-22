"""Sugerencias del sitio (gis/sitio.py): avisan, no tocan el cálculo.

El dato real (los .pmtiles) no se lee aquí: se sustituyen las clases del
terreno, que es lo que decide cada aviso.
"""
from shapely.geometry import box

from app.calculos.por_zona import _sin_derivados
from app.gis import sitio, suelo_urbano as su

PARCELA = box(-88.216, 20.668, -88.215, 20.669)


def _con_clases(monkeypatch, clases):
    monkeypatch.setattr(su, "clases_del_sitio", lambda geom: clases)
    monkeypatch.setattr(su, "_rasgos", lambda *a, **k: [])
    # Sin suelo estimado: aquí solo se prueban las demás sugerencias.
    monkeypatch.setattr(sitio.suelo_est, "suelo_de", lambda geom: None)


def test_agua_parcial_avisa_con_prioridad_alta(app, monkeypatch):
    _con_clases(monkeypatch, {80: 0.2, 10: 0.8})
    with app.app_context():
        avisos = sitio.avisos_de_parcela(PARCELA)
    assert [a["clave"] for a in avisos] == ["agua"]
    assert avisos[0]["prioridad"] == "alta"


def test_agua_mayoritaria_bloquea_como_la_ciudad(app, monkeypatch):
    _con_clases(monkeypatch, {95: 0.6, 10: 0.4})
    with app.app_context():
        conflicto = su.conflicto_suelo(PARCELA)
    assert conflicto["motivos"] == ["agua"]
    assert "agua o humedal" in conflicto["texto"]
    assert "calles" not in su.mensaje_suelo(conflicto)["error"]


def test_poca_vegetacion_solo_desde_el_umbral(app, monkeypatch):
    with app.app_context():
        _con_clases(monkeypatch, {60: 0.35, 40: 0.65})
        assert [a["clave"] for a in sitio.avisos_de_parcela(PARCELA)] == ["poca_vegetacion"]
        _con_clases(monkeypatch, {60: 0.05, 40: 0.95})
        assert sitio.avisos_de_parcela(PARCELA) == []


def test_sin_dato_no_hay_aviso_que_inventar(app, monkeypatch):
    _con_clases(monkeypatch, {})
    with app.app_context():
        assert sitio.avisos_de_parcela(PARCELA) == []
        assert su.conflicto_suelo(PARCELA) is None


def test_pozo_existente_no_entra_a_la_huella_del_calculo():
    zona = {"numero": 1, "punto_equipo": [0, 0], "pozo_existente": True}
    assert "pozo_existente" not in _sin_derivados(zona)


def _suelo(monkeypatch, arcilla, arena, ph):
    monkeypatch.setattr(sitio.suelo_est, "suelo_de",
                        lambda geom: {"arcilla": arcilla, "arena": arena, "ph": ph})


def test_suelo_siempre_informa_y_avisa_solo_en_los_extremos(app, monkeypatch):
    _con_clases(monkeypatch, {10: 1.0})
    with app.app_context():
        _suelo(monkeypatch, 34, 44, 6.9)
        assert [a["clave"] for a in sitio.avisos_de_parcela(PARCELA)] == ["suelo"]
        _suelo(monkeypatch, 50, 20, 8.2)
        claves = [a["clave"] for a in sitio.avisos_de_parcela(PARCELA)]
        assert claves == ["suelo_pesado", "suelo_alcalino", "suelo"]
        _suelo(monkeypatch, 10, 80, 5.0)
        claves = [a["clave"] for a in sitio.avisos_de_parcela(PARCELA)]
        assert claves == ["suelo_arenoso", "suelo_acido", "suelo"]


def test_textura_sugerida_cae_en_las_cinco_del_catalogo():
    from app.gis.suelo import textura_sugerida
    assert textura_sugerida(45, 20) == "arcilloso"
    assert textura_sugerida(34, 44) == "franco_arcilloso"
    assert textura_sugerida(10, 80) == "arenoso"
    assert textura_sugerida(15, 55) == "franco_arenoso"
    assert textura_sugerida(20, 40) == "franco"


def test_pendiente_agua_y_profundidad_avisan_con_su_prioridad(app, monkeypatch):
    _con_clases(monkeypatch, {10: 1.0})
    monkeypatch.setattr(sitio, "pendiente_pct", lambda geom: 13.6)
    monkeypatch.setattr(sitio, "agua_cercana_m", lambda geom: 20.0)
    monkeypatch.setattr(sitio, "agua_esperada", lambda lat, lon: (30.0, 4.0))
    with app.app_context():
        parcela = {a["clave"]: a["prioridad"] for a in sitio.avisos_de_parcela(PARCELA)}
        pozo = {a["clave"]: a["prioridad"] for a in sitio.avisos_de_pozo(-88.2155, 20.6685)}
    assert parcela["pendiente"] == "media" and parcela["agua_cerca"] == "alta"
    assert pozo["agua_profundidad"] == "media" and pozo["agua_cerca"] == "alta"


def test_pozo_medido_muy_lejos_no_se_estima(app, monkeypatch):
    _con_clases(monkeypatch, {10: 1.0})
    monkeypatch.setattr(sitio, "agua_cercana_m", lambda geom: None)
    monkeypatch.setattr(sitio, "agua_esperada", lambda lat, lon: (8.0, 40.0))
    with app.app_context():
        assert "agua_profundidad" not in [a["clave"] for a in sitio.avisos_de_pozo(-88.2, 20.6)]


def test_terreno_plano_no_avisa_de_pendiente(app, monkeypatch):
    _con_clases(monkeypatch, {10: 1.0})
    monkeypatch.setattr(sitio, "pendiente_pct", lambda geom: 3.2)
    monkeypatch.setattr(sitio, "agua_cercana_m", lambda geom: None)
    with app.app_context():
        assert "pendiente" not in [a["clave"] for a in sitio.avisos_de_parcela(PARCELA)]


def test_rejilla_de_suelo_cubre_yucatan_con_valores_posibles(app):
    """Las cuatro capas salen con valores en su rango y fuera del estado vacías."""
    import numpy as np
    from app.gis.suelo import en_rejilla
    with app.app_context():
        lon = np.array([-89.62, -88.20, -99.1])  # Mérida, Valladolid, CDMX (fuera)
        lat = np.array([20.97, 20.69, 19.4])
        for capa, tope in (("arcilla", 100), ("arena", 100), ("ph", 14), ("pendiente", 100)):
            v = en_rejilla(capa, lon, lat, 0.05)
            assert np.isfinite(v[:2]).all() and (v[:2] >= 0).all() and (v[:2] <= tope).all()
            assert np.isnan(v[2]), "fuera de la caja de Yucatán no hay dato"


def test_endpoint_de_capas_de_suelo(app):
    """La vista sin su caché (que no se puede serializar con la respuesta de
    pytest-flask): cada capa trae celdas y la grilla completa."""
    from app.gis.routes import raster_suelo_view
    for capa in ("arcilla", "arena", "ph", "pendiente"):
        with app.test_request_context("/api/gis/raster/" + capa + "?res=0.1"):
            respuesta, estado = raster_suelo_view.uncached(capa)
            cuerpo = respuesta.get_json()
        assert estado == 200 and cuerpo["features"], capa
        assert cuerpo["metadata"]["grid"]["valores"], capa


def test_mapa_binario_de_suelo_trae_cabecera_y_dos_capas(app):
    import struct
    from app.gis.suelo import mapa_binario
    with app.app_context():
        b = mapa_binario()
    lon0, dlon, lat0, dlat, ancho, alto = struct.unpack("<4d2H", b[:36])
    assert len(b) == 36 + 2 * ancho * alto
    assert -91 < lon0 < -90 and dlon > 0 > dlat and 800 <= ancho <= 820
    arcilla = b[36:36 + ancho * alto]
    assert max(v for v in arcilla if v != 255) <= 100


def test_el_suelo_pintado_no_cubre_la_ciudad(app):
    """En Mérida (todo construido) el suelo no se pinta: saturaba el mapa."""
    import struct
    from app.gis.suelo import mapa_binario
    with app.app_context():
        b = mapa_binario()
    lon0, dlon, lat0, dlat, ancho, alto = struct.unpack("<4d2H", b[:36])
    arcilla = b[36:36 + ancho * alto]

    def en(lon, lat):
        return arcilla[int((lat - lat0) / dlat) * ancho + int((lon - lon0) / dlon)]
    assert en(-89.62, 20.97) == 255, "Mérida centro no lleva suelo"
    assert en(-88.20, 20.55) != 255, "el campo sí"
