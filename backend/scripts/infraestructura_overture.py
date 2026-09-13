#!/usr/bin/env python3
"""Descarga y procesa infraestructura vertical de Overture Maps para Yucatán:
torres de agua, silos, tanques de almacenamiento y torres de comunicación.

Mismo motivo que overture_edificios.py: OSM apenas tiene esto mapeado en
Yucatán (comprobado en vivo contra Overpass — el propio tag `man_made=*`
sobre este bbox no acerca ni de lejos lo que trae Overture), y Overture ya
fusiona OSM + fuentes satelitales en un solo dataset público, sin llave.

Comprobado con DuckDB antes de escribir esto (bbox completo, release
2026-08-19.0, tema `base`/tipo `infrastructure`): 114 torres de agua, 145
silos, 50 tanques de almacenamiento, 104 torres de comunicación — el resto
del tipo (postes de electricidad, cruces peatonales, paradas de camión...)
NO es lo que se busca aquí, se deja fuera a propósito (ver `CLASES` abajo).

Pipeline — MISMO que overture_edificios.py, un tema/tipo distinto:
    1. DuckDB (httpfs + spatial) contra el bucket público de Overture,
       filtrado al bbox de Yucatán y a las 4 clases de `CLASES`.
    2. Normalizar TODO a POLÍGONO (`normalizar_geometrias`, en Python, no en
       SQL): quien ya trae contorno real (comprobado: 101/145 silos, 49/50
       tanques, 10/114 torres de agua) lo conserva; quien solo trae un
       PUNTO (todas las antenas, y el resto) se convierte en un octágono
       pequeño alrededor de ese punto, con el radio de `RADIO_M_POR_CLASE`.
       Sin esto la capa era pines PLANOS sobre el mapa — pedido explícito
       "infraestructura 3D", no insignias — y un punto no tiene volumen que
       extruir: `fill-extrusion` (igual que usan los edificios,
       MapView.jsx) exige un polígono.
    3. `ogr2ogr` a MBTiles, igual que sus hermanos.
    4. go-pmtiles vendorizado a PMTiles.

Salida final: backend/scripts/data/relieve/<clave_edo>_infraestructura.pmtiles
(mismo directorio/convención — Nginx y el blueprint Flask de respaldo ya lo
sirven sin tocar configuración, ver
backend/app/relieve/routes.py::relieve_infraestructura).

Dependencias: duckdb CLI y go-pmtiles vendorizados en ./.vendor-bin/ (ver
overture_edificios.py para cómo se consiguieron). `ogr2ogr` de gdal-bin, ya
en el Dockerfile.

Uso:
    python3 backend/scripts/infraestructura_overture.py --clave 31

Manual/ocasional, igual que sus hermanos: no corre en Celery beat.
"""
import argparse
import json
import math
import subprocess
import sys
from pathlib import Path

DATA_DIR = Path(__file__).parent / "data"

# Mismo bbox que backend/app/gis/_helpers.py::LON_MIN/LON_MAX/LAT_MIN/LAT_MAX
LON_MIN, LON_MAX = -91.0, -87.4
LAT_MIN, LAT_MAX = 19.5, 21.7

S3_BUCKET = "overturemaps-us-west-2"

# `class` de Overture (tema `base`, tipo `infrastructure`) que sí sirven de
# referencia visual — el resto del tipo (postes eléctricos, cruces
# peatonales, paradas de camión, bordillos...) es ruido de basemap, no
# landmark. Comprobado en vivo: 8222 `power_tower` solos habrían enterrado
# cualquier otra cosa si no se filtrara por clase.
CLASES = ["water_tower", "silo", "storage_tank", "communication_tower"]

# Radio (metros) del octágono sintético para quien llega como PUNTO — ver
# `normalizar_geometrias`. No pretende ser la huella real (esa no la trae el
# dato), es la silueta MÍNIMA que hace que el objeto se lea como un volumen
# y no como una aguja de un píxel. Antena angosta a propósito: un silo y una
# torre de telefonía no deberían leerse con el mismo grosor.
RADIO_M_POR_CLASE = {
    "water_tower": 4.0,
    "silo": 4.0,
    "storage_tank": 5.0,
    "communication_tower": 1.2,
}

# Altura (metros) de RESPALDO cuando Overture no trae `height` — comprobado
# en vivo: de 413 features, solo 6 traen altura real. MapView.jsx aplica
# esto vía `coalesce` (mismo patrón que ya usa para `ciudad3d-edificios`),
# así que un valor real en el dato SIEMPRE gana sobre este respaldo; estos
# números solo entran cuando no hay nada mejor. Salen de los 6 casos reales
# vistos (torres de agua 5-15 m, antenas 25-50 m) más criterio de bulto
# típico para silo/tanque.
ALTURA_M_POR_CLASE = {
    "water_tower": 10.0,
    "silo": 10.0,
    "storage_tank": 6.0,
    "communication_tower": 30.0,
}


def _octagono(lon: float, lat: float, radio_m: float) -> dict:
    """Polígono regular de 8 lados alrededor de (lon, lat), aproximando
    metros a grados localmente (suficiente a esta escala — unos metros de
    radio — no hace falta una proyección real)."""
    lat_rad = math.radians(lat)
    m_por_grado_lat = 111_320.0
    m_por_grado_lon = 111_320.0 * math.cos(lat_rad)
    anillo = []
    for i in range(8):
        ang = 2 * math.pi * i / 8
        dx_m = radio_m * math.cos(ang)
        dy_m = radio_m * math.sin(ang)
        anillo.append([lon + dx_m / m_por_grado_lon, lat + dy_m / m_por_grado_lat])
    anillo.append(anillo[0])
    return {"type": "Polygon", "coordinates": [anillo]}


def normalizar_geometrias(geojson_path: Path) -> None:
    """Convierte cada feature de geometría PUNTO en un octágono pequeño
    (radio por clase); deja intacta la que ya venga como polígono/
    multipolígono (la huella real que Overture sí trae para una parte del
    dato). Reescribe el archivo in-place."""
    datos = json.loads(geojson_path.read_text())
    for f in datos["features"]:
        geom = f["geometry"]
        if geom["type"] != "Point":
            continue
        clase = f["properties"].get("class")
        radio = RADIO_M_POR_CLASE.get(clase, 3.0)
        lon, lat = geom["coordinates"]
        f["geometry"] = _octagono(lon, lat, radio)
    geojson_path.write_text(json.dumps(datos))


def release_mas_reciente() -> str:
    import urllib.request
    import re

    url = f"https://{S3_BUCKET}.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/"
    with urllib.request.urlopen(url) as resp:
        xml = resp.read().decode("utf-8")
    releases = sorted(re.findall(r"release/([\d.-]+)/", xml))
    if not releases:
        raise RuntimeError("No se encontró ninguna release de Overture en el bucket")
    return releases[-1]


def consultar_overture(duckdb_bin: Path, release: str, salida_geojson: Path) -> Path:
    salida_geojson.parent.mkdir(parents=True, exist_ok=True)
    clases_sql = ", ".join(f"'{c}'" for c in CLASES)
    sql = f"""
        INSTALL httpfs; LOAD httpfs;
        INSTALL spatial; LOAD spatial;
        SET s3_region='us-west-2';
        COPY (
            SELECT id, class, height, names.primary AS name, geometry
            FROM read_parquet(
                's3://{S3_BUCKET}/release/{release}/theme=base/type=infrastructure/*',
                hive_partitioning=1
            )
            WHERE bbox.xmin <= {LON_MAX} AND bbox.xmax >= {LON_MIN}
              AND bbox.ymin <= {LAT_MAX} AND bbox.ymax >= {LAT_MIN}
              AND class IN ({clases_sql})
        ) TO '{salida_geojson}'
        WITH (FORMAT GDAL, DRIVER 'GeoJSON');
    """
    subprocess.run([str(duckdb_bin), "-c", sql], check=True)
    return salida_geojson


def a_mbtiles(geojson_path: Path, zoom_min: int, zoom_max: int) -> Path:
    salida = geojson_path.with_suffix(".mbtiles")
    salida.unlink(missing_ok=True)
    subprocess.run(
        [
            "ogr2ogr", "-f", "MBTILES", str(salida), str(geojson_path),
            "-dsco", f"MINZOOM={zoom_min}", "-dsco", f"MAXZOOM={zoom_max}",
            "-dsco", "NAME=infraestructura", "-dsco", "DESCRIPTION=Infraestructura vertical Yucatán",
            "-nln", "infraestructura",
            "--config", "OGR_SQLITE_SYNCHRONOUS", "OFF",
        ],
        check=True,
    )
    return salida


def a_pmtiles(mbtiles_path: Path, pmtiles_bin: Path, salida: Path) -> Path:
    salida.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [str(pmtiles_bin), "convert", str(mbtiles_path), str(salida), "--force"],
        check=True,
    )
    return salida


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--clave", default="31", help="Clave de entidad (31 = Yucatán)")
    ap.add_argument("--zoom-min", type=int, default=10)
    ap.add_argument("--zoom-max", type=int, default=15)
    ap.add_argument("--duckdb-bin", default=str(Path(__file__).parent / ".vendor-bin" / "duckdb"))
    ap.add_argument("--pmtiles-bin", default=str(Path(__file__).parent / ".vendor-bin" / "pmtiles"))
    ap.add_argument("--release", default=None, help="Release de Overture (YYYY-MM-DD.N); por defecto, la más reciente")
    ap.add_argument("--skip-query", action="store_true", help="Reusa el GeoJSON ya descargado en data/infraestructura_tmp/")
    args = ap.parse_args()

    tmp_dir = DATA_DIR / "infraestructura_tmp"
    geojson_path = tmp_dir / "yucatan.geojson"

    if args.skip_query:
        if not geojson_path.exists():
            print(f"No existe {geojson_path}, quita --skip-query", file=sys.stderr)
            sys.exit(1)
    else:
        release = args.release or release_mas_reciente()
        print(f"Release de Overture: {release}")
        consultar_overture(Path(args.duckdb_bin), release, geojson_path)
        print(f"GeoJSON: {geojson_path}")
        normalizar_geometrias(geojson_path)
        print("Geometrías normalizadas a polígono (puntos -> octágono)")

    mbtiles_path = a_mbtiles(geojson_path, args.zoom_min, args.zoom_max)
    print(f"MBTiles: {mbtiles_path}")

    salida_final = DATA_DIR / "relieve" / f"{args.clave}_infraestructura.pmtiles"
    pmtiles_path = a_pmtiles(mbtiles_path, Path(args.pmtiles_bin), salida_final)
    print(f"PMTiles listo: {pmtiles_path}")


if __name__ == "__main__":
    main()
