"""Cambió la versión de Términos y Privacidad: quien tiene cuenta vuelve a aceptar; el invitado no."""
import pytest


@pytest.fixture
def sesion(app):
    from app import db
    from app.auth.models import Usuario, UsuarioRol

    with app.app_context():
        c = app.test_client()
        resp = c.post("/api/auth/invitado", json={"acepta_terminos": True})
        assert resp.status_code == 201
        uid = resp.get_json()["user"]["id"]
        csrf = c.get_cookie("csrf_access_token")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = csrf.value if csrf else ""
        yield c, uid
        from app.audit.models import Auditoria
        Auditoria.query.filter_by(usuario_id=uid, accion="TERMINOS_ACEPTAR").delete()
        UsuarioRol.query.filter_by(usuario_id=uid).delete()
        u = db.session.get(Usuario, uid)
        if u:
            db.session.delete(u)
        db.session.commit()


def _volver_cuenta(uid, version):
    from app import db
    from app.auth.models import Usuario
    u = db.session.get(Usuario, uid)
    u.es_invitado = False
    u.consentimiento_version = version
    db.session.commit()


def test_invitado_nunca_debe_aceptar(sesion):
    c, uid = sesion
    from app import db
    from app.auth.models import Usuario
    db.session.get(Usuario, uid).consentimiento_version = "1.0"
    db.session.commit()
    t = c.get("/api/auth/me").get_json()["terminos"]
    assert t["vigente"] == "2.1" and t["debe_aceptar"] is False


def test_version_vieja_debe_aceptar_y_aceptar_la_cambia_con_auditoria(sesion):
    c, uid = sesion
    from app import db
    from app.audit.models import Auditoria
    _volver_cuenta(uid, "2.0")
    t = c.get("/api/auth/me").get_json()["terminos"]
    assert t == {"vigente": "2.1", "aceptada": "2.0", "debe_aceptar": True}
    r = c.post("/api/auth/aceptar-terminos")
    assert r.status_code == 200 and r.get_json()["terminos"]["debe_aceptar"] is False
    t = c.get("/api/auth/me").get_json()["terminos"]
    assert t["aceptada"] == "2.1" and t["debe_aceptar"] is False
    # Idempotente: la segunda vez no duplica la auditoría.
    assert c.post("/api/auth/aceptar-terminos").status_code == 200
    filas = Auditoria.query.filter_by(usuario_id=uid, accion="TERMINOS_ACEPTAR").all()
    assert len(filas) == 1
    assert filas[0].datos_antes == {"consentimiento_version": "2.0"}
    assert filas[0].datos_despues == {"consentimiento_version": "2.1"}


def test_sin_sesion_401(app):
    assert app.test_client().post("/api/auth/aceptar-terminos").status_code == 401
