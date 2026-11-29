"""Búsqueda de un producto del catálogo en VARIAS tiendas mexicanas.

Para qué: el catálogo tenía una sola tienda por producto, así que no había
nada que comparar. Esto recorre las tiendas conocidas y devuelve dónde
aparece cada producto y a qué precio HOY (la petición es en vivo en cada
corrida; no hay caché de precios de por medio).

Cómo encuentra las fichas — y por qué NO por el buscador de la tienda:
se probaron los buscadores de las 6 tiendas y el resultado fue inservible
(0, 0, 0 fichas; una devolvió un enlace a Google Play y otra la propia URL
de búsqueda). Cada tienda maqueta sus resultados distinto y varias
prohíben en robots.txt justamente las URLs de búsqueda (rebacas).

Se usa el SITEMAP, que es el índice que cada tienda publica precisamente
para que lo lean programas, está permitido y trae el catálogo completo de
una vez en lugar de resultados paginados. Medido: aquatienda.mx expone
1,001 fichas en su primer sub-sitemap de productos; tecnoligente, 118.

Reglas que se respetan sin excepción (heredadas de `cliente.py`):
  · robots.txt manda. Si una tienda lo prohíbe, no se consulta — punto.
    Ya quedaron fuera por eso ecologicosolar.com y enertik.com/mx.
  · Pausa entre peticiones y sin reintentos contra un bloqueo activo.
  · No se evade ninguna protección anti-bot. Si una tienda no quiere ser
    leída por un programa, no se insiste con otra técnica.
"""
import re

from app.scraping.cliente import obtener_html

# Tiendas comprobadas en vivo: alcanzables y permitidas por su robots.txt.
# `nombre` es el que se le enseña al agricultor en "Dónde comprarlo", así
# que va corto y reconocible.
TIENDAS = {
    "aquatienda": {
        "nombre": "Aquatienda",
        "base": "https://aquatienda.mx",
        "sitemap": "https://aquatienda.mx/sitemap.xml",
    },
    "tecnoligente": {
        "nombre": "Tecnoligente",
        "base": "https://www.tecnoligente.com",
        "sitemap": "https://www.tecnoligente.com/sitemap.xml",
    },
    "rebacas": {
        "nombre": "Rebacas",
        "base": "https://www.rebacas.com",
        "sitemap": "https://www.rebacas.com/1_index_sitemap.xml",
    },
    "tiendasolar": {
        "nombre": "Tienda Solar",
        "base": "https://www.tiendasolar.mx",
        "sitemap": "http://www.tiendasolar.mx/sitemap.xml",
    },
    # Verificadas en vivo con el cliente del bot (robots.txt respetado) el
    # 2026-11-29: sitemap con fichas de producto y URL de producto distinguible.
    "hydroenv": {  # robots -> sitemap_index.xml -> product-sitemap.xml (957 URLs /producto/)
        "nombre": "Hydroenv",
        "base": "https://hydroenv.com.mx",
        "sitemap": "https://hydroenv.com.mx/sitemap_index.xml",
    },
    "todoparaelcampo": {  # sitemap.xml plano (322 URLs /producto/)
        "nombre": "Todo para el Campo",
        "base": "https://www.todoparaelcampo.com.mx",
        "sitemap": "https://www.todoparaelcampo.com.mx/sitemap.xml",
    },
    "agrocoyote": {  # sitemap.xml plano (2,403 URLs /producto/ y 540 /refaccion/)
        "nombre": "Agrocoyote",
        "base": "https://agrocoyote.com.mx",
        "sitemap": "https://agrocoyote.com.mx/sitemap.xml",
    },
    "gruporeysa": {  # sitemap_index.xml -> product-sitemap*.xml (1,000 URLs /producto/ cada uno)
        "nombre": "Grupo Reysa",
        "base": "https://gruporeysa.com.mx",
        "sitemap": "https://gruporeysa.com.mx/sitemap_index.xml",
    },
    "intercompras": {  # sitemap.xml -> sitemap1/2.xml (~58,000 URLs /p/, mezcladas con /c/ y /marcas/)
        "nombre": "Intercompras",
        "base": "https://intercompras.com",
        "sitemap": "https://intercompras.com/sitemap.xml",
    },
    "tiendaiusa": {  # sitemap de robots.txt: /media/sitemap.xml plano, 4 MB, fichas como /slug-NNNNNN
        "nombre": "Tienda IUSA",
        "base": "https://www.tiendaiusa.com",
        "sitemap": "https://www.tiendaiusa.com/media/sitemap.xml",
    },
}

# Tiendas EXCLUIDAS a propósito, para que nadie las vuelva a agregar sin
# saber por qué se quitaron.
EXCLUIDAS = {
    "ecologicosolar.com": "su robots.txt prohíbe la consulta automatizada",
    "enertik.com/mx": "su robots.txt prohíbe la consulta automatizada",
    "mercadolibre.com.mx": "descartado por decisión del proyecto (API cerrada, requiere credenciales)",
    "amazon.com.mx": "descartado por decisión del proyecto (bloquea scraping; evadirlo va contra sus términos)",
}

_RE_LOC = re.compile(r"<loc>\s*([^<\s]+)\s*</loc>", re.I)


def _normalizar(texto: str) -> str:
    """Solo letras y números, en minúsculas — para poder comparar
    'SE-182*91-550M-144' contra 'se-182-91-550m-144' en un slug."""
    return re.sub(r"[^a-z0-9]", "", (texto or "").lower())


def indice_de_productos(clave_tienda: str, max_sub: int = 4) -> tuple[list[str], str | None]:
    """URLs de ficha de producto de una tienda, leídas de su sitemap.

    `max_sub` limita cuántos sub-sitemaps se abren: una tienda grande los
    parte en decenas y bajarlos todos sería mucho trabajo para ella y para
    nosotros. Devuelve (urls, error).
    """
    tienda = TIENDAS.get(clave_tienda)
    if not tienda:
        return [], f"tienda desconocida: {clave_tienda}"

    xml, error = obtener_html(tienda["sitemap"])
    if not xml:
        return [], error

    entradas = _RE_LOC.findall(xml)
    # Un sitemap puede ser un ÍNDICE (apunta a otros sitemaps) o la lista
    # de URLs directa. Se distingue por si las entradas son .xml.
    sub = [e for e in entradas if e.lower().split("?")[0].endswith(".xml")]
    if not sub:
        return entradas, None

    # Se priorizan los sub-sitemaps que dicen ser de productos.
    sub.sort(key=lambda u: 0 if ("product" in u.lower() or "producto" in u.lower()) else 1)
    urls: list[str] = []
    for s in sub[:max_sub]:
        xml2, _ = obtener_html(s.replace("&amp;", "&"))
        if xml2:
            urls.extend(_RE_LOC.findall(xml2))
    return urls, None


_CACHE_INDICE: dict[str, tuple[float, list[str]]] = {}
_VIDA_INDICE_S = 6 * 3600


def indice_cacheado(clave_tienda: str) -> list[str]:
    """`indice_de_productos` con memoria de proceso por 6 h: cada clic de
    «Buscar en más tiendas» releería los sitemaps. Un índice vacío (error)
    no se guarda, para reintentar en la siguiente."""
    import time
    hora, urls = _CACHE_INDICE.get(clave_tienda, (0.0, []))
    if urls and time.monotonic() - hora < _VIDA_INDICE_S:
        return urls
    urls, _ = indice_de_productos(clave_tienda)
    if urls:
        _CACHE_INDICE[clave_tienda] = (time.monotonic(), urls)
    return urls


def candidatos(urls: list[str], marca: str, modelo: str, tope: int = 6) -> list[str]:
    """Fichas que PODRÍAN ser este producto, filtrando por el slug.

    Se filtra primero por marca y no se abre ficha por ficha: un índice
    trae más de mil URLs y bajarlas todas para buscar un modelo sería
    abusivo con la tienda. La marca en el slug reduce a unas pocas, y esas
    sí se abren para confirmar el modelo en la página.
    """
    m_marca = _normalizar(marca)
    m_modelo = _normalizar(modelo)
    if not m_marca and not m_modelo:
        return []

    exactos, por_marca = [], []
    for u in urls:
        slug = _normalizar(u)
        if m_modelo and len(m_modelo) >= 5 and m_modelo in slug:
            exactos.append(u)
        elif m_marca and len(m_marca) >= 4 and m_marca in slug:
            por_marca.append(u)
    # Los que ya traen el modelo en la URL van primero: son casi seguro el
    # producto, y así el tope no se gasta en coincidencias solo de marca.
    return (exactos + por_marca)[:tope]


def confirma_modelo(html: str, modelo: str) -> bool:
    """¿La página habla de ESTE modelo? Se compara normalizado porque las
    tiendas escriben el mismo modelo de mil formas ('11 SQF-2', '11SQF2')."""
    return bool(modelo) and _normalizar(modelo) in _normalizar(html)


def confirma_tuberia(html: str, señas: list[str]) -> bool:
    """Una tubería no se identifica por SKU, sino por sus señas.

    Bombas, paneles y controladores tienen modelo de fábrica —'11 SQF-2',
    'JKM465M-7RL3'— y basta buscarlo en la página. Un tubo no: se vende
    como "tubo PVC hidráulico RD-26 de 2 pulgadas" y cada tienda lo
    escribe distinto. Buscar el `modelo` de nuestro catálogo tal cual no
    encontraría nada.

    Así que se confirma por coincidencia de TODAS las señas —material,
    diámetro nominal y clase de presión—. Las tres juntas identifican el
    producto sin ambigüedad: un RD-26 de 2" es el mismo tubo lo fabrique
    Amanco o Durman. Con dos no basta: hay RD-26 y RD-32.5 del mismo
    diámetro, y confundirlos cambia la presión de trabajo.
    """
    if not señas:
        return False
    texto = _normalizar(html)
    return all(_normalizar(s) in texto for s in señas if s)
