"""Texto de una ficha técnica en PDF.

Vive aquí y no en `tasks.py` para que la búsqueda y la tarea de fichas usen
la MISMA regla de "tiene texto de verdad".
"""
from __future__ import annotations

import io
import logging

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


def texto_legible_de_pdf(crudo: bytes) -> str | None:
    """Texto del PDF, o None si no se pudo leer o no tiene texto real
    (escaneado, cifrado, corrupto).

    Recibe BYTES, no texto: decodificar un PDF a str lo corrompe y pypdf
    falla con "Cannot find Root object in pdf" (por eso existe
    `cliente.obtener_bytes`).
    """
    try:
        from pypdf import PdfReader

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
