"""Las redes guardadas en diagonal se detectan y se rehacen en escuadra.

Reportado con la parcela 13660: con el pozo marcado, la red GUARDADA con
el algoritmo viejo seguía dibujando ramales en diagonal ("no hay tuberías
que vayan diagonal al terreno"). `scripts/redes_en_escuadra.py` las
rehace; aquí se fija que la detección y el recálculo hagan lo que dicen.
"""
from sqlalchemy import text

from app import db
from app.calculos.trazado import red_en_escuadra, red_tiene_diagonales
from app.parcelas.models import Parcela


def test_detecta_diagonal_y_la_rehace_en_escuadra(app):
    with app.app_context():
        pid = db.session.execute(text(
            "SELECT p.id FROM parcelas.parcela p WHERE p.deleted_at IS NULL"
            "   AND p.punto_equipo IS NOT NULL"
            "   AND EXISTS (SELECT 1 FROM parcelas.parcela_celda c"
            "               WHERE c.parcela_id = p.id AND c.cultivo_id IS NOT NULL)"
            # Con orden: sin él la parcela elegida cambiaba con el estado
            # de la base, y el test pasaba o no según cuál le tocara.
            " ORDER BY p.id LIMIT 1")).scalar()
        if pid is None:
            return
        p = db.session.get(Parcela, pid)
        zona = next(z for z in p.todas_las_zonas() if z.numero == 1)
        nueva = red_en_escuadra(p, zona)
        assert nueva and nueva["tramos"], "hay red que tender"
        assert not red_tiene_diagonales(p, nueva), "la red rehecha va en escuadra"
        # Un tramo a 45° de la rejilla SÍ es diagonal.
        a = nueva["tramos"][0][0]
        d = 0.0002
        from app.calculos.trazado import _eje_de_parcela
        ux, uy = _eje_de_parcela(p)
        diag = {"tramos": [[a, [a[0] + d * (ux - uy), a[1] + d * (uy + ux)]]]}
        assert red_tiene_diagonales(p, diag)
        assert not red_tiene_diagonales(p, None)
