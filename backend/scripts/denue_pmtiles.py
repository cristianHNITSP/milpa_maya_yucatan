#!/usr/bin/env python3
"""Negocios del DENUE (tabla gis.denue_negocio) → <clave>_negocios.pmtiles.

Por qué teselas y no GeoJSON por radio: el mapa pedía los negocios por celdas
de 4 km (1500 por celda), los acumulaba en memoria (hasta 120 celdas, 180 mil
puntos) y en CADA movimiento de cámara reenviaba todo a MapLibre con
`setData`, además de guardarlo en localStorage con un JSON.stringify
síncrono que no cabía en sus 5 MB. En teselas vectoriales MapLibre solo carga
lo visible, lo decodifica en su worker, y el archivo se descarga para usarlo
sin conexión con el mismo sistema que el resto de capas (relieveOffline.js).

Mismo pipeline que osm_calles.py: ogr2ogr → MBTiles (con grupos de zoom,
ver ZOOM_POR_GRUPO["negocios"]) → go-pmtiles → rename atómico sobre el
archivo que el servidor está sirviendo.

Uso (desde el host, con la base publicada en 127.0.0.1:5432 por el override):
    python3 backend/scripts/denue_pmtiles.py
Lo llama también la tarea mensual `actualizar_denue` tras recargar la tabla.
"""
import argparse
import importlib.util
import os
import socket
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
from osm_calles import a_mbtiles, a_pmtiles  # noqa: E402

# denue.py por su ruta y no `from app.gis.denue import`: eso ejecutaría
# app/__init__.py (Flask y todo) en el host, donde corre este script.
_spec = importlib.util.spec_from_file_location(
    "denue_giros", Path(__file__).resolve().parents[1] / "app" / "gis" / "denue.py")
_denue = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_denue)
sql_giro = _denue.sql_giro
sql_punto = _denue.sql_punto

AQUI = Path(__file__).resolve().parent
DATA_DIR = AQUI / "data"


def cadena_pg(url: str) -> str:
    """DATABASE_URL (postgresql://u:p@host:puerto/base) → conexión OGR. Si el
    host es el nombre del servicio de Docker y no resuelve (se corre desde el
    host), se usa 127.0.0.1, donde el override publica la base."""
    u = urlparse(url)
    host = u.hostname or "127.0.0.1"
    try:
        socket.gethostbyname(host)
    except OSError:
        host = "127.0.0.1"
    partes = {
        "host": host, "port": u.port or 5432, "dbname": u.path.lstrip("/"),
        "user": unquote(u.username or ""), "password": unquote(u.password or ""),
    }
    return "PG:" + " ".join(f"{k}='{v}'" for k, v in partes.items())


def exportar(pg: str, geojson: Path) -> Path:
    geojson.parent.mkdir(parents=True, exist_ok=True)
    geojson.unlink(missing_ok=True)
    subprocess.run(  # noqa: S603
        [
            "ogr2ogr", "-f", "GeoJSON", str(geojson), pg,
            "-nln", geojson.stem,
            "-sql",
            # Solo lo que el mapa pinta (nombre, icono); `muestra` decide el zoom.
            # `giro`: la insignia fina (app/gis/denue.py::GIROS_DENUE).
            f"SELECT nombre, categoria, {sql_giro()} AS giro, abs(hashtext(id_inegi)) % 16 AS muestra, {sql_punto()} AS punto "
            "FROM gis.denue_negocio",
        ],
        check=True,
    )
    return geojson


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--clave", default="31")
    ap.add_argument("--pg", default=None, help="Conexión OGR a PostGIS; por defecto sale de DATABASE_URL")
    ap.add_argument("--salida-dir", default=os.getenv("RELIEVE_DATA_DIR", str(DATA_DIR / "relieve")))
    ap.add_argument("--tmp-dir", default=str(DATA_DIR / "negocios_tmp"))
    ap.add_argument("--pmtiles-bin", default=str(AQUI / ".vendor-bin" / "pmtiles"))
    args = ap.parse_args()

    url = os.getenv("DATABASE_URL")
    if not args.pg and not url:
        sys.exit("Falta DATABASE_URL (o --pg)")
    pg = args.pg or cadena_pg(url)

    tmp = Path(args.tmp_dir)
    geojson = exportar(pg, tmp / "negocios.geojson")
    # Hasta z16 y no z14: los rótulos del mapa aparecen a z15.5, y con teselas
    # de z14 sobreescaladas la del centro de Mérida traía 6 114 nombres,
    # ~154 000 glifos, más del doble del tope de MapLibre por tesela (65 535):
    # "Too many glyphs being rendered in a tile" y rótulos que faltaban, con
    # todo ese trabajo de maquetación en su worker. A z16 son la dieciseisava
    # parte.
    mbtiles = a_mbtiles(geojson, "negocios", 12, 16)
    temporal = a_pmtiles(mbtiles, Path(args.pmtiles_bin), tmp / "negocios.pmtiles")
    destino = Path(args.salida_dir) / f"{args.clave}_negocios.pmtiles"
    destino.parent.mkdir(parents=True, exist_ok=True)
    # Rename atómico en el MISMO sistema de archivos que el destino: el
    # servidor sigue sirviendo el archivo anterior entero hasta este instante.
    intermedio = destino.with_name(destino.name + ".tmp")
    intermedio.write_bytes(temporal.read_bytes())
    intermedio.replace(destino)
    print(f"PMTiles listo: {destino} ({destino.stat().st_size / 1_048_576:.1f} MB)")


if __name__ == "__main__":
    main()
