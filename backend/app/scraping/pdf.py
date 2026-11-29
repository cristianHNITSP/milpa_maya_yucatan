"""Texto de una ficha técnica en PDF.

Vive aquí y no en `tasks.py` para que la búsqueda y la tarea de fichas usen
la MISMA regla de "tiene texto de verdad".
"""
from __future__ import annotations

import io
import logging
import signal
import threading
from contextlib import contextmanager

from celery.exceptions import SoftTimeLimitExceeded

logger = logging.getLogger(__name__)

# Letras y dígitos mínimos para dar un PDF por legible. Un PDF escaneado
# trae páginas con texto vacío: `"\n".join` de esas páginas es un texto no
# vacío (solo saltos de línea) y pasaba como legible. Una ficha real, por
# corta que sea, pasa de sobra los 100 caracteres alfanuméricos.
MIN_ALFANUMERICOS = 100

# Páginas que se leen como mucho: una ficha técnica cabe en pocas; un
# catálogo de 800 páginas no vale lo que cuesta extraerlo.
MAX_PAGINAS = 40

# Tope de tiempo del análisis de UN PDF, aunque la tarea de Celery tenga más:
# un PDF hostil (pypdf CVE de bucles/recursión) no debe comerse los 540 s.
TOPE_SEGUNDOS = 20


class PdfLento(Exception):
    """El análisis de un PDF pasó del tope de tiempo."""


class _Alarma(BaseException):
    """Lo que lanza SIGALRM: BaseException para que los `except Exception` de
    pypdf y de quien lo use no se la traguen; `tope_de_tiempo` la vuelve PdfLento."""


@contextmanager
def tope_de_tiempo(segundos: float | None = None):
    """Corta el bloque con `PdfLento` pasado el tope.

    SIGALRM interrumpe también bucles de Python puro (lo que hace pypdf) sin
    subproceso ni copiar el PDF. Solo funciona en el hilo principal: el worker
    de Celery (prefork) y gunicorn sync lo son; en otro hilo no hace nada.
    ponytail: un bucle dentro de una extensión C no se interrumpe; el límite
    duro de la tarea de Celery sigue siendo la red de seguridad."""
    if threading.current_thread() is not threading.main_thread():
        yield
        return

    def _alarma(*_):
        raise _Alarma()

    anterior = signal.signal(signal.SIGALRM, _alarma)
    signal.setitimer(signal.ITIMER_REAL, TOPE_SEGUNDOS if segundos is None else segundos)
    try:
        yield
    except _Alarma:
        raise PdfLento("PDF sin terminar en el tiempo permitido") from None
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, anterior)


def texto_legible_de_pdf(crudo: bytes) -> str | None:
    """Texto del PDF, o None si no se pudo leer o no tiene texto real
    (escaneado, cifrado, corrupto).

    Recibe BYTES, no texto: decodificar un PDF a str lo corrompe y pypdf
    falla con "Cannot find Root object in pdf" (por eso existe
    `cliente.obtener_bytes`).
    """
    try:
        from pypdf import PdfReader

        with tope_de_tiempo():
            lector = PdfReader(io.BytesIO(crudo))
            paginas = lector.pages[:MAX_PAGINAS]
            texto = "\n".join((pagina.extract_text() or "") for pagina in paginas)
    except SoftTimeLimitExceeded:
        raise
    except Exception as e:  # noqa: BLE001 — cifrado, corrupto, sin capa de texto
        logger.info("No se pudo extraer texto del PDF: %s", e)
        return None
    if sum(c.isalnum() for c in texto) < MIN_ALFANUMERICOS:
        logger.info("PDF sin texto legible (solo %d caracteres alfanuméricos)",
                    sum(c.isalnum() for c in texto))
        return None
    return texto


def texto_layout_de_pdf(crudo: bytes) -> str | None:
    """Texto del PDF CON la posición horizontal de cada texto (`extraction_mode="layout"`): las tablas conservan sus
    columnas, que es lo que lee `tablas.fila_del_modelo`. Mismo tope de tiempo y de páginas que `texto_legible_de_pdf`;
    None si no se pudo leer o no tiene texto real."""
    try:
        from pypdf import PdfReader

        with tope_de_tiempo():
            lector = PdfReader(io.BytesIO(crudo))
            paginas = lector.pages[:MAX_PAGINAS]
            texto = "\n".join((pagina.extract_text(extraction_mode="layout") or "") for pagina in paginas)
    except SoftTimeLimitExceeded:
        raise
    except Exception as e:  # noqa: BLE001 — cifrado, corrupto, sin capa de texto
        logger.info("No se pudo extraer el texto con layout del PDF: %s", e)
        return None
    if sum(c.isalnum() for c in texto) < MIN_ALFANUMERICOS:
        return None
    return texto


def texto_de_pdf_con_ocr(crudo: bytes) -> tuple[str, str] | None:
    """(texto_plano, texto_layout) de un PDF: el texto normal y su layout si el PDF lo trae y, si no (escaneado,
    solo imágenes), el OCR de sus primeras páginas. None si ninguno da texto.

    Aparte de `texto_legible_de_pdf` a propósito: el OCR cuesta segundos y solo debe correr donde se pide."""
    plano = texto_legible_de_pdf(crudo)
    if plano:
        return plano, texto_layout_de_pdf(crudo) or plano
    from app.scraping.ocr import texto_ocr_de_pdf
    return texto_ocr_de_pdf(crudo)
