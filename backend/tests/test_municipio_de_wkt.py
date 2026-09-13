"""municipio_de_wkt: por CONTENCIÓN, no por centroide más cercano.

`gis.municipio.geom` estaba vacío en las 106 filas hasta
`scripts/cargar_limites_municipales.py` — antes de eso, la única forma de
saber "¿en qué municipio cae este punto?" era el centroide más cercano
(`ST_DWithin` + `<->`), y eso falla justo donde más importa: cerca de una
frontera, o cuando el propio `centroide` guardado no es de fiar.

Y no lo era. Se descubrió al escribir este test: 28 de los 106 municipios
tienen un `centroide` que cae FUERA de su propio polígono — el de Mérida,
la capital, está a 27.5 km de su propio territorio (el peor caso del
estado llega a 147 km). Con un punto real dentro de Mérida, el algoritmo
viejo devolvía Muxupip, un municipio vecino que nada tiene que ver.
"""
import pytest
from sqlalchemy import text

from app import db


def test_un_punto_real_dentro_de_merida_resuelve_a_merida(app):
    """Caso reproducido: el bug real, con las coordenadas reales.

    No se inventa el punto: se pide a PostGIS uno que esté GARANTIZADO
    dentro del polígono de Mérida (`ST_PointOnSurface`, a diferencia de
    `ST_Centroid`, nunca cae fuera de una forma cóncava). Es el mismo tipo
    de punto que puede tocar cualquier usuario real trazando su parcela
    dentro del municipio.
    """
    from app.gis.routes import municipio_de_wkt

    with app.app_context():
        fila = db.session.execute(text("""
            SELECT ST_X(ST_PointOnSurface(geom)), ST_Y(ST_PointOnSurface(geom))
              FROM gis.municipio WHERE nomgeo = 'Mérida' AND geom IS NOT NULL
        """)).first()
        if fila is None:
            pytest.skip("Mérida no tiene geom cargado en esta base")
        lng, lat = float(fila[0]), float(fila[1])

        municipio = municipio_de_wkt(f"POINT({lng} {lat})")
        assert municipio is not None
        assert municipio.nomgeo == "Mérida", (
            f"un punto real dentro de Mérida resolvió a {municipio.nomgeo}")


def test_el_centroide_guardado_no_siempre_cae_dentro_de_su_propio_municipio(app):
    """Documenta el hallazgo, no lo corrige.

    Esto NO es responsabilidad de `municipio_de_wkt` —es un dato de
    `gis.municipio.centroide` que viene de otra fuente/carga, ajena a este
    cambio— pero es la razón de que el respaldo por centroide (que sigue
    existiendo, para puntos fuera de todo polígono) no pueda ser la regla
    principal. Se deja fijado aquí para que quien toque `centroide` alguna
    vez sepa que ya estaba así.
    """
    with app.app_context():
        total = db.session.execute(
            text("SELECT COUNT(*) FROM gis.municipio WHERE geom IS NOT NULL")
        ).scalar()
        if not total:
            pytest.skip("no hay geometrías cargadas en gis.municipio")
        fuera = db.session.execute(text("""
            SELECT COUNT(*) FROM gis.municipio
             WHERE geom IS NOT NULL AND centroide IS NOT NULL
               AND NOT ST_Contains(geom, centroide::geometry)
        """)).scalar()
        # No se afirma "cero": se afirma que el hueco existe y está medido,
        # para que un test futuro que sí lo arregle tenga con qué comparar.
        assert fuera > 0, (
            "si esto ya da 0, el dato de centroide se corrigió — "
            "actualiza/retira este test en vez de dejarlo mintiendo")


def test_un_punto_fuera_de_todo_poligono_cae_al_respaldo_por_centroide(app):
    """El respaldo sigue vivo: un punto en el mar, cerca de la costa, no
    se queda sin municipio solo porque el límite de INEGI —una
    simplificación de la costa real— no lo encierra con exactitud."""
    from app.gis.routes import municipio_de_wkt

    with app.app_context():
        fila = db.session.execute(text("""
            SELECT ST_X(centroide::geometry), ST_Y(centroide::geometry)
              FROM gis.municipio WHERE nomgeo = 'Progreso' AND centroide IS NOT NULL
        """)).first()
        if fila is None:
            pytest.skip("Progreso no tiene centroide en esta base")
        lng, lat = float(fila[0]), float(fila[1])
        # Un punto mar adentro, cerca de Progreso pero casi seguro fuera de
        # cualquier polígono municipal (todos terminan en la costa).
        punto_mar = f"POINT({lng} {lat + 0.15})"

        municipio = municipio_de_wkt(punto_mar)
        # No se exige que sea Progreso —depende de qué tan simplificada esté
        # la costa—, solo que el respaldo siga devolviendo ALGO cercano en
        # vez de quedarse sin nada por no caer dentro de ningún polígono.
        assert municipio is not None
