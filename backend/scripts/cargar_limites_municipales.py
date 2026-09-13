#!/usr/bin/env python3
"""Carga los polígonos municipales de INEGI en gis.municipio.geom.

`gis.municipio` ya existía con 106 filas —nombre, clave, centroide—, pero
`geom` estaba vacío en TODAS: nunca se cargó, porque ningún script lo hacía.
Sin polígono no hay límites que dibujar en el mapa, y "¿en qué municipio cae
esta parcela?" se contestaba con el CENTROIDE MÁS CERCANO en vez de con el
que de verdad la contiene (ver `municipio_de_wkt`/`municipio_en` en
app/gis/routes.py) — un error real cerca de cualquier frontera municipal.

El dato ya estaba en el repo, sin usar: `recursos/municipios_yucatan.geojson`
es el Marco Geoestadístico 2020 de INEGI, el mismo que
generar_relieve_offline.py ya usa para recortar el relieve por municipio.
No hace falta bajar nada de INEGI otra vez.

Uso (dentro del contenedor, para tener la conexión a la BD):
    docker exec simdes-api python scripts/cargar_limites_municipales.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import text  # noqa: E402

from app import create_app, db  # noqa: E402

GEOJSON = Path(__file__).parent / "recursos" / "municipios_yucatan.geojson"


def main():
    datos = json.loads(GEOJSON.read_text())
    app = create_app()
    with app.app_context():
        actualizados = sin_pareja = 0
        for f in datos["features"]:
            cvegeo = f["properties"]["CVEGEO"]
            geom_json = json.dumps(f["geometry"])
            # ST_Multi: el GeoJSON trae Polygon o MultiPolygon según el
            # municipio (algunos de la costa tienen islotes, la mayoría no),
            # y la columna es MULTIPOLYGON — sin esto, el primer municipio
            # con Polygon simple habría reventado la carga a la mitad.
            res = db.session.execute(
                text("""
                    UPDATE gis.municipio
                       SET geom = ST_Multi(ST_SetSRID(
                               ST_GeomFromGeoJSON(:geom_json), 4326))
                     WHERE cvegeo = :cvegeo
                """),
                {"geom_json": geom_json, "cvegeo": cvegeo},
            )
            if res.rowcount:
                actualizados += res.rowcount
            else:
                sin_pareja += 1
                print(f"  sin fila en gis.municipio para CVEGEO {cvegeo} "
                      f"({f['properties'].get('NOMGEO')})", file=sys.stderr)
        db.session.commit()

        total = db.session.execute(
            text("SELECT COUNT(*) FROM gis.municipio")).scalar()
        con_geom = db.session.execute(
            text("SELECT COUNT(*) FROM gis.municipio WHERE geom IS NOT NULL")
        ).scalar()
        print(f"Actualizados: {actualizados} / {total} municipios "
              f"({con_geom} con geometría ahora). Sin pareja: {sin_pareja}.")


if __name__ == "__main__":
    main()
