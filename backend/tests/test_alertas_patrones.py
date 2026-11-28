"""Alertas ante patrones anómalos: umbral por regla y actor, una sola alerta por ventana, y Redis caído no rompe."""
import pytest

from app import db
from app.audit.models import Auditoria
from app.common import alertas
from app.common.audit import log_accion
from app.common.maintenance import redis_client

ACTOR_A, ACTOR_B = 987001, 987002


@pytest.fixture
def entorno(app, monkeypatch):
    monkeypatch.setattr(alertas, "PREFIJO", "prueba:alerta")
    avisos = []
    monkeypatch.setattr("app.common.eventos.publicar", lambda tipo, payload=None, **kw: avisos.append((tipo, payload, kw)) or True)

    def limpiar():
        for k in redis_client.scan_iter("prueba:alerta:*"):
            redis_client.delete(k)
    limpiar()
    antes = db.session.query(Auditoria.id).order_by(Auditoria.id.desc()).limit(1).scalar() or 0
    yield avisos, antes
    db.session.rollback()
    limpiar()


def _alertas(antes):
    return Auditoria.query.filter(Auditoria.id > antes, Auditoria.accion == "ALERTA_PATRON_ANOMALO").all()


def _bajas(n, actor=None):
    for _ in range(n):
        log_accion("PARCELA_BAJA_PERMANENTE", "parcelas.parcela", 1, usuario_id=None)
        alertas.evaluar("PARCELA_BAJA_PERMANENTE", actor, 1, None)
    db.session.flush()


def test_cinco_bajas_permanentes_alertan_una_vez_y_la_sexta_no_duplica(entorno):
    avisos, antes = entorno
    _bajas(4, ACTOR_A)
    db.session.flush()
    assert _alertas(antes) == [] and avisos == []
    _bajas(3, ACTOR_A)
    reg = _alertas(antes)
    assert len(reg) == 1 and len(avisos) == 1
    assert reg[0].datos_despues["regla"] == "bajas_permanentes_en_cascada"
    assert reg[0].datos_despues["conteo"] == 5
    assert avisos[0][0] == "ALERTA_SEGURIDAD" and avisos[0][2]["destino"] == "panel"


def test_actores_distintos_no_se_suman(entorno):
    avisos, antes = entorno
    _bajas(3, ACTOR_A)
    _bajas(3, ACTOR_B)
    assert _alertas(antes) == [] and avisos == []


def test_tres_bajas_de_cuentas_alertan(entorno):
    avisos, antes = entorno
    for _ in range(3):
        alertas.evaluar("ADMIN_USUARIO_BAJA", ACTOR_A, 5, None)
    db.session.flush()
    assert len(_alertas(antes)) == 1 and len(avisos) == 1


def test_sesion_robada_alerta_a_la_primera(entorno):
    avisos, antes = entorno
    alertas.evaluar("SESION_ROBADA", ACTOR_A, 77, "10.0.0.1")
    db.session.flush()
    assert len(_alertas(antes)) == 1 and avisos[0][1]["regla"] == "sesion_robada"


def test_redis_caido_no_rompe_la_accion(app, monkeypatch):
    class Caido:
        def incr(self, *a, **k):
            raise ConnectionError("sin redis")
    monkeypatch.setattr("app.common.maintenance.redis_client", Caido())
    antes = db.session.query(Auditoria.id).order_by(Auditoria.id.desc()).limit(1).scalar() or 0
    log_accion("PARCELA_BAJA_PERMANENTE", "parcelas.parcela", 1)
    alertas.evaluar("PARCELA_BAJA_PERMANENTE", ACTOR_A, 1, None)  # el actor de prueba no existe en la BD
    db.session.flush()
    assert Auditoria.query.filter(Auditoria.id > antes, Auditoria.accion == "PARCELA_BAJA_PERMANENTE").count() == 1
    db.session.rollback()
