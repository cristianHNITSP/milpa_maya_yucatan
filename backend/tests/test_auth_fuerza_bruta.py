"""Confirmar la contraseña no se puede probar sin freno, ni cronometrar.

Cambiar la contraseña, el correo o el usuario piden la actual. No contaban
fallos: con una sesión robada se podía adivinar sin límite. Ahora cuentan con
el mismo bloqueo que el login. Y el registro calcula el hash antes de mirar
si la cuenta existe (el tiempo no delata correos), y una sesión ajena
responde igual que una inexistente.
"""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app import db
from app.auth.models import Sesion, Usuario
from app.auth.routes import MAX_INTENTOS_FALLIDOS
from app.auth.utils import hash_password

CORRECTA = "Correcta-prueba-123"


def _usuario():
    marca = uuid4().hex[:12]
    u = Usuario(username=f"prueba-fb-{marca}", email=f"prueba-fb-{marca}@example.invalid",
                password_hash=hash_password(CORRECTA))
    db.session.add(u)
    db.session.commit()
    return u.id


@pytest.fixture
def cuenta(app):
    from flask_jwt_extended import create_access_token, get_csrf_token
    uid = _usuario()
    tok = create_access_token(identity=str(uid), additional_claims={"nivel": 9})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    yield c, uid
    db.session.rollback()
    db.session.query(Usuario).filter_by(id=uid).delete()
    db.session.commit()


def test_cambiar_contrasena_bloquea_al_quinto_fallo(cuenta):
    c, uid = cuenta
    for i in range(MAX_INTENTOS_FALLIDOS - 1):
        r = c.post("/api/auth/password", json={"actual": f"mala-{i}-xyz", "nueva": "Nueva-prueba-456"})
        # 403, no 401: con 401 el cliente renovaba la sesión y repetía la
        # petición, y cada error contaba doble.
        assert r.status_code == 403, r.get_data(as_text=True)
    r = c.post("/api/auth/password", json={"actual": "mala-final-xyz", "nueva": "Nueva-prueba-456"})
    assert r.status_code == 423, "el quinto fallo bloquea, como en el login"
    # Bloqueada, ni la correcta pasa: si no, el bloqueo no frena nada.
    r = c.post("/api/auth/password", json={"actual": CORRECTA, "nueva": "Nueva-prueba-456"})
    assert r.status_code == 423
    db.session.expire_all()
    assert db.session.get(Usuario, uid).bloqueado_hasta is not None


def test_cambiar_correo_con_contrasena_mala_cuenta_el_fallo(cuenta):
    c, uid = cuenta
    r = c.patch("/api/auth/me", json={"email": f"otro-{uuid4().hex[:8]}@example.invalid", "password": "mala-xyz-1"})
    assert r.status_code == 403
    db.session.expire_all()
    assert db.session.get(Usuario, uid).intentos_fallidos == 1


def test_una_sesion_ajena_responde_como_inexistente(cuenta, app):
    c, _ = cuenta
    otro = _usuario()
    try:
        s = Sesion(usuario_id=otro, refresh_token_hash=uuid4().hex,
                   expira_en=datetime.now(timezone.utc) + timedelta(days=1))
        db.session.add(s)
        db.session.commit()
        ajena = c.delete(f"/api/auth/sessions/{s.id}")
        inexistente = c.delete("/api/auth/sessions/999999999")
        assert ajena.status_code == inexistente.status_code == 404
        assert ajena.get_json() == inexistente.get_json()
        db.session.expire_all()
        assert db.session.get(Sesion, s.id).revocada is False, "la ajena no se toca"
    finally:
        db.session.rollback()
        db.session.query(Usuario).filter_by(id=otro).delete()
        db.session.commit()


def test_el_registro_calcula_el_hash_aunque_el_correo_exista(client, monkeypatch):
    import app.auth.routes as rutas
    existente = Usuario.query.filter(Usuario.email.isnot(None)).first()
    if existente is None:
        pytest.skip("sin usuarios con correo")
    llamadas = []
    original = rutas.hash_password
    monkeypatch.setattr(rutas, "hash_password", lambda p: llamadas.append(1) or original(p))
    r = client.post("/api/auth/register", json={
        "email": existente.email, "nombre": "Prueba", "password": "Valida-prueba-789",
        "acepta_datos": True})
    assert r.status_code == 409, r.get_json()
    assert llamadas == [1], "sin el hash, 'ya registrado' salía al instante"
