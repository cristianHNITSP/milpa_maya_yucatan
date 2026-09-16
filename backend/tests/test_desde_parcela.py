"""Distancia real de conducción (pozo→parcela) — SIMDES.

Antes esto era SIEMPRE el respaldo fijo de 24 m (el mismo del estudio de
Valladolid), sin importar la parcela. Ahora se calcula de la geometría
real cuando hay un `punto_equipo` marcado.
"""
import pytest

from sqlalchemy import text

from app import db
from app.calculos.desde_parcela import _longitud_conduccion_real
from app.parcelas.models import Parcela


def _parcelas_con_siembra() -> list[int]:
    """Los ids de parcela que tienen al menos una celda con cultivo.

    Consulta directa y no por ORM, igual que `trazado._claves_de_zona`:
    solo hace falta el id, y `parcela_celda` no tiene relación declarada
    en `Parcela`.
    """
    return [f[0] for f in db.session.execute(text("""
        SELECT DISTINCT parcela_id FROM parcelas.parcela_celda
         WHERE cultivo_id IS NOT NULL
    """)).all()]


def test_sin_punto_equipo_no_inventa_una_distancia(app):
    """Sin `punto_equipo` marcado no hay de dónde sacar una distancia real
    — mejor `None` (cae al respaldo fijo de siempre) que un número
    inventado."""
    with app.app_context():
        # `red_conduccion.is_(None)` y `order_by` por el mismo motivo que
        # la prueba de abajo: un trazo guardado se responde sin mirar el
        # pozo (es el primer camino de `_longitud_conduccion_real`), y un
        # `.first()` sin orden no promete qué fila sale.
        parcela = (Parcela.query
                   .filter(Parcela.deleted_at.is_(None),
                           Parcela.punto_equipo.is_(None),
                           Parcela.red_conduccion.is_(None),
                           Parcela.geom.isnot(None))
                   .order_by(Parcela.id)
                   .first())
        if parcela is None:
            pytest.skip("hace falta una parcela sin punto_equipo en la base")
        distancia, origen = _longitud_conduccion_real(parcela)
        assert distancia is None
        assert origen is None


def test_con_punto_equipo_calcula_distancia_real(app):
    """Con `punto_equipo` marcado Y siembra que regar, la distancia sale de
    la geometría real —el largo de la ruta que el mapa dibuja
    (`trazado.longitud_tuberia_en_escuadra`), en escuadra y no en
    diagonal— y no del respaldo fijo.

    ── Por qué la consulta pide celdas sembradas ────────────────────────

    Esta prueba busca su parcela en la base de desarrollo, y pedía solo
    `punto_equipo` + `geom`. Con eso entraba la parcela 9 ("Parcela de
    prueba, reporte"), que tiene pozo pero CERO celdas sembradas: sin
    siembra no hay ruta que medir, `ruta_de_conduccion` devuelve `None` y
    `_longitud_conduccion_real` contesta `(None, None)` — que es lo
    CORRECTO ("no lo sé" antes que un número inventado), no un fallo.

    Así que la prueba fallaba o pasaba según qué fila devolviera primero
    Postgres, y un `.first()` sin `order_by` no promete ninguna: cualquier
    inserción o borrado en `parcelas.parcela` cambia el orden físico del
    recorrido secuencial. Se vio al añadir las pruebas de borrado por
    pares, que crean y purgan parcelas en esta misma base.

    La condición de verdad es "hay algo que regar", y ahora la consulta la
    dice. Con `order_by(Parcela.id)` para que, además, sea siempre la
    misma parcela.
    """
    with app.app_context():
        parcela = (Parcela.query
                   .filter(Parcela.deleted_at.is_(None),
                           Parcela.punto_equipo.isnot(None),
                           Parcela.geom.isnot(None),
                           Parcela.id.in_(_parcelas_con_siembra()))
                   .order_by(Parcela.id)
                   .first())
        if parcela is None:
            pytest.skip("hace falta una parcela con punto_equipo y siembra")
        distancia, origen = _longitud_conduccion_real(parcela)
        assert origen == "marcado"
        assert distancia is not None and distancia >= 0


def test_con_pozo_pero_sin_siembra_no_inventa_una_distancia(app):
    """El caso que delató lo de arriba, ahora como prueba propia: pozo
    marcado pero ninguna celda sembrada. No hay ruta que medir, y la
    respuesta tiene que ser `None` —que cae al respaldo fijo— y no cero
    metros."""
    with app.app_context():
        con_siembra = _parcelas_con_siembra()
        parcela = (Parcela.query
                   .filter(Parcela.deleted_at.is_(None),
                           Parcela.punto_equipo.isnot(None),
                           Parcela.geom.isnot(None),
                           Parcela.red_conduccion.is_(None),
                           ~Parcela.id.in_(con_siembra) if con_siembra else True)
                   .order_by(Parcela.id)
                   .first())
        if parcela is None:
            pytest.skip("hace falta una parcela con pozo y sin siembra")
        assert _longitud_conduccion_real(parcela) == (None, None)
