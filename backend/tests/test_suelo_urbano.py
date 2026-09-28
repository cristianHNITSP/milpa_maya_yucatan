"""gis/suelo_urbano.py y gis/pmtiles_lector.py: no se traza sobre la ciudad.

Las funciones puras, sin archivos. Los casos reales usan los .pmtiles de
RELIEVE_DATA_DIR (los mismos que dibuja el mapa) y se saltan si no están.
"""
import os

import pytest
from shapely.geometry import box, mapping

from app.auth.models import Usuario
from app.gis.pmtiles_lector import _geometria, id_de_tesela


# ── Puro ────────────────────────────────────────────────────────────────────

def test_id_de_tesela_sigue_la_curva_de_hilbert_de_la_especificacion():
    # Tabla de la especificación PMTiles v3.
    assert id_de_tesela(0, 0, 0) == 0
    assert [id_de_tesela(1, x, y) for x, y in ((0, 0), (0, 1), (1, 1), (1, 0))] == [1, 2, 3, 4]
    assert id_de_tesela(2, 0, 0) == 5
    assert id_de_tesela(3, 0, 0) == 21


def test_geometria_mvt_mueve_traza_y_cierra():
    # MoveTo(2,2) LineTo(+3,0)(0,+3) ClosePath, en zigzag: 2→4, 3→6, 0→0.
    comandos = [9, 4, 4, 18, 6, 0, 0, 6, 15]
    assert _geometria(comandos) == [[(2, 2), (5, 2), (5, 5), (2, 2)]]


def test_anillos_mvt_exterior_y_hueco():
    from app.gis.suelo_urbano import _poligonos
    # En lon/lat (y hacia arriba): exterior horario en la tesela = área
    # negativa aquí; el hueco, al revés.
    exterior = [(0, 0), (0, 10), (10, 10), (10, 0), (0, 0)]
    hueco = [(2, 2), (8, 2), (8, 8), (2, 8), (2, 2)]
    [p] = _poligonos([exterior, hueco])
    assert p.area == pytest.approx(100 - 36)


# ── Con los archivos reales ─────────────────────────────────────────────────

def _con_datos(app):
    with app.app_context():
        ruta = os.path.join(app.config["RELIEVE_DATA_DIR"], "31_calles.pmtiles")
    if not os.path.exists(ruta):
        pytest.skip("sin los .pmtiles de la Ciudad 3D en RELIEVE_DATA_DIR")


CRUCE_PROGRESO = box(-89.66500, 21.28715, -89.66420, 21.28745)   # Calle 82 con Calle 21
EDIFICIO_MERIDA = box(-89.599006, 21.002241, -89.598926, 21.002321)  # manzana sin calle dentro
DZIBILCHALTUN = box(-89.60339, 21.094555, -89.60333, 21.094615)
CAMPO = box(-89.7010, 20.9290, -89.6995, 20.9300)                # monte al SO de Mérida
CENTRO_MERIDA = box(-89.6255, 20.9660, -89.6245, 20.9670)


def test_casos_reales(app):
    _con_datos(app)
    from app.gis.suelo_urbano import _fraccion_construida, conflicto_suelo
    with app.app_context():
        via = conflicto_suelo(CRUCE_PROGRESO)
        assert via["motivo"] == "via" and "Calle 21" in via["texto"]
        assert conflicto_suelo(EDIFICIO_MERIDA)["motivo"] == "edificio"
        hist = conflicto_suelo(DZIBILCHALTUN)
        assert hist["motivo"] == "historico" and "Dzibilchaltún" in hist["texto"]
        assert conflicto_suelo(CAMPO) is None
        assert _fraccion_construida(CENTRO_MERIDA) > 0.9
        assert _fraccion_construida(CAMPO) < 0.1
        # Las zonas en conflicto vuelven en lon/lat. La calzada, recortada a
        # la parcela. (from_geojson de GEOS: el constructor de MultiPolygon
        # de shapely revienta en este entorno, ver gis/suelo_urbano.py::_unir.)
        import json

        from shapely import from_geojson
        [calzada] = [f for f in via["zonas"]["features"] if f["properties"]["motivo"] == "via"]
        assert from_geojson(json.dumps(calzada["geometry"])).within(CRUCE_PROGRESO.buffer(1e-6))


def test_se_reportan_todos_los_motivos_y_los_edificios_con_su_altura(app):
    """Antes se paraba en la primera calle: los edificios que también pisaba
    ni se buscaban ni se pintaban. Y un edificio vuelve ENTERO y con su
    altura, para levantarlo en rojo sobre la Ciudad 3D (en el suelo, su
    propio volumen tapaba el rojo)."""
    _con_datos(app)
    from app.gis.suelo_urbano import conflicto_suelo
    with app.app_context():
        c = conflicto_suelo(CENTRO_MERIDA)
    assert c["motivo"] == "via" and {"via", "edificio", "urbano"} <= set(c["motivos"])
    assert "edificios" in c["texto"] and "Calle" in c["texto"]
    edificios = [f for f in c["zonas"]["features"] if f["properties"]["motivo"] == "edificio"]
    assert len(edificios) > 5 and all(f["properties"]["altura_m"] > 0 for f in edificios)


def test_una_calle_que_solo_pasa_cerca_no_bloquea(app):
    _con_datos(app)
    from app.gis.suelo_urbano import conflicto_suelo
    with app.app_context():
        # El campo, corrido hasta 40 m de lo que tenga alrededor, sigue libre.
        assert conflicto_suelo(CAMPO.buffer(-0.0001)) is None


# ── API: no se puede saltar desde el cliente ────────────────────────────────

def _cliente_con_sesion(app, client):
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        u = Usuario.query.filter(Usuario.email.isnot(None)).first()
        if u is None:
            pytest.skip("sin usuarios en la base de pruebas")
        tok = create_access_token(identity=str(u.id), additional_claims={"nivel": 10})
    client.set_cookie("access_token_cookie", tok, domain="localhost")
    return {"Host": "localhost", "X-CSRF-TOKEN": get_csrf_token(tok)}


def test_el_alta_rechaza_una_parcela_sobre_la_ciudad(app, client):
    _con_datos(app)
    h = _cliente_con_sesion(app, client)
    r = client.post("/api/gis/parcelas", headers=h, json={
        "nombre": "prueba sobre la calle", "geometry": mapping(CRUCE_PROGRESO)})
    assert r.status_code == 409, r.get_json()
    cuerpo = r.get_json()
    assert cuerpo["codigo"] == "suelo_urbano" and cuerpo["motivo"] == "via"
    assert "Calle 21" in cuerpo["error"]


def test_validar_suelo_en_vivo(app, client):
    _con_datos(app)
    h = _cliente_con_sesion(app, client)
    r = client.post("/api/gis/parcelas/validar-suelo", headers=h, json={"geometry": mapping(DZIBILCHALTUN)})
    assert r.status_code == 200 and r.get_json()["ok"] is False and r.get_json()["motivo"] == "historico"
    r = client.post("/api/gis/parcelas/validar-suelo", headers=h, json={"geometry": mapping(CAMPO)})
    assert r.status_code == 200 and r.get_json() == {"ok": True}
    assert client.post("/api/gis/parcelas/validar-suelo", headers=h, json={"geometry": "x"}).status_code == 400
