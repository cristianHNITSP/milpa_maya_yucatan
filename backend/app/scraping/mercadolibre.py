"""Cliente de la API OFICIAL de Mercado Libre — para verificar precios sin
scrapear.

Por qué una API y no el scraper genérico de `cliente.py`: Mercado Libre
bloquea el scraping (y hacerlo igual, evadiendo su protección, va contra sus
términos y se rompe cada vez que la cambian). Su API oficial da el mismo
dato —precio, disponibilidad, descuento— de forma estable y permitida.

OJO, verificado en vivo (2026-08-25): Mercado Libre CERRÓ su API pública.
Todo lo útil responde 403 sin autenticar:

    GET /sites/MLM/search   -> 403 forbidden
    GET /sites/MLM          -> 403 forbidden
    GET /items/{id}         -> 403 forbidden
    GET /categories/{id}    -> 200 (el único que sigue abierto)

Así que hace falta una app registrada. Cómo obtener las credenciales:

  1. Entrar a https://developers.mercadolibre.com.mx/ con una cuenta de ML.
  2. "Crear aplicación". Como es solo para leer precios, no hace falta
     pedir permisos de escritura ni una URL de redirección real.
  3. Copiar Client ID y Client Secret a las variables de entorno
     ML_CLIENT_ID y ML_CLIENT_SECRET (ver docker-compose.yml).

Sin esas variables el módulo NO falla: responde "no configurado" y quien
lo llame simplemente se salta Mercado Libre — el resto de la verificación
de precios sigue funcionando igual.
"""
import json
import os
import re
import time
import urllib.parse
import urllib.request

from celery.exceptions import SoftTimeLimitExceeded

API = "https://api.mercadolibre.com"
SITIO = "MLM"  # México

# El token de `client_credentials` dura 6 h; se guarda en memoria del
# proceso para no pedir uno nuevo en cada producto del catálogo.
_token: str | None = None
_token_expira: float = 0.0


class MLNoConfigurado(RuntimeError):
    """Faltan ML_CLIENT_ID / ML_CLIENT_SECRET."""


def configurado() -> bool:
    return bool(os.getenv("ML_CLIENT_ID") and os.getenv("ML_CLIENT_SECRET"))


def _pedir(url: str, token: str | None = None, datos: bytes | None = None) -> tuple[dict | None, str | None]:
    """(json, error). Nunca lanza por un fallo de red o un 4xx: el llamador
    decide qué hacer, igual que hace `cliente.obtener_html`."""
    cabeceras = {"Accept": "application/json"}
    if token:
        cabeceras["Authorization"] = f"Bearer {token}"
    if datos is not None:
        cabeceras["Content-Type"] = "application/x-www-form-urlencoded"
    req = urllib.request.Request(url, data=datos, headers=cabeceras)
    try:
        # Las tres llamadas a `_pedir` construyen `url` sobre el literal fijo
        # `API = "https://api.mercadolibre.com"`; lo único dinámico (item_id,
        # la búsqueda) va DESPUÉS de ese prefijo —como segmento de ruta o
        # como query ya escapada con `urllib.parse.quote`— nunca puede
        # sustituir el esquema ni el dominio.
        with urllib.request.urlopen(req, timeout=15) as resp:  # nosec B310
            return json.loads(resp.read().decode()), None
    except urllib.error.HTTPError as e:
        cuerpo = ""
        try:
            cuerpo = e.read().decode()[:200]
        # best-effort: si ni siquiera se puede leer el cuerpo del error
        # (conexión ya cerrada, lo que sea), se sigue con `cuerpo` vacío. Es
        # un adorno del mensaje de log, no algo de lo que dependa el
        # resultado — `error` ya se devuelve igual dos líneas más abajo.
        except SoftTimeLimitExceeded:
            raise
        except Exception:  # nosec B110
            pass
        return None, f"HTTP {e.code} de Mercado Libre: {cuerpo}"
    except SoftTimeLimitExceeded:
        raise
    except Exception as e:  # red, timeout, JSON inválido
        return None, f"no se pudo consultar Mercado Libre: {e}"


def _token_vigente() -> tuple[str | None, str | None]:
    global _token, _token_expira
    if not configurado():
        return None, "Mercado Libre no configurado (faltan ML_CLIENT_ID/ML_CLIENT_SECRET)"
    if _token and time.time() < _token_expira:
        return _token, None
    cuerpo = urllib.parse.urlencode({
        "grant_type": "client_credentials",
        "client_id": os.getenv("ML_CLIENT_ID"),
        "client_secret": os.getenv("ML_CLIENT_SECRET"),
    }).encode()
    data, error = _pedir(f"{API}/oauth/token", datos=cuerpo)
    if error:
        return None, error
    _token = data.get("access_token")
    # 60 s de colchón: un token que expira a mitad de la corrida daría un
    # 401 en medio del catálogo.
    _token_expira = time.time() + int(data.get("expires_in", 21600)) - 60
    return _token, None


# https://articulo.mercadolibre.com.mx/MLM-123456789-lo-que-sea-_JM  ->  MLM123456789
# https://www.mercadolibre.com.mx/algo/p/MLM123456789                ->  MLM123456789
_RE_ITEM = re.compile(r"(MLM)-?(\d{6,})", re.IGNORECASE)


def item_id_de_url(url: str) -> str | None:
    """El id de publicación que lleva dentro una URL de Mercado Libre, o
    None si la URL no es de ML (o es una búsqueda/categoría, sin id)."""
    if not url or "mercadolibre" not in url.lower():
        return None
    m = _RE_ITEM.search(url)
    return f"{m.group(1).upper()}{m.group(2)}" if m else None


def precio_de_item(item_id: str) -> tuple[float | None, dict | None, str | None]:
    """(precio, detalle, error) de una publicación.

    `detalle` trae lo que hace falta para explicar un descuento en la app:
    precio de lista original, moneda, condición y si sigue activa — no solo
    el número, que por sí solo no le dice nada a nadie.
    """
    token, error = _token_vigente()
    if error:
        return None, None, error
    data, error = _pedir(f"{API}/items/{item_id}", token=token)
    if error:
        return None, None, error
    precio = data.get("price")
    if precio is None:
        return None, None, "la publicación no trae precio"
    original = data.get("original_price")
    return float(precio), {
        "titulo": data.get("title"),
        "precio_lista_mxn": float(original) if original else None,
        "moneda": data.get("currency_id"),
        "estado_publicacion": data.get("status"),
        "condicion": data.get("condition"),
        "permalink": data.get("permalink"),
    }, None


def buscar(consulta: str, limite: int = 10) -> tuple[list[dict], str | None]:
    """Publicaciones que coinciden con `consulta` — para PROPONER enlaces al
    llenar el catálogo, nunca para insertarlos sin revisar: una búsqueda de
    "bomba solar 1 hp" devuelve también accesorios y refacciones."""
    token, error = _token_vigente()
    if error:
        return [], error
    url = f"{API}/sites/{SITIO}/search?q={urllib.parse.quote(consulta)}&limit={limite}"
    data, error = _pedir(url, token=token)
    if error:
        return [], error
    resultados = []
    for r in data.get("results", []):
        resultados.append({
            "id": r.get("id"),
            "titulo": r.get("title"),
            "precio_mxn": r.get("price"),
            "url": r.get("permalink"),
            "condicion": r.get("condition"),
            "vendidos": r.get("sold_quantity"),
        })
    return resultados, None
