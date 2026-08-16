#!/usr/bin/env python3
"""Extiende inegi_cem.py a un DEM REGIONAL (Yucatán + Campeche + Quintana Roo)
en vez de un solo estado, para eliminar el borde duro ("pared"/skirt de
MapLibre) que aparece en el terreno 3D cuando el DEM termina justo en la
frontera estatal y no hay dato vecino más allá.

La app (maxBounds, validación agua/fuera-de-estado) sigue acotada a Yucatán
— esto solo le da a MapLibre terreno REAL alrededor para que el borde no
caiga a 0 de golpe. Mismas 3 claves INEGI de siempre: 31 Yucatán, 04
Campeche, 23 Quintana Roo (confirmadas vía api/archivo, ver inegi_cem.py).

Reusa las funciones de inegi_cem.py (descarga, terrain-rgb, mbtiles,
pmtiles) — solo cambia el paso de reproyección: en vez de un solo GeoTIFF de
entrada, mosaica los 3 en un solo gdalwarp antes de codificar.

Salida: backend/scripts/data/relieve/31_15m.pmtiles (mismo nombre que
inegi_cem.py — el frontend no necesita cambios, solo ahora cubre más área).

Uso:
    PYTHONPATH=backend/scripts/.vendor python3 backend/scripts/inegi_cem_regional.py
"""
import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from inegi_cem import (  # noqa: E402
    DATA_DIR, _env_sistema, descargar_zip, extraer_tif,
    a_terrain_rgb, a_mbtiles, a_pmtiles,
)

ESTADOS = [
    ("31", "Yucatán"),
    ("04", "Campeche"),
    ("23", "Quintana Roo"),
]


def mosaico_regional_3857(tifs: list[Path]) -> Path:
    # Mismos criterios que inegi_cem.py::reproyectar_3857 (ver ahí el porqué
    # de -r near y -dstnodata 0): acá simplemente se le pasan los 3 GeoTIFF
    # de entrada en vez de uno solo — gdalwarp los mosaica en un solo paso.
    salida = DATA_DIR / "regional_3857.tif"
    subprocess.run(
        ["gdalwarp", "-t_srs", "EPSG:3857", "-r", "near", "-dstnodata", "0", "-overwrite",
         *[str(t) for t in tifs], str(salida)],
        check=True, env=_env_sistema(),
    )
    return salida


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--zoom", default="6..13")
    ap.add_argument("--vendor", default=str(Path(__file__).parent / ".vendor"))
    ap.add_argument("--pmtiles-bin", default=str(Path(__file__).parent / ".vendor-bin" / "pmtiles"))
    ap.add_argument("--skip-download", action="store_true", help="Reusa los .tif ya extraídos en data/")
    args = ap.parse_args()

    tifs = []
    for clave, nombre in ESTADOS:
        if args.skip_download:
            existentes = list(DATA_DIR.glob(f"e{clave}_cem_r15_v4_tif/**/*.tif")) or \
                list(DATA_DIR.glob(f"*{clave}*/**/*.tif"))
            if not existentes:
                print(f"No hay .tif extraído para clave={clave}, quita --skip-download", file=sys.stderr)
                sys.exit(1)
            tifs.append(existentes[0])
            continue
        print(f"=== {nombre} ({clave}) ===")
        zip_path = descargar_zip(clave, nombre)
        tif = extraer_tif(zip_path)
        print(f"DEM: {tif}")
        tifs.append(tif)

    mosaico = mosaico_regional_3857(tifs)
    print(f"Mosaico regional: {mosaico}")

    rgb_tif = a_terrain_rgb(mosaico, Path(args.vendor))
    print(f"Terrain-RGB: {rgb_tif}")

    mbtiles_path = a_mbtiles(rgb_tif, Path(args.vendor), args.zoom)
    print(f"MBTiles: {mbtiles_path}")

    salida_final = DATA_DIR / "relieve" / "31_15m.pmtiles"
    pmtiles_path = a_pmtiles(mbtiles_path, Path(args.pmtiles_bin), salida_final)
    print(f"PMTiles listo: {pmtiles_path}")


if __name__ == "__main__":
    main()
