"""Los 429 de /api/auth/* y los 423 quedan en la auditoría, sin inundarla:
un registro por IP, ruta y código cada minuto."""
from uuid import uuid4

import pytest

from app import db
from app.audit.models import Auditoria
from app.auth.models import Usuario
from app.auth.routes import MAX_INTENTOS_FALLIDOS
from app.auth.utils import hash_password
from app.common.maintenance import redis_client


@pytest.fixture(autouse=True)
def _limpio(app):
    def borrar():
        for k in redis_client.scan_iter("simdes:bloqueo:*"):
            redis_client.delete(k)
        Auditoria.query.filter(Auditoria.accion.in_(["BLOQUEO_429", "BLOQUEO_423"])).delete()
        db.session.commit()
    borrar()
    yield
    borrar()


def _n(accion):
    return Auditoria.query.filter_by(accion=accion).count()


def test_doce_logins_seguidos_dejan_un_registro_429_no_uno_por_intento(app):
    c = app.test_client()
    codigos = [c.post("/api/auth/login", json={"identificador": "nadie-bloqueos",
                                                "password": "x"}).status_code
               for _ in range(12)]
    n429 = codigos.count(429)
    assert n429 >= 2, codigos
    assert _n("BLOQUEO_429") == 1
    fila = Auditoria.query.filter_by(accion="BLOQUEO_429").one()
    assert fila.tabla_afectada == "/api/auth/login"
    assert str(fila.ip_origen) == "127.0.0.1"


def test_un_423_queda_registrado_una_sola_vez(app):
    marca = uuid4().hex[:12]
    u = Usuario(username=f"prueba-bb-{marca}", email=f"prueba-bb-{marca}@example.invalid",
                password_hash=hash_password("Correcta-prueba-123"))
    db.session.add(u)
    db.session.commit()
    try:
        c = app.test_client()
        codigos = [c.post("/api/auth/login", json={"identificador": u.username,
                                                    "password": "mala-xyz"}).status_code
                   for _ in range(MAX_INTENTOS_FALLIDOS + 2)]
        assert codigos.count(423) >= 2, codigos
        assert _n("BLOQUEO_423") == 1
    finally:
        db.session.rollback()
        db.session.query(Auditoria).filter_by(usuario_id=u.id).delete()
        db.session.query(Usuario).filter_by(id=u.id).delete()
        db.session.commit()
