"""Un candado corto y compartido, en Redis.

Existe para lo mismo que el antirrebote de `eventos.py` y con la misma
mecánica (`SET NX EX`, atómico), pero para un caso distinto: impedir que el
MISMO trabajo se encole dos veces mientras el primero sigue corriendo.

Vive en Redis y no en memoria porque el API corre con varios workers de
gunicorn: un candado en un diccionario de proceso deja pasar el segundo
clic en cuanto cae en otro worker, que es justo el caso que se quiere
evitar.

Siempre con vencimiento. Un candado sin caducidad que no se suelta —porque
el worker murió a mitad— deja el trabajo bloqueado para siempre y sin nadie
a quien preguntar; con vencimiento, lo peor que pasa es que haya que
esperar a que expire.

Redis caído no bloquea nada: `tomar` devuelve True y el trabajo sigue. Un
candado es una protección contra el trabajo repetido, no contra la
corrupción de datos — negar el servicio porque no hay candado sería peor
que hacer el trabajo dos veces.
"""
from __future__ import annotations

import logging

from app.common.eventos import _obtener_cliente

log = logging.getLogger(__name__)


def tomar(clave: str, segundos: int) -> bool:
    """¿Se consiguió el candado? False = ya lo tiene alguien."""
    cliente = _obtener_cliente()
    if cliente is None:
        return True
    try:
        return bool(cliente.set(f"simdes:candado:{clave}", "1",
                                nx=True, ex=segundos))
    except Exception:  # noqa: BLE001
        log.debug("No se pudo tomar el candado %s", clave, exc_info=True)
        return True


def renovar(clave: str, segundos: int) -> None:
    """Vuelve a poner el vencimiento, para un trabajo que avanza por
    trozos.

    Un candado de "toda la cadena" tenía que durar lo que la cadena entera
    (25 minutos), y ese era justo el tiempo que quedaba bloqueado cuando el
    worker moría a mitad: se vio en los logs, el recargador de desarrollo
    reinició el worker con un trozo corriendo, el trozo no terminó, nadie
    soltó el candado y el botón contestaba 409 sin nadie trabajando.

    Con esto cada trozo lo renueva al empezar, así que basta con que dure
    lo que tarda UN trozo más su espera en cola. Un trabajo vivo lo
    mantiene; uno muerto lo deja caer solo en minutos. `SET EX` sin `NX`:
    si el candado ya no estuviera (expiró justo antes), volver a ponerlo es
    lo correcto, porque el trozo que llama SÍ está corriendo.
    """
    cliente = _obtener_cliente()
    if cliente is None:
        return
    try:
        cliente.set(f"simdes:candado:{clave}", "1", ex=segundos)
    except Exception:  # noqa: BLE001
        log.debug("No se pudo renovar el candado %s", clave, exc_info=True)


def soltar(clave: str) -> None:
    """Libera antes de tiempo. Nunca falla hacia fuera."""
    cliente = _obtener_cliente()
    if cliente is None:
        return
    try:
        cliente.delete(f"simdes:candado:{clave}")
    except Exception:  # noqa: BLE001
        log.debug("No se pudo soltar el candado %s", clave, exc_info=True)
