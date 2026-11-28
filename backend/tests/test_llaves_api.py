"""Llaves de API: los rasters piden sesión o llave; crear llaves es de cuentas registradas."""
from uuid import uuid4

import pytest

from app import db, limiter
from app.auth.llaves import LlaveApi
from app.auth.models import Usuario
from app.auth.utils import hash_password

RASTER = "/api/gis/raster/precipitacion?mes=6"


@pytest.fixture(autouse=True)
def _raster_falso(monkeypatch, app):
    monkeypatch.setattr("app.gis.routes.raster_precipitacion", lambda mes, res: {"type": "FeatureCollection", "features": []})
    # Sin caché: la respuesta de pytest-flask no se puede serializar (pickle) y aquí no es lo que se prueba.
    from cachelib import NullCache
    from app import cache
    monkeypatch.setitem(app.extensions["cache"], cache, NullCache())


def _cliente(app, invitado=False):
    from flask_jwt_extended import create_access_token, get_csrf_token
    marca = uuid4().hex[:12]
    u = Usuario(username=f"prueba-llave-{marca}", email=f"prueba-llave-{marca}@example.invalid",
                password_hash=hash_password("Correcta-prueba-123"), es_invitado=invitado)
    db.session.add(u)
    db.session.commit()
    claims = {"nivel": 9}
    if invitado:
        claims["rol"] = "invitado"
    tok = create_access_token(identity=str(u.id), additional_claims=claims)
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c, u.id


@pytest.fixture
def cuenta(app):
    limiter.reset()
    c, uid = _cliente(app)
    yield c, uid
    db.session.rollback()
    db.session.query(Usuario).filter_by(id=uid).delete()
    db.session.commit()


def test_anonimo_recibe_401_con_ayuda(app):
    r = app.test_client().get(RASTER)
    assert r.status_code == 401
    j = r.get_json()
    assert "Acceso a datos" in j["ayuda"] and "X-API-Key" in j["ejemplo"]


def test_con_sesion_pasa_incluido_el_invitado(app, cuenta):
    assert cuenta[0].get(RASTER).status_code == 200
    c, uid = _cliente(app, invitado=True)
    try:
        assert c.get(RASTER).status_code == 200
    finally:
        db.session.query(Usuario).filter_by(id=uid).delete()
        db.session.commit()


def test_llave_por_cabecera_y_bearer_y_revocada(app, cuenta):
    c, _ = cuenta
    r = c.post("/api/auth/llaves", json={"nombre": "Mi script de clima"})
    assert r.status_code == 201
    j = r.get_json()
    llave = j["llave"]
    assert llave.startswith("simdes_" + j["prefijo"] + "_")
    anonimo = app.test_client()
    assert anonimo.get(RASTER, headers={"X-API-Key": llave}).status_code == 200
    assert anonimo.get(RASTER, headers={"Authorization": f"Bearer {llave}"}).status_code == 200
    assert anonimo.get(RASTER, headers={"X-API-Key": "simdes_00000000_inventada"}).status_code == 401
    fila = db.session.get(LlaveApi, j["id"])
    assert fila.usos >= 1 and fila.ultimo_uso_en is not None
    assert c.delete(f"/api/auth/llaves/{j['id']}").status_code == 200
    assert anonimo.get(RASTER, headers={"X-API-Key": llave}).status_code == 401


def test_el_secreto_no_aparece_en_la_lista(cuenta):
    c, _ = cuenta
    llave = c.post("/api/auth/llaves", json={"nombre": "x"}).get_json()["llave"]
    texto = c.get("/api/auth/llaves").get_data(as_text=True)
    assert llave not in texto and llave.split("_", 2)[2] not in texto


def test_invitado_no_puede_crear_llaves(app):
    c, uid = _cliente(app, invitado=True)
    try:
        assert c.post("/api/auth/llaves", json={"nombre": "x"}).status_code == 403
    finally:
        db.session.query(Usuario).filter_by(id=uid).delete()
        db.session.commit()


def test_la_sexta_llave_se_rechaza(cuenta):
    c, _ = cuenta
    for i in range(5):
        assert c.post("/api/auth/llaves", json={"nombre": f"k{i}"}).status_code == 201
    assert c.post("/api/auth/llaves", json={"nombre": "k6"}).status_code == 409


def test_llave_ajena_da_404(app, cuenta):
    c, _ = cuenta
    otro, uid2 = _cliente(app)
    try:
        ajena = otro.post("/api/auth/llaves", json={"nombre": "ajena"}).get_json()
        assert c.delete(f"/api/auth/llaves/{ajena['id']}").status_code == 404
    finally:
        db.session.query(Usuario).filter_by(id=uid2).delete()
        db.session.commit()


def test_el_limite_es_por_llave_no_por_ip(app, cuenta):
    c, _ = cuenta
    llave = c.post("/api/auth/llaves", json={"nombre": "limite"}).get_json()["llave"]
    r = app.test_client().get(RASTER, headers={"X-API-Key": llave})
    assert r.headers["X-RateLimit-Limit"] == "1000"


def test_una_llave_inventada_cuenta_como_anonimo_por_ip(app):
    # Sin esto, cada llave inventada abría su propio contador de 1000/h y se saltaba el de 60/h por IP.
    r = app.test_client().get(RASTER, headers={"X-API-Key": "simdes_inventada_" + uuid4().hex})
    assert r.status_code == 401
    assert r.headers["X-RateLimit-Limit"] == "60"


def test_usos_acumula_los_reales_y_la_base_se_consulta_una_vez_por_peticion(app, cuenta):
    from datetime import datetime, timedelta, timezone
    from sqlalchemy import event
    from app.common.maintenance import redis_client
    c, _ = cuenta
    j = c.post("/api/auth/llaves", json={"nombre": "Contador"}).get_json()
    llave, lid = j["llave"], j["id"]
    redis_client.delete(f"simdes:llave:usos:{lid}")
    anonimo = app.test_client()
    # 1ª petición vuelca 1; las 4 siguientes (dentro del minuto) solo suman en Redis.
    for _ in range(5):
        assert anonimo.get(RASTER, headers={"X-API-Key": llave}).status_code == 200
    db.session.expire_all()
    assert db.session.get(LlaveApi, lid).usos == 1
    LlaveApi.query.filter_by(id=lid).update({"ultimo_uso_en": datetime.now(timezone.utc) - timedelta(minutes=2)})
    db.session.commit()
    # Esta petición vuelca las 4 pendientes + ella misma, y se cuentan las consultas a llave_api.
    consultas = []
    motor = db.engine
    escucha = lambda conn, cur, stmt, *a: consultas.append(stmt) if "FROM auth.llave_api" in stmt or "FROM llave_api" in stmt else None  # noqa: E731
    event.listen(motor, "before_cursor_execute", escucha)
    try:
        assert anonimo.get(RASTER, headers={"X-API-Key": llave}).status_code == 200
    finally:
        event.remove(motor, "before_cursor_execute", escucha)
    assert len(consultas) == 1, consultas
    db.session.expire_all()
    assert db.session.get(LlaveApi, lid).usos == 6
