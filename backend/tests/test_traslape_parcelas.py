"""Una parcela no puede encimarse con otra del mismo agricultor.

Reportado: "validar que no pueda trazar o dimensionar sobre una parcela que
ya tracé; validación en backend y frontend para que no se pueda bypasear".
Aquí se fija la parte que no se puede saltar: el API.
"""
from uuid import uuid4

import pytest

from app import db
from app.auth.models import Usuario
from app.calculos.models import ProyectoDimensionamiento
from app.parcelas.models import Parcela, ParcelaCelda

LNG, LAT, D = -89.37, 20.33, 0.0002


def _anillo(x0, n=2):
    return [[LNG + x0 * D, LAT], [LNG + (x0 + n) * D, LAT], [LNG + (x0 + n) * D, LAT + D],
            [LNG + x0 * D, LAT + D], [LNG + x0 * D, LAT]]


@pytest.fixture
def cliente(app):
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        marca = uuid4().hex[:12]
        u = Usuario(username=f"prueba-trasl-{marca}", email=f"prueba-trasl-{marca}@example.invalid",
                    password_hash="x")
        db.session.add(u)
        db.session.commit()
        uid = u.id
        tok = create_access_token(identity=str(uid), additional_claims={"nivel": 1})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        yield c, uid, {"X-CSRF-TOKEN": get_csrf_token(tok)}
        ids = [p.id for p in Parcela.query.filter_by(usuario_id=uid)]
        if ids:
            ProyectoDimensionamiento.query.filter(ProyectoDimensionamiento.parcela_id.in_(ids)).delete(
                synchronize_session=False)
            ParcelaCelda.query.filter(ParcelaCelda.parcela_id.in_(ids)).delete(synchronize_session=False)
        Parcela.query.filter_by(usuario_id=uid).delete()
        db.session.query(Usuario).filter_by(id=uid).delete()
        db.session.commit()


def _crear(c, H, x0, nombre):
    return c.post("/api/gis/parcelas", headers=H, json={
        "nombre": nombre, "geometry": {"type": "Polygon", "coordinates": [_anillo(x0)]},
    })


def test_encimada_se_rechaza_y_vecina_por_la_orilla_no(app, cliente):
    c, _, H = cliente
    r = _crear(c, H, 0, "primera")
    assert r.status_code == 201, r.get_data(as_text=True)
    # Encima de la primera: la mitad de su terreno.
    r = _crear(c, H, 1, "encimada")
    assert r.status_code == 409
    cuerpo = r.get_json()
    assert cuerpo["codigo"] == "traslape" and cuerpo["parcela_nombre"] == "primera"
    assert cuerpo["traslape_m2"] > 100
    # Compartiendo solo la orilla: se permite.
    r = _crear(c, H, 2, "vecina")
    assert r.status_code == 201, r.get_data(as_text=True)


def test_redibujar_encima_de_otra_se_rechaza(app, cliente):
    c, _, H = cliente
    a = _crear(c, H, 0, "a").get_json()["parcela"]["id"]
    b = _crear(c, H, 4, "b").get_json()["parcela"]["id"]
    r = c.patch(f"/api/gis/parcelas/{b}", headers=H, json={
        "geometry": {"type": "Polygon", "coordinates": [_anillo(1)]}})
    assert r.status_code == 409 and r.get_json()["parcela_id"] == a


def test_restaurar_encima_de_otra_se_rechaza(app, cliente):
    c, _, H = cliente
    a = _crear(c, H, 0, "a").get_json()["parcela"]["id"]
    assert c.delete(f"/api/gis/parcelas/{a}", headers=H).status_code == 200
    # Con la primera en la papelera, su terreno queda libre…
    assert _crear(c, H, 1, "nueva").status_code == 201
    # …pero ya no se puede traer de vuelta encima de la nueva.
    r = c.post(f"/api/gis/parcelas/{a}/restaurar", headers=H)
    assert r.status_code == 409, r.get_data(as_text=True)


def test_dimensionar_una_encimada_de_antes_se_rechaza(app, cliente):
    """Una parcela encimada de antes de la regla no se puede dimensionar."""
    c, uid, H = cliente
    a = _crear(c, H, 0, "a").get_json()["parcela"]["id"]
    b = _crear(c, H, 4, "b").get_json()["parcela"]["id"]
    # Se encima "a mano", como quedaron las de antes de la regla.
    from sqlalchemy import text
    from shapely.geometry import Polygon
    db.session.execute(text("UPDATE parcelas.parcela SET geom = ST_GeomFromText(:w, 4326) WHERE id = :i"),
                       {"w": Polygon(_anillo(1)).wkt, "i": b})
    db.session.commit()
    r = c.post(f"/api/calculos/parcelas/{b}/calculo", headers=H, json={})
    assert r.status_code == 409 and r.get_json()["codigo"] == "traslape", r.get_data(as_text=True)
    assert r.get_json()["parcela_id"] == a
