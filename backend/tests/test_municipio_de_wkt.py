"""municipio_de_wkt: por CONTENCIÓN, no por centroide más cercano.

`gis.municipio.geom` estaba vacío en las 106 filas hasta
`scripts/cargar_limites_municipales.py` — antes de eso, la única forma de
saber "¿en qué municipio cae este punto?" era el centroide más cercano
(`ST_DWithin` + `<->`), y eso falla justo donde más importa: cerca de una
frontera, o cuando el propio `centroide` guardado no es de fiar.

Al escribir este test se vio que 28 de los 106 centroides caían FUERA de
"su" polígono (el de Mérida, a 27.5 km). Se atribuyó al centroide, pero el
fallo real era otro: esas 28 filas tenían la clave INEGI —y con ella el
polígono— de OTRO municipio (el polígono de Mérida en la fila "Mocochá").
Corregido en la migración c5f2d8e1a930; ver las pruebas del final, que usan
coordenadas reales y no la geometría de la propia base.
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


# ── Con coordenadas REALES, no con la geometría de la propia base ──────────
# La prueba de arriba toma el punto del polígono que la base llama "Mérida",
# así que no podía ver el fallo de verdad: 28 filas tenían la clave INEGI
# (y con ella el polígono) de OTRO municipio. El polígono etiquetado "Mérida"
# era el de Muxupip, y el centro de Mérida caía "en Mocochá". Ver la
# migración c5f2d8e1a930. Estas coordenadas no salen de la base.
@pytest.mark.parametrize("nombre,lng,lat", [
    ("Mérida", -89.6243, 20.9674),     # Plaza Grande
    ("Mocochá", -89.4527, 21.1045),    # el pueblo
    ("Muna", -89.7133, 20.4855),
    ("Muxupip", -89.3294, 21.0431),
    ("Progreso", -89.6634, 21.2817),
])
def test_coordenadas_reales_caen_en_su_municipio(app, nombre, lng, lat):
    from app.gis.routes import municipio_de_wkt

    with app.app_context():
        m = municipio_de_wkt(f"POINT({lng} {lat})")
        assert m is not None and m.nomgeo == nombre


def test_cada_centroide_cae_en_su_propio_poligono(app):
    """Nombre, centroide (y el clima, que se cargó desde él) y polígono son
    del MISMO municipio en cada fila: ningún centroide a más de 1.5 km de su
    polígono (las cabeceras pegadas a un borde quedan a unos cientos de m)."""
    with app.app_context():
        lejos = db.session.execute(text("""
            SELECT nomgeo, round(ST_Distance(geom::geography, centroide::geography))
              FROM gis.municipio
             WHERE geom IS NOT NULL AND centroide IS NOT NULL
               AND ST_Distance(geom::geography, centroide::geography) > 1500
        """)).fetchall()
        assert lejos == []
