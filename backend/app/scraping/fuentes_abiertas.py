"""Fuentes 100 % abiertas para hallar fichas y páginas de producto de un modelo.

Sin llaves, sin proxies, sin imitar navegadores más allá del User-Agent que
ya define `cliente.py`. Un 403/429/CAPTCHA se respeta: esa fuente se salta.
robots.txt manda (se reutiliza `cliente._permitido_por_robots`).

Orden de prioridad: tienda_woo / tienda_shopify (API pública de la tienda),
sitemap (del fabricante), common_crawl (índice CDX del fabricante).

Fuentes de la documentación:
  · Shopify Predictive Search:
    https://shopify.dev/docs/api/ajax/reference/predictive-search
    (`/search/suggest.json`, `resources.results.products[].title|url|price`)
  · pywb CDX server: https://pywb.readthedocs.io/en/latest/manual/cdxserver_api.html
    (`matchType`, `output=json`, `filter=<campo>:[!][=|~]<expr>`, `limit`)
  · WooCommerce Store API (`/wp-json/wc/store/v1/products?search=&per_page=`,
    `prices.price` en unidad menor con `currency_minor_unit`): NO verificada
    contra la doc (la página de GitHub devolvió 503/404); verificada solo
    contra respuestas reales de tiendas.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse

import requests

from app.scraping import cliente
from app.scraping.tiendas import EXCLUIDAS, TIENDAS, _normalizar

logger = logging.getLogger(__name__)

_TIMEOUT_TIENDA_S = 6
_TIMEOUT_SITEMAP_S = 15
_TIMEOUT_CC_S = 20
_MAX_SITEMAPS = 30
_MAX_URLS_DOMINIO = 50_000
_TTL_PLATAFORMA_S = 7 * 24 * 3600
_TTL_SITEMAP_S = 7 * 24 * 3600
_TTL_COLLINFO_S = 24 * 3600
_BYTES_MAX = 20 * 1024 * 1024
_PALABRAS_FICHA = ("ficha", "datasheet", "data-sheet", "technical", "spec")

# Tiendas mexicanas de solar/riego que ya aparecieron como `tienda` en
# catalogo.producto_candidato (2026-11-29). La detección de plataforma
# descarta las que no son WooCommerce ni Shopify.
TIENDAS_EXTRA = [
    "wccsolar.net", "solarbex.com", "matrixenergysystems.com", "raiker.com.mx",
    "solartechmo.com.mx", "tienda.hidroequip.com.mx", "bodegadelcontratista.com",
    "syscom.mx", "riegopro.com", "materialesriegos.com", "riegoyfontaneria.com",
    "bombasumergible.com.mx", "romasolaryalbercas.com.mx", "bombas360.com",
    "torke.com.mx", "capiagricola.com.mx", "ferrepat.com", "solarever.com.mx",
    "sily.mx", "tuboplex.com", "brightec.mx", "tienda.sucesoresdemoreno.com",
    "comercialmichelena.com", "jardepot.com", "tmsmx.com", "zuendo.com",
    "bombassolares.net", "bascomex.com", "jardin202.com", "figatoolsmx.com",
]

# marca normalizada -> dominios del fabricante. Solo los que respondieron a un
# GET real el 2026-11-29 desde el contenedor (ver informe de la sesión).
FABRICANTES: dict[str, list[str]] = {
    "evans": ["evans.com.mx"],  # sin sitemap (404): solo Common Crawl
    "altamira": ["altamira.com.mx"],  # sin sitemap (404): solo Common Crawl
    "iusa": ["www.iusa.com.mx"],
    "truper": ["truper.com"],
    "hyundai": ["hyundaipower.com.mx"],
    "pedrollo": ["www.pedrollo.com"],
    "franklin": ["www.franklinwater.com", "www.franklin-electric.com"],
    "lorentz": ["www.lorentz.de"],
    "sunpumps": ["sunpumps.com"],
    "jasolar": ["www.jasolar.com"],
    "trina": ["www.trinasolar.com"],
    "trinasolar": ["www.trinasolar.com"],
    "jinko": ["jinkosolar.us"],
    "canadian": ["www.canadiansolar.com"],
    "canadiansolar": ["www.canadiansolar.com"],
    "longi": ["www.longi.com"],
    "solarever": ["solarever.com.mx"],
    "epever": ["www.epever.com", "www.epsolarpv.com"],
    "victron": ["victronenergy.com"],
    "invt": ["www.invt.com"],
    "veikong": ["www.veikong.com"],
    "rainbird": ["www.rainbird.com"],
    "netafim": ["www.netafim.com"],
    "toro": ["www.toro.com"],
    "seraphim": ["seraphim-energy.com"],
    "etsolar": ["www.etsolar.com"],
    "csun": ["www.csisolar.com"],
}
# Descartados (2026-11-29): grundfos.com, pedrollo.com sin www, iusa.com.mx
# sin www (ReadTimeout desde el servidor); aquapak.mx, kolosal.com y
# connera.com.mx (dominio aparcado: su sitemap solo trae /lander);
# hunterindustries.com (403); erdm-solar.com (406); nelsonirrigation.com
# (robots 404, sitemap devuelve HTML); igoto.com.mx y perligth.com (sin
# respuesta). Un 403 se respeta: no se insiste.


def _dominio(url_o_host: str) -> str:
    host = urlparse(url_o_host if "//" in url_o_host else "//" + url_o_host).netloc.lower()
    return host


def dominios_tiendas() -> list[str]:
    hosts = [_dominio(t["base"]) for t in TIENDAS.values()] + TIENDAS_EXTRA
    excl = {_dominio(e.split("/")[0]) for e in EXCLUIDAS}
    vistos: list[str] = []
    for h in hosts:
        if h.removeprefix("www.") in {e.removeprefix("www.") for e in excl}:
            continue
        if h not in vistos:
            vistos.append(h)
    return vistos


# ───────────── caché en disco ─────────────

def _dir_cache() -> Path:
    d = Path(os.environ.get("COMPLETAR_DIR") or tempfile.gettempdir()) / "fuentes_abiertas_cache"
    try:
        d.mkdir(parents=True, exist_ok=True)
    except OSError:
        pass
    return d


def _cacheado(clave: str, ttl: int, calcular):
    """Valor JSON guardado `ttl` segundos; un resultado None no se guarda."""
    ruta = _dir_cache() / (hashlib.sha256(clave.encode()).hexdigest() + ".json")
    try:
        if ruta.exists() and time.time() - ruta.stat().st_mtime < ttl:
            return json.loads(ruta.read_text())
    except (OSError, ValueError):
        pass
    valor = calcular()
    if valor is not None:
        try:
            ruta.write_text(json.dumps(valor))
        except OSError:
            pass
    return valor


# ───────────── HTTP ─────────────

def _get(url: str, timeout: float, params: dict | None = None):
    """GET respetuoso: destino público, robots.txt, UA del proyecto, tope de
    bytes. Devuelve (status, bytes) o (None, None) si no se debe/pudo pedir.
    403/429 se devuelven tal cual: quien llama los trata como "saltar"."""
    ua = cliente._USER_AGENTS[0]
    try:
        if not cliente._destino_publico(url) or not cliente._permitido_por_robots(url, ua):
            return None, None
        resp = requests.get(url, params=params, timeout=timeout, stream=True,
                            headers={"User-Agent": ua, "Accept": "application/json, application/xml, */*;q=0.5"})
        try:
            if resp.status_code != 200:
                return resp.status_code, None
            cuerpo, error = cliente._leer(resp, _BYTES_MAX)
            return 200, (None if error else cuerpo)
        finally:
            resp.close()
    except (requests.RequestException, cliente._Prohibido):
        return None, None


def _json(url: str, params: dict | None = None):
    status, cuerpo = _get(url, _TIMEOUT_TIENDA_S, params)
    if status != 200 or not cuerpo:
        return None
    try:
        return json.loads(cuerpo)
    except ValueError:
        return None


# ───────────── 1. tiendas directas ─────────────

def plataforma(host: str) -> str:
    """'woo', 'shopify' o 'ninguna', cacheado 7 días."""
    def detectar():
        raiz = _json(f"https://{host}/wp-json/")
        if isinstance(raiz, dict) and any("wc/store" in n for n in raiz.get("namespaces", [])):
            return "woo"
        prod = _json(f"https://{host}/products.json", {"limit": 1})
        if isinstance(prod, dict) and isinstance(prod.get("products"), list):
            return "shopify"
        return "ninguna"
    return _cacheado("plataforma:" + host, _TTL_PLATAFORMA_S, detectar)


def _precio_woo(precios: dict) -> float | None:
    try:
        return int(precios["price"]) / 10 ** int(precios.get("currency_minor_unit", 2)) or None
    except (KeyError, TypeError, ValueError):
        return None


def _en_tienda(host: str, marca, modelo: str) -> list[dict]:
    from app.scraping.busqueda_abierta import coincide_producto
    tipo = plataforma(host)
    items: list[tuple[str, str, float | None, str]] = []
    if tipo == "woo":
        datos = _json(f"https://{host}/wp-json/wc/store/v1/products",
                      {"search": modelo, "per_page": 5})
        for p in datos if isinstance(datos, list) else []:
            items.append((p.get("name", ""), p.get("permalink", ""),
                          _precio_woo(p.get("prices") or {}), "tienda_woo"))
    elif tipo == "shopify":
        datos = _json(f"https://{host}/search/suggest.json",
                      {"q": modelo, "resources[type]": "product", "resources[limit]": 5})
        try:
            prods = datos["resources"]["results"]["products"]
        except (KeyError, TypeError):
            prods = []
        for p in prods:
            try:
                precio = float(p.get("price"))
            except (TypeError, ValueError):
                precio = None
            url = p.get("url", "")
            items.append((p.get("title", ""), f"https://{host}{url.split('?')[0]}" if url.startswith("/") else url,
                          precio, "tienda_shopify"))
    return [{"url": u, "titulo": t, "origen": o, "es_pdf": False, "precio": pr}
            for t, u, pr, o in items if u and coincide_producto(marca, modelo, t)]


def _fuente_tiendas(marca, modelo: str) -> list[dict]:
    with ThreadPoolExecutor(6) as ex:
        resultados = list(ex.map(lambda h: _seguro(_en_tienda, h, marca, modelo), dominios_tiendas()))
    return [r for lote in resultados for r in lote]


def _seguro(fn, *args):
    try:
        return fn(*args)
    except Exception:  # una fuente que falla no tumba a las demás
        logger.exception("fuentes_abiertas: %s falló", getattr(fn, "__name__", fn))
        return []


# ───────────── 2. sitemap del fabricante ─────────────

_RE_LOC = re.compile(r"<loc>\s*([^<\s]+)\s*</loc>", re.I)


def _dominios_fabricante(marca: str | None) -> list[str]:
    return FABRICANTES.get(_normalizar(marca), []) if marca else []


def _urls_sitemap(dominio: str) -> list[str]:
    """URLs del sitemap del dominio (índices anidados incluidos), cacheado 7 días."""
    def leer():
        base = dominio.removeprefix("www.")
        status, robots = _get(f"https://{dominio}/robots.txt", _TIMEOUT_SITEMAP_S)
        pendientes = []
        if robots:
            pendientes = [l.split(":", 1)[1].strip() for l in robots.decode("utf-8", "replace").splitlines()
                          if l.lower().startswith("sitemap:")]
        if not pendientes:
            pendientes = [f"https://{dominio}{r}" for r in ("/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml")]
        urls, vistos, abiertos = [], set(), 0
        while pendientes and abiertos < _MAX_SITEMAPS and len(urls) < _MAX_URLS_DOMINIO:
            sm = pendientes.pop(0).replace("&amp;", "&")
            if sm in vistos or not _dominio(sm).removeprefix("www.").endswith(base):
                continue
            vistos.add(sm)
            status, cuerpo = _get(sm, _TIMEOUT_SITEMAP_S)
            if status != 200 or not cuerpo:
                continue
            abiertos += 1
            locs = _RE_LOC.findall(cuerpo.decode("utf-8", "replace"))
            sub = [l for l in locs if l.lower().split("?")[0].endswith(".xml")]
            if sub:  # índice: se abren primero los que dicen ser de productos/documentos
                sub.sort(key=lambda u: 0 if re.search(r"product|download|doc|pdf", u, re.I) else 1)
                pendientes = sub + pendientes
            else:
                urls.extend(locs)
            time.sleep(0.5)  # cortesía entre sitemaps del mismo dominio
        return urls[:_MAX_URLS_DOMINIO]
    return _cacheado("sitemap:" + dominio, _TTL_SITEMAP_S, lambda: leer() or None) or []


def _rango(url: str) -> int:
    """0 = PDF con palabra de ficha, 1 = PDF, 2 = ficha, 3 = el resto."""
    ruta = urlparse(url).path.lower()
    pdf, ficha = ruta.endswith(".pdf"), any(p in ruta for p in _PALABRAS_FICHA)
    return 0 if pdf and ficha else 1 if pdf else 2 if ficha else 3


def _titulo_de_url(url: str) -> str:
    return urlparse(url).path.rstrip("/").rsplit("/", 1)[-1]


def _fuente_sitemap(marca, modelo: str) -> list[dict]:
    clave = _normalizar(modelo)
    if len(clave) < 4:
        return []
    out = []
    for dom in _dominios_fabricante(marca):
        hallados = [u for u in _urls_sitemap(dom) if clave in _normalizar(urlparse(u).path)]
        out += [{"url": u, "titulo": _titulo_de_url(u), "origen": "sitemap",
                 "es_pdf": urlparse(u).path.lower().endswith(".pdf"), "precio": None}
                for u in sorted(hallados, key=_rango)]
    return out


# ───────────── 3. Common Crawl ─────────────

def _indice_reciente() -> str | None:
    def leer():
        datos = _json("https://index.commoncrawl.org/collinfo.json")
        return datos[0]["cdx-api"] if isinstance(datos, list) and datos else None
    return _cacheado("collinfo", _TTL_COLLINFO_S, leer)


def _regex_modelo(modelo: str) -> str:
    """Modelo tolerante a separadores: '6 SQF-3' -> '(?i).*6[^a-z0-9]*s[^a-z0-9]*q...'."""
    return "(?i).*" + "[^a-z0-9]*".join(re.escape(c) for c in _normalizar(modelo)) + ".*"


def _cdx(api: str, dominio: str, modelo: str) -> list[dict]:
    params = {"url": f"{dominio}/*", "output": "json", "limit": 50,
              "filter": [f"~url:{_regex_modelo(modelo)}", "=status:200"]}
    for intento in range(2):
        try:
            resp = requests.get(api, params=params, timeout=_TIMEOUT_CC_S,
                                headers={"User-Agent": cliente._USER_AGENTS[0]})
        except requests.RequestException:
            return []
        if resp.status_code == 503 and intento == 0:
            time.sleep(3)
            continue
        if resp.status_code != 200:
            return []
        filas = []
        for linea in resp.text.splitlines():
            try:
                filas.append(json.loads(linea))
            except ValueError:
                pass
        return filas
    return []


def _fuente_common_crawl(marca, modelo: str) -> list[dict]:
    clave = _normalizar(modelo)
    doms = _dominios_fabricante(marca)
    if len(clave) < 4 or not doms:
        return []
    api = _indice_reciente()
    if not api:
        return []
    out = []
    for dom in doms:
        filas = _cdx(api, dom, modelo)
        time.sleep(1)  # una consulta a la vez, con pausa
        filas.sort(key=lambda f: (0 if "pdf" in (f.get("mime") or "") or f.get("url", "").lower().endswith(".pdf") else 1))
        out += [{"url": f["url"], "titulo": _titulo_de_url(f["url"]), "origen": "common_crawl",
                 "es_pdf": "pdf" in (f.get("mime") or "") or f["url"].lower().split("?")[0].endswith(".pdf"),
                 "precio": None} for f in filas if f.get("url")]
    return out


# ───────────── interfaz ─────────────

def buscar_fuentes(marca: str | None, modelo: str, tipo: str, max_urls: int = 8) -> list[dict]:
    """URLs candidatas (tienda -> sitemap -> Common Crawl), sin duplicados,
    cortando al llegar a `max_urls`. `tipo` queda en la firma por contrato; la
    búsqueda es por marca + modelo y no lo necesita."""
    if not modelo or not modelo.strip():
        return []
    salida: list[dict] = []
    vistas: set[str] = set()
    for fuente in (_fuente_tiendas, _fuente_sitemap, _fuente_common_crawl):
        for r in _seguro(fuente, marca, modelo):
            if r["url"] not in vistas:
                vistas.add(r["url"])
                salida.append(r)
                if len(salida) >= max_urls:
                    return salida
    return salida
