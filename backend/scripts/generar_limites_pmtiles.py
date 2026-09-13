#!/usr/bin/env python3
"""Genera 31_municipios.pmtiles: los límites municipales para el MAPA.

Pedido explícito: "solo te pedí límites geográficos en ver mapa [...] qué
tiene que ver una parcela" — esta capa es del mapa base, no de ninguna
parcela. Es hermana de `cargar_limites_municipales.py` (que carga el MISMO
polígono en `gis.municipio.geom`, para las consultas espaciales) y no la
sustituye: una alimenta la base de datos, esta alimenta el mapa. Cargar dos
veces el mismo archivo no es duplicar el dato — son dos consumidores
distintos con necesidades distintas (SQL vs teselas vectoriales).

Fuente: recursos/municipios_yucatan.geojson (Marco Geoestadístico 2020 de
INEGI, ya en el repo — no hace falta bajar nada).

Mismo patrón que osm_calles.py::a_mbtiles/a_pmtiles: ogr2ogr a MBTiles
(vector, MVT, gzip por dentro — igual que las demás capas de líneas del
proyecto) y go-pmtiles convert a PMTiles.

Uso:
    python3 backend/scripts/generar_limites_pmtiles.py
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent
GEOJSON = ROOT / "recursos" / "municipios_yucatan.geojson"
PMTILES_BIN = ROOT / ".vendor-bin" / "pmtiles"
SALIDA = ROOT / "data" / "relieve" / "31_municipios.pmtiles"
# Los intermedios van a /tmp: el contenedor corre como appuser (uid 1001) y
# no tiene permiso de escritura en scripts/recursos ni scripts/data (son
# volúmenes montados desde el host con otro dueño) — solo LEE de ahí. El
# archivo final SÍ tiene que quedar en data/relieve, que es donde Nginx lo
# sirve; ese destino se pasa por --destino desde fuera si hace falta.
TMP = Path("/tmp/generar_limites_pmtiles")


def a_mbtiles(geojson_path: Path) -> Path:
    TMP.mkdir(parents=True, exist_ok=True)
    salida = TMP / "municipios_yucatan.mbtiles"
    salida.unlink(missing_ok=True)
    subprocess.run(
        [
            "ogr2ogr", "-f", "MBTILES", str(salida), str(geojson_path),
            # 0..14: útil desde ver el estado entero hasta encuadrar una
            # sola parcela. Por encima de 14 el límite ya no aporta nada
            # que el propio trazo de la parcela no diga.
            "-dsco", "MINZOOM=0", "-dsco", "MAXZOOM=14",
            "-dsco", "NAME=municipios", "-dsco", "DESCRIPTION=Limites municipales de Yucatan",
            # Simplifica progresivamente en los zooms bajos: a nivel estado
            # no hace falta cada meandro de la frontera, y sin esto cada
            # tile de zoom 0-6 cargaría los 106 polígonos con precisión de
            # parcela para verse del tamaño de un pixel.
            "-dsco", "SIMPLIFICATION=10", "-dsco", "SIMPLIFICATION_MAX_ZOOM=8",
            "-nln", "municipios",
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
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--destino", default=str(SALIDA))
    args = ap.parse_args()
    if not PMTILES_BIN.exists():
        print(f"No existe {PMTILES_BIN}. Ver el docstring de inegi_cem.py "
              "para cómo se obtiene go-pmtiles.", file=sys.stderr)
        sys.exit(1)
    mbtiles_path = a_mbtiles(GEOJSON)
    print(f"MBTiles: {mbtiles_path} ({mbtiles_path.stat().st_size/1e6:.2f} MB)")
    pmtiles_path = a_pmtiles(mbtiles_path, PMTILES_BIN, Path(args.destino))
    print(f"PMTiles listo: {pmtiles_path} ({pmtiles_path.stat().st_size/1e6:.2f} MB)")
    mbtiles_path.unlink()


if __name__ == "__main__":
    main()
