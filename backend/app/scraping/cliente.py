"""Cliente HTTP para verificar precios en las páginas de proveedor del
catálogo (`Bomba.proveedor_url` / `PanelSolar.proveedor_url` /
`Controlador.proveedor_url`).

No es un scraper agresivo: la meta es preguntar "¿este producto sigue en
$X o bajó de precio?" una vez al día por producto, no extraer catálogos
completos. Con eso en mente:

- Respeta `robots.txt` del sitio (si el sitio lo prohíbe explícitamente
  para la ruta consultada, se omite esa URL — no se hace bypass).
- User-Agent realista de navegador (rotando entre un puñado conocido) en
  vez de "python-requests/x.y" — evita el bloqueo automático más básico
  sin falsificar identidad de forma engañosa (son navegadores genéricos
  reales, no se hacen pasar por un bot de buscador ni nada así).
- Una sola petición por producto, con una pausa aleatoria ANTES de cada
  petición (nunca ráfagas) — 1 verificación/día por producto es tráfico
  mínimo de por sí, el límite es para no golpear varios productos del
  mismo dominio en el mismo segundo.
- Reintento corto con backoff solo para errores de red/5xx — un 403/429
  o un bloqueo de la propia tienda se registra como fallo y se sigue con
  el siguiente producto, nunca se insiste contra un bloqueo activo.

Nota honesta sobre límites: sitios con protección anti-bot fuerte
(Amazon en particular usa detección de huella de navegador/JS challenges
que este cliente, basado en `requests`, no puede resolver) van a fallar
la mayoría de las veces — eso se refleja en `exito=False` en
`HistorialPrecio.error`, no se intenta evadir la protección.
"""

from __future__ import annotations

import logging
import random
import time
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import requests

logger = logging.getLogger(__name__)

# Navegadores de escritorio reales y comunes — no se rota a algo exótico
# ni se falsea como un crawler de buscador.
_USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0",
]

_TIMEOUT_S = 12
_DELAY_MIN_S = 2.0
_DELAY_MAX_S = 5.0
_MAX_REINTENTOS = 2

_robots_cache: dict[str, RobotFileParser] = {}


def _permitido_por_robots(url: str, user_agent: str) -> bool:
    dominio = urlparse(url)
    base = f"{dominio.scheme}://{dominio.netloc}"
    rp = _robots_cache.get(base)
    if rp is None:
        rp = RobotFileParser()
        rp.set_url(f"{base}/robots.txt")
        try:
            rp.read()
        except Exception:
            # Si no se puede leer robots.txt, no se asume permiso "por
            # defecto libre" ni se bloquea todo — se sigue con la
            # petición normal, es el comportamiento estándar cuando el
            # archivo no existe o no responde.
            rp = None
        _robots_cache[base] = rp
    if rp is None:
        return True
    try:
        return rp.can_fetch(user_agent, url)
    except Exception:
        return True


def obtener_html(url: str) -> tuple[str | None, str | None]:
    """Descarga el HTML de `url`. Devuelve (html, error) — uno de los dos
    siempre es None. Aplica la pausa aleatoria antes de la petición."""
    return _descargar(url, binario=False)


def obtener_bytes(url: str) -> tuple[bytes | None, str | None]:
    """Igual que `obtener_html` pero devuelve el archivo TAL CUAL, sin
    decodificar a texto.

    Hace falta para las fichas técnicas, que son PDFs: `resp.text` los
    decodifica con la codificación que detecte requests y eso corrompe un
    binario — pypdf luego falla con "Cannot find Root object in pdf"
    (comprobado en vivo con la ficha de Solarever). Mismas medidas de buen
    comportamiento que la otra: robots.txt, pausa y reintentos.
    """
    return _descargar(url, binario=True)


def _descargar(url: str, binario: bool):
    # `random` aquí es etiqueta de navegador y pausa entre peticiones, nunca
    # algo que necesite ser impredecible de verdad (token, contraseña,
    # nonce). Ninguno de los dos usos —este y el de abajo— es criptográfico.
    user_agent = random.choice(_USER_AGENTS)  # nosec B311

    if not _permitido_por_robots(url, user_agent):
        return None, "robots.txt de la tienda prohíbe consultar esta URL"

    time.sleep(random.uniform(_DELAY_MIN_S, _DELAY_MAX_S))  # nosec B311

    headers = {
        "User-Agent": user_agent,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "es-MX,es;q=0.9,en;q=0.5",
    }

    ultimo_error = None
    for intento in range(_MAX_REINTENTOS + 1):
        try:
            resp = requests.get(url, headers=headers, timeout=_TIMEOUT_S)
        except requests.RequestException as exc:
            ultimo_error = f"error de red: {exc}"
            time.sleep(2 ** intento)
            continue

        if resp.status_code == 200:
            return (resp.content if binario else resp.text), None
        if resp.status_code in (403, 429):
            # Bloqueo activo de la tienda — no se reintenta ni se
            # cambia de táctica para evadirlo, se registra y se pasa
            # al siguiente producto.
            return None, f"la tienda respondió {resp.status_code} (posible bloqueo anti-bot)"
        if 500 <= resp.status_code < 600:
            ultimo_error = f"la tienda respondió {resp.status_code}"
            time.sleep(2 ** intento)
            continue

        return None, f"la tienda respondió {resp.status_code}"

    return None, ultimo_error or "no se pudo obtener la página tras reintentos"
