"""Abrir una sección de la app queda en la auditoría (POST /api/diagnostico/seccion)."""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token
from sqlalchemy import text

from app import db

URL = "/api/diagnostico/seccion"


@pytest.fixture(autouse=True)
def _sin_rastro(app):
    """La base es la de desarrollo: lo que escriben estas pruebas se borra al terminar."""
    desde = db.session.execute(text("SELECT COALESCE(max(id), 0) FROM audit.auditoria")).scalar()
    yield
    db.session.rollback()
    db.session.execute(text("DELETE FROM audit.auditoria WHERE accion = 'SECCION_VISTA' AND id > :d"), {"d": desde})
    db.session.commit()


def _cliente(app, **claims):
    tok = create_access_token(identity="1", additional_claims={"nivel": 50, **claims})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c


def _filas(seccion):
    return db.session.execute(text(
        "SELECT count(*) FROM audit.auditoria WHERE accion = 'SECCION_VISTA' AND datos_despues->>'seccion' = :s"),
        {"s": seccion}).scalar()


def test_sin_sesion_es_401(app):
    assert app.test_client().post(URL, json={"seccion": "mapa"}).status_code == 401


def test_seccion_invalida_es_400(app):
    c = _cliente(app)
    for cuerpo in ({"seccion": "inventada"}, {"seccion": ["mapa"]}, {"seccion": 3}, {}, [], "mapa"):
        assert c.post(URL, json=cuerpo).status_code == 400, cuerpo
    assert c.post(URL, data="no es json").status_code == 400


def test_una_seccion_valida_deja_una_fila(app):
    c = _cliente(app)
    antes = _filas("admin-auditoria")
    assert c.post(URL, json={"seccion": "admin-auditoria"}).status_code == 204
    assert _filas("admin-auditoria") == antes + 1
    fila = db.session.execute(text(
        "SELECT usuario_id, tabla_afectada FROM audit.auditoria WHERE accion = 'SECCION_VISTA' ORDER BY id DESC LIMIT 1")).one()
    assert tuple(fila) == (1, "ui")


def test_un_invitado_no_se_registra(app):
    c = _cliente(app, rol="invitado")
    antes = _filas("mapa")
    assert c.post(URL, json={"seccion": "mapa"}).status_code == 204
    assert _filas("mapa") == antes


def test_el_limite_es_de_60_por_minuto(app):
    c = _cliente(app)
    codigos = [c.post(URL, json={"seccion": "perfil"}).status_code for _ in range(61)]
    assert codigos[:60] == [204] * 60
    assert codigos[60] == 429
