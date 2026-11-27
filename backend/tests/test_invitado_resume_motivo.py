"""`/invitado/resume` dice POR QUÉ no reanuda (reportado: la app decía
"caducó a los 30 días" a quien llevaba días). Ver auth/routes.py."""
import sqlalchemy as sa

from app import db
from app.auth.models import Usuario
from app.auth.routes import NOMBRE_COOKIE_RESUME


def _nuevo_invitado(client):
    r = client.post("/api/auth/invitado", json={"acepta_terminos": True})
    assert r.status_code == 201, r.get_json()
    return r.get_json()["user"]["id"]


def test_motivos_de_resume(app, client):
    client.delete_cookie(NOMBRE_COOKIE_RESUME)
    r = client.post("/api/auth/invitado/resume")
    assert r.status_code == 401 and r.get_json()["motivo"] == "sin_cookie"

    uid = _nuevo_invitado(client)
    assert client.post("/api/auth/invitado/resume").status_code == 200

    # Caducado: la fila sigue, pero su plazo pasó.
    u = db.session.get(Usuario, uid)
    plazo = u.invitado_expira_en
    u.invitado_expira_en = plazo.replace(year=2000)
    db.session.commit()
    r = client.post("/api/auth/invitado/resume")
    assert r.status_code == 401 and r.get_json()["motivo"] == "caducada", r.get_json()

    # Borrado (lo que hace `purgar_invitados_vacios` al día siguiente, por
    # SQL: `usuario_rol` y `sesion` caen por ON DELETE CASCADE).
    u = db.session.get(Usuario, uid)
    u.invitado_expira_en = plazo
    db.session.commit()
    db.session.execute(sa.delete(Usuario).where(Usuario.id == uid))
    db.session.commit()
    r = client.post("/api/auth/invitado/resume")
    assert r.status_code == 401 and r.get_json()["motivo"] == "no_existe", r.get_json()
