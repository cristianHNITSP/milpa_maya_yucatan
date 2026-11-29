"""Las fichas técnicas en PDF que el bot encuentra, guardadas en el servidor.

Una ficha que hoy está en la tienda mañana puede ya no estar: el candidato
conserva la copia para que quien revisa pueda comprobar lo que el bot leyó.

* Se baja con `scraping.cliente.obtener_bytes` (respeta robots.txt y la
  pausa de cortesía), nunca con otra vía.
* Se deduplica por sha256 del PDF original: la misma ficha enlazada desde
  veinte candidatos se guarda una vez.
* Se comprime con pypdf (objetos idénticos fuera, contenido comprimido) y,
  con Pillow, las imágenes GRANDES se recomprimen a JPEG calidad 80 y como
  mucho 200 ppp. Lo que se conserva es el texto: si la copia comprimida
  perdiera texto, o no pesara menos, se guarda el original tal cual.
* Va a `FICHAS_DIR` (por omisión /var/lib/simdes/fichas, un volumen con
  nombre igual que `REPORTES_DIR`), con el sha256 como nombre. La ruta que
  se guarda en la base es ese nombre, relativo a `FICHAS_DIR`.

ponytail: el PDF se baja completo antes de saber si cabe en `bytes_max_pdf`
(el cliente no corta en streaming); el tope protege la memoria de la
compresión, no el ancho de banda. Y los ppp se estiman con el ancho de la
página, así que una imagen pequeña dentro de una página grande no se baja
de resolución (queda como estaba, nunca peor).
"""
from __future__ import annotations

import hashlib
import io
import ipaddress
import logging
import os
import re
import socket
from pathlib import Path
from urllib.parse import urlparse

log = logging.getLogger(__name__)

# Imágenes más chicas que esto no valen la pena de recomprimir.
_IMAGEN_GRANDE_BYTES = 150 * 1024
_PPP_MAX = 200
_CALIDAD_JPEG = 80
# Lo que debe quedar del texto para dar por buena la copia comprimida.
_TEXTO_MINIMO = 0.95

_NOMBRE = re.compile(r"[0-9a-f]{64}\.(?:pdf|png|jpg|webp)")
_FIRMAS = ((b"\x89PNG\r\n\x1a\n", ".png"), (b"\xff\xd8\xff", ".jpg"))  # webp: RIFF....WEBP, abajo
IMAGEN_MAX_BYTES = 8 * 1024 * 1024


def _extension_de_imagen(crudo: bytes) -> str | None:
    for firma, ext in _FIRMAS:
        if crudo.startswith(firma):
            return ext
    return ".webp" if crudo[:4] == b"RIFF" and crudo[8:12] == b"WEBP" else None


def tipo_mime(nombre: str | None) -> str:
    return {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp"}.get((nombre or "").rsplit(".", 1)[-1], "application/pdf")


def directorio() -> Path:
    return Path(os.getenv("FICHAS_DIR", "/var/lib/simdes/fichas"))


def soltar_documentos(candidato) -> set[str]:
    """Quita los documentos de un candidato (sus filas) y devuelve los archivos que usaba.

    Pedido: el PDF de un candidato se guarda mientras se revisa y, si se descarta, se va
    con todo. Las filas se borran aquí (sin commit); los archivos, con `borrar_huerfanas`
    DESPUÉS del commit, para no dejar una fila apuntando a un archivo borrado si algo falla.
    """
    rutas = {d.ruta for d in candidato.documentos if d.ruta}
    if candidato.ficha_pdf_ruta:
        rutas.add(candidato.ficha_pdf_ruta)
    candidato.documentos.clear()  # delete-orphan: se borran las filas
    candidato.ficha_pdf_ruta = None
    return rutas


def borrar_huerfanas(rutas) -> int:
    """Borra del disco los archivos que ya ningún candidato usa. Los PDF se guardan una
    sola vez por su sha256, así que el mismo archivo puede ser de otro candidato o del
    producto al que se aprobó: esos se quedan. Devuelve cuántos borró."""
    from app.catalogo.models import CandidatoDocumento, ProductoCandidato

    borrados = 0
    for nombre in rutas:
        if (CandidatoDocumento.query.filter_by(ruta=nombre).first()
                or ProductoCandidato.query.filter_by(ficha_pdf_ruta=nombre).first()):
            continue
        ruta = ruta_absoluta(nombre)  # solo <sha256>.pdf dentro de FICHAS_DIR
        if ruta is not None:
            ruta.unlink(missing_ok=True)
            borrados += 1
    return borrados


def ruta_absoluta(nombre: str | None) -> Path | None:
    """El archivo de una ficha guardada, o `None` si el nombre no es de los
    que esta función escribe o apunta fuera de `FICHAS_DIR`. Es lo único que
    la ruta de descarga usa para llegar a un archivo: sin barras, sin `..`,
    solo `<sha256>.pdf`, y ya resuelto (enlaces simbólicos incluidos) tiene
    que seguir dentro del directorio."""
    if not nombre or not _NOMBRE.fullmatch(nombre):
        return None
    raiz = directorio().resolve()
    ruta = (raiz / nombre).resolve()
    if ruta.parent != raiz or not ruta.is_file():
        return None
    return ruta


def _url_publica(url: str) -> bool:
    """Solo http(s) y solo hacia direcciones públicas: la URL sale del texto de
    una página ajena y no puede apuntar al propio servidor (SSRF).

    ponytail: la resolución se comprueba aquí y `requests` vuelve a resolver
    al conectar, y sigue redirecciones; un DNS que cambie entre medias o una
    redirección a una dirección interna no se frena. Para cerrarlo hace falta
    fijar la IP o filtrar en `scraping/cliente.py`."""
    try:
        partes = urlparse(url)
        if partes.scheme not in ("http", "https") or not partes.hostname:
            return False
        direcciones = {i[4][0] for i in socket.getaddrinfo(partes.hostname, partes.port or 443)}
        return bool(direcciones) and all(ipaddress.ip_address(d).is_global for d in direcciones)
    except Exception:  # noqa: BLE001 — sin poder comprobarlo, no se baja
        return False


def _comprimir(crudo: bytes) -> bytes:
    """El PDF comprimido, o `crudo` si no se pudo o no mejora."""
    from pypdf import PdfReader, PdfWriter
    from app.scraping.pdf import tope_de_tiempo

    with tope_de_tiempo():
        lector = PdfReader(io.BytesIO(crudo))
        escritor = PdfWriter(clone_from=lector)
        for pagina in escritor.pages:
            pagina.compress_content_streams()
            ancho_pulgadas = float(pagina.mediabox.width) / 72 or 1
            try:
                imagenes = list(pagina.images)
            except Exception:  # noqa: BLE001
                imagenes = []
            for imagen in imagenes:
                _recomprimir_imagen(imagen, ancho_pulgadas)
        escritor.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
        salida = io.BytesIO()
        escritor.write(salida)
        return salida.getvalue()


def _recomprimir_imagen(imagen, ancho_pulgadas: float) -> None:
    """JPEG 80 y ≤ 200 ppp para una imagen grande. Una imagen rara (con
    transparencia, CMYK, corrupta) se deja como está."""
    try:
        if len(imagen.data) < _IMAGEN_GRANDE_BYTES:
            return
        original = imagen.image
        if original.mode not in ("RGB", "L"):
            return
        ppp = original.width / ancho_pulgadas
        if ppp > _PPP_MAX:
            nuevo_ancho = max(1, round(original.width * _PPP_MAX / ppp))
            nuevo_alto = max(1, round(original.height * _PPP_MAX / ppp))
            original = original.resize((nuevo_ancho, nuevo_alto))
        imagen.replace(original, quality=_CALIDAD_JPEG)
    except Exception:  # noqa: BLE001
        log.debug("Imagen de la ficha sin recomprimir", exc_info=True)


def _conserva_el_texto(antes: str, despues: str | None) -> bool:
    quitar = lambda t: re.sub(r"\s+", "", t or "")  # noqa: E731
    return len(quitar(despues)) >= _TEXTO_MINIMO * len(quitar(antes))


def _escribir(nombre: str, contenido: bytes) -> str:
    carpeta = directorio()
    carpeta.mkdir(parents=True, exist_ok=True)
    temporal = carpeta / f".{nombre}.{os.getpid()}.tmp"
    try:
        temporal.write_bytes(contenido)
        os.replace(temporal, carpeta / nombre)
    finally:
        temporal.unlink(missing_ok=True)
    return nombre


def guardar_ficha(url: str) -> str | None:
    """Baja la ficha PDF (o la imagen de especificaciones png/jpg/webp) de `url` y la guarda. Devuelve su nombre (relativo a
    `FICHAS_DIR`) o `None` si no se pudo o no es una ficha legible."""
    from app.catalogo.capacidad import capacidad_actual
    from app.scraping.cliente import obtener_bytes
    from app.tasks import _texto_de_pdf  # import tardío: tasks importa este módulo

    if not url or not _url_publica(url):
        log.info("Ficha no guardada (dirección no pública): %s", url)
        return None
    crudo, error = obtener_bytes(url)
    if not crudo:
        log.info("Ficha no guardada (%s): %s", error or "vacía", url)
        return None
    imagen = _extension_de_imagen(crudo)
    if imagen:  # tabla de especificaciones publicada como imagen: se guarda tal cual (ya viene comprimida)
        if len(crudo) > IMAGEN_MAX_BYTES:
            return None
        nombre = hashlib.sha256(crudo).hexdigest() + imagen
        return _escribir(nombre, crudo)
    if crudo[:1024].find(b"%PDF-") < 0:
        log.info("Ficha no guardada (no es un PDF): %s", url)
        return None
    if len(crudo) > capacidad_actual()["bytes_max_pdf"]:
        log.info("Ficha no guardada (%d bytes, más de lo que el servidor aguanta ahora): %s",
                 len(crudo), url)
        return None

    nombre = hashlib.sha256(crudo).hexdigest() + ".pdf"
    if (directorio() / nombre).is_file():
        return nombre  # la misma ficha ya estaba guardada

    texto = _texto_de_pdf(crudo)
    if not texto:  # escaneada, cifrada o corrupta: no hay nada que revisar
        log.info("Ficha no guardada (sin texto legible): %s", url)
        return None
    contenido = crudo
    try:
        comprimido = _comprimir(crudo)
        if len(comprimido) < len(crudo) and _conserva_el_texto(texto, _texto_de_pdf(comprimido)):
            contenido = comprimido
    except Exception:  # noqa: BLE001 — sin comprimir, el original sirve igual
        log.info("Ficha sin comprimir: %s", url, exc_info=True)

    return _escribir(nombre, contenido)


def anexar_documento_a_producto(tipo: str, producto_id: int, url: str, titulo: str | None = None,
                               tipo_doc: str = "ficha"):
    """Baja el PDF de `url` y lo deja ligado al producto (sin candidato). Devuelve el
    `CandidatoDocumento` nuevo, el ya existente si el producto ya tenía ese archivo (misma
    huella) o esa url, y `None` si no se pudo guardar. Hace `flush`, no `commit`."""
    from app import db
    from app.catalogo.models import CandidatoDocumento

    propios = CandidatoDocumento.query.filter_by(producto_tipo=tipo, producto_id=producto_id)
    existente = propios.filter_by(url=url[:500]).first()
    if existente:
        return existente
    nombre = guardar_ficha(url)
    if nombre is None:
        return None
    sha = nombre.rsplit(".", 1)[0]
    existente = propios.filter_by(sha256=sha).first()
    if existente:
        return existente
    ruta = ruta_absoluta(nombre)
    doc = CandidatoDocumento(candidato_id=None, url=url[:500], tipo=tipo_doc, titulo=(titulo or None) and titulo[:300],
                             ruta=nombre, sha256=sha, bytes=ruta.stat().st_size if ruta else None,
                             producto_tipo=tipo, producto_id=producto_id)
    db.session.add(doc)
    db.session.flush()
    return doc
