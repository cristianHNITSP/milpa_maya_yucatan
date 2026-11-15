"""La zona del equipo se valida como el trazo, y el API no se deja saltar.

Pedido: «también debe validarse como parte del área la zona de
infraestructura» y «que no se pueda bypasear». Aquí solo se prueban los
RECHAZOS, y sin escribir en la base: `db.session.commit` queda prohibido (si
alguna ruta llegara a comprometer, la prueba revienta) y lo que se inserta
para armar el caso va con `flush` dentro de la transacción del fixture, que
se deshace al final.
"""
from uuid import uuid4

import pytest
from shapely.geometry import Polygon

from app import db
from app.gis.recinto_equipo import recinto_equipo

# Campo abierto en Oxkutzcab (verificado libre de ciudad, ver memoria de
# suelo urbano). La parcela nueva y, 10 m al este, otra del mismo dueño.
V = [[-89.399, 20.2855], [-89.398, 20.2855], [-89.398, 20.2865], [-89.399, 20.2865]]
OTRA = [[-89.3979, 20.2855], [-89.3970, 20.2855], [-89.3970, 20.2865], [-89.3979, 20.2865]]
POZO_ESTE = [-89.39805, 20.286]   # dentro, pegado a la orilla este
CRUCE_PROGRESO = [-89.66460, 21.28730]  # Calle 82 con Calle 21 (test_suelo_urbano.py)


def _poligono(anillo):
    return {"type": "Polygon", "coordinates": [[*anillo, anillo[0]]]}


# ── Igual que la pantalla ───────────────────────────────────────────────────
# Salidas de client/src/mapa/planPozo.js::equipoGeo con estas mismas entradas
# (node, 2026-11-14). Si una de las dos cambia sus medidas, esto se rompe.
REF = [
    ([-89.3977, 20.286], None, [[-89.39772872001889, 20.28594580331044], [-89.39746066650923, 20.28594580331044],
                                [-89.39746066650923, 20.286081295034343], [-89.39772872001889, 20.286081295034343]]),
    ([-89.3985, 20.2861], None, [[-89.39844255992537, 20.28607290165553], [-89.39844255992537, 20.28632581953726],
                                 [-89.39858616011193, 20.28632581953726], [-89.39858616011193, 20.28607290165553]]),
    ([-89.3977, 20.286], 37, [[-89.39767141048496, 20.285945741917615], [-89.39751009185585, 20.286147731121392],
                              [-89.39762477599052, 20.286229272076348], [-89.39778609461965, 20.28602728287257]]),
]


@pytest.mark.parametrize("pozo,rumbo,esperado", REF)
def test_recinto_es_el_mismo_que_dibuja_el_asistente(pozo, rumbo, esperado):
    r = list(recinto_equipo(V, pozo, rumbo).exterior.coords)[:4]
    for (x, y), (ex, ey) in zip(r, esperado):
        assert x == pytest.approx(ex, abs=1e-9) and y == pytest.approx(ey, abs=1e-9)


# ── API ─────────────────────────────────────────────────────────────────────

def _con_datos(app):
    import os
    if not os.path.exists(os.path.join(app.config["RELIEVE_DATA_DIR"], "31_calles.pmtiles")):
        pytest.skip("sin los .pmtiles de la Ciudad 3D en RELIEVE_DATA_DIR")


@pytest.fixture
def caso(app, monkeypatch):
    """Un usuario con una parcela (`OTRA`), todo sin comprometer."""
    from flask_jwt_extended import create_access_token, get_csrf_token

    from app.auth.models import Usuario
    from app.parcelas.models import Parcela

    _con_datos(app)
    db.session.rollback()

    def prohibido(*_a, **_k):
        raise AssertionError("esta prueba no puede escribir en la base (commit)")

    monkeypatch.setattr(db.session, "commit", prohibido)
    marca = uuid4().hex[:12]
    u = Usuario(username=f"prueba-equipo-{marca}", email=f"prueba-equipo-{marca}@example.invalid", password_hash="x")
    db.session.add(u)
    db.session.flush()
    forma = Polygon(OTRA)
    otra = Parcela(nombre="La de al lado", usuario_id=u.id, geom=f"SRID=4326;{forma.wkt}",
                   centroide=f"SRID=4326;{forma.centroid.wkt}", area_m2=10000)
    propia = Parcela(nombre="La mía", usuario_id=u.id, geom=f"SRID=4326;{Polygon(V).wkt}",
                     centroide=f"SRID=4326;{Polygon(V).centroid.wkt}", area_m2=11000,
                     punto_equipo="SRID=4326;POINT(-89.3995 20.2860)")
    db.session.add_all([otra, propia])
    db.session.flush()
    # Releídas de la base: recién asignada, la geometría es aún texto EWKT.
    db.session.expire_all()
    tok = create_access_token(identity=str(u.id), additional_claims={"nivel": 1})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    try:
        yield c, {"X-CSRF-TOKEN": get_csrf_token(tok)}, propia, otra
    finally:
        monkeypatch.undo()
        db.session.rollback()


def _crear(c, H, **extra):
    # El trazo de `propia` se encimaría con ella misma: el alta va 300 m al sur.
    sur = [[x, y - 0.003] for x, y in V]
    return c.post("/api/gis/parcelas", headers=H, json={"nombre": f"nueva-{uuid4().hex[:6]}", "geometry": _poligono(sur), **extra})


def test_alta_con_el_equipo_encima_de_otra_parcela_se_rechaza(caso):
    c, H, _, otra = caso
    # El pozo de la nueva entre la propia y OTRA, con el equipo hacia OTRA.
    r = _crear(c, H, punto_equipo=[-89.39795, 20.286], orientacion_equipo_grados=90)
    assert r.status_code == 409, r.get_data(as_text=True)
    b = r.get_json()
    assert b["codigo"] == "equipo_traslape" and b["parcela_id"] == otra.id
    assert "zona del equipo" in b["error"] and b["recinto"]["type"] == "Polygon"


def test_alta_con_el_equipo_en_la_calle_se_rechaza(caso):
    c, H, _, _ = caso
    r = _crear(c, H, punto_equipo=CRUCE_PROGRESO, orientacion_equipo_grados=0)
    assert r.status_code == 409, r.get_data(as_text=True)
    b = r.get_json()
    assert b["codigo"] == "equipo_suelo" and b["motivo"] == "via" and b["zonas"]["features"]


def test_alta_con_el_pozo_en_agua_se_rechaza(caso, monkeypatch):
    c, H, _, _ = caso
    from app.gis import sitio
    monkeypatch.setattr(sitio, "pozo_en_agua", lambda lon, lat, clases=None: True)
    r = _crear(c, H, punto_equipo=[-89.3995, 20.2830], orientacion_equipo_grados=270)
    assert r.status_code == 409 and r.get_json()["motivo"] == "agua", r.get_data(as_text=True)


@pytest.mark.parametrize("geometria,codigo", [
    ({"type": "Point", "coordinates": [-89.39, 20.28]}, "trazo_invalido"),
    # Moño: dos orillas se cruzan.
    (_poligono([[-89.399, 20.280], [-89.398, 20.281], [-89.398, 20.280], [-89.399, 20.281]]), "trazo_cruzado"),
    # 1.2 km × 1.2 km = 144 ha, más que el tope de 100.
    (_poligono([[-89.40, 20.28], [-89.3885, 20.28], [-89.3885, 20.2908], [-89.40, 20.2908]]), "trazo_enorme"),
])
def test_trazos_que_la_pantalla_no_deja_tampoco_pasan_por_el_api(caso, geometria, codigo):
    c, H, _, _ = caso
    r = c.post("/api/gis/parcelas", headers=H, json={"nombre": f"mala-{uuid4().hex[:6]}", "geometry": geometria})
    assert r.status_code == 400 and r.get_json()["codigo"] == codigo, r.get_data(as_text=True)


def test_mover_el_pozo_de_la_zona_1_encima_de_otra_se_rechaza(caso):
    c, H, propia, otra = caso
    r = c.patch(f"/api/gis/parcelas/{propia.id}", headers=H, json={"punto_equipo": POZO_ESTE, "orientacion_equipo_grados": 90})
    assert r.status_code == 409 and r.get_json()["parcela_id"] == otra.id, r.get_data(as_text=True)


def test_girar_el_equipo_encima_de_otra_tambien_se_rechaza(caso):
    """Solo el rumbo, sin mover el pozo: el recinto cambia igual."""
    c, H, propia, _ = caso
    from sqlalchemy import text
    db.session.execute(text("UPDATE parcelas.parcela SET punto_equipo = ST_GeomFromText(:p, 4326) WHERE id = :i"),
                       {"p": f"POINT({POZO_ESTE[0]} {POZO_ESTE[1]})", "i": propia.id})
    db.session.expire(propia)
    assert c.patch(f"/api/gis/parcelas/{propia.id}", headers=H, json={"orientacion_equipo_grados": 90}).status_code == 409


def test_sin_cambios_de_equipo_no_se_revisa(app, caso):
    """Editar el nombre de una parcela de antes de la regla no se bloquea."""
    _, _, propia, _ = caso
    from app.gis.routes import _equipo_de_patch
    with app.test_request_context():
        assert _equipo_de_patch(propia, propia, {"nombre": "otro"}) is None


def test_zona_extra_en_la_calle_se_rechaza_al_crearla(caso):
    c, H, propia, _ = caso
    r = c.post(f"/api/gis/parcelas/{propia.id}/zonas", headers=H,
               json={"punto_equipo": CRUCE_PROGRESO, "orientacion_equipo_grados": 0})
    assert r.status_code == 409, r.get_data(as_text=True)
    b = r.get_json()
    assert b["codigo"] == "equipo_suelo" and "de la Zona 2" in b["error"]


def test_zona_extra_movida_encima_de_otra_se_rechaza(caso):
    c, H, propia, otra = caso
    from app.parcelas.models import ParcelaZona
    db.session.add(ParcelaZona(parcela_id=propia.id, numero=2, punto_equipo="SRID=4326;POINT(-89.3995 20.2860)"))
    db.session.flush()
    db.session.expire_all()
    r = c.patch(f"/api/gis/parcelas/{propia.id}/zonas/2", headers=H,
                json={"punto_equipo": POZO_ESTE, "orientacion_equipo_grados": 90})
    assert r.status_code == 409 and r.get_json()["parcela_id"] == otra.id, r.get_data(as_text=True)


def test_validar_equipo_dice_que_zona_estorba(caso):
    c, H, propia, _ = caso
    r = c.post("/api/gis/parcelas/validar-equipo", headers=H, json={
        "geometry": _poligono(V), "parcela_id": propia.id,
        "equipos": [{"numero": 1, "punto_equipo": [-89.3995, 20.2860], "orientacion_equipo_grados": 270},
                    {"numero": 2, "punto_equipo": POZO_ESTE, "orientacion_equipo_grados": 90}]})
    assert r.status_code == 200, r.get_data(as_text=True)
    b = r.get_json()
    assert b["ok"] is False and [x["numero"] for x in b["conflictos"]] == [2]
    # Y con el equipo de la 2 hacia dentro de la propia, ya pasa.
    r = c.post("/api/gis/parcelas/validar-equipo", headers=H, json={
        "geometry": _poligono(V), "parcela_id": propia.id,
        "equipos": [{"numero": 2, "punto_equipo": POZO_ESTE, "orientacion_equipo_grados": 270}]})
    assert r.get_json() == {"ok": True, "conflictos": []}
