"""Cuántos cálculos de riego corren a la vez (para decirle al usuario que espera).

El dimensionamiento al vuelo corre en la petición. Con varios a la vez se
reparten los hilos del API y cada uno tarda más; sin decirlo, la pantalla
se veía trabada (pedido: «cuando se hacen varios en simultáneo se verá
lento, y no decirle al usuario lo que está sucediendo sería un error»).

Un conjunto ordenado en Redis: cada cálculo entra con su hora y sale al
terminar. Lo de más de `VIGENCIA_S` no cuenta (un proceso que murió a
media cuenta no deja la cifra inflada para siempre). Si Redis no responde,
el cálculo sigue igual y la cifra sale `None`: es un aviso, no un candado.
"""
from __future__ import annotations

import logging
import time
import uuid
from contextlib import contextmanager

from app.common.eventos import _obtener_cliente

log = logging.getLogger(__name__)
CLAVE = "calculos:en_curso"
VIGENCIA_S = 180


@contextmanager
def en_curso():
    """Marca un cálculo como en curso mientras dura el bloque."""
    cliente, yo = _obtener_cliente(), uuid.uuid4().hex
    try:
        if cliente is not None:
            cliente.zadd(CLAVE, {yo: time.time()})
    except Exception:  # noqa: BLE001
        log.debug("No se pudo anotar el cálculo en curso", exc_info=True)
        cliente = None
    try:
        yield
    finally:
        if cliente is not None:
            try:
                cliente.zrem(CLAVE, yo)
            except Exception:  # noqa: BLE001
                log.debug("No se pudo quitar el cálculo en curso", exc_info=True)


def cuantos() -> int | None:
    """Cálculos corriendo ahora (los vencidos se barren de paso)."""
    cliente = _obtener_cliente()
    if cliente is None:
        return None
    try:
        cliente.zremrangebyscore(CLAVE, 0, time.time() - VIGENCIA_S)
        return int(cliente.zcard(CLAVE))
    except Exception:  # noqa: BLE001
        log.debug("No se pudo leer cuántos cálculos hay", exc_info=True)
        return None
