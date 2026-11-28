"""En producción toda cookie sale Secure y HttpOnly, salvo la de CSRF (doble envío)."""
from uuid import uuid4

import pytest

from app import db
from app.auth.models import Usuario
from app.auth.utils import hash_password
from config import ProductionConfig

CLAVE = "Correcta-prueba-123"


def test_config_de_produccion_es_secure():
    assert ProductionConfig.JWT_COOKIE_SECURE is True
    assert ProductionConfig.SESSION_COOKIE_SECURE is True
    assert ProductionConfig.SESSION_COOKIE_HTTPONLY is True


def _banderas(cookie):
    partes = [p.strip().lower() for p in cookie.split(";")]
    return "secure" in partes, "httponly" in partes


def test_login_en_produccion_todas_las_cookies_secure(app, monkeypatch):
    for k in ("JWT_COOKIE_SECURE", "JWT_COOKIE_SAMESITE", "JWT_COOKIE_PARTITIONED"):
        monkeypatch.setitem(app.config, k, getattr(ProductionConfig, k))
    marca = uuid4().hex[:12]
    u = Usuario(username=f"prueba-ck-{marca}", email=f"prueba-ck-{marca}@example.invalid",
                password_hash=hash_password(CLAVE))
    db.session.add(u)
    db.session.commit()
    try:
        r = app.test_client().post("/api/auth/login", json={"identificador": u.username, "password": CLAVE})
        assert r.status_code == 200, r.get_data(as_text=True)
        cookies = r.headers.getlist("Set-Cookie")
        assert len(cookies) >= 3
        for c in cookies:
            secure, httponly = _banderas(c)
            assert secure, c
            assert httponly or c.startswith("csrf_"), c
    finally:
        db.session.rollback()
        db.session.query(Usuario).filter_by(id=u.id).delete()
        db.session.commit()


def test_cookie_de_resumen_del_invitado_secure_y_httponly(app, monkeypatch):
    from flask import make_response
    from app.auth.routes import _emitir_cookie_resume
    monkeypatch.setitem(app.config, "JWT_COOKIE_SECURE", True)
    with app.test_request_context("/"):
        r = make_response("x")
        _emitir_cookie_resume(r, 1)
        secure, httponly = _banderas(r.headers.getlist("Set-Cookie")[0])
        assert secure and httponly


def test_la_red_de_seguridad_arregla_una_cookie_a_medias(app, monkeypatch):
    from flask import make_response
    monkeypatch.setitem(app.config, "JWT_COOKIE_SECURE", True)
    gancho = next(f for f in app.after_request_funcs[None] if getattr(f, "__name__", "") == "handle_cookies_security")
    with app.test_request_context("/"):
        r = make_response("x")
        r.set_cookie("otra", "1")
        r.set_cookie("csrf_access_token", "2")
        gancho(r)
        otra, csrf = r.headers.getlist("Set-Cookie")
        assert _banderas(otra) == (True, True)
        assert _banderas(csrf) == (True, False)
