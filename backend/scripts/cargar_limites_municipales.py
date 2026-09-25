#!/usr/bin/env python3
"""Carga los polígonos municipales de INEGI en gis.municipio.geom.

`gis.municipio` ya existía con 106 filas —nombre, clave, centroide—, pero
`geom` estaba vacío en TODAS: nunca se cargó, porque ningún script lo hacía.
Sin polígono no hay límites que dibujar en el mapa, y "¿en qué municipio cae
esta parcela?" se contestaba con el CENTROIDE MÁS CERCANO en vez de con el
que de verdad la contiene (ver `municipio_de_wkt`/`municipio_en` en
app/gis/routes.py) — un error real cerca de cualquier frontera municipal.

El dato ya estaba en el repo, sin usar: `recursos/municipios_yucatan.geojson`
es el Marco Geoestadístico 2020 de INEGI. No hace falta bajar nada de INEGI
otra vez.

Uso (dentro del contenedor, para tener la conexión a la BD):
    docker exec simdes-api python scripts/cargar_limites_municipales.py
"""
import json
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import text  # noqa: E402

GEOJSON = Path(__file__).parent / "recursos" / "municipios_yucatan.geojson"


def _norm(nombre: str) -> str:
    sin_acentos = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode()
    return " ".join(sin_acentos.lower().split())


def alinear_con_inegi(sesion) -> int:
    """Pone a cada fila de `gis.municipio` la clave INEGI y el polígono de SU
    nombre, según el Marco Geoestadístico. Devuelve cuántas filas tocó.

    Se empareja por NOMBRE (sin acentos ni mayúsculas) y no por clave: la
    lista del seed traía 28 claves cruzadas (Mérida con la de Mocochá, Muna con
    la de Muxupip…, dos listas ordenadas con distinto criterio para los
    acentos), y cargar por clave dejaba el polígono de Mérida en la fila
    "Mocochá". Nombre, centroide y clima van juntos por fila; lo que se alinea
    con ellos es la clave y el polígono. Ver la migración c5f2d8e1a930.
    """
    features = json.loads(GEOJSON.read_text())["features"]
    filas = {_norm(n): i for i, n in sesion.execute(text("SELECT id, nomgeo FROM gis.municipio"))}
    faltan = [f["properties"]["NOMGEO"] for f in features if _norm(f["properties"]["NOMGEO"]) not in filas]
    if faltan:
        raise RuntimeError(f"Municipios de INEGI sin fila por nombre: {faltan}")
    # La clave es única: primero se aparta, luego se pone la buena.
    sesion.execute(text("UPDATE gis.municipio SET cvegeo = 'tmp' || id"))
    for f in features:
        p = f["properties"]
        # ST_Multi: el GeoJSON trae Polygon o MultiPolygon según el municipio
        # (los de la costa con islotes) y la columna es MULTIPOLYGON.
        sesion.execute(
            text("""
                UPDATE gis.municipio
                   SET cvegeo = :cvegeo, cve_mun = :cve_mun,
                       geom = ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(:geom), 4326))
                 WHERE id = :id
            """),
            {"cvegeo": p["CVEGEO"], "cve_mun": int(p["CVE_MUN"]),
             "geom": json.dumps(f["geometry"]), "id": filas[_norm(p["NOMGEO"])]},
        )
    return len(features)


def main():
    from app import create_app, db

    app = create_app()
    with app.app_context():
        n = alinear_con_inegi(db.session)
        db.session.commit()
        con_geom = db.session.execute(
            text("SELECT COUNT(*) FROM gis.municipio WHERE geom IS NOT NULL")).scalar()
        print(f"Alineados con INEGI: {n} municipios ({con_geom} con polígono).")


if __name__ == "__main__":
    main()
