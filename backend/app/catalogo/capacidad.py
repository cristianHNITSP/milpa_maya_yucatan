"""Cuánto puede pedirle el bot de tiendas al servidor AHORA.

Antes eran números fijos (8 resultados por motor, 12 productos por listado,
110 s de presupuesto...) que alguien tenía que ajustar a mano cada vez que el
servidor cambiaba. Aquí salen de lo que el servidor tiene libre en este
momento, medido en vivo:

* memoria disponible (cgroup v2 del contenedor; `MemAvailable` de
  /proc/meminfo cuando el contenedor no tiene tope),
* carga (`os.getloadavg()` entre núcleos),
* segundos por página de las últimas corridas (promedio móvil en Redis, que
  actualiza `tasks._descubrir_candidatos_nuevos`),
* tareas esperando en la cola del broker: el worker tiene pocos huecos y
  comparte cola con los PDF de los usuarios; si hay algo esperando, el bot
  no se queda con un hueco por minutos (holgura 0 = presupuesto apretado).
  Como el re-encolado manda el trozo siguiente al final de la cola, lo que
  esperaba pasa primero.

De las señales sale UNA holgura entre 0 y 1 (la más apretada manda) y todo se
interpola entre el valor de «servidor apretado» (los de siempre: 8/12/30) y
el de «servidor holgado». Las reglas son monótonas: más holgura nunca baja un
límite. La memoria además manda sobre el tamaño de PDF.

ponytail: heurística de tres señales y una rampa lineal por señal. El
techo es lo que se cree que aguanta un nodo pequeño (no se midió contra un
nodo grande) y `memory.current` cuenta caché de archivos como usada, así que
la memoria sale un poco pesimista. La cola solo ve lo que sigue en el
broker: con el prefetch de Celery, un mensaje ya reservado por el worker no
cuenta (no se mide qué tarea ocupa el otro hueco; `inspect` es caro). Si
hace falta afinar, se cambia la rampa
de la señal, no el código que llama.
"""
from __future__ import annotations

import logging
import os
from pathlib import Path

log = logging.getLogger(__name__)

MB = 1024 * 1024

# (apretado, holgado) de cada límite. «Apretado» son los valores que el bot
# ya usaba antes de que esto existiera.
_RESULTADOS_POR_MOTOR = (8, 20)
_PRODUCTOS_POR_LISTADO = (12, 30)
_CANDIDATOS_POR_TIPO = (30, 60)
_TIENDAS_POR_PRODUCTO = (3, 10)
_PDFS_POR_PRODUCTO = (4, 8)
_BYTES_PDF = (5 * MB, 25 * MB)
# Un paso de búsqueda se corta solo al llegar aquí y la tarea se re-encola
# (ver tasks.buscar_categoria_paso): lo holgado puede trabajar más de una
# vez seguida, lo apretado devuelve el hilo pronto.
_SEGUNDOS_PRESUPUESTO = (110, 420)

# Una página de PDF cargada por pypdf ocupa del orden de 20 veces su tamaño
# en memoria; el PDF más grande que se acepta es lo que quepa en esa cuenta.
_RAM_POR_BYTE_PDF = 20

_K_SEG_PAGINA = "simdes:capacidad:seg-pagina"
_PESO_NUEVO = 0.2  # promedio móvil exponencial


def _rampa(x: float | None, malo: float, bueno: float) -> float | None:
    """0 en `malo`, 1 en `bueno`, recta entre medias. `None` = sin dato."""
    if x is None:
        return None
    return min(1.0, max(0.0, (x - malo) / (bueno - malo)))


def _interpola(par: tuple[int, int], holgura: float) -> int:
    return round(par[0] + (par[1] - par[0]) * holgura)


# ── Lo que se mide ───────────────────────────────────────────────────────

def _memoria(cgroup: str = "/sys/fs/cgroup",
             meminfo: str = "/proc/meminfo") -> tuple[int, int] | None:
    """`(libre, total)` en bytes, o `None` si no se pudo leer nada."""
    libre = total = None
    try:
        kb = {}
        for linea in Path(meminfo).read_text().splitlines():
            clave, _, resto = linea.partition(":")
            kb[clave] = int(resto.split()[0]) * 1024
        libre, total = kb.get("MemAvailable"), kb.get("MemTotal")
    except Exception:  # noqa: BLE001
        log.debug("No se pudo leer %s", meminfo, exc_info=True)
    try:
        tope = Path(cgroup, "memory.max").read_text().strip()
        if tope != "max":  # «max» = sin tope: manda la memoria de la máquina
            tope = int(tope)
            usada = int(Path(cgroup, "memory.current").read_text().strip())
            libre = min(libre, tope - usada) if libre is not None else tope - usada
            total = min(total, tope) if total is not None else tope
    except Exception:  # noqa: BLE001 — sin cgroup v2 se queda con /proc/meminfo
        log.debug("No se pudo leer el cgroup", exc_info=True)
    if libre is None or not total:
        return None
    return max(libre, 0), total


def _carga() -> float | None:
    """Carga de 1 minuto por núcleo (1.0 = todos los núcleos ocupados)."""
    try:
        return os.getloadavg()[0] / (os.cpu_count() or 1)
    except Exception:  # noqa: BLE001
        return None


def _cliente():
    from app.common.eventos import _obtener_cliente
    return _obtener_cliente()


def en_cola() -> int | None:
    """Mensajes esperando en la cola por omisión de Celery (LLEN), o `None`
    si no se pudo mirar. Se lee del MISMO broker y con el nombre que usa la app."""
    try:
        import redis

        from app.tasks import REDIS_URL, celery_app
        cola = celery_app.conf.task_default_queue or "celery"
        return int(redis.from_url(REDIS_URL, socket_timeout=1).llen(cola))
    except Exception:  # noqa: BLE001
        log.debug("No se pudo mirar la cola del broker", exc_info=True)
        return None


def segundos_por_pagina() -> float | None:
    cliente = _cliente()
    if cliente is None:
        return None
    try:
        crudo = cliente.get(_K_SEG_PAGINA)
        return float(crudo) if crudo else None
    except Exception:  # noqa: BLE001
        return None


def anotar_corrida(segundos: float, paginas: int) -> None:
    """Suma una corrida al promedio móvil de segundos por página. Con menos
    de 3 páginas no hay muestra que valga."""
    if paginas < 3 or segundos <= 0:
        return
    cliente = _cliente()
    if cliente is None:
        return
    try:
        nuevo = segundos / paginas
        previo = segundos_por_pagina()
        if previo is not None:
            nuevo = previo * (1 - _PESO_NUEVO) + nuevo * _PESO_NUEVO
        cliente.set(_K_SEG_PAGINA, f"{nuevo:.3f}", ex=30 * 24 * 3600)
    except Exception:  # noqa: BLE001 — la medición nunca tumba la búsqueda
        log.debug("No se pudo anotar la velocidad de las páginas", exc_info=True)


# ── Las reglas ───────────────────────────────────────────────────────────

def capacidad_para(memoria: tuple[int, int] | None, carga: float | None,
                   seg_por_pagina: float | None, cola: int | None = None) -> dict:
    """Las reglas puras (sin leer nada): lo que se mide entra como argumento."""
    libre = memoria[0] if memoria else None
    fraccion = (memoria[0] / memoria[1]) if memoria else None
    señales = [
        # Menos de 15 % (o de 256 MB) libres = apretado; más de la mitad
        # (y de 1 GB) = holgado.
        _rampa(fraccion, 0.15, 0.5),
        _rampa(libre, 256 * MB, 1024 * MB),
        # Un núcleo ocupado de más ya es apretado; a media carga, holgado.
        None if carga is None else 1 - _rampa(carga, 0.5, 1.0),
        # Páginas que tardan 15 s o más = apretado; 3 s o menos = holgado.
        None if seg_por_pagina is None else 1 - _rampa(seg_por_pagina, 3, 15),
        # Algo esperando hueco en el worker (un PDF de un usuario): apretado.
        None if cola is None else (0.0 if cola > 0 else 1.0),
    ]
    conocidas = [s for s in señales if s is not None]
    # Sin ninguna medida no hay motivo para subir nada.
    holgura = min(conocidas) if conocidas else 0.0

    bytes_pdf = _interpola(_BYTES_PDF, holgura)
    if libre is not None:  # la memoria manda
        bytes_pdf = min(bytes_pdf, libre // _RAM_POR_BYTE_PDF)
    return {
        "resultados_por_motor": _interpola(_RESULTADOS_POR_MOTOR, holgura),
        "productos_por_listado": _interpola(_PRODUCTOS_POR_LISTADO, holgura),
        "candidatos_por_tipo": _interpola(_CANDIDATOS_POR_TIPO, holgura),
        "tiendas_por_producto": _interpola(_TIENDAS_POR_PRODUCTO, holgura),
        "pdfs_por_producto": _interpola(_PDFS_POR_PRODUCTO, holgura),
        "bytes_max_pdf": max(bytes_pdf, 1 * MB),
        "segundos_presupuesto": _interpola(_SEGUNDOS_PRESUPUESTO, holgura),
        "holgura": round(holgura, 3),
    }


def capacidad_actual() -> dict:
    """Lo que el servidor aguanta ahora mismo. Nunca lanza: lo que no se
    pueda medir cuenta como apretado."""
    try:
        return capacidad_para(_memoria(), _carga(), segundos_por_pagina(), en_cola())
    except Exception:  # noqa: BLE001
        log.exception("No se pudo medir la capacidad; se usan los límites de siempre")
        return capacidad_para(None, None, None)
