"""Extrae un precio en MXN de una página de producto ya descargada.

Estrategia en orden de confianza: la mayoría de tiendas grandes (Amazon,
MercadoLibre, Walmart, Home Depot, etc.) publican datos estructurados
schema.org (JSON-LD `Product`/`Offer`) para que Google los indexe en
resultados de compra — es la misma información que usa cualquier
comparador de precios, así que leerla es el camino menos frágil (no
depende de nombres de clase CSS que cambian con cada rediseño).

Si no hay JSON-LD utilizable, se cae a metaetiquetas `og:price:amount` /
`itemprop="price"`, y como último recurso a un regex sobre el texto
visible — el menos confiable, así que su resultado se marca aparte.
"""

from __future__ import annotations

import json
import re
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup
from celery.exceptions import SoftTimeLimitExceeded

# Un monto con su símbolo o código de moneda, antes o después de la cifra:
# "$ 2.499,00", "US$ 1,234.56", "0,24 €", "1.234,56 EUR". La cifra admite
# miles con punto, coma o espacio fino y decimales con punto o coma; qué es
# cada separador lo decide `a_numero`.
_CIFRA = r"\d+(?:[.,\u00a0\u202f]\d{3})*(?:[.,]\d{1,2})?(?!\d)"
_SIMBOLO = r"US\$|USD|EUR|MXN|GBP|PEN|CAD|€|£|\$"
_REGEX_PRECIO = re.compile(
    rf"(?P<s1>{_SIMBOLO})\s?(?P<n1>{_CIFRA})"
    rf"|(?P<n2>{_CIFRA})\s?(?P<s2>€|£|EUR|USD|MXN|GBP|PEN|CAD)(?![A-Za-z])"
)

_MONEDA_DE_SIMBOLO = {"€": "EUR", "£": "GBP", "US$": "USD", "M.N.": "MXN", "MN": "MXN"}


def normalizar_moneda(valor) -> str | None:
    """Código ISO 4217 a partir de lo que escriba la página ('€', 'US$',
    'eur', 'MXN'), o None si no se reconoce — el '$' a secas NO dice cuál."""
    v = str(valor or "").strip().upper()
    if v in _MONEDA_DE_SIMBOLO:
        return _MONEDA_DE_SIMBOLO[v]
    return v if re.fullmatch(r"[A-Z]{3}", v) else None

# Marcas de que una URL es una BÚSQUEDA o un LISTADO, no la ficha de un
# producto concreto. Compartidas con `EnlaceProducto.enlace_es_ficha()`
# (backend/app/catalogo/models.py) y con `puntaje_pagina_producto` más
# abajo — una sola fuente, para no tener dos listas que se puedan
# desincronizar con el tiempo.
MARCAS_BUSQUEDA = ("?s=", "?k=", "?q=", "/s?", "/search", "/buscar")
MARCAS_LISTADO = ("/collections/", "/catalogo/", "/categoria/",
                   "/category/", "/marcas", "/c/", "/tienda/categoria")


_RE_ARTICULO_URL = re.compile(r"/(blog|noticias|news|articulos?|guia|guias|conocimiento)/|/20\d{2}/[01]\d/")
FUENTES = ("tienda", "fabricante", "articulo", "ficha_pdf", "listado")


def clasificar_fuente(url: str, html: str | None = None, precio: float | None = None) -> str | None:
    """Qué es la página de un candidato: 'tienda', 'fabricante', 'articulo', 'ficha_pdf' o 'listado'.

    Pedido: no descartar blogs ni fichas de fabricante (pueden servir), pero que se vea si
    se puede comprar ahí. Sin HTML (solo la URL) se dice lo que la URL alcanza a decir, o None.
      ficha_pdf  la URL es un PDF.
      articulo   blog, noticia o guía (por la URL o por su JSON-LD Article/BlogPosting).
      tienda     publica precio (> 0) o tiene botón de compra.
      listado    página de categoría: no tiene forma de ficha.
      fabricante ficha de un producto sin precio ni botón de compra (se cotiza).
    """
    u = (url or "").lower().split("?")[0]
    if u.endswith(".pdf"):
        return "ficha_pdf"
    if _RE_ARTICULO_URL.search(u):
        return "articulo"
    if not html:
        return "tienda" if precio else (None if url_es_ficha(url) else "listado")
    soup = BeautifulSoup(html, "lxml")
    producto = es_pagina_producto(html)
    if not producto and any(_es_tipo(o, t) for o in _jsonld_objetos(soup)
                            for t in ("Article", "BlogPosting", "NewsArticle")):
        return "articulo"
    if precio or _tiene_boton_compra(soup):
        return "tienda"
    if not producto and not url_es_ficha(url):
        return "listado"
    return "fabricante"


def url_es_ficha(url: str) -> bool:
    """¿La URL tiene forma de la ficha de UN producto, o de un listado?

    Deducción por URL nada más — no consulta la página. Se usa como una
    de las señales de `puntaje_pagina_producto`, y es la misma lógica que
    `EnlaceProducto.enlace_es_ficha()` aplica cuando no hay un `es_ficha`
    ya declarado a mano.
    """
    u = (url or "").lower().rstrip("/")
    if not u:
        return False
    if any(m in u for m in MARCAS_BUSQUEDA):
        return False
    if any(m in u for m in MARCAS_LISTADO):
        if "/product" not in u and "/producto" not in u:
            return False
    camino = u.split("://", 1)[-1].split("/", 1)
    return len(camino) > 1 and bool(camino[1])


def a_numero(valor, *, humano: bool = False) -> float | None:
    """UNA sola lectura de cifras, para que "0,24" no vuelva a salir 24.

    Con punto y coma a la vez, el ÚLTIMO es el decimal y el otro separa miles
    ("1.234,56" y "1,234.56" son lo mismo). Con uno solo:
      - varios iguales ("1.234.567") son miles;
      - uno solo con 3 dígitos detrás ("1,234") es miles, salvo que la parte
        entera sea 0 ("0,245" es un decimal);
      - cualquier otra cosa ("0,24", "2,5", "24,50") es decimal.
    `humano=True` es para texto que lee una persona ("1.234 €" = 1234 euros);
    sin él un punto solo es decimal, como en el JSON-LD y los meta
    ("24.500" = 24.5), que son formato de máquina.
    """
    if valor is None or isinstance(valor, bool):
        return None
    if isinstance(valor, (int, float)):
        return float(valor)
    t = re.sub(r"[^\d.,]", "", str(valor)).strip(".,")
    if not re.search(r"\d", t):
        return None
    punto, coma = t.rfind("."), t.rfind(",")
    if punto >= 0 and coma >= 0:
        decimal, miles = ("." if punto > coma else ","), ("," if punto > coma else ".")
        t = t.replace(miles, "").replace(decimal, ".")
    elif punto >= 0 or coma >= 0:
        sep = "," if coma >= 0 else "."
        partes = t.split(sep)
        if len(partes) > 2:
            t = "".join(partes)
        else:
            entero, frac = partes
            miles = (len(frac) == 3 and entero not in ("", "0") and len(entero) <= 3
                     and (sep == "," or humano))
            t = entero + frac if miles else f"{entero or '0'}.{frac}"
    try:
        return float(t)
    except ValueError:
        return None


_a_float = a_numero


def _jsonld_objetos(soup: BeautifulSoup):
    """Cada objeto de los bloques JSON-LD, con `@graph` y listas aplanados."""
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue
        for nodo in (data if isinstance(data, list) else [data]):
            if not isinstance(nodo, dict):
                continue
            grafo = nodo.get("@graph")
            for obj in (grafo if isinstance(grafo, list) else [nodo]):
                if isinstance(obj, dict):
                    yield obj


def _es_tipo(obj: dict, nombre: str, exacto: bool = False) -> bool:
    tipo = obj.get("@type", "")
    tipos = tipo if isinstance(tipo, list) else [tipo]
    return any((str(t) == nombre) if exacto else (nombre in str(t)) for t in tipos)


def _ofertas_jsonld(soup: BeautifulSoup):
    """(precio, moneda) de cada oferta de cada `Product` en JSON-LD.

    La moneda es la de LA OFERTA (`priceCurrency`, también dentro de una
    `priceSpecification`), no la que declare el resto de la página.
    """
    for obj in _jsonld_objetos(soup):
        if not _es_tipo(obj, "Product"):
            continue
        ofertas = obj.get("offers")
        for oferta in (ofertas if isinstance(ofertas, list) else [ofertas]):
            if not isinstance(oferta, dict):
                continue
            especs = oferta.get("priceSpecification")
            especs = especs if isinstance(especs, list) else [especs]
            for fuente in [oferta] + [e for e in especs if isinstance(e, dict)]:
                precio = a_numero(fuente.get("price") or fuente.get("lowPrice"))
                if precio:
                    yield precio, (normalizar_moneda(fuente.get("priceCurrency"))
                                   or normalizar_moneda(oferta.get("priceCurrency")))


def _precio_desde_jsonld(soup: BeautifulSoup, permitir_otra_moneda: bool = False) -> float | None:
    # La MONEDA manda. Sin esta comprobación, el precio de una tienda de
    # EE. UU. entraba tal cual a una columna en pesos: pasó de verdad con
    # una Grundfos 11 SQF-2 — thesolarstore.com publica USD 2,875 y quedó
    # guardada como $2,875 MXN, cuando en México cuesta ~$45,900. El
    # dimensionador ordena por precio, así que la presentaba como de las
    # más baratas siendo de las más caras.
    for precio, moneda in _ofertas_jsonld(soup):
        if moneda and moneda != "MXN" and not permitir_otra_moneda:
            continue
        return precio
    return None


def nombre_marca_desde_jsonld(soup: BeautifulSoup) -> tuple[str | None, str | None]:
    """(marca, nombre) del bloque `Product` en JSON-LD, o (None, None).

    Cuando la página se declara `Product` ante los buscadores, casi
    siempre trae `name` y `brand.name` (o `brand` como texto plano) — datos
    que la propia tienda estructuró, mucho más de fiar que adivinar la
    marca por la primera palabra en mayúsculas del título del resultado de
    búsqueda (que muchas veces ES el nombre de la CATEGORÍA, no del
    producto — de ahí candidatos con marca/modelo sin sentido como
    "paneles merida solar"). Se usa la misma travesía de `@graph`/listas
    que ya hace `_precio_desde_jsonld`.
    """
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue
        candidatos = data if isinstance(data, list) else [data]
        for nodo in candidatos:
            if not isinstance(nodo, dict):
                continue
            grafo = nodo.get("@graph")
            objetos = grafo if isinstance(grafo, list) else [nodo]
            for obj in objetos:
                if not isinstance(obj, dict):
                    continue
                tipo = obj.get("@type", "")
                tipos = tipo if isinstance(tipo, list) else [tipo]
                if not any("Product" in str(t) for t in tipos):
                    continue
                nombre = _texto_jsonld(obj.get("name"))
                marca = _texto_jsonld(obj.get("brand"))
                if nombre or marca:
                    return marca, nombre
    return None, None


def _texto_jsonld(valor) -> str | None:
    """Texto de un campo JSON-LD que puede venir como texto, `{"name": …}` o
    LISTA de cualquiera de los dos. mundoriego.es publica
    `"brand": [{"@type": "Brand", "name": "CAUDAL"}]` y el `str()` de esa
    lista acababa como marca y nombre del candidato."""
    if isinstance(valor, list):
        return next((t for t in map(_texto_jsonld, valor) if t), None)
    if isinstance(valor, dict):
        return _texto_jsonld(valor.get("name"))
    if isinstance(valor, str):
        return valor.strip() or None
    return None


# "$1,234.00 MXN" / "MXN $1,234" / "US$ 1,234" — la etiqueta pegada a una
# cifra, no suelta en cualquier lado de la página.
_REGEX_MONEDA_TEXTO = re.compile(
    r"(?:(?P<mon1>MXN|USD|EUR|GBP|PEN|CAD|US\$|M\.?N\.?|€|£)\s*\$?\s*[\d.,]{3,})"
    r"|(?:\$\s*[\d.,]{3,}\s*(?P<mon2>MXN|USD|EUR|GBP|PEN|CAD|M\.?N\.?))"
    r"|(?:[\d.,]{3,}\s*(?P<mon3>€|£|EUR|GBP|USD|MXN)(?![A-Za-z]))",
    re.I,
)


def es_pagina_producto(html: str) -> bool:
    """¿La página se declara a sí misma como la ficha de UN producto?

    Mismos datos estructurados que ya lee `_precio_desde_jsonld`
    (schema.org `Product`, `og:type=product`, `itemtype`) — pero sin
    exigir que además publique un precio en pesos: hay fichas de producto
    sin oferta visible (agotado, "cotizar", precio solo por WhatsApp) que
    de todas formas SON la página de ese producto, no una entrada de
    blog o una guía hablando de la categoría en general.

    Existe para distinguir eso de lo segundo — una página que solo
    MENCIONA que "es posible" conseguir un producto así, sin ser la
    ficha de ninguno en particular. Reportado tal cual: "algunos ponen
    un link pero es simplemente la página y dice que es posible que
    exista un producto, eso no tiene sentido al abrir". Un blog/guía no
    tiene motivo para declararse Product ante buscadores; una tienda de
    verdad casi siempre sí, sea cual sea su plantilla.
    """
    return _declara_producto(BeautifulSoup(html, "lxml"))


def _declara_producto(soup: BeautifulSoup) -> bool:
    if any(_es_tipo(obj, "Product") for obj in _jsonld_objetos(soup)):
        return True
    og_type = soup.find("meta", attrs={"property": "og:type"})
    if og_type and "product" in (og_type.get("content") or "").lower():
        return True
    return bool(soup.find(attrs={"itemtype": re.compile(r"schema\.org/Product", re.I)}))


# "Agregar al carrito" / "comprar" / selector de cantidad — casi toda
# plantilla de tienda de verdad trae uno de estos, aunque publique poco o
# nada de JSON-LD. Insensible a acentos: se compara contra el texto ya
# pasado por `_sin_acentos`.
_REGEX_BOTON_COMPRA = re.compile(
    r"agregar al carrito|añadir al carrito|anadir al carrito|comprar ahora"
    r"|add to cart|buy now|agregar a mi carrito",
    re.I,
)


def _sin_acentos(texto: str) -> str:
    tabla = str.maketrans("áéíóúÁÉÍÓÚñÑ", "aeiouAEIOUnN")
    return texto.translate(tabla)


def _tiene_boton_compra(soup: BeautifulSoup) -> bool:
    if soup.find(attrs={"name": re.compile("quantity", re.I)}):
        return True
    if soup.find(attrs={"class": re.compile(r"add.?to.?cart|add-cart|carrito", re.I)}):
        return True
    texto = _sin_acentos(soup.get_text(" ", strip=True))
    return bool(_REGEX_BOTON_COMPRA.search(texto))


# Perfiles metálicos de ferretería/herrería — lo que de verdad se
# consigue en la península para armar la estructura de montaje de los
# paneles, no rieles solares de marca (ver `estructura()` en
# `calculos/tuberia.py`: solo pide material, largo de tramo y precio, así
# que un perfil de acero entra igual de bien que uno importado).
_TERMINOS_PERFIL_METALICO = re.compile(
    r"\bptr\b|\bperfil(?:es)?\s+(?:tubular|met[aá]lic[oa]|estructural)"
    r"|\b[aá]ngulo(?:s)?\s+(?:de\s+)?(?:acero|estructural|met[aá]lico)"
    r"|\bcanal(?:es)?\s+(?:de\s+)?(?:acero|estructural|met[aá]lico|c\b)"
    r"|\bsolera(?:s)?\s+(?:de\s+)?acero"
    r"|\btubo\s+(?:cuadrado|rectangular)\s+(?:de\s+)?acero"
    r"|\bacero\s+estructural\b",
    re.I,
)

# "tramo de 6 m" / "tira de 6 metros" / "por 6 m" — la unidad de largo
# real que se vende, sin la cual un precio suelto no dice nada (¿el
# tramo entero, o el metro?). Mismo espíritu que la ventana de "rollo de
# X m" que ya usa `_specs_tuberia`.
_TERMINOS_UNIDAD_LARGO = re.compile(
    r"\b\d+(?:\.\d+)?\s*(?:m\b|mts?\b|metros?\b)",
    re.I,
)


def parece_perfil_metalico_con_precio(texto: str, precio) -> bool:
    """Vía de aceptación ALTERNA, solo para `tipo_producto == "estructura"`.

    El filtro normal (`puntaje_pagina_producto`) pide marcado `Product`,
    botón de compra o URL con forma de ficha — y con eso un hilo de foro,
    un grupo de compraventa o el listado plano de precios de una
    ferretería local puntúan 0 y se descartan, aunque sea justo ahí donde
    de verdad se consigue perfil metálico en la península (nadie monta
    una tienda en línea para vender ángulo de acero).

    Se acepta en su lugar si el texto trae, a la vez: un precio
    reconocible, un término de perfil metálico y una unidad de largo —
    las tres cosas juntas son la seña de que alguien está vendiendo
    tramos de perfil con precio, no solo mencionando la palabra "acero"
    de pasada.
    """
    if precio is None:
        return False
    return bool(_TERMINOS_PERFIL_METALICO.search(texto)
                and _TERMINOS_UNIDAD_LARGO.search(texto))


def puntaje_pagina_producto(html: str, url: str = "") -> int:
    """Qué tan seguro es que esta URL sea la ficha de UN producto (0-4).

    Reemplaza el filtro binario de `es_pagina_producto`: ese filtro exigía
    JSON-LD/og:type/itemtype, y una tienda chica sin ese cuidado técnico
    quedaba descartada aunque de verdad vendiera el producto. Aquí se
    combinan tres señales independientes en vez de exigir una sola:

      +2  `es_pagina_producto()` — la página se autodeclara `Product`.
      +1  trae un botón de compra/carrito reconocible.
      +1  la URL tiene forma de ficha y no de listado/búsqueda
          (`url_es_ficha`).

    Quien llama decide el umbral según si además hay un precio extraído:
    ver el comentario en `busqueda_abierta.py` sobre por qué antes bastaba
    con CUALQUIER precio para saltarse el chequeo estructural entero.
    """
    soup = BeautifulSoup(html, "lxml")
    puntaje = 0
    if es_pagina_producto(html):
        puntaje += 2
    if _tiene_boton_compra(soup):
        puntaje += 1
    if url_es_ficha(url):
        puntaje += 1
    return puntaje


# Palabras que suelen encabezar la sección de "otros productos" de una
# ficha — insensible a acentos (se compara contra `_sin_acentos`). No es
# una sola frase porque cada plataforma la redacta distinto: Shopify dice
# "you may also like", una tienda propia en México dice "también te puede
# interesar", Mercado Libre "quienes vieron este producto también vieron".
_REGEX_SECCION_RELACIONADOS = re.compile(
    r"relacionad|recomendad|tambien te puede interesar|tambien vieron"
    r"|similar.?product|related.?product|you may also like|quienes vieron",
    re.I,
)


def enlaces_relacionados(html: str, url_origen: str = "", limite: int = 10) -> list[str]:
    """Links a OTROS productos que esta misma ficha ofrece como
    relacionados/recomendados — pistas gratis, no gastan cupo de ningún
    motor de búsqueda, de productos que una tienda real vende junto al que
    ya se encontró.

    Tres fuentes, en orden de confianza:

      1. JSON-LD `isRelatedTo`/`isSimilarTo` dentro de un bloque `Product`
         — dato estructurado, el más sólido.
      2. Contenedores cuyo `class`/`id` sugiere una sección de
         relacionados (`_REGEX_SECCION_RELACIONADOS`).
      3. Dentro de esos contenedores, todos los `<a href>` — solo del
         MISMO dominio que `url_origen`, para no seguir un banner de
         publicidad de otra tienda.

    Nunca lanza: HTML raro devuelve lista vacía, no rompe la corrida que
    llama a esto.
    """
    try:
        soup = BeautifulSoup(html, "lxml")
    except SoftTimeLimitExceeded:
        raise
    except Exception:  # noqa: BLE001 — HTML raro: sin relacionados, no sin candidato
        return []

    encontrados: list[str] = []

    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue
        pila = data if isinstance(data, list) else [data]
        while pila:
            nodo = pila.pop()
            if isinstance(nodo, list):
                pila.extend(nodo)
                continue
            if not isinstance(nodo, dict):
                continue
            for clave in ("isRelatedTo", "isSimilarTo"):
                relacionado = nodo.get(clave)
                if not relacionado:
                    continue
                items = relacionado if isinstance(relacionado, list) else [relacionado]
                for item in items:
                    href = item.get("url") if isinstance(item, dict) else None
                    if href:
                        encontrados.append(href)
            pila.extend(v for v in nodo.values() if isinstance(v, (dict, list)))

    dominio = re.sub(r"^https?://(www\.)?", "", url_origen or "").split("/")[0]
    if dominio:
        for contenedor in soup.find_all(attrs={"class": True}) + soup.find_all(attrs={"id": True}):
            etiqueta = " ".join(contenedor.get("class") or []) + " " + (contenedor.get("id") or "")
            if not _REGEX_SECCION_RELACIONADOS.search(_sin_acentos(etiqueta)):
                continue
            for a in contenedor.find_all("a", href=True):
                # Absoluta siempre: un href relativo ("/producto/otro") no
                # se puede volver a descargar tal cual con `obtener_html`,
                # y era el caso más común de enlazar dentro de una misma
                # tienda.
                href = urljoin(url_origen, a["href"]) if url_origen else a["href"]
                href_dominio = re.sub(r"^https?://(www\.)?", "", href).split("/")[0]
                if href_dominio == dominio:
                    encontrados.append(href)

    # Dedup preservando orden, y nunca la propia URL de origen.
    vistos: set[str] = {url_origen} if url_origen else set()
    resultado: list[str] = []
    for href in encontrados:
        if href in vistos:
            continue
        vistos.add(href)
        resultado.append(href)
        if len(resultado) >= limite:
            break
    return resultado


def _moneda_declarada(soup: BeautifulSoup) -> str | None:
    """Moneda que declara la página, o None si no dice nada.

    Se consulta ANTES de aceptar cualquier precio: ver el comentario en
    `_precio_desde_jsonld` sobre la Grundfos que se guardó en dólares
    dentro de una columna en pesos.
    """
    for attrs in (
        {"property": "og:price:currency"},
        {"property": "product:price:currency"},
        {"itemprop": "priceCurrency"},
    ):
        tag = soup.find("meta", attrs=attrs)
        if tag and tag.get("content"):
            return str(tag["content"]).upper().strip()
    tag = soup.find(attrs={"itemprop": "priceCurrency"})
    if tag:
        valor = tag.get("content") or tag.get_text()
        if valor:
            return str(valor).upper().strip()

    # El texto visible: muchas tiendas mexicanas escriben el precio como
    # "$3,499.00 MXN" y no declaran nada en metadatos. Es la forma más
    # común de decirlo, así que se busca junto a una cifra — no en
    # cualquier parte de la página, para no confundir un "aceptamos USD"
    # del pie con la moneda del producto.
    texto = soup.get_text(" ", strip=True)
    m = _REGEX_MONEDA_TEXTO.search(texto)
    if m:
        etiqueta = (m.group("mon1") or m.group("mon2") or m.group("mon3") or "").upper()
        moneda = normalizar_moneda(etiqueta.replace(".", ""))
        if moneda:
            return moneda

    # También el JSON-LD: sin esto, una página que declara USD ahí y NO en
    # meta tags rechazaba el precio por la vía jsonld pero luego caía al
    # método por texto, que leía el "$2,875" del cuerpo y lo daba por
    # bueno. Detectado probando este mismo arreglo — el rechazo tiene que
    # valer para los TRES métodos, no solo para el primero.
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue
        pila = data if isinstance(data, list) else [data]
        while pila:
            nodo = pila.pop()
            if isinstance(nodo, list):
                pila.extend(nodo)
                continue
            if not isinstance(nodo, dict):
                continue
            if nodo.get("priceCurrency"):
                return str(nodo["priceCurrency"]).upper().strip()
            pila.extend(v for v in nodo.values() if isinstance(v, (dict, list)))
    return None


def _precio_desde_meta(soup: BeautifulSoup, permitir_otra_moneda: bool = False) -> float | None:
    moneda = _moneda_declarada(soup)
    if moneda and moneda != "MXN" and not permitir_otra_moneda:
        return None
    for attrs in (
        {"property": "product:price:amount"},
        {"property": "og:price:amount"},
        {"itemprop": "price"},
    ):
        tag = soup.find("meta", attrs=attrs)
        if tag and tag.get("content"):
            precio = _a_float(tag["content"])
            if precio:
                return precio
    tag = soup.find(attrs={"itemprop": "price"})
    if tag:
        precio = _a_float(tag.get("content") or tag.get_text())
        if precio:
            return precio
    return None


def _precio_en_texto(soup: BeautifulSoup, solo_pesos: bool = False) -> tuple[float | None, str | None]:
    """(precio, moneda escrita junto a la cifra o None si fue un '$' a secas).

    La primera cifra con pinta de precio de equipo: descarta ruido como "$5
    de envío" o códigos que casualmente llevan signo de pesos. El rango
    razonable depende de la moneda: en pesos, de $100 a $200,000; en otra,
    de 0.05 a 200,000 — una manguera a 0,24 €/m es un precio de verdad.
    """
    texto = soup.get_text(" ", strip=True)
    for m in _REGEX_PRECIO.finditer(texto):
        simbolo = m.group("s1") or m.group("s2")
        moneda = normalizar_moneda(simbolo)
        if solo_pesos and moneda not in (None, "MXN"):
            continue
        precio = a_numero(m.group("n1") or m.group("n2"), humano=True)
        if precio is None:
            continue
        minimo = 100 if moneda in (None, "MXN") else 0.05
        if minimo <= precio <= 200000:
            return precio, moneda
    return None, None


def _precio_desde_texto(soup: BeautifulSoup, permitir_otra_moneda: bool = False) -> float | None:
    # Si la página declara una moneda que no es peso, ningún "$1,234" de
    # su texto es un precio en pesos por más razonable que se vea.
    moneda = _moneda_declarada(soup)
    if moneda and moneda != "MXN" and not permitir_otra_moneda:
        return None
    return _precio_en_texto(soup, solo_pesos=not permitir_otra_moneda)[0]


# Dominios que publican en otra moneda. Es una red de seguridad ADEMÁS de
# la comprobación de `priceCurrency`: una página puede no declarar moneda
# en ningún lado y aun así estar en dólares — como thesolarstore.com, que
# metió USD 2,875 de una Grundfos en el catálogo como si fueran pesos.
# Moneda DEDUCIDA del dominio, para cuando la página no la declara en
# ningún lado — que es lo más común. El dominio de primer nivel dice el
# país, y el país dice la moneda con la que publica una tienda local.
_MONEDA_POR_DOMINIO = (
    (".mx", "MXN"), (".com.mx", "MXN"),
    (".es", "EUR"), (".cl", "CLP"), (".ar", "ARS"), (".co", "COP"),
    (".pe", "PEN"), (".ca", "CAD"), (".uk", "GBP"), (".co.uk", "GBP"),
)
# Tiendas conocidas que publican en dólares aunque su dominio sea .com
# genérico. Se llegó a esta lista por un caso real: thesolarstore.com
# metió USD 2,875 de una Grundfos al catálogo como si fueran pesos.
_DOMINIOS_USD = ("thesolarstore.com", "ecodirect.com", "solar-electric.com",
                 "northernarizonawind.com", "wholesalesolar.com", "amazon.com/")


def vigencia_de_oferta(html: str) -> str | None:
    """Fecha `priceValidUntil` de la oferta (ISO, YYYY-MM-DD) o None.

    schema.org/Offer define este campo justo para "hasta cuándo vale este
    precio", así que cuando la tienda lo publica es la fuente buena para la
    vigencia del descuento. La mayoría NO lo pone —anuncian la promoción en
    el texto— y por eso el campo también se puede capturar a mano desde el
    panel.
    """
    soup = BeautifulSoup(html, "lxml")
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue
        pila = data if isinstance(data, list) else [data]
        while pila:
            nodo = pila.pop()
            if isinstance(nodo, list):
                pila.extend(nodo)
                continue
            if not isinstance(nodo, dict):
                continue
            valor = nodo.get("priceValidUntil")
            if valor:
                # Puede venir como fecha o como fecha-hora; se queda la fecha.
                return str(valor)[:10]
            pila.extend(v for v in nodo.values() if isinstance(v, (dict, list)))
    tag = soup.find("meta", attrs={"property": "product:price:valid_until"})
    if tag and tag.get("content"):
        return str(tag["content"])[:10]
    return None


def precio_de_lista(html: str, precio_vigente: float | None) -> tuple[float | None, str | None]:
    """Precio TACHADO que publica la tienda, y de dónde salió.

    Esto es lo que de verdad define un descuento, y no estaba: la tarea
    marcaba "descuento" comparando el precio de hoy contra EL QUE NOSOTROS
    teníamos guardado de la vez anterior. Eso no es una promoción, es que
    cambió el precio — o que la captura anterior estaba mal. Pasó de verdad:
    una AQUA PAK quedó con "−31.51 %" porque nuestro registro decía $8,799 y
    la página cobraba $6,026, cuando la tienda anunciaba 21 % sobre un
    precio de lista de $7,653. Ni el porcentaje ni la referencia eran los de
    la tienda.

    Solo datos ESTRUCTURADOS, nunca texto visible: un número tachado en el
    HTML puede ser cualquier cosa. Tres fuentes, en orden de solidez:

      jsonld_lista — schema.org: `highPrice`, o una `priceSpecification`
                     marcada como precio de lista.
      shopify      — el bloque `variant-json` que Shopify inyecta en la
                     página, con `compare_at_price` EN CENTAVOS. Es la
                     tienda declarando su propio precio anterior.
      meta_lista   — `product:original_price:amount` de Open Graph.

    Devuelve (None, None) si no hay precio de lista publicado, que es el
    caso NORMAL: la mayoría de los productos no están en promoción, y eso
    es exactamente lo que hay que poder distinguir.
    """
    if not precio_vigente:
        return None, None
    soup = BeautifulSoup(html, "lxml")

    def _valido(candidato) -> float | None:
        valor = _a_float(candidato)
        # Un "precio de lista" que no es mayor que el vigente no es una
        # oferta. Y uno más de 10 veces mayor es casi seguro un error de
        # unidades (centavos leídos como pesos, u otro producto): antes que
        # anunciar un 95 % de descuento falso, no se anuncia nada.
        if valor and precio_vigente < valor <= precio_vigente * 10:
            return valor
        return None

    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue
        pila = data if isinstance(data, list) else [data]
        while pila:
            nodo = pila.pop()
            if isinstance(nodo, list):
                pila.extend(nodo)
                continue
            if not isinstance(nodo, dict):
                continue
            valor = _valido(nodo.get("highPrice"))
            if valor:
                return valor, "jsonld_lista"
            tipo_precio = str(nodo.get("priceType") or "")
            if "ListPrice" in tipo_precio or "StrikethroughPrice" in tipo_precio:
                valor = _valido(nodo.get("price"))
                if valor:
                    return valor, "jsonld_lista"
            pila.extend(v for v in nodo.values() if isinstance(v, (dict, list)))

    # Shopify: `compare_at_price` viene en CENTAVOS (765300 = $7,653.00).
    # Dividir entre 100 no es una suposición, es el formato documentado de
    # su API de variantes.
    for script in soup.find_all("script", attrs={"data-name": "variant-json"}):
        try:
            variantes = json.loads(script.string or "")
        except (json.JSONDecodeError, TypeError):
            continue
        for v in (variantes if isinstance(variantes, list) else [variantes]):
            if not isinstance(v, dict):
                continue
            comparar = v.get("compare_at_price")
            if comparar:
                valor = _valido(float(comparar) / 100.0)
                if valor:
                    return valor, "shopify"

    for prop in ("product:original_price:amount", "og:price:standard_amount"):
        tag = soup.find("meta", attrs={"property": prop})
        if tag and tag.get("content"):
            valor = _valido(tag["content"])
            if valor:
                return valor, "meta_lista"

    return None, None


def moneda_de_url(url: str) -> str | None:
    """Moneda que probablemente usa esta tienda, deducida del dominio, o
    None si no se puede saber. Es el último recurso: primero manda lo que
    la página declare (`_moneda_declarada`)."""
    u = (url or "").lower()
    if any(d in u for d in _DOMINIOS_USD):
        return "USD"
    host = u.split("//")[-1].split("/")[0]
    # Se recorre de más específico a menos (.com.mx antes que .mx).
    for sufijo, moneda in sorted(_MONEDA_POR_DOMINIO, key=lambda x: -len(x[0])):
        if host.endswith(sufijo):
            return moneda
    return None


def moneda_probable_no_mxn(url: str) -> bool:
    """¿Esta tienda publica en algo que no son pesos? Se conserva para
    quien solo necesite el sí/no."""
    m = moneda_de_url(url)
    return m is not None and m != "MXN"


def extraer_precio_con_moneda(html: str, url: str = "") -> tuple[float | None, str | None, str | None]:
    """(precio, moneda, metodo) — el precio TAL COMO lo publica la tienda,
    junto con la moneda en que lo publica (código ISO 4217).

    La moneda sale, en este orden: la de la propia oferta (`priceCurrency`
    de su JSON-LD), la escrita junto a la cifra ("0,24 €"), lo que la página
    declare en meta o texto y, si no dice nada, lo que sugiera su dominio
    (`moneda_de_url`). Si tampoco así se sabe, devuelve None en la moneda y
    quien llame decide — pero NUNCA debe suponer pesos sin otra seña: así
    USD 2,875 de una Grundfos acabaron guardados como $2,875 MXN cuando en
    México cuesta ~$45,900.

    Convertir a pesos es aparte, en `app/scraping/divisas.py`, para que
    quede registrado el tipo de cambio y la fecha usados.
    """
    soup = BeautifulSoup(html, "lxml")
    declarada = _moneda_declarada(soup)
    respaldo = declarada or moneda_de_url(url)

    for precio, moneda in _ofertas_jsonld(soup):
        return precio, moneda or respaldo, "jsonld"
    precio = _precio_desde_meta(soup, permitir_otra_moneda=True)
    if precio:
        return precio, respaldo, "meta"
    precio, escrita = _precio_en_texto(soup)
    if precio:
        return precio, escrita or respaldo, "texto"
    return None, respaldo, None


def extraer_precio(html: str) -> tuple[float | None, str | None]:
    """Devuelve (precio_mxn, metodo). Solo precios en PESOS — se conserva
    para el código que aún espera esta forma. Lo nuevo debería usar
    `extraer_precio_con_moneda`."""
    soup = BeautifulSoup(html, "lxml")

    precio = _precio_desde_jsonld(soup)
    if precio:
        return precio, "jsonld"

    precio = _precio_desde_meta(soup)
    if precio:
        return precio, "meta"

    precio = _precio_desde_texto(soup)
    if precio:
        return precio, "texto"

    return None, None


# ── País de la tienda ────────────────────────────────────────────────────

_PAIS_DE_TLD = {
    "mx": "MX", "es": "ES", "pe": "PE", "cl": "CL", "ar": "AR", "co": "CO", "br": "BR",
    "ec": "EC", "uy": "UY", "ve": "VE", "gt": "GT", "cr": "CR", "pa": "PA", "do": "DO",
    "bo": "BO", "py": "PY", "hn": "HN", "sv": "SV", "ni": "NI", "cu": "CU", "us": "US",
    "uk": "GB", "de": "DE", "fr": "FR", "it": "IT", "pt": "PT", "nl": "NL", "ca": "CA",
    "au": "AU", "in": "IN", "cn": "CN",
}
_PAIS_DE_PREFIJO = {
    "34": "ES", "52": "MX", "51": "PE", "56": "CL", "54": "AR", "57": "CO", "55": "BR",
    "593": "EC", "598": "UY", "58": "VE", "502": "GT", "506": "CR", "507": "PA", "591": "BO",
    "595": "PY", "504": "HN", "503": "SV", "505": "NI", "351": "PT", "44": "GB", "49": "DE",
    "33": "FR", "39": "IT", "86": "CN", "91": "IN",
}
# El euro y el dólar no dicen un país (los usan muchos): quedan fuera.
_PAIS_DE_MONEDA = {
    "MXN": "MX", "PEN": "PE", "CLP": "CL", "ARS": "AR", "COP": "CO", "BRL": "BR",
    "GBP": "GB", "CAD": "CA", "GTQ": "GT", "CRC": "CR", "UYU": "UY", "BOB": "BO", "PYG": "PY",
}
_PAIS_DE_NOMBRE = {
    "espana": "ES", "spain": "ES", "mexico": "MX", "peru": "PE", "chile": "CL",
    "argentina": "AR", "colombia": "CO", "brasil": "BR", "brazil": "BR", "ecuador": "EC",
    "uruguay": "UY", "venezuela": "VE", "guatemala": "GT", "costa rica": "CR",
    "panama": "PA", "estados unidos": "US", "united states": "US", "usa": "US",
    "reino unido": "GB", "united kingdom": "GB", "portugal": "PT", "alemania": "DE",
    "germany": "DE", "francia": "FR", "france": "FR", "italia": "IT", "italy": "IT",
}


def _pais_de_nombre(valor) -> str | None:
    if isinstance(valor, dict):
        valor = valor.get("name") or valor.get("@id")
    v = _sin_acentos(str(valor or "")).strip().lower()
    if re.fullmatch(r"[a-z]{2}", v) and v.upper() in set(_PAIS_DE_TLD.values()):
        return v.upper()
    return _PAIS_DE_NOMBRE.get(v)


def _valores_de(clave: str, soup: BeautifulSoup):
    """Cada valor de `clave` en cualquier lugar de los JSON-LD de la página."""
    pila = list(_jsonld_objetos(soup))
    while pila:
        nodo = pila.pop()
        if isinstance(nodo, list):
            pila.extend(nodo)
        elif isinstance(nodo, dict):
            if clave in nodo:
                yield nodo[clave]
            pila.extend(v for v in nodo.values() if isinstance(v, (dict, list)))


def pais_de_tienda(url: str, html: str | None = None) -> str | None:
    """País de la tienda (ISO alfa-2) o None si ninguna seña lo dice.

    En orden: `addressCountry` del JSON-LD, el dominio de primer nivel
    (.es, .pe, .com.mx), la región del idioma de la página (`lang="es-ES"`),
    el prefijo internacional de un teléfono ("+34 …") y la moneda cuando es
    de un solo país (MXN, PEN…). Un .com sin otra seña es None: no se adivina.
    """
    soup = BeautifulSoup(html, "lxml") if html else None
    if soup is not None:
        for valor in _valores_de("addressCountry", soup):
            pais = _pais_de_nombre(valor)
            if pais:
                return pais
    host = (urlparse(url or "").hostname or "").lower()
    pais = _PAIS_DE_TLD.get(host.rsplit(".", 1)[-1]) if "." in host else None
    if pais:
        return pais
    if soup is None:
        return None
    # `<html lang="es-ES">`: la región del idioma que declara la página.
    lang = (soup.html.get("lang") or "") if soup.html else ""
    region = re.fullmatch(r"[a-z]{2,3}[-_]([A-Za-z]{2})", lang.strip())
    if region and region.group(1).upper() in set(_PAIS_DE_TLD.values()):
        return region.group(1).upper()
    for m in re.finditer(r"(?<![\w])\+\s?(\d{1,3})[\s\-.()]*\d", soup.get_text(" ", strip=True) + " "
                         + " ".join(a["href"] for a in soup.find_all("a", href=re.compile(r"^tel:"))).replace("tel:", " ")):
        digitos = m.group(1)
        for largo in (3, 2, 1):
            pais = _PAIS_DE_PREFIJO.get(digitos[:largo])
            if pais:
                return pais
    for _precio, moneda in _ofertas_jsonld(soup):
        if _PAIS_DE_MONEDA.get(moneda or ""):
            return _PAIS_DE_MONEDA[moneda]
    return _PAIS_DE_MONEDA.get(_moneda_declarada(soup) or "")


# ── Listados ─────────────────────────────────────────────────────────────

def _dominio_de(url: str) -> str:
    return (urlparse(url).hostname or "").lower().removeprefix("www.")


def _enlaces_de_itemlist(soup: BeautifulSoup, url: str) -> tuple[int, list[str]]:
    """(cuántos elementos declara, sus URLs) de los `ItemList` del JSON-LD.
    Los `BreadcrumbList` son otro tipo y no cuentan."""
    cuantos, enlaces = 0, []
    for obj in _jsonld_objetos(soup):
        if not _es_tipo(obj, "ItemList", exacto=True):
            continue
        elementos = obj.get("itemListElement") or []
        elementos = elementos if isinstance(elementos, list) else [elementos]
        cuantos += len(elementos)
        for e in elementos:
            item = e.get("item") if isinstance(e, dict) else None
            ref = (e.get("url") if isinstance(e, dict) else e) or item
            if isinstance(ref, dict):
                ref = ref.get("url") or ref.get("@id")
            if isinstance(ref, str) and ref:
                enlaces.append(urljoin(url, ref).split("#")[0])
    return cuantos, enlaces


def _enlaces_de_tarjetas(soup: BeautifulSoup, url: str) -> list[str]:
    """Enlaces a producto de las TARJETAS de un listado: un contenedor
    pequeño con imagen, un precio y un solo destino. Así no cuentan el menú
    ni los enlaces sueltos, y tampoco hace falta saber cómo llama cada
    plantilla a sus tarjetas ("grid_item", "product-miniature", "li.product")."""
    dominio = _dominio_de(url)

    def _destino(a) -> str | None:
        href = urljoin(url, a["href"]).split("#")[0]
        if (not href.startswith("http") or href == url.split("#")[0] or "/sspa/" in href
                or _dominio_de(href) != dominio or not url_es_ficha(href)):
            return None
        return href

    vistos: dict[str, bool] = {}
    # ponytail: tope de 800 enlaces mirados, una página de listado no pasa de ahí.
    for a in soup.find_all("a", href=True, limit=800):
        href = _destino(a)
        if not href or href in vistos or a.find_parent(["nav", "header", "footer"]):
            continue
        nodo = a
        for _ in range(4):
            nodo = nodo.parent
            if nodo is None or nodo.name in ("body", "html", "ul", "ol", "main", "section",
                                             "table", "tbody"):
                break
            enlaces = nodo.find_all("a", href=True)
            if len(enlaces) > 8:
                break
            if nodo.find("img") and _REGEX_PRECIO.search(nodo.get_text(" ", strip=True)):
                if len({_destino(x) for x in enlaces} - {None}) == 1:
                    vistos[href] = True
                break
    return list(vistos)


def es_listado(html: str, url: str = "") -> bool:
    """¿La página es un LISTADO de productos (búsqueda o categoría) y no la
    ficha de uno?

    Una página que se declara `Product` es una ficha aunque traiga un
    carrusel de relacionados. Si no, es listado cuando su JSON-LD trae un
    `ItemList` de 2 o más elementos, o cuando trae varias tarjetas de
    producto (2 si la URL es de búsqueda/categoría, 4 si no lo parece).
    """
    soup = BeautifulSoup(html, "lxml")
    if _declara_producto(soup):
        return False
    if _enlaces_de_itemlist(soup, url)[0] >= 2:
        return True
    tarjetas = len(_enlaces_de_tarjetas(soup, url))
    return tarjetas >= (4 if url_es_ficha(url) else 2)


def enlaces_de_productos(html: str, url: str, n: int = 12) -> list[str]:
    """Hasta `n` enlaces a fichas de producto de un listado: del mismo
    dominio, con forma de ficha (`url_es_ficha`), sin duplicados y sin la
    propia página. Primero los del `ItemList` (dato estructurado), luego los
    de las tarjetas."""
    soup = BeautifulSoup(html, "lxml")
    dominio = _dominio_de(url)
    resultado: list[str] = []
    for href in _enlaces_de_itemlist(soup, url)[1] + _enlaces_de_tarjetas(soup, url):
        if (href in resultado or href == url.split("#")[0] or _dominio_de(href) != dominio
                or not url_es_ficha(href)):
            continue
        resultado.append(href)
        if len(resultado) >= n:
            break
    return resultado


# ── Ficha técnica enlazada ───────────────────────────────────────────────

# Qué es cada PDF, por el texto del enlace o el nombre del archivo. El orden
# es la prioridad: una "ficha técnica de instalación" es ficha, no manual.
_TIPOS_PDF = (
    ("ficha", re.compile(r"ficha|datasheet|data[\s_-]?sheet|hoja[\s_-]?de[\s_-]?datos|especificaci|technical|"
                         r"tecnic|spec[\s_-]?sheet|folha[\s_-]?de[\s_-]?dados|scheda|fiche|datenblatt", re.I)),
    ("curva", re.compile(r"curva|curve|performance|rendimiento|desempenho|kennlinie", re.I)),
    ("manual", re.compile(r"manual|instruc|instalaci|instalacao|guia|guide|installation|operation|anleitung", re.I)),
    ("certificado", re.compile(r"certific|garant|warranty|conformidad|declaraci|\bce\b|\biso\b|norma", re.I)),
    ("catalogo", re.compile(r"catalog|brochure|folleto|portafolio|folder", re.I)),
)


_DESCARGA_URL = re.compile(r"download|descarga|attachment|adjunto|getfile")
_DESCARGA_TEXTO = re.compile(r"\b(descargar|download|bajar|ver pdf)\b")
_SOLO_DESCARGAR = re.compile(
    r"(descargar|download|(descargar |clic |click )?aqui|click here|here|ver|ver mas|mas informacion|pdf)[\s.:!]*", re.I)


def _texto(el) -> str:
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip() if el else ""


def _parece_descarga(a, href: str, texto: str) -> bool:
    u = urlparse(href)
    return (a.has_attr("download") or bool(_DESCARGA_URL.search(_sin_acentos(f"{u.path}?{u.query}").lower()))
            or bool(_DESCARGA_TEXTO.search(_sin_acentos(texto).lower())))


def _contexto_enlace(a, soup) -> tuple[str, str]:
    """(rótulo de la pestaña que controla el panel del enlace, encabezado
    más cercano antes del enlace dentro de sus 3 ancestros más próximos)."""
    pestana = ""
    for anc in a.parents:
        ident = anc.get("id") if hasattr(anc, "get") else None
        if not ident:
            continue
        ctl = soup.find(attrs={"aria-controls": ident}) or soup.find("a", href="#" + ident)
        rot = anc.get("aria-labelledby")
        pestana = _texto(ctl) or (_texto(soup.find(id=rot)) if rot else "")
        if pestana:
            break
    h = a.find_previous(["h1", "h2", "h3", "h4", "h5", "h6", "summary", "legend"])
    cerca = list(a.parents)[:3]
    encabezado = _texto(h) if h is not None and any(p is c for c in cerca for p in h.parents) else ""
    return pestana, encabezado


def enlaces_pdf(html: str, url: str = "", n: int = 4) -> list[dict]:
    """TODOS los PDF útiles que enlaza la página, `[{url, tipo, titulo}]`:
    ficha técnica, curva, manual, certificado o catálogo según el texto del
    enlace o el nombre del archivo. Sin duplicados, las fichas primero y
    hasta `n`. Un PDF que no dice qué es (términos y condiciones, un boletín)
    no se toma. Un enlace que no acaba en `.pdf` pero parece descarga («Descargar»,
    `?download_file=`) entra solo si el texto o su contexto (pestaña del panel,
    encabezado cercano) dicen qué es."""
    soup = BeautifulSoup(html, "lxml")
    vistos, encontrados = set(), []
    for a in soup.find_all("a", href=True):
        href = urljoin(url, a["href"]).split("#")[0]
        if not href.startswith("http") or href in vistos:
            continue
        es_pdf = urlparse(href).path.lower().endswith(".pdf")
        texto = re.sub(r"\s+", " ", a.get_text(" ", strip=True) or a.get("title") or "").strip()
        if not es_pdf and not _parece_descarga(a, href, texto):
            continue
        etiqueta = _sin_acentos(f"{texto} {a.get('title') or ''} {urlparse(href).path.rsplit('/', 1)[-1]}")
        tipo = next((t for t, rx in _TIPOS_PDF if rx.search(etiqueta)), None)
        pestana = encabezado = ""
        if not tipo or _SOLO_DESCARGAR.fullmatch(_sin_acentos(texto)):
            pestana, encabezado = _contexto_enlace(a, soup)
        if not tipo and not es_pdf:
            tipo = next((t for ctx in (pestana, encabezado) for t, rx in _TIPOS_PDF
                         if rx.search(_sin_acentos(ctx))), None)
        if tipo:
            vistos.add(href)
            nombre = urlparse(href).path.rsplit("/", 1)[-1]
            if _SOLO_DESCARGAR.fullmatch(_sin_acentos(texto)):
                texto = encabezado or pestana or texto
            encontrados.append({"url": href, "tipo": tipo, "titulo": (texto or nombre)[:200]})
    orden = {t: i for i, (t, _rx) in enumerate(_TIPOS_PDF)}
    encontrados.sort(key=lambda d: orden[d["tipo"]])  # estable: respeta el orden de la página
    return encontrados[:n]


def enlace_ficha_pdf(html: str, url: str = "") -> str | None:
    """URL del primer PDF de FICHA técnica que la página enlaza, o None.
    Un manual o una garantía en PDF no es lo que se busca aquí (ver
    `enlaces_pdf` para todos)."""
    return next((d["url"] for d in enlaces_pdf(html, url, 50) if d["tipo"] == "ficha"), None)


# ── ¿ESTA página nombra un producto? ─────────────────────────────────────

def _alnum(texto) -> str:
    return re.sub(r"[^a-z0-9]", "", _sin_acentos(str(texto or "")).lower())


def nombres_de_la_tienda(soup: BeautifulSoup, url: str = "") -> set[str]:
    """Los nombres con que la página se llama a SÍ MISMA (normalizados, solo
    letras y números): `og:site_name`, el `name` de un WebSite/Organización/
    Tienda del JSON-LD, el vendedor de la oferta y el dominio."""
    nombres: set[str] = set()
    tag = soup.find("meta", attrs={"property": "og:site_name"})
    if tag and tag.get("content"):
        nombres.add(_alnum(tag["content"]))
    for obj in _jsonld_objetos(soup):
        if any(_es_tipo(obj, t) for t in ("WebSite", "Organization", "Store", "LocalBusiness")):
            nombres.add(_alnum(obj.get("name")))
        if isinstance(obj.get("isPartOf"), dict):
            nombres.add(_alnum(obj["isPartOf"].get("name")))
        if _es_tipo(obj, "Product"):
            ofertas = obj.get("offers")
            for oferta in (ofertas if isinstance(ofertas, list) else [ofertas]):
                vendedor = oferta.get("seller") if isinstance(oferta, dict) else None
                if isinstance(vendedor, dict):
                    nombres.add(_alnum(vendedor.get("name")))
    host = _dominio_de(url)
    if host:
        partes = host.split(".")
        nombres.add(_alnum(partes[-3] if len(partes) > 2 and partes[-2] in ("com", "co", "org", "net")
                           else partes[-2] if len(partes) > 1 else partes[0]))
    nombres.discard("")
    return nombres


def _es_nombre_de_tienda(nombre: str, nombres: set[str]) -> bool:
    """Igual a uno de los nombres de la tienda, o una versión pegada del
    dominio ("agrogomasonline" contiene "agrogomas")."""
    a = _alnum(nombre)
    return bool(a) and any(a == n or (len(n) >= 4 and len(a) >= 4 and (a in n or n in a))
                           for n in nombres)


def nombre_de_producto(html: str, url: str = "") -> str | None:
    """El producto que ESTA página nombra, o None. En orden: el `name` de un
    `Product` en JSON-LD, `og:title` y el primer `h1`; el primero que no sea
    solo el nombre del sitio.

    Existe porque un «no encontrado» disfrazado de 200 (título "Turiego", sin
    h1, sin Product) sumaba 2 puntos con solo botón de compra + URL con forma
    de ficha, y su "modelo" salía del título del buscador, que nada tenía que
    ver con lo que la página dice.
    """
    soup = BeautifulSoup(html, "lxml")
    tienda = nombres_de_la_tienda(soup, url)
    candidatos = [str(o.get("name")) for o in _jsonld_objetos(soup)
                  if _es_tipo(o, "Product") and o.get("name")]
    tag = soup.find("meta", attrs={"property": "og:title"})
    if tag and tag.get("content"):
        candidatos.append(tag["content"])
    h1 = soup.find("h1")
    if h1:
        candidatos.append(h1.get_text(" ", strip=True))
    for nombre in candidatos:
        nombre = re.sub(r"\s+", " ", nombre).strip()
        if _alnum(nombre) and not _es_nombre_de_tienda(nombre, tienda):
            return nombre
    return None


def marca_es_la_tienda(marca: str | None, html: str, url: str = "") -> bool:
    """¿La "marca" es en realidad el nombre de la tienda (`brand` del
    JSON-LD = el vendedor, como «Agro Gomas Sevilla»)?"""
    return bool(marca) and _es_nombre_de_tienda(marca, nombres_de_la_tienda(BeautifulSoup(html, "lxml"), url))
