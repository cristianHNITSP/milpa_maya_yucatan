"""¿Late el worker? Sin esto un PDF pedido con el worker apagado se quedaba «en fila» para siempre."""
import uuid

import redis

from app import tasks


def test_sin_latido_es_apagado_y_con_latido_es_vivo(monkeypatch):
    llave = f"simdes:prueba:latido:{uuid.uuid4().hex}"
    monkeypatch.setattr(tasks, "LLAVE_LATIDO", llave)
    assert tasks.worker_vivo() is False
    cliente = redis.from_url(tasks.REDIS_URL)
    try:
        cliente.set(llave, 1, ex=10)
        assert tasks.worker_vivo() is True
    finally:
        cliente.delete(llave)


def test_sin_redis_no_se_sabe(monkeypatch):
    monkeypatch.setattr(tasks, "REDIS_URL", "redis://127.0.0.1:1/0")
    assert tasks.worker_vivo() is None
