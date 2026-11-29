"""Motores de búsqueda para el bot de candidatos — combinados, no uno solo.

DuckDuckGo (vía `ddgs`) era la única fuente: gratis, sin API key, pero un
motor chico con pocos resultados por consulta. Aquí se combinan hasta
CUATRO, cada uno opcional salvo DuckDuckGo:

  duckduckgo   siempre activo, la fuente original.
  searxng      autohospedado (docker-compose.yml), gratis, agrega VARIOS
               motores por debajo (Google, Bing, Brave, Qwant…) sin pedir
               API key — se activa solo con `SEARXNG_URL` configurada
               (por defecto la del contenedor, ver docker-compose.yml).
  brave        API oficial de Brave Search, capa gratuita (2000
               consultas/mes) — se activa con `BRAVE_SEARCH_API_KEY`.
  google_cse   Google Custom Search JSON API, capa gratuita (100
               consultas/día) — se activa con `GOOGLE_CSE_API_KEY` +
               `GOOGLE_CSE_CX`.

Un motor sin configurar simplemente NO participa — nada se rompe por no
tener las claves de Brave/Google (mismo patrón que
`app/scraping/mercadolibre.py` con ML_CLIENT_ID/SECRET).

Cada adaptador devuelve la MISMA forma que ya usa `ddgs`:
`[{"href": url, "title": texto}, ...]` — así `busqueda_abierta.py` no
necesita saber de cuál motor salió cada resultado.

── Backoff adaptativo, no un tope fijo adivinado ───────────────────────────

Subir mucho el volumen de consultas a un motor gratuito arriesga bloqueo
por exceso de peticiones; dejarlo bajo por seguridad deja candidatos sin
encontrar. En vez de fijar un número a mano (y no volver a tocarlo), cada
motor tiene un `MotorBusquedaEstado.limite_actual` (catalogo/models.py)
que se ajusta solo: un fallo de tipo rate-limit lo reduce a la mitad para
lo que quede de la corrida (y lo deja guardado para la próxima); una
corrida sin fallos lo sube de a poco, hasta el techo de este módulo. El
balance real lo encuentra el uso, no una suposición de antemano.
"""
from __future__ import annotations

import logging
import os
import re

from celery.exceptions import SoftTimeLimitExceeded

logger = logging.getLogger(__name__)

# Punto de partida y techo por motor. El de partida es deliberadamente
# conservador — el backoff lo sube solo si no hay fallos, así que empezar
# alto arriesgaría el bloqueo que todo este mecanismo existe para evitar.
_LIMITE_BASE = {"duckduckgo": 8, "searxng": 10, "brave": 10, "google_cse": 10}
_LIMITE_TECHO = {"duckduckgo": 20, "searxng": 25, "brave": 20, "google_cse": 20}
_LIMITE_PISO = 2


class ErrorRateLimit(Exception):
    """Un motor respondió con una señal de "estás pidiendo demasiado" (429,
    bloqueo temporal, límite de cuota) — distinto de un fallo de red
    cualquiera, que no dice nada sobre CUÁNTO se le puede pedir."""


def _limite_actual(motor: str) -> int:
    """Lee (o crea, en el piso base) el límite vigente de este motor.

    UPSERT atómico (`INSERT ... ON CONFLICT DO NOTHING`) y no
    `get()`+`add()`+`commit()`: con varias búsquedas encoladas a la vez
    (ver §"¿está validado buscar en simultáneo?"), dos tareas podían leer
    "no existe" al mismo tiempo e intentar crear la fila las dos, y la
    segunda reventaba con una violación de la clave primaria. Aquí Postgres
    serializa las dos bajo el bloqueo de la fila, así que no hay ventana.
    """
    from sqlalchemy.dialects.postgresql import insert as pg_insert

    from app import db
    from app.catalogo.models import MotorBusquedaEstado

    tabla = MotorBusquedaEstado.__table__
    stmt = pg_insert(tabla).values(
        motor=motor, limite_actual=_LIMITE_BASE.get(motor, 8),
    ).on_conflict_do_nothing(index_elements=["motor"])
    db.session.execute(stmt)
    db.session.commit()
    return db.session.get(MotorBusquedaEstado, motor).limite_actual


def _ajustar_limite(motor: str, *, exito: bool) -> None:
    """Sube de a poco tras un éxito, o parte a la mitad tras un
    rate-limit. Se llama UNA vez por intento real contra el motor, nunca
    por cada resultado.

    Antes era leer la fila en Python, sumar/dividir, y guardar — un
    léase-modifique-escriba clásico. Con dos búsquedas pegándole al MISMO
    motor a la vez (validado: dos productos distintos SÍ corren en
    paralelo, hasta 8 a la vez), las dos podían leer el mismo valor de
    partida y la segunda escritura pisaba a la primera sin que ninguna
    reventara — un ajuste que simplemente desaparecía, sin error que lo
    delatara.
    Ahora el cálculo entero (el `LEAST`/`GREATEST` y la suma) va DENTRO del
    UPDATE, que Postgres ejecuta bajo el bloqueo de esa fila: la segunda
    transacción espera a que la primera termine y parte de su resultado,
    no del valor viejo. `ON CONFLICT DO UPDATE` cubre además la creación de
    la fila la primera vez, con la misma atomicidad que ya tiene
    `_limite_actual`.
    """
    from sqlalchemy import case
    from sqlalchemy.dialects.postgresql import insert as pg_insert

    from app import db
    from app.catalogo.models import MotorBusquedaEstado

    tabla = MotorBusquedaEstado.__table__
    base = _LIMITE_BASE.get(motor, 8)
    techo = _LIMITE_TECHO.get(motor, 20)

    if exito:
        # Sube de a uno, sin pasar el techo.
        nuevo_valor = case(
            (tabla.c.limite_actual < techo, tabla.c.limite_actual + 1),
            else_=tabla.c.limite_actual,
        )
        # Y lo mismo si la fila se está CREANDO ahora mismo: el código
        # anterior armaba la fila en memoria con el base y LUEGO le
        # aplicaba el ajuste sobre ese mismo objeto, antes de guardar — o
        # sea que el primer éxito de un motor nuevo también contaba.
        # Insertar el base a secas aquí perdería justo ese primer ajuste
        # (medido: 60 éxitos concurrentes sobre un motor nuevo daban 59).
        valor_si_nuevo = min(techo, base + 1)
    else:
        nuevo_valor = case(
            (tabla.c.limite_actual // 2 > _LIMITE_PISO, tabla.c.limite_actual // 2),
            else_=_LIMITE_PISO,
        )
        valor_si_nuevo = max(_LIMITE_PISO, base // 2)

    stmt = pg_insert(tabla).values(motor=motor, limite_actual=valor_si_nuevo)
    stmt = stmt.on_conflict_do_update(
        index_elements=["motor"],
        set_={"limite_actual": nuevo_valor, "actualizado_en": db.func.now()},
    ).returning(tabla.c.limite_actual)
    resultado = db.session.execute(stmt).scalar_one()
    db.session.commit()

    if not exito:
        logger.warning(
            "Motor '%s': rate-limit detectado, límite bajado a %s para el resto de la corrida",
            motor, resultado,
        )


# Mismo tope para todos los motores: ninguna consulta a un buscador debería
# tardar más que abrir la página del producto (`cliente._TIMEOUT_S`, 12 s).
_TIMEOUT_MOTOR_S = 15


def _buscar_duckduckgo(consulta: str, max_resultados: int) -> list[dict]:
    from ddgs import DDGS
    from ddgs.exceptions import DDGSException

    # El timeout se pasa EXPLÍCITO aunque la librería traiga uno por
    # omisión: es por petición, no total, y `ddgs` consulta varios backends
    # propios (Wikipedia, Brave, Google) por cada búsqueda. Una de esas se
    # quedó leyendo para siempre y colgó la tarea entera 20 minutos. Esto
    # acota cada salto; el tope de la búsqueda completa es el
    # `soft_time_limit` de la tarea (app/tasks.py), que es quien de verdad
    # garantiza que termine.
    try:
        with DDGS(timeout=_TIMEOUT_MOTOR_S) as buscador:
            resultados = buscador.text(consulta, region="mx-es", max_results=max_resultados)
        return [{"href": r.get("href"), "title": r.get("title") or ""} for r in resultados if r.get("href")]
    except DDGSException as exc:
        mensaje = str(exc).lower()
        if "ratelimit" in mensaje or "429" in mensaje or "202" in mensaje:
            raise ErrorRateLimit(str(exc)) from exc
        logger.warning("DuckDuckGo: búsqueda '%s' falló: %s", consulta, exc)
        return []


def _buscar_searxng(consulta: str, max_resultados: int) -> list[dict]:
    url_base = os.getenv("SEARXNG_URL")
    if not url_base:
        return []
    import requests

    try:
        resp = requests.get(
            f"{url_base.rstrip('/')}/search",
            params={"q": consulta, "format": "json", "language": "es"},
            timeout=_TIMEOUT_MOTOR_S,
        )
    except requests.RequestException as exc:
        # El contenedor puede no estar levantado todavía (o nunca, en un
        # entorno que no lo desplegó) — se salta este motor, no se rompe
        # la búsqueda entera por él.
        logger.info("SearXNG no disponible (%s), se omite este motor", exc)
        return []

    if resp.status_code == 429:
        raise ErrorRateLimit(f"SearXNG respondió 429 para '{consulta}'")
    if resp.status_code != 200:
        logger.warning("SearXNG respondió %s para '%s'", resp.status_code, consulta)
        return []

    try:
        datos = resp.json()
    except ValueError:
        return []
    resultados = datos.get("results") or []
    if not resultados and datos.get("unresponsive_engines"):
        # SearXNG contesta 200 pero sin nada: sus motores lo bloquearon (CAPTCHA, 429, 403) y los apartó un rato.
        _BLOQUEADOS.extend(str(e[0]) for e in datos["unresponsive_engines"] if e)
        logger.warning("SearXNG sin resultados, motores bloqueados: %s", datos["unresponsive_engines"])
    return [
        {"href": r.get("url"), "title": r.get("title") or ""}
        for r in resultados[:max_resultados] if r.get("url")
    ]


def _buscar_brave(consulta: str, max_resultados: int) -> list[dict]:
    clave = os.getenv("BRAVE_SEARCH_API_KEY")
    if not clave:
        return []
    import requests

    try:
        resp = requests.get(
            "https://api.search.brave.com/res/v1/web/search",
            params={"q": consulta, "count": min(max_resultados, 20), "country": "MX", "search_lang": "es"},
            headers={"Accept": "application/json", "X-Subscription-Token": clave},
            timeout=_TIMEOUT_MOTOR_S,
        )
    except requests.RequestException as exc:
        logger.warning("Brave Search: error de red (%s)", exc)
        return []

    if resp.status_code == 429:
        raise ErrorRateLimit(f"Brave Search respondió 429 para '{consulta}'")
    if resp.status_code != 200:
        logger.warning("Brave Search respondió %s para '%s'", resp.status_code, consulta)
        return []

    datos = resp.json()
    resultados = (datos.get("web") or {}).get("results") or []
    return [
        {"href": r.get("url"), "title": r.get("title") or ""}
        for r in resultados[:max_resultados] if r.get("url")
    ]


def _buscar_google_cse(consulta: str, max_resultados: int) -> list[dict]:
    clave = os.getenv("GOOGLE_CSE_API_KEY")
    cx = os.getenv("GOOGLE_CSE_CX")
    if not clave or not cx:
        return []
    import requests

    try:
        # La API solo da hasta 10 por página — se pagina si se pide más,
        # acotado a 2 páginas (20) para no gastar de golpe la cuota diaria
        # gratuita de 100 consultas.
        resultados: list[dict] = []
        for inicio in (1, 11):
            if len(resultados) >= max_resultados or inicio > 11:
                break
            resp = requests.get(
                "https://www.googleapis.com/customsearch/v1",
                params={"key": clave, "cx": cx, "q": consulta, "gl": "mx", "lr": "lang_es", "start": inicio},
                timeout=_TIMEOUT_MOTOR_S,
            )
            if resp.status_code == 429:
                raise ErrorRateLimit(f"Google CSE respondió 429 para '{consulta}'")
            if resp.status_code != 200:
                logger.warning("Google CSE respondió %s para '%s'", resp.status_code, consulta)
                break
            datos = resp.json()
            items = datos.get("items") or []
            resultados.extend(
                {"href": it.get("link"), "title": it.get("title") or ""}
                for it in items if it.get("link")
            )
            if len(items) < 10:
                break  # última página
        return resultados[:max_resultados]
    except requests.RequestException as exc:
        logger.warning("Google CSE: error de red (%s)", exc)
        return []


_ADAPTADORES = {
    "duckduckgo": _buscar_duckduckgo,
    "searxng": _buscar_searxng,
    "brave": _buscar_brave,
    "google_cse": _buscar_google_cse,
}


def motores_habilitados() -> list[str]:
    """Cuáles de los cuatro tienen lo que necesitan para participar hoy.
    DuckDuckGo siempre; los demás, solo si su clave/URL está configurada."""
    habilitados = ["duckduckgo"]
    if os.getenv("SEARXNG_URL"):
        habilitados.append("searxng")
    if os.getenv("BRAVE_SEARCH_API_KEY"):
        habilitados.append("brave")
    if os.getenv("GOOGLE_CSE_API_KEY") and os.getenv("GOOGLE_CSE_CX"):
        habilitados.append("google_cse")
    # `MOTORES_DESACTIVADOS=duckduckgo`: desde el servidor DuckDuckGo agota su tiempo en cada
    # consulta (bloquea IP de centro de datos) y hacía que un producto tardara minutos.
    fuera = {m.strip() for m in os.getenv("MOTORES_DESACTIVADOS", "").split(",") if m.strip()}
    return [m for m in habilitados if m not in fuera] or habilitados


# Motores que en la ÚLTIMA búsqueda de este proceso no respondieron por bloqueo (rate-limit, CAPTCHA, acceso
# negado). Con cero resultados y motores bloqueados, «no encontré nada» sería mentira: no se pudo buscar.
# Un proceso de Celery hace una tarea a la vez, así que basta una lista por proceso.
_BLOQUEADOS: list[str] = []


def bloqueados() -> list[str]:
    """Los motores que la última búsqueda encontró bloqueados (vacío si todos respondieron)."""
    return list(_BLOQUEADOS)


def buscar_multi_motor(consulta: str, max_resultados_por_motor: int = 8) -> list[dict]:
    """Consulta TODOS los motores habilitados y combina los resultados,
    deduplicados por URL (se conserva el primero — el orden de
    `motores_habilitados()` es también el de prioridad).

    `max_resultados_por_motor` es un TECHO deseado; el límite real por
    motor es `min(max_resultados_por_motor, límite_actual_del_motor)` —
    el backoff adaptativo nunca deja pedir más de lo que ese motor
    demostró tolerar.
    """
    vistos: set[str] = set()
    combinados: list[dict] = []
    _BLOQUEADOS.clear()

    for motor in motores_habilitados():
        adaptador = _ADAPTADORES[motor]
        limite_motor = min(max_resultados_por_motor, _limite_actual(motor))
        try:
            resultados = adaptador(consulta, limite_motor)
            _ajustar_limite(motor, exito=True)
        except ErrorRateLimit as exc:
            logger.warning("Motor '%s' en rate-limit: %s", motor, exc)
            _ajustar_limite(motor, exito=False)
            _BLOQUEADOS.append(motor)
            continue
        except SoftTimeLimitExceeded:
            raise
        except Exception as exc:  # noqa: BLE001 — un motor caído no debe tumbar a los demás
            logger.warning("Motor '%s' falló de forma inesperada: %s", motor, exc)
            continue

        for r in resultados:
            href = r.get("href")
            if not href or href in vistos:
                continue
            vistos.add(href)
            combinados.append(r)

    return combinados
