"""Ejecutar una acción sobre VARIAS filas en una sola petición.

Reutiliza la misma función que ya aplica la regla de negocio sobre una fila
—la que usa cada endpoint por-id de siempre (ver auth/routes.py,
catalogo/routes.py, gis/routes.py)—: este módulo no sabe nada de usuarios,
catálogo ni parcelas. Solo corre `accion(id)` una vez por id y junta lo que
salió bien y lo que no. Así el borrado MASIVO nunca reimplementa a mano la
regla de negocio de cada recurso (versión antes de la baja, auditoría, quién
puede tocar qué) — la comparte con el endpoint de uno solo, letra por letra.

Por qué no hay una ruta "masiva" genérica y parametrizada por tabla: eso
convertiría cada 409 por referencias, cada permiso por rol, cada archivo de
versión previo a la baja en una regla escrita en un sitio que no sabe nada
del dominio. Las cuatro líneas que cambian entre recursos (qué modelo, qué
`accion` de auditoría, qué más limpiar) viven donde siempre han vivido: en el
blueprint de ese recurso. Lo único que se comparte es el bucle.
"""
from flask import request

from app import db


class ErrorFila(Exception):
    """Una fila del lote no se pudo procesar. `mensaje` es el mismo texto
    que el endpoint por-id devolvería en `error`, y `status` su código
    HTTP — los dos se reutilizan tal cual cuando esa fila se pide sola."""

    def __init__(self, mensaje: str, status: int = 400):
        super().__init__(mensaje)
        self.status = status


def ids_del_cuerpo():
    """`{"ids": [1, 2, 3]}` del cuerpo JSON, normalizado a enteros.
    `None` si el cuerpo no trae una lista no vacía de enteros — la ruta
    responde 400 con eso."""
    datos = request.get_json(silent=True) or {}
    ids = datos.get("ids")
    if not isinstance(ids, list) or not ids:
        return None
    try:
        return [int(i) for i in ids]
    except (TypeError, ValueError):
        return None


def ejecutar_masivo(ids: list[int], accion) -> dict:
    """`accion(id)` muta la fila y la deja lista para el commit final, o
    lanza `ErrorFila`.

    Cada iteración corre en su propio SAVEPOINT (`Session.begin_nested`):
    sin esto, una sola fila que revienta —ya no existe, algo la
    referencia— envenena la transacción ENTERA de SQLAlchemy y todas las
    que vengan detrás fallan con "This transaction is inactive", aunque en
    sí mismas fueran válidas. Con el SAVEPOINT esa fila se revierte SOLA y
    las demás siguen su curso — la misma garantía que ya daba llamar al
    endpoint por-id N veces desde el cliente, pero en una sola petición y
    una sola conexión, y con un solo `commit()` al final.
    """
    ok: list[int] = []
    fallidos: list[dict] = []
    for item_id in ids:
        try:
            with db.session.begin_nested():
                accion(item_id)
            ok.append(item_id)
        except ErrorFila as exc:
            fallidos.append({"id": item_id, "error": str(exc)})
    db.session.commit()
    return {"ok": ok, "fallidos": fallidos}
