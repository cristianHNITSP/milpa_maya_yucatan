"""Las formas aprendidas del extractor (tabla `catalogo.forma_aprendida`).

Cuando una persona corrige un candidato («Guardar corrección»), la tarea
`aprender_de_correccion` vuelve a leer la página y le pide a
`scraping.extraccion_specs.aprender_de_texto` cómo estaba escrito el dato
correcto. Lo que devuelve viene de una página ajena: aquí se sanea antes de
tocar la base, y de aquí lo lee el extractor (`formas_para`).

Una forma 'rechazada' no se usa; 'aprendida' y 'aprobada' sí.
"""
from __future__ import annotations

import logging
import math
import re
import time

import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError

from app import db
from app.catalogo.models import FormaAprendida

log = logging.getLogger(__name__)

CLASES = ("etiqueta", "unidad")
ESTADOS = ("aprendida", "aprobada", "rechazada")
TIPOS = ("bomba", "panel_solar", "controlador", "tuberia")
# Formas que se aceptan de una sola corrección por campo.
MAX_FORMAS_POR_CAMPO = 10

_CONTROL = re.compile(r"[\x00-\x1f\x7f]+")
_TTL_S = 60
_cache: dict[str, tuple[float, list[dict]]] = {}


def limpiar_cache() -> None:
    _cache.clear()


def formas_para(tipo_producto: str) -> list[dict]:
    """Las formas que el bot usa para este tipo (todas las no rechazadas), con
    la forma de lo que devuelve `aprender_de_texto`. Caché corta POR PROCESO:
    una revisión manual llega al bot en menos de un minuto."""
    visto = _cache.get(tipo_producto)
    if visto and time.monotonic() - visto[0] < _TTL_S:
        return visto[1]
    try:
        filas = (FormaAprendida.query
                 .filter(FormaAprendida.tipo_producto == tipo_producto,
                         FormaAprendida.estado != "rechazada")
                 .order_by(FormaAprendida.id).all())
        formas = [{"clase": f.clase, "campo": f.campo, "tipo_producto": f.tipo_producto,
                   "forma": f.forma, "factor": f.factor, "ejemplo": f.ejemplo} for f in filas]
        db.session.commit()  # cierra la transacción de solo lectura
    except Exception:  # noqa: BLE001 — sin la tabla (migración pendiente) el bot sigue
        db.session.rollback()
        log.warning("No se pudieron leer las formas aprendidas", exc_info=True)
        return []
    _cache[tipo_producto] = (time.monotonic(), formas)
    return formas


def sanear(forma, tipo_producto: str, campo_cambiado: str) -> dict | None:
    """Una forma devuelta por el extractor, lista para guardar, o None si no
    sirve. Nada de lo que traiga se fía: viene de texto de una página ajena."""
    if not isinstance(forma, dict) or forma.get("clase") not in CLASES:
        return None
    texto = forma.get("forma")
    if not isinstance(texto, str):
        return None
    texto = re.sub(r"\s+", " ", _CONTROL.sub(" ", texto)).strip()
    if not texto or len(texto) > 200:
        return None
    campo = forma.get("campo") if isinstance(forma.get("campo"), str) else campo_cambiado
    campo = _CONTROL.sub("", campo).strip()[:60]
    if not campo:
        return None
    factor = forma.get("factor")
    if factor is not None:
        try:
            factor = float(factor)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(factor) or factor == 0 or abs(factor) > 1e12:
            return None
    ejemplo = forma.get("ejemplo")
    ejemplo = _CONTROL.sub(" ", ejemplo).strip()[:300] if isinstance(ejemplo, str) else None
    return {"tipo_producto": tipo_producto, "campo": campo, "clase": forma["clase"],
            "forma": texto, "factor": factor, "ejemplo": ejemplo or None}


def _sumar_una_vez(f: dict) -> bool:
    return bool(FormaAprendida.query.filter_by(
        tipo_producto=f["tipo_producto"], campo=f["campo"], clase=f["clase"], forma=f["forma"],
    ).update({FormaAprendida.veces: FormaAprendida.veces + 1}, synchronize_session=False))


def guardar(formas: list[dict], *, candidato_id: int | None, usuario_id: int | None,
            dominio: str | None) -> int:
    """Guarda las formas (ya saneadas) o suma una vez a `veces` a las que ya
    existen. El choque de dos tareas a la vez lo resuelve la restricción única,
    no una lectura previa. Devuelve cuántas tocó. No hace commit."""
    tocadas = 0
    for f in formas:
        if _sumar_una_vez(f):
            tocadas += 1
            continue
        try:
            with db.session.begin_nested():
                db.session.add(FormaAprendida(
                    **f, candidato_id=candidato_id, usuario_id=usuario_id,
                    dominio=(dominio or None) and dominio[:120]))
            tocadas += 1
        except IntegrityError:  # otra tarea la creó entre medias
            tocadas += int(_sumar_una_vez(f))
    limpiar_cache()
    return tocadas
