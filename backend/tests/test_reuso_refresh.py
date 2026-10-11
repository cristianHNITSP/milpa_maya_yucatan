"""Un refresh token ya rotado que vuelve: reintento o robo (app/auth/reuso.py).

Dentro de 2 minutos es un reintento (respuesta perdida en campo, dos
pestañas) y se acepta. Después es una copia: se cierra la sesión, se audita
y quien la usó recibe `sesion_comprometida`. Lo que más importa probar es
que ese cierre SOBREVIVE al 401 —el fallo de otro proyecto que motivó esto:
el error deshacía la transacción y con ella el cierre—, así que se comprueba
con una conexión aparte, no con la sesión de la prueba.
"""
from datetime import datetime, timedelta, timezone
from http.cookies import SimpleCookie
from uuid import uuid4

import pytest
from sqlalchemy import text

from app import db
from app.auth.models import Sesion, TokenBlocklist, Usuario
from app.auth.utils import hash_password


@pytest.fixture
def sesion_viva(app):
    from flask_jwt_extended import create_refresh_token
    marca = uuid4().hex[:12]
    u = Usuario(username=f"prueba-reuso-{marca}", email=f"prueba-reuso-{marca}@example.invalid",
                password_hash=hash_password("Correcta-prueba-123"))
    db.session.add(u)
    db.session.flush()
    s = Sesion(usuario_id=u.id, refresh_token_hash=f"prueba-{marca}", recordar=True,
               expira_en=datetime.now(timezone.utc) + timedelta(days=90))
    db.session.add(s)
    db.session.commit()
    uid, sid = u.id, s.id
    tok = create_refresh_token(identity=str(uid), additional_claims={"sid": sid})
    yield app, uid, sid, tok
    db.session.rollback()
    db.session.execute(text("DELETE FROM audit.auditoria WHERE usuario_id = :u"), {"u": uid})
    db.session.execute(text("DELETE FROM token_blocklist WHERE usuario_id = :u"), {"u": uid})
    db.session.query(Sesion).filter_by(id=sid).delete()
    db.session.query(Usuario).filter_by(id=uid).delete()
    db.session.commit()


def _refrescar(app, tok):
    """POST /auth/refresh con ESE refresh token, como lo mandaría el navegador."""
    from flask_jwt_extended import get_csrf_token
    c = app.test_client()
    c.set_cookie("refresh_token_cookie", tok, domain="localhost")
    r = c.post("/api/auth/refresh", headers={"X-CSRF-TOKEN": get_csrf_token(tok)})
    nuevo = None
    for linea in r.headers.getlist("Set-Cookie"):
        galleta = SimpleCookie(linea)
        if "refresh_token_cookie" in galleta and galleta["refresh_token_cookie"].value:
            nuevo = galleta["refresh_token_cookie"].value
    return r, nuevo


def _jti(app, tok):
    from flask_jwt_extended import decode_token
    with app.app_context():
        return decode_token(tok)["jti"]


def _revocada_en_bd(sid):
    # Conexión APARTE: lo que importa es lo que quedó escrito, no lo que la
    # sesión de SQLAlchemy de la prueba crea que hay.
    with db.engine.connect() as conn:
        return conn.execute(text("SELECT revocada FROM sesion WHERE id = :s"), {"s": sid}).scalar()


def test_reintento_dentro_de_la_gracia_se_acepta(sesion_viva):
    app, _uid, sid, t1 = sesion_viva
    r, t2 = _refrescar(app, t1)
    assert r.status_code == 200 and t2
    # La respuesta se "perdió": el aparato vuelve a mandar el mismo token.
    r, t3 = _refrescar(app, t1)
    assert r.status_code == 200, r.get_json()
    assert t3 and _revocada_en_bd(sid) is False


def test_reuso_fuera_de_la_gracia_cierra_la_sesion_y_sobrevive_al_401(sesion_viva):
    app, uid, sid, t1 = sesion_viva
    r, t2 = _refrescar(app, t1)
    assert r.status_code == 200 and t2
    # Rotado hace 10 minutos: ya no es un reintento.
    db.session.query(TokenBlocklist).filter_by(jti=_jti(app, t1)).update(
        {"created_at": datetime.now(timezone.utc) - timedelta(minutes=10)})
    db.session.commit()

    r, _ = _refrescar(app, t1)
    assert r.status_code == 401
    assert r.get_json()["codigo"] == "sesion_comprometida"
    assert _revocada_en_bd(sid) is True, "el 401 no puede deshacer el cierre"
    with db.engine.connect() as conn:
        auditado = conn.execute(text(
            "SELECT count(*) FROM audit.auditoria WHERE usuario_id = :u AND accion = 'SESION_ROBADA'"),
            {"u": uid}).scalar()
    assert auditado == 1

    # La copia "buena" tampoco sirve: no se sabe quién es quién.
    r, _ = _refrescar(app, t2)
    assert r.status_code == 401
    assert r.get_json()["codigo"] == "sesion_revocada"


def test_sesion_ya_cerrada_no_se_reabre_por_estar_en_la_gracia(sesion_viva):
    app, _uid, sid, t1 = sesion_viva
    r, _ = _refrescar(app, t1)
    assert r.status_code == 200
    db.session.query(Sesion).filter_by(id=sid).update({"revocada": True})
    db.session.commit()
    r, _ = _refrescar(app, t1)
    assert r.status_code == 401
