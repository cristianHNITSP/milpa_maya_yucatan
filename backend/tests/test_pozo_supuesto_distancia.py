"""Sin pozo marcado, el dibujo de ejemplo mide lo que se eligió.

Reportado con la parcela 11 de producción: «Distancia al pozo» en 60 m y el
mapa rotulando "Desde el pozo 13.49 m (ejemplo)" — el cálculo y el dibujo
contaban dos tuberías distintas. El pozo supuesto se corre hacia afuera
hasta que el tramo del pozo a la siembra mida lo elegido.
"""
from sqlalchemy import text

from app import db
from app.calculos.trazado import sprites_equipo
from app.parcelas.models import Parcela


def _tronco(fc):
    return next(f["properties"]["longitud_m"] for f in fc["features"]
                if f["properties"]["tipo"] == "tuberia_ramal"
                and f["properties"]["etiqueta"] == "Tubería desde el pozo")


def test_el_ejemplo_mide_la_distancia_elegida(app):
    with app.app_context():
        pid = db.session.execute(text(
            "SELECT p.id FROM parcelas.parcela p WHERE p.deleted_at IS NULL"
            "   AND p.punto_equipo IS NULL AND p.red_conduccion IS NULL"
            "   AND EXISTS (SELECT 1 FROM parcelas.parcela_celda c"
            "               WHERE c.parcela_id = p.id AND c.cultivo_id IS NOT NULL)"
            " LIMIT 1")).scalar()
        if pid is None:
            return
        p = db.session.get(Parcela, pid)
        try:
            for elegida in (30, 120):
                p.longitud_tuberia_m = elegida
                fc = sprites_equipo(p, {}, 2, None)
                assert fc["origen_punto"] == "supuesto"
                assert abs(_tronco(fc) - elegida) <= 1.0, (elegida, _tronco(fc))
        finally:
            db.session.rollback()
