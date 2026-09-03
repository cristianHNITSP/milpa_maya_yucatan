"""Distancia real de conducción (pozo→parcela) — SIMDES.

Antes esto era SIEMPRE el respaldo fijo de 24 m (el mismo del estudio de
Valladolid), sin importar la parcela. Ahora se calcula de la geometría
real cuando hay un `punto_equipo` marcado.
"""
import pytest

from app.calculos.desde_parcela import _longitud_conduccion_real
from app.parcelas.models import Parcela


def test_sin_punto_equipo_no_inventa_una_distancia(app):
    """Sin `punto_equipo` marcado no hay de dónde sacar una distancia real
    — mejor `None` (cae al respaldo fijo de siempre) que un número
    inventado."""
    with app.app_context():
        parcela = Parcela.query.filter(
            Parcela.deleted_at.is_(None),
            Parcela.punto_equipo.is_(None),
            Parcela.geom.isnot(None),
        ).first()
        if parcela is None:
            pytest.skip("hace falta una parcela sin punto_equipo en la base")
        distancia, origen = _longitud_conduccion_real(parcela)
        assert distancia is None
        assert origen is None


def test_con_punto_equipo_calcula_distancia_real(app):
    """Con `punto_equipo` marcado, la distancia sale de PostGIS
    (`ST_Distance` contra el borde del polígono, en metros de verdad vía
    `::geography`), no del respaldo fijo."""
    with app.app_context():
        parcela = Parcela.query.filter(
            Parcela.deleted_at.is_(None),
            Parcela.punto_equipo.isnot(None),
            Parcela.geom.isnot(None),
        ).first()
        if parcela is None:
            pytest.skip("hace falta una parcela con punto_equipo en la base")
        distancia, origen = _longitud_conduccion_real(parcela)
        assert origen == "marcado"
        assert distancia is not None and distancia >= 0
