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
    """Lee (o crea, en el piso base) el límite vigente de este motor."""
    from app import db
    from app.catalogo.models import MotorBusquedaEstado

    fila = db.session.get(MotorBusquedaEstado, motor)
    if fila is None:
        fila = MotorBusquedaEstado(motor=motor, limite_actual=_LIMITE_BASE.get(motor, 8))
        db.session.add(fila)
        db.session.commit()
    return fila.limite_actual


def _ajustar_limite(motor: str, *, exito: bool) -> None:
    """Sube de a poco tras un éxito, o parte a la mitad tras un
    rate-limit. Se llama UNA vez por intento real contra el motor, nunca
    por cada resultado."""
    from app import db
    from app.catalogo.models import MotorBusquedaEstado

    fila = db.session.get(MotorBusquedaEstado, motor)
    if fila is None:
        fila = MotorBusquedaEstado(motor=motor, limite_actual=_LIMITE_BASE.get(motor, 8))
        db.session.add(fila)

    techo = _LIMITE_TECHO.get(motor, 20)
    if exito:
        if fila.limite_actual < techo:
            fila.limite_actual = min(techo, fila.limite_actual + 1)
    else:
        fila.limite_actual = max(_LIMITE_PISO, fila.limite_actual // 2)
        logger.warning(
            "Motor '%s': rate-limit detectado, límite bajado a %s para el resto de la corrida",
            motor, fila.limite_actual,
        )
    db.session.commit()


def _buscar_duckduckgo(consulta: str, max_resultados: int) -> list[dict]:
    from ddgs import DDGS
    from ddgs.exceptions import DDGSException

    try:
        with DDGS() as buscador:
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
            timeout=15,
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
            timeout=15,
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
                timeout=15,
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
    return habilitados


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

    for motor in motores_habilitados():
        adaptador = _ADAPTADORES[motor]
        limite_motor = min(max_resultados_por_motor, _limite_actual(motor))
        try:
            resultados = adaptador(consulta, limite_motor)
            _ajustar_limite(motor, exito=True)
        except ErrorRateLimit as exc:
            logger.warning("Motor '%s' en rate-limit: %s", motor, exc)
            _ajustar_limite(motor, exito=False)
            continue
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
