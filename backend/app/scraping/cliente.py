"""Cliente HTTP para verificar precios en las páginas de proveedor del
catálogo (`Bomba.proveedor_url` / `PanelSolar.proveedor_url` /
`Controlador.proveedor_url`).

No es un scraper agresivo: la meta es preguntar "¿este producto sigue en
$X o bajó de precio?" una vez al día por producto, no extraer catálogos
completos. Con eso en mente:

- Respeta `robots.txt` del sitio según RFC 9309 (si el sitio lo prohíbe
  explícitamente para la ruta consultada, se omite esa URL — no se hace
  bypass). Un 4xx en robots.txt (401, 403, 404…) significa "sin
  restricciones": la stdlib lo trataba como "todo prohibido" y dejaba fuera
  fichas en CDN que nadie había restringido.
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

import ipaddress
import logging
import random
import re
import socket
import time
from urllib.parse import urljoin, urlparse

import requests
from celery.exceptions import SoftTimeLimitExceeded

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

# (conexión, lectura). La lectura es el SILENCIO entre bytes, no la duración
# total: una tienda lenta pero viva que sigue mandando datos se espera. No
# hay tope de tiempo por página a propósito; lo que corta una corrida es el
# presupuesto de quien llama (`sin_tiempo`) y, al final, Celery.
_TIMEOUT_S = (10, 30)
_DELAY_MIN_S = 2.0
_DELAY_MAX_S = 5.0
_MAX_REINTENTOS = 2
_MAX_SALTOS = 5

# Tope de memoria por descarga: una página HTML nunca pesa esto; un PDF de
# ficha rara vez. Quien necesite otro (la capacidad medida por el servidor)
# lo pasa en `bytes_max`.
BYTES_MAX_HTML = 15 * 1024 * 1024
BYTES_MAX_PDF = 40 * 1024 * 1024

# RFC 9309: el parser debe leer al menos 500 KiB de robots.txt.
_ROBOTS_BYTES_MAX = 512 * 1024
_ROBOTS_TTL_OK_S = 24 * 3600     # 2xx o 4xx: respuesta definitiva
_ROBOTS_TTL_FALLO_S = 300        # 5xx o red caída: se vuelve a mirar pronto

# Prefijos de los mensajes de error que `_descargar` devuelve: quien llama
# los usa (`motivo_de_error`) para decirle a la bitácora por qué se descartó.
_ERR_BLOQUEO = "posible bloqueo anti-bot"
_ERR_PESADO = "el archivo pesa más de"
_ERR_ROBOTS = "robots.txt de la tienda prohíbe"


def es_bloqueo(error: str | None) -> bool:
    return bool(error) and _ERR_BLOQUEO in error


def es_pesado(error: str | None) -> bool:
    return bool(error) and error.startswith(_ERR_PESADO)


def motivo_de_error(error: str | None) -> str:
    """El motivo de descarte de la bitácora que corresponde a este error."""
    if es_bloqueo(error):
        return "bloqueada"
    if es_pesado(error):
        return "muy_pesado"
    return "no_abrio"


class _Prohibido(Exception):
    """El destino no se debe abrir (no público o robots lo prohíbe): no se
    reintenta, no es un fallo de red."""


# ── Destinos permitidos ──────────────────────────────────────────────────
#
# Las URLs que se abren salen de buscadores y de enlaces de páginas ajenas:
# no son de fiar. El worker comparte red con la base de datos y Redis, así
# que un resultado que apunte a `http://redis:6379` o a 169.254.169.254
# (metadatos de la nube) no se abre. Se comprueba cada salto de redirección.
# ponytail: la IP se resuelve aquí y otra vez en requests; un DNS que cambie
# entre las dos (rebinding) la esquiva — fijar la IP si esto se expone más.

def _destino_publico(url: str) -> bool:
    partes = urlparse(url)
    if partes.scheme not in ("http", "https") or not partes.hostname:
        return False
    try:
        infos = socket.getaddrinfo(partes.hostname, None)
    except socket.gaierror:
        return True  # no resuelve: la petición fallará sola, no hay a dónde ir
    for info in infos:
        try:
            if not ipaddress.ip_address(info[4][0].split("%")[0]).is_global:
                return False
        except ValueError:
            return False
    return True


# ── robots.txt (RFC 9309) ────────────────────────────────────────────────
#
# La stdlib (`RobotFileParser`) no sirve aquí por tres cosas: marca "todo
# prohibido" ante un 401/403, elige la PRIMERA regla que coincide (con
# `Allow: /` seguido de `Disallow: /carrito` deja pasar el carrito) y no
# entiende comodines (`Disallow: /*?order=`). El RFC dice: 4xx = sin
# restricciones, gana la regla MÁS LARGA y, a igual largo, `Allow`.

_robots_cache: dict[str, tuple[list | None, float]] = {}


def _parsear_robots(texto: str) -> list[tuple[list[str], list[tuple[bool, str]]]]:
    """[(agentes, [(permite, patrón), ...]), ...] — un grupo por bloque."""
    grupos, agentes, reglas, en_reglas = [], [], [], False
    for linea in texto.splitlines():
        linea = linea.split("#", 1)[0].strip()
        if ":" not in linea:
            continue
        campo, valor = (p.strip() for p in linea.split(":", 1))
        campo = campo.lower()
        if campo == "user-agent":
            if en_reglas:
                grupos.append((agentes, reglas))
                agentes, reglas, en_reglas = [], [], False
            agentes.append(valor.lower())
        elif campo in ("allow", "disallow"):
            en_reglas = True
            if agentes and valor:  # "Disallow:" vacío no prohíbe nada
                reglas.append((campo == "allow", valor))
    if agentes:
        grupos.append((agentes, reglas))
    return grupos


def _coincide(patron: str, ruta: str) -> bool:
    rx = re.escape(patron).replace(r"\*", ".*")
    if rx.endswith(r"\$"):
        rx = rx[:-2] + "$"
    return re.match(rx, ruta) is not None


def _robots_permite(grupos: list, user_agent: str, url: str) -> bool:
    producto = user_agent.split("/", 1)[0].strip().lower()
    propios = [g for g in grupos if producto in g[0]]
    elegidos = propios or [g for g in grupos if "*" in g[0]]
    partes = urlparse(url)
    ruta = (partes.path or "/") + (f"?{partes.query}" if partes.query else "")
    mejor_largo, permite = -1, True
    for _agentes, reglas in elegidos:
        for allow, patron in reglas:
            if _coincide(patron, ruta) and (len(patron) > mejor_largo or
                                            (len(patron) == mejor_largo and allow)):
                mejor_largo, permite = len(patron), allow
    return permite


def _permitido_por_robots(url: str, user_agent: str) -> bool:
    partes = urlparse(url)
    base = f"{partes.scheme}://{partes.netloc}"
    guardado = _robots_cache.get(base)
    if guardado is None or guardado[1] <= time.monotonic():
        grupos, ttl = None, _ROBOTS_TTL_FALLO_S
        try:
            resp = _pedir(f"{base}/robots.txt", {"User-Agent": user_agent}, user_agent,
                          revisar_robots=False)
            if 200 <= resp.status_code < 300:
                contenido, _ = _leer(resp, _ROBOTS_BYTES_MAX, recortar=True)
                grupos = _parsear_robots((contenido or b"").decode("utf-8", errors="replace"))
                ttl = _ROBOTS_TTL_OK_S
            elif 400 <= resp.status_code < 500:
                ttl = _ROBOTS_TTL_OK_S  # RFC 9309: sin archivo (o sin acceso) = sin restricciones
            resp.close()
        except SoftTimeLimitExceeded:
            raise
        except Exception:
            # 5xx o red caída: se sigue con la petición normal (comportamiento
            # de siempre), pero con caché corta para volver a mirar pronto.
            grupos, ttl = None, _ROBOTS_TTL_FALLO_S
        guardado = (grupos, time.monotonic() + ttl)
        _robots_cache[base] = guardado
    grupos = guardado[0]
    if grupos is None:
        return True
    try:
        return _robots_permite(grupos, user_agent, url)
    except SoftTimeLimitExceeded:
        raise
    except Exception:
        return True


# ── Peticiones ───────────────────────────────────────────────────────────

_ultima_peticion: dict[str, float] = {}


def _pausa_por_dominio(host: str) -> None:
    """La pausa aleatoria de cortesía, pero solo entre peticiones al MISMO
    dominio: dormir entre dominios distintos no protege a nadie."""
    # `random` es pausa entre peticiones, nunca algo criptográfico.
    espera = random.uniform(_DELAY_MIN_S, _DELAY_MAX_S)  # nosec B311
    previa = _ultima_peticion.get(host)
    if previa is not None:
        faltan = espera - (time.monotonic() - previa)
        if faltan > 0:
            time.sleep(faltan)
    _ultima_peticion[host] = time.monotonic()


def _pedir(url: str, headers: dict, user_agent: str, *, revisar_robots: bool = True):
    """GET en stream que sigue las redirecciones a mano: cada salto pasa por
    la comprobación de destino público y, si cambia de dominio, por robots."""
    for salto in range(_MAX_SALTOS + 1):
        if not _destino_publico(url):
            raise _Prohibido("la dirección apunta a una red no pública")
        if salto and revisar_robots and not _permitido_por_robots(url, user_agent):
            raise _Prohibido(f"{_ERR_ROBOTS} seguir la redirección")
        resp = requests.get(url, headers=headers, timeout=_TIMEOUT_S, stream=True,
                            allow_redirects=False)
        if resp.is_redirect:
            url = urljoin(url, resp.headers["Location"])
            resp.close()
            continue
        return resp
    raise requests.TooManyRedirects("demasiadas redirecciones")


def _leer(resp, tope: int, recortar: bool = False) -> tuple[bytes | None, str | None]:
    """El cuerpo de `resp` hasta `tope` bytes, sin tenerlo entero en memoria
    antes de saber si cabe. Pasado el tope: se descarta (o se recorta, para
    robots.txt, que el RFC permite leer a medias)."""
    largo = resp.headers.get("Content-Length", "")
    if not recortar and largo.isdigit() and int(largo) > tope:
        return None, f"{_ERR_PESADO} {tope // (1024 * 1024)} MB que se aceptan descargar"
    partes, total = [], 0
    for trozo in resp.iter_content(65536):
        total += len(trozo)
        if total > tope:
            if recortar:
                partes.append(trozo[:len(trozo) - (total - tope)])
                break
            return None, f"{_ERR_PESADO} {tope // (1024 * 1024)} MB que se aceptan descargar"
        partes.append(trozo)
    return b"".join(partes), None


def _a_texto(contenido: bytes, resp) -> str:
    """Bytes → texto con la codificación que declare la respuesta; sin
    declarar, UTF-8 y, si no cuadra, la que detecte charset-normalizer."""
    tipo = resp.headers.get("Content-Type", "")
    declarada = resp.encoding if "charset=" in tipo.lower() else None
    try:
        return contenido.decode(declarada or "utf-8")
    except (UnicodeDecodeError, LookupError):
        from charset_normalizer import from_bytes
        mejor = from_bytes(contenido).best()
        return contenido.decode(mejor.encoding if mejor else "latin-1", errors="replace")


def obtener_html(url: str, bytes_max: int = BYTES_MAX_HTML) -> tuple[str | None, str | None]:
    """Descarga el HTML de `url`. Devuelve (html, error) — uno de los dos
    siempre es None. Aplica la pausa aleatoria antes de la petición."""
    return _descargar(url, binario=False, bytes_max=bytes_max)


def obtener_bytes(url: str, bytes_max: int = BYTES_MAX_PDF) -> tuple[bytes | None, str | None]:
    """Igual que `obtener_html` pero devuelve el archivo TAL CUAL, sin
    decodificar a texto.

    Hace falta para las fichas técnicas, que son PDFs: `resp.text` los
    decodifica con la codificación que detecte requests y eso corrompe un
    binario — pypdf luego falla con "Cannot find Root object in pdf"
    (comprobado en vivo con la ficha de Solarever). Mismas medidas de buen
    comportamiento que la otra: robots.txt, pausa y reintentos.

    `bytes_max`: tope de memoria; un archivo más grande se descarta y el
    error lo dice (`es_pesado`).
    """
    return _descargar(url, binario=True, bytes_max=bytes_max)


def _descargar(url: str, binario: bool, bytes_max: int):
    # `random` aquí es etiqueta de navegador y pausa entre peticiones, nunca
    # algo que necesite ser impredecible de verdad (token, contraseña,
    # nonce). Ninguno de los dos usos —este y el de la pausa— es criptográfico.
    user_agent = random.choice(_USER_AGENTS)  # nosec B311

    if not _permitido_por_robots(url, user_agent):
        return None, f"{_ERR_ROBOTS} consultar esta URL"

    _pausa_por_dominio(urlparse(url).netloc)

    headers = {
        "User-Agent": user_agent,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "es-MX,es;q=0.9,en;q=0.5",
    }

    ultimo_error = None
    for intento in range(_MAX_REINTENTOS + 1):
        try:
            resp = _pedir(url, headers, user_agent)
        except _Prohibido as exc:
            return None, str(exc)
        except requests.RequestException as exc:
            ultimo_error = f"error de red: {exc}"
            time.sleep(2 ** intento)
            continue

        try:
            if resp.status_code == 200:
                try:
                    contenido, error = _leer(resp, bytes_max)
                except requests.RequestException as exc:
                    ultimo_error = f"error de red: {exc}"
                    time.sleep(2 ** intento)
                    continue
                if contenido is None:
                    return None, error
                return (contenido if binario else _a_texto(contenido, resp)), None
            if resp.status_code in (403, 429):
                # Bloqueo activo de la tienda — no se reintenta ni se
                # cambia de táctica para evadirlo, se registra y se pasa
                # al siguiente producto.
                return None, f"la tienda respondió {resp.status_code} ({_ERR_BLOQUEO})"
            if 500 <= resp.status_code < 600:
                ultimo_error = f"la tienda respondió {resp.status_code}"
                time.sleep(2 ** intento)
                continue
            return None, f"la tienda respondió {resp.status_code}"
        finally:
            resp.close()

    return None, ultimo_error or "no se pudo obtener la página tras reintentos"
