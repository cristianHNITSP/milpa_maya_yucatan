"""La campana solo avisa de los documentos de quien la mira.

Un investigador o admin recibe de `GET /api/reportes` los de todos (es quien da soporte), y la campana
le avisaba de documentos ajenos. `?mios=1` acota a los suyos sin quitarle lo demás al listado de soporte.
"""
from uuid import uuid4

import pytest
from flask_jwt_extended import create_access_token, get_csrf_token

from app import db
from app.auth.models import Usuario
from app.reportes.models import Reporte


@pytest.fixture
def dos_usuarios(app):
    with app.app_context():
        marca = uuid4().hex[:10]
        yo, otro = (Usuario(username=f"prueba-mios-{n}-{marca}", email=f"prueba-mios-{n}-{marca}@example.invalid", password_hash="x") for n in "ab")
        db.session.add_all([yo, otro])
        db.session.commit()
        db.session.add_all([Reporte(usuario_id=u.id, tipo="propuesta", estado="listo", titulo=f"de {u.id}") for u in (yo, otro)])
        db.session.commit()
        ids = (yo.id, otro.id)
        tok = create_access_token(identity=str(ids[0]), additional_claims={"nivel": 50})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c, ids
        Reporte.query.filter(Reporte.usuario_id.in_(ids)).delete()
        db.session.query(Usuario).filter(Usuario.id.in_(ids)).delete()
        db.session.commit()


def _duenos(c, query=""):
    r = c.get(f"/api/reportes?por_pagina=200{query}")
    assert r.status_code == 200
    return {x["usuario_id"] for x in r.get_json()["reportes"]}


def test_un_investigador_ve_todos_si_no_pide_los_suyos(dos_usuarios):
    c, (yo, otro) = dos_usuarios
    assert {yo, otro} <= _duenos(c)


def test_con_mios_solo_salen_los_suyos(dos_usuarios):
    c, (yo, otro) = dos_usuarios
    assert _duenos(c, "&mios=1") == {yo}
