"""OCR de fichas técnicas que son IMAGEN (PDF escaneado, .jpg/.png/.webp).

`pdftoppm` (poppler) pasa las primeras páginas a PNG y `tesseract` lee cada una. Los dos son binarios del sistema
(ver backend/Dockerfile); si no están instalados, o algo tarda o pesa de más, todo devuelve None sin tronar: el OCR
es el último recurso y nunca debe tumbar la tarea que lo llama.

Seguridad de los subprocesos: siempre una LISTA de argumentos (nunca shell), con rutas absolutas de `shutil.which`,
opciones fijas y archivos propios dentro de un directorio temporal; lo único que viene de fuera son los BYTES del
archivo, que se escriben a disco con un nombre que elegimos nosotros.
"""
from __future__ import annotations

import logging
import re
import shutil
# Solo se lanzan tesseract y pdftoppm, con argumentos fijos.
import subprocess  # nosec B404
import tempfile
import time
from pathlib import Path

logger = logging.getLogger(__name__)

MAX_BYTES = 15 * 1024 * 1024   # un archivo más pesado no es una ficha
TOPE_PAGINA = 45               # segundos por página y pasada (tesseract)
TOPE_TOTAL = 180               # segundos para todo el archivo
TOPE_RASTER = 60               # segundos de pdftoppm para todas las páginas pedidas
MIN_ALFANUMERICOS_OCR = 30     # menos que esto es ruido de reconocimiento, no una ficha
_IDIOMAS = "spa+eng+por"
# Dos pasadas por página: psm 4 (columnas de texto de distinta altura: lee tablas y fichas de producto) y psm 6
# (un solo bloque uniforme). La primera manda; la segunda solo completa.
_PASADAS = ("4", "6")
DPI = "300"


class _Sobrepasado(Exception):
    pass


def _binario(nombre: str) -> str | None:
    return shutil.which(nombre)


def _correr(args: list[str], timeout: float) -> subprocess.CompletedProcess | None:
    # `args` es una lista con el binario resuelto por `which`, opciones fijas y rutas dentro de nuestro tempdir.
    try:
        return subprocess.run(args, capture_output=True, timeout=max(1.0, timeout), check=False)  # nosec B603 B607 (lista de argumentos fija, sin shell)
    except subprocess.TimeoutExpired:
        raise _Sobrepasado from None
    except OSError as e:
        logger.info("No se pudo ejecutar %s: %s", args[0], e)
        return None


def _leer_pagina(tesseract: str, png: Path, timeout: float, psm: str) -> str:
    r = _correr([tesseract, str(png), "stdout", "-l", _IDIOMAS, "--psm", psm, "-c", "preserve_interword_spaces=1"],
                timeout)
    return r.stdout.decode("utf-8", "replace") if r is not None and r.returncode == 0 else ""


def _resultado(pasadas: list[str] | None) -> tuple[str, str] | None:
    """(texto plano, texto layout): el plano une las pasadas (la primera va primero) con los espacios juntos; el
    layout es la primera pasada tal cual, con los espacios entre columnas."""
    if not pasadas or sum(c.isalnum() for c in pasadas[0]) < MIN_ALFANUMERICOS_OCR:
        return None
    unidas = "\n".join(pasadas)
    plano = "\n".join(re.sub(r"[ \t]{2,}", " ", linea).strip() for linea in unidas.splitlines())
    return plano, pasadas[0]


def _por_pasada(paginas_png: list[Path], tesseract: str, inicio: float) -> list[str]:
    """Un texto por pasada (psm 4, psm 6), cada uno con todas las páginas."""
    salida = []
    for psm in _PASADAS:
        textos = []
        for png in paginas_png:
            restante = TOPE_TOTAL - (time.monotonic() - inicio)
            if restante <= 1:
                raise _Sobrepasado
            textos.append(_leer_pagina(tesseract, png, min(TOPE_PAGINA, restante), psm).replace("\f", "\n"))
        salida.append("\n".join(textos))
    return salida


def textos_ocr_por_pasada(crudo: bytes, paginas: int = 4) -> list[str] | None:
    """El texto de cada pasada de OCR, la de psm 4 primero (su layout conserva los espacios), o None si no se pudo.
    Para quien quiera extraer por separado y unir con prioridad a la primera: dos lecturas del mismo dato con
    ruido («1.25» y «1.2») se contradirían si se leyeran juntas."""
    if not crudo or len(crudo) > MAX_BYTES:
        return None
    pdftoppm, tesseract = _binario("pdftoppm"), _binario("tesseract")
    if not pdftoppm or not tesseract:
        logger.info("OCR no disponible: falta pdftoppm o tesseract")
        return None
    inicio = time.monotonic()
    try:
        with tempfile.TemporaryDirectory(prefix="ocr_") as d:
            pdf = Path(d) / "ficha.pdf"
            pdf.write_bytes(crudo)
            r = _correr([pdftoppm, "-r", DPI, "-gray", "-png", "-f", "1", "-l", str(max(1, paginas)),
                         str(pdf), str(Path(d) / "pag")], TOPE_RASTER)
            if r is None or r.returncode != 0:
                return None
            return _por_pasada(sorted(Path(d).glob("pag-*.png"))[:paginas], tesseract, inicio)
    except _Sobrepasado:
        logger.info("OCR sin terminar en el tiempo permitido")
        return None
    except Exception as e:  # noqa: BLE001 — el OCR nunca tumba a quien lo llama
        logger.info("OCR de PDF falló: %s", e)
        return None


def texto_ocr_de_pdf(crudo: bytes, paginas: int = 4) -> tuple[str, str] | None:
    """(texto_plano, texto_layout) de las primeras `paginas` de un PDF escaneado, o None si no se pudo (sin
    binarios, demasiado pesado, tiempo agotado, sin texto reconocible)."""
    return _resultado(textos_ocr_por_pasada(crudo, paginas))


def extraer_specs_ocr(pasadas: list[str], tipo_producto: str) -> dict:
    """`extraer_specs` por pasada, unido con prioridad a la primera: la segunda solo aporta campos que la primera
    no dio, así una cifra leída distinto por ruido no se vuelve ambigua."""
    from app.scraping.extraccion_specs import extraer_specs
    specs: dict = {}
    for texto in pasadas:
        for campo, valor in extraer_specs(texto, tipo_producto).items():
            specs.setdefault(campo, valor)
    return specs


def _extension(crudo: bytes) -> str | None:
    if crudo[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if crudo[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if crudo[:4] == b"RIFF" and crudo[8:12] == b"WEBP":
        return ".webp"
    return None


def _preparar_imagen(crudo: bytes) -> bytes:
    """PNG en gris sin las líneas de las tablas (las rejillas confunden a tesseract: lee las filas como una sola
    columna o pierde cifras) y al doble si la imagen es chica (una tabla de 700 px de ancho no se lee). Si algo
    falla, la imagen original."""
    try:
        import io

        import numpy as np
        from PIL import Image
        imagen = Image.open(io.BytesIO(crudo)).convert("L")
        if imagen.width * imagen.height > 30_000_000:
            return crudo
        a = np.array(imagen)
        oscuro = a < 140
        for eje in (1, 0):  # tramos oscuros largos y rectos (horizontales, luego verticales) son líneas, no letras
            m = oscuro if eje == 1 else oscuro.T
            v = a if eje == 1 else a.T
            for i in range(m.shape[0]):
                d = np.diff(np.concatenate(([0], m[i].view(np.int8), [0])))
                for s, e in zip(np.where(d == 1)[0], np.where(d == -1)[0]):
                    if e - s >= 50:
                        v[i, max(0, s - 1):e + 1] = 255
        imagen = Image.fromarray(a)
        if imagen.width < 1500:
            imagen = imagen.resize((imagen.width * 2, imagen.height * 2), Image.LANCZOS)
        salida = io.BytesIO()
        imagen.save(salida, format="PNG")
        return salida.getvalue()
    except Exception as e:  # noqa: BLE001
        logger.info("Imagen sin preparar para OCR: %s", e)
        return crudo


def textos_ocr_de_imagen_por_pasada(crudo: bytes) -> list[str] | None:
    """Como `textos_ocr_por_pasada`, para una imagen .jpg, .png o .webp (preparada antes: sin rejillas y ampliada)."""
    if not crudo or len(crudo) > MAX_BYTES:
        return None
    tesseract = _binario("tesseract")
    if not _extension(crudo) or not tesseract:
        return None
    try:
        with tempfile.TemporaryDirectory(prefix="ocr_") as d:
            imagen = Path(d) / "ficha.png"
            imagen.write_bytes(_preparar_imagen(crudo))
            return _por_pasada([imagen], tesseract, time.monotonic())
    except _Sobrepasado:
        return None
    except Exception as e:  # noqa: BLE001
        logger.info("OCR de imagen falló: %s", e)
        return None


def texto_ocr_de_imagen(crudo: bytes) -> tuple[str, str] | None:
    """Como `texto_ocr_de_pdf`, para una imagen .jpg, .png o .webp de una ficha (mismas dos pasadas)."""
    return _resultado(textos_ocr_de_imagen_por_pasada(crudo))
