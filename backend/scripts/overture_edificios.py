#!/usr/bin/env python3
"""Descarga y procesa huellas de edificio de Overture Maps para Yucatán.

Complementa (no sustituye) los edificios de OpenFreeMap/OSM que ya usa la
base "Ciudad 3D" del mapa (ver MapView.jsx::FUENTE_EDIFICIOS). Se verificó
con Overpass que en poblados chicos de Yucatán la cobertura de OSM es casi
nula (0 edificios en un poblado de prueba vs. 72 en un área comparable de
Mérida centro) — Overture fusiona OSM + Microsoft ML Buildings + Google Open
Buildings en un solo dataset, con altura real (`height`/`num_floors`) cuando
existe, así que en zonas rurales trae mucho más que OSM solo.

Pipeline:
    1. Consulta el bucket público de Overture (S3, sin credenciales) vía
       DuckDB (extensiones httpfs + spatial), filtrado al bbox de Yucatán
       (mismo bbox que backend/app/gis/_helpers.py::LON_MIN/MAX/LAT_MIN/MAX,
       duplicado aquí porque este script vive fuera del paquete `app` y no
       lo importa, igual que el resto de scripts hermanos). Exporta a
       GeoJSON.
    2. Tilea el GeoJSON a MBTiles (vector) con `ogr2ogr` (driver MBTiles de
       GDAL, ya instalado en este repo para gdalwarp — ver inegi_cem.py).
       NO se usa tippecanoe, la herramienta "estándar" para esto: su release
       más reciente ya no publica binarios prebuilt (solo código fuente), y
       compilarlo pide cmake + libsqlite3-dev + zlib1g-dev que este entorno
       no tiene instalados ni con permiso de instalar por su cuenta (sudo
       pide contraseña). GDAL ya cubre el mismo trabajo (tilear vectores a
       MBTiles) sin ninguna dependencia nueva.
    3. Convierte el MBTiles a PMTiles con el MISMO binario go-pmtiles que ya
       usa inegi_cem.py — ningún paso nuevo aquí.

Salida final: backend/scripts/data/relieve/<clave_edo>_edificios.pmtiles
(mismo directorio que <clave_edo>_15m.pmtiles y <clave_edo>_dosel.pmtiles —
Nginx y el blueprint Flask de respaldo ya lo sirven sin tocar configuración,
ver backend/app/relieve/routes.py::relieve_edificios).

Dependencia no estándar (duckdb CLI) vendored en ./.vendor-bin/duckdb (build
oficial portable, sin compilar):

    curl -sL "$(curl -s https://api.github.com/repos/duckdb/duckdb/releases/latest \
      | grep browser_download_url | grep 'linux-amd64\.gz"' | cut -d'"' -f4)" \
      | gunzip > backend/scripts/.vendor-bin/duckdb
    chmod +x backend/scripts/.vendor-bin/duckdb

(el asset "-musl.gz" NO sirve aquí: enlaza contra musl libc, que este
sistema — glibc — no tiene; hace falta el "-amd64.gz" a secas.)

go-pmtiles se reutiliza tal cual de ./.vendor-bin/pmtiles (ver inegi_cem.py
para cómo se vendoriza). `ogr2ogr` es parte de gdal-bin, ya presente en el
Dockerfile de este repo (ver backend/Dockerfile).

Uso:
    python3 backend/scripts/overture_edificios.py --clave 31

Es un script MANUAL/ocasional (igual que inegi_cem.py/dosel_canopy.py): no
corre en Celery beat. Se vuelve a correr solo cuando se quiera refrescar el
dato (Overture publica una release nueva cada mes).
"""
import argparse
import subprocess
import sys
from pathlib import Path

DATA_DIR = Path(__file__).parent / "data"

# Mismo bbox que backend/app/gis/_helpers.py::LON_MIN/LON_MAX/LAT_MIN/LAT_MAX
# — duplicado a propósito (este script no importa el paquete `app`, igual
# que sus hermanos inegi_cem.py/dosel_canopy.py).
LON_MIN, LON_MAX = -91.0, -87.4
LAT_MIN, LAT_MAX = 19.5, 21.7

# Overture publica una release nueva por mes (formato YYYY-MM-DD.N). Se
# resuelve la más reciente en vivo contra el propio bucket en vez de fijar
# un valor aquí que quedaría viejo al mes siguiente.
S3_BUCKET = "overturemaps-us-west-2"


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
    sql = f"""
        INSTALL httpfs; LOAD httpfs;
        INSTALL spatial; LOAD spatial;
        SET s3_region='us-west-2';
        COPY (
            SELECT id, height, min_height, num_floors, class, geometry
            FROM read_parquet(
                's3://{S3_BUCKET}/release/{release}/theme=buildings/type=building/*',
                hive_partitioning=1
            )
            WHERE bbox.xmin <= {LON_MAX} AND bbox.xmax >= {LON_MIN}
              AND bbox.ymin <= {LAT_MAX} AND bbox.ymax >= {LAT_MIN}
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
            "-dsco", "NAME=edificios", "-dsco", "DESCRIPTION=Edificios Overture Yucatán",
            "-nln", "edificios",
            # Miles de escrituras SQLite pequeñas de golpe (una por tile) —
            # sin esto, cada una espera a que el disco confirme antes de
            # seguir. Es un archivo derivado, reproducible: si se corrompe a
            # medias por un corte de luz, se vuelve a generar sin perder nada.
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
    ap.add_argument("--zoom-min", type=int, default=12)
    ap.add_argument("--zoom-max", type=int, default=15)
    ap.add_argument("--duckdb-bin", default=str(Path(__file__).parent / ".vendor-bin" / "duckdb"))
    ap.add_argument("--pmtiles-bin", default=str(Path(__file__).parent / ".vendor-bin" / "pmtiles"))
    ap.add_argument("--release", default=None, help="Release de Overture (YYYY-MM-DD.N); por defecto, la más reciente")
    ap.add_argument("--skip-query", action="store_true", help="Reusa el GeoJSON ya descargado en data/edificios_tmp/")
    args = ap.parse_args()

    tmp_dir = DATA_DIR / "edificios_tmp"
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

    mbtiles_path = a_mbtiles(geojson_path, args.zoom_min, args.zoom_max)
    print(f"MBTiles: {mbtiles_path}")

    salida_final = DATA_DIR / "relieve" / f"{args.clave}_edificios.pmtiles"
    pmtiles_path = a_pmtiles(mbtiles_path, Path(args.pmtiles_bin), salida_final)
    print(f"PMTiles listo: {pmtiles_path}")


if __name__ == "__main__":
    main()
