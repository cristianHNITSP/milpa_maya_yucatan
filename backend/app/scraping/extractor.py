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

from bs4 import BeautifulSoup

_REGEX_PRECIO = re.compile(r"\$\s?([\d]{1,3}(?:[,.\s]\d{3})*(?:\.\d{2})?)")


def _a_float(valor) -> float | None:
    if valor is None:
        return None
    if isinstance(valor, (int, float)):
        return float(valor)
    texto = str(valor).strip()
    texto = texto.replace("$", "").replace(",", "").replace(" ", "")
    try:
        return float(texto)
    except ValueError:
        return None


def _precio_desde_jsonld(soup: BeautifulSoup, permitir_otra_moneda: bool = False) -> float | None:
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
                if isinstance(tipo, list):
                    es_producto = any("Product" in str(t) for t in tipo)
                else:
                    es_producto = "Product" in str(tipo)
                if not es_producto:
                    continue

                oferta = obj.get("offers")
                if isinstance(oferta, list):
                    oferta = oferta[0] if oferta else None
                if isinstance(oferta, dict):
                    # La MONEDA manda. Sin esta comprobación, el precio de
                    # una tienda de EE. UU. entraba tal cual a una columna
                    # en pesos: pasó de verdad con una Grundfos 11 SQF-2 —
                    # thesolarstore.com publica USD 2,875 y quedó guardada
                    # como $2,875 MXN, cuando en México cuesta ~$45,900.
                    # El dimensionador ordena por precio, así que la
                    # presentaba como de las más baratas siendo de las más
                    # caras.
                    moneda = str(oferta.get("priceCurrency") or "").upper().strip()
                    if moneda and moneda != "MXN" and not permitir_otra_moneda:
                        continue
                    precio = _a_float(oferta.get("price") or oferta.get("lowPrice"))
                    if precio:
                        return precio
    return None


# "$1,234.00 MXN" / "MXN $1,234" / "US$ 1,234" — la etiqueta pegada a una
# cifra, no suelta en cualquier lado de la página.
_REGEX_MONEDA_TEXTO = re.compile(
    r"(?:(?P<mon1>MXN|USD|EUR|CAD|US\$|M\.?N\.?)\s*\$?\s*[\d.,]{3,})"
    r"|(?:\$\s*[\d.,]{3,}\s*(?P<mon2>MXN|USD|EUR|CAD|M\.?N\.?))",
    re.I,
)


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
        etiqueta = (m.group("mon1") or m.group("mon2") or "").upper().replace("US$", "USD")
        if etiqueta in ("MXN", "USD", "EUR", "CAD", "MN"):
            return "MXN" if etiqueta == "MN" else etiqueta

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


def _precio_desde_texto(soup: BeautifulSoup, permitir_otra_moneda: bool = False) -> float | None:
    # Si la página declara una moneda que no es peso, ningún "$1,234" de
    # su texto es un precio en pesos por más razonable que se vea.
    moneda = _moneda_declarada(soup)
    if moneda and moneda != "MXN" and not permitir_otra_moneda:
        return None
    texto = soup.get_text(" ", strip=True)
    coincidencias = _REGEX_PRECIO.findall(texto)
    if not coincidencias:
        return None
    # La primera coincidencia con un precio "razonable" para equipo solar
    # (entre $100 y $200,000 MXN) — descarta ruido como "$5 de envío" o
    # códigos de producto que casualmente llevan signo de pesos.
    for c in coincidencias:
        precio = _a_float(c)
        if precio and 100 <= precio <= 200000:
            return precio
    return None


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
    junto con la moneda en que lo publica.

    La moneda sale, en este orden: lo que la página declare
    (`priceCurrency` en JSON-LD o meta), y si no dice nada, lo que sugiera
    su dominio (`moneda_de_url`). Si tampoco así se sabe, devuelve None en
    la moneda — y quien llame decide, pero NUNCA debe suponer pesos: eso
    es exactamente como USD 2,875 de una Grundfos acabaron guardados como
    $2,875 MXN cuando en México cuesta ~$45,900.

    Convertir a pesos es aparte, en `app/scraping/divisas.py`, para que
    quede registrado el tipo de cambio y la fecha usados.
    """
    soup = BeautifulSoup(html, "lxml")
    moneda = _moneda_declarada(soup) or moneda_de_url(url)

    for extractor, nombre in (
        (_precio_desde_jsonld, "jsonld"),
        (_precio_desde_meta, "meta"),
        (_precio_desde_texto, "texto"),
    ):
        precio = extractor(soup, permitir_otra_moneda=True)
        if precio:
            return precio, moneda, nombre
    return None, moneda, None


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
