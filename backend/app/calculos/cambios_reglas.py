"""¿Cambiaron las reglas del cálculo desde que se calculó esta propuesta?

Las reglas son los parámetros del escenario que usa la app y la curva de Kc
de cada cultivo. Cada cambio ya queda en la auditoría con su antes y su
después (PARAMETRO_* y CULTIVO_EDITAR), así que de ahí se saca CUÁNDO cambió
por última vez algo que mueve el cálculo, y se compara con `reglas_en` de la
propuesta (la hora a la que se calcularon las suyas).

Solo cuenta lo que mueve números: el VALOR de un parámetro, y los Kc, días,
ciclo y raíz de un cultivo. Cambiar la fuente, la nota o el color no deja a
nadie con una propuesta "desactualizada".
"""
from __future__ import annotations

import time

from app.audit.models import Auditoria
from app.calculos.modelos_parametro import ESCENARIO_POR_DEFECTO

CAMPOS_CULTIVO = ("kc_inicial", "kc_medio", "kc_final", "dias_inicial", "dias_desarrollo",
                  "dias_media", "dias_final", "ciclo_dias", "profundidad_raiz_m")
ACCIONES = ("PARAMETRO_EDITAR", "PARAMETRO_CREAR", "PARAMETRO_ELIMINAR", "CULTIVO_EDITAR")

# ponytail: caché por proceso de 60 s. Con varios workers de gunicorn, un cambio
# tarda hasta un minuto en verse en los demás (el que lo hizo la borra al
# momento con `olvidar`). Si eso llegara a estorbar, va a Redis.
_TTL_S = 60
_cache: dict = {"en": 0.0, "valor": None}


def _cambio(antes: dict | None, despues: dict | None, campos) -> bool:
    a, b = antes or {}, despues or {}
    return any(str(a.get(c)) != str(b.get(c)) for c in campos)


def ultimos_cambios() -> dict:
    """`{"parametros": datetime|None, "cultivos": {cultivo_id: datetime}}`."""
    ahora = time.monotonic()
    if _cache["valor"] is not None and ahora - _cache["en"] < _TTL_S:
        return _cache["valor"]
    filas = (Auditoria.query
             .with_entities(Auditoria.accion, Auditoria.registro_id, Auditoria.datos_antes,
                            Auditoria.datos_despues, Auditoria.created_at)
             .filter(Auditoria.accion.in_(ACCIONES))
             .order_by(Auditoria.created_at.desc()).limit(1000).all())
    parametros, cultivos = None, {}
    for accion, registro, antes, despues, en in filas:
        if accion.startswith("PARAMETRO"):
            # El escenario que usa la app; el otro solo mueve el documento de estudio.
            if (despues or antes or {}).get("escenario", ESCENARIO_POR_DEFECTO) != ESCENARIO_POR_DEFECTO:
                continue
            if accion == "PARAMETRO_EDITAR" and not _cambio(antes, despues, ("valor",)):
                continue
            parametros = en if parametros is None or en > parametros else parametros
        elif _cambio(antes, despues, CAMPOS_CULTIVO):
            try:
                cid = int(registro)
            except (TypeError, ValueError):
                continue
            if cid not in cultivos or en > cultivos[cid]:
                cultivos[cid] = en
    valor = {"parametros": parametros, "cultivos": cultivos}
    _cache.update(en=ahora, valor=valor)
    return valor


def olvidar() -> None:
    """Después de guardar un cambio de reglas: que este proceso lo vea ya."""
    _cache["valor"] = None


def cambio_posterior(proyecto, cultivo_ids) -> object | None:
    """La hora del cambio de reglas que dejó atrás a esta propuesta, o None.

    `None` también si la propuesta no tiene `reglas_en` (no se sabe con qué
    reglas se calculó: no se la marca)."""
    calculada = getattr(proyecto, "reglas_en", None)
    if calculada is None:
        return None
    c = ultimos_cambios()
    fechas = [c["parametros"], *(c["cultivos"].get(i) for i in cultivo_ids)]
    posteriores = [f for f in fechas if f is not None and f > calculada]
    return max(posteriores) if posteriores else None
