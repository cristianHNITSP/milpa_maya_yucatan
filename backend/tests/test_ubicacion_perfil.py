"""Compartir la ubicación guarda el punto REAL, no solo el municipio.

`usuario.ubicacion` existía pero ningún flujo la escribía. Ahora
`PATCH /api/auth/me` con `{ubicacion: {lat, lng}}` guarda el punto, deduce
el municipio en el servidor y marca la decisión como 'aceptada'; con
`{ubicacion_decision: 'rechazada'}` solo guarda la decisión (el mapa no
vuelve a preguntar, en ningún dispositivo).
"""
import pytest


@pytest.fixture
def invitado(app):
    """Una sesión de invitado de verdad (su fila y sus cookies)."""
    from app import db
    from app.auth.models import Usuario, UsuarioRol

    with app.app_context():
        c = app.test_client()
        resp = c.post("/api/auth/invitado", json={"acepta_terminos": True})
        assert resp.status_code == 201
        usuario_id = resp.get_json()["user"]["id"]
        csrf = c.get_cookie("csrf_access_token")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = csrf.value if csrf else ""
        yield c
        UsuarioRol.query.filter_by(usuario_id=usuario_id).delete()
        u = db.session.get(Usuario, usuario_id)
        if u:
            db.session.delete(u)
        db.session.commit()


def test_compartir_guarda_punto_municipio_y_decision(invitado):
    # Centro de Mérida.
    resp = invitado.patch("/api/auth/me", json={"ubicacion": {"lat": 20.9674, "lng": -89.6243}})
    assert resp.status_code == 200, resp.get_json()
    user = resp.get_json()["user"]
    assert user["ubicacion"] == pytest.approx([-89.6243, 20.9674], abs=1e-5)
    assert user["ubicacion_decision"] == "aceptada"
    assert user["ubicacion_actualizada_en"]
    assert user["municipio"] and "rida" in user["municipio"]  # Mérida
    assert user["municipio_centro"]


def test_rechazar_no_borra_el_punto_y_queda_en_la_cuenta(invitado):
    invitado.patch("/api/auth/me", json={"ubicacion": {"lat": 20.9674, "lng": -89.6243}})
    resp = invitado.patch("/api/auth/me", json={"ubicacion_decision": "rechazada"})
    assert resp.status_code == 200
    user = resp.get_json()["user"]
    assert user["ubicacion_decision"] == "rechazada"
    assert user["ubicacion"] is not None
    # Y se lee igual desde /me (lo que usa cualquier otro dispositivo).
    me = invitado.get("/api/auth/me").get_json()
    me = me.get("user", me)
    assert me["ubicacion_decision"] == "rechazada"


@pytest.mark.parametrize("cuerpo", [
    {"ubicacion": {"lat": 200, "lng": -89.6}},
    {"ubicacion": {"lat": 20.9}},
    {"ubicacion_decision": "tal vez"},
])
def test_ubicacion_invalida_es_400(invitado, cuerpo):
    assert invitado.patch("/api/auth/me", json=cuerpo).status_code == 400
