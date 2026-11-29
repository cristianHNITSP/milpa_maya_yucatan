"""Las especificaciones que la tienda publica como IMAGEN (tabla de selección, dimensiones, curvas).

`imagenes_de_especificaciones` escoge, del HTML de un producto, las <img> que probablemente son la ficha (las de la
zona de descripción/especificaciones y las que se llaman «tabla», «curva», «ficha»...) y deja fuera logos, iconos,
banners de pago, la galería de otros productos y lo muy chico. `specs_de_imagenes` las baja, les hace OCR y extrae
specs: la fila del modelo en la tabla manda; el texto general solo completa y solo si la imagen no es una tabla de
varios modelos (ahí cualquier cifra suelta puede ser de otro).
"""
from __future__ import annotations

import logging
import re
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup

from app.scraping import cliente, ocr
from app.scraping.extraccion_specs import extraer_specs
from app.scraping.tablas import fila_del_modelo

logger = logging.getLogger(__name__)

BYTES_MAX_IMAGEN = 8 * 1024 * 1024
_ZONA = ("description", "descripcion", "specs", "especificaciones", "caracteristicas", "ficha", "woocommerce-tabs")
_ZONA_TOKEN = re.compile(r"^(?:tab|tabs|rte|tab-.+)$")
_PISTA = re.compile(r"tabla|curva|ficha|spec|datos|dimension|caracteristic|selection|chart|table|rendimiento", re.I)
_RUIDO = re.compile(r"logo|icon|sprite|banner|pago|payment|paypal|visa|mastercard|whatsapp|flag|avatar|placeholder|"
                    r"loader|spinner|badge|social|favicon|pixel|tracking|sello|garantia", re.I)
# Contenedores de OTROS productos (relacionados, accesorios, carruseles) y de la galería del propio.
_OTROS = re.compile(r"miniature|related|relacionad|featured|accessor|upsell|cross-?sell|carousel|slick|swiper|"
                    r"recently|viewed|similar|product-cover|product-images|thumb|gallery|galeria|modal", re.I)
_ATRIBUTOS = ("src", "data-src", "data-lazy-src", "data-original")


def _etiquetas(el) -> list[str]:
    clases = el.get("class") or []
    return [el.get("id") or "", *([clases] if isinstance(clases, str) else clases)]


def _en_zona(img) -> bool:
    for padre in img.parents:
        for t in _etiquetas(padre):
            if t and (any(z in t.lower() for z in _ZONA) or _ZONA_TOKEN.match(t.lower())):
                return True
    return False


def _en_otros(img) -> bool:
    return any(_OTROS.search(t) for p in [img, *img.parents] if getattr(p, "get", None) for t in _etiquetas(p) if t)


def _mayor_de_srcset(srcset: str) -> str | None:
    mejor, mejor_n = None, -1.0
    for parte in srcset.split(","):
        trozos = parte.split()
        if not trozos:
            continue
        m = re.match(r"(\d+(?:\.\d+)?)[wx]$", trozos[1]) if len(trozos) > 1 else None
        n = float(m.group(1)) if m else 0.0
        if n > mejor_n:
            mejor, mejor_n = trozos[0], n
    return mejor


def _url_de(img, url_base: str) -> str | None:
    crudo = _mayor_de_srcset(img.get("srcset") or img.get("data-srcset") or "") \
        or next((img[a] for a in _ATRIBUTOS if img.get(a)), None)
    if not crudo or crudo.startswith("data:"):
        return None
    url = urljoin(url_base, crudo.strip())
    partes = urlparse(url)
    if partes.scheme not in ("http", "https") or partes.path.lower().endswith((".svg", ".gif")):
        return None
    return url


def _chica(img) -> bool:
    medidas = []
    for a in ("width", "height"):
        m = re.match(r"\d+", str(img.get(a) or "").strip())
        if m:
            medidas.append(int(m.group()))
    return bool(medidas) and (max(medidas) < 300 if len(medidas) == 2 else medidas[0] < 300)


def imagenes_de_especificaciones(html: str, url_base: str, max_imgs: int = 8) -> list[str]:
    """URLs absolutas, en orden de aparición y sin repetir, de las imágenes que pueden ser tablas de la ficha."""
    if not html:
        return []
    salida: list[str] = []
    for img in BeautifulSoup(html, "html.parser").find_all("img"):
        url = _url_de(img, url_base)
        if not url or url in salida or _chica(img) or _en_otros(img):
            continue
        nombre = urlparse(url).path.rsplit("/", 1)[-1]
        if _RUIDO.search(nombre) or _RUIDO.search(" ".join(str(img.get(a) or "") for a in ("alt", "title"))):
            continue
        pista = _PISTA.search(" ".join([nombre, str(img.get("alt") or ""), str(img.get("title") or "")]))
        if pista or _en_zona(img):
            salida.append(url)
    return salida[:max_imgs]


def _con_modelo_corregido(texto: str, modelo: str) -> str:
    """El OCR lee «SQI 18» como «sal 18». Si el modelo es letras+cifras, una etiqueta con las mismas cifras y las
    letras a una sola confusión de distancia se reescribe como el modelo (la fila repetida o dudosa la descarta
    `fila_del_modelo` después)."""
    m = re.fullmatch(r"([A-Za-z]+)[\s-]*(\d+)", (modelo or "").strip())
    if not m:
        return texto
    letras, cifras = m.group(1).upper(), m.group(2)

    def canon(s: str) -> str:
        return s.lower().translate(str.maketrans("l1|!0", "iiiio"))

    def cambia(g):
        c = canon(g.group(1))
        cerca = len(c) == len(letras) and sum(a != b for a, b in zip(c, canon(letras))) <= 1
        return f"{letras} {cifras}" if cerca and g.group(1).upper() != letras else g.group()
    return re.sub(rf"(?<![A-Za-z0-9])([A-Za-z|!1]{{{len(letras)}}})\s?{cifras}(?![A-Za-z0-9])", cambia, texto)


def _varios_modelos(texto: str, modelo: str) -> bool:
    m = re.match(r"[A-Za-z]+", (modelo or "").strip())
    return bool(m) and len({x.upper() for x in re.findall(rf"\b{m.group()}[\s-]?\d+\b", texto, re.I)}) >= 3


def specs_de_imagenes(html: str, url_base: str, tipo: str, modelo: str | None, max_imgs: int = 8) -> dict:
    """{"specs": {...}, "imagenes": [urls leídas con texto], "ocr": [{"url", "chars"}]}. Nunca lanza."""
    res: dict = {"specs": {}, "imagenes": [], "ocr": []}
    try:
        urls = imagenes_de_especificaciones(html, url_base, max_imgs)
    except Exception as e:  # noqa: BLE001
        logger.info("Imágenes de especificaciones sin leer: %s", e)
        return res
    for url in urls:
        try:
            crudo, _error = cliente.obtener_bytes(url, bytes_max=BYTES_MAX_IMAGEN)
            pasadas = ocr.textos_ocr_de_imagen_por_pasada(crudo) if crudo else None
            if not pasadas or not any(pasadas):
                continue
            leidos: dict = {}
            for p in pasadas:  # cada pasada lee distinto la tabla: la primera que da un campo manda
                fila = modelo and fila_del_modelo(_con_modelo_corregido(p, modelo), modelo, tipo) or ""
                for campo, valor in (extraer_specs(fila, tipo) if fila else {}).items():
                    leidos.setdefault(campo, valor)
            if not (modelo and _varios_modelos("\n".join(pasadas), modelo)):
                for campo, valor in ocr.extraer_specs_ocr(pasadas, tipo).items():
                    leidos.setdefault(campo, valor)
            res["ocr"].append({"url": url, "chars": sum(len(p) for p in pasadas)})
            if leidos:
                res["imagenes"].append(url)
                for campo, valor in leidos.items():
                    res["specs"].setdefault(campo, valor)  # la primera imagen que lo dice manda
        except Exception as e:  # noqa: BLE001 — el OCR nunca tumba la lectura de la página
            logger.info("Imagen sin leer (%s): %s", url, e)
    return res
