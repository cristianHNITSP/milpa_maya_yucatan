#!/usr/bin/env python3
"""Recorta el PMTiles maestro de UNA CAPA en un archivo por municipio, para
el modo offline: el cliente descarga UN .pmtiles chico por municipio en vez
de streamear el estatal completo.

Generalizado desde la versión que solo cubría relieve: `pmtiles extract
--region` es agnóstico al formato (raster Terrain-RGB como relieve/dosel,
vectorial MVT como edificios/calles/etc.) — el mismo recorte sirve para
cualquiera de las capas que ya sirve backend/app/relieve/routes.py, sin más
cambio que apuntar al maestro correcto.

Requiere haber generado antes el maestro estatal de la capa pedida (ver
inegi_cem.py para relieve, dosel_canopy.py para dosel, overture_edificios.py
para edificios, osm_calles.py para calles/agua/rótulos/poi/océano) y el
binario go-pmtiles en backend/scripts/.vendor-bin/pmtiles.

Los límites municipales (backend/scripts/recursos/municipios_yucatan.geojson)
son el Marco Geoestadístico 2020 de INEGI — 106 municipios, CVEGEO real.

Salida: backend/scripts/data/relieve/municipios/<capa>/<CVEGEO>.pmtiles +
manifest.json en esa misma carpeta, con {clave, nombre, size_bytes} para que
el frontend liste qué se puede descargar sin leer los .pmtiles binarios.
Carpeta por capa (no todo junto) para que el manifiesto de una no liste los
municipios de otra, y porque cada capa se genera en momentos distintos.
EXCEPCIÓN: `--capa relieve` sigue escribiendo en la carpeta PLANA de
siempre (`municipios/`, sin subcarpeta) — es la única que ya estaba en
producción antes de generalizar este script, y cambiarle la ruta dejaría
huérfanas las descargas ya hechas por usuarios reales.

Uso:
    python3 backend/scripts/generar_relieve_offline.py --capa relieve
    python3 backend/scripts/generar_relieve_offline.py --capa dosel --clave 31050  # solo Mérida
    python3 backend/scripts/generar_relieve_offline.py --capa edificios
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent
PMTILES_BIN = ROOT / ".vendor-bin" / "pmtiles"
DATA_DIR = ROOT / "data" / "relieve"
MUNICIPIOS_GEOJSON = ROOT / "recursos" / "municipios_yucatan.geojson"

# Sufijo del archivo maestro estatal de cada capa (ver
# frontend/src/utils/relieveConfig.js — mismo nombre exacto que usan las
# rutas de backend/app/relieve/routes.py). "relieve" no sigue el patrón
# `<clave>_<capa>.pmtiles` de las demás (es `<clave>_15m.pmtiles`, herencia
# de cuando solo existía esta capa) — se mapea aparte para no romper nombres
# ya en producción.
SUFIJO_MAESTRO = {
    "relieve": "15m",
    "dosel": "dosel",
    "edificios": "edificios",
    "calles": "calles",
    "puentes3d": "puentes3d",
    "agua": "agua",
    "humedal": "humedal",
    "oceano": "oceano",
    "rotulos": "rotulos",
    "poi": "poi",
    "historicos": "historicos",
    "infraestructura": "infraestructura",
}


def cargar_municipios():
    datos = json.loads(MUNICIPIOS_GEOJSON.read_text())
    return datos["features"]


def extraer_municipio(feature, maestro: Path, salida_dir: Path, tmp_dir: Path) -> Path:
    clave = feature["properties"]["CVEGEO"]
    region_path = tmp_dir / f"{clave}.geojson"
    # pmtiles extract --region espera un Polygon/MultiPolygon "pelado" (no un
    # Feature ni FeatureCollection), así que se envuelve la sola geometría.
    region_path.write_text(json.dumps(feature["geometry"]))

    destino = salida_dir / f"{clave}.pmtiles"
    subprocess.run(
        [str(PMTILES_BIN), "extract", str(maestro), str(destino),
         "--region", str(region_path), "--overfetch", "0.2"],
        check=True, capture_output=True, text=True,
    )
    return destino


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--capa", required=True, choices=sorted(SUFIJO_MAESTRO),
                     help="Qué capa recortar por municipio")
    ap.add_argument("--clave", help="Genera solo un municipio (CVEGEO, p. ej. 31050 = Mérida)")
    ap.add_argument("--clave-edo", default="31", help="Clave de entidad INEGI (31 = Yucatán)")
    args = ap.parse_args()

    maestro = DATA_DIR / f"{args.clave_edo}_{SUFIJO_MAESTRO[args.capa]}.pmtiles"
    # "relieve" es la capa original (única que existía antes de generalizar
    # este script) y ya está en producción sirviéndose desde la carpeta
    # PLANA `data/relieve/municipios/` (ver backend/app/relieve/routes.py,
    # rutas `/municipios/manifest.json` y `/municipios/<clave>.pmtiles`, y
    # frontend/src/utils/relieveOffline.js) — cambiarle la ruta de salida
    # aquí dejaría huérfanas las descargas ya hechas por usuarios reales. Las
    # capas NUEVAS sí van en su propia subcarpeta (`municipios/<capa>/`) para
    # no mezclar manifiestos de capas distintas en un mismo directorio.
    salida_dir = DATA_DIR / "municipios" if args.capa == "relieve" else DATA_DIR / "municipios" / args.capa

    if not maestro.exists():
        print(f"No existe {maestro}. Genera primero el maestro estatal de '{args.capa}'.", file=sys.stderr)
        sys.exit(1)
    if not PMTILES_BIN.exists():
        print(f"No existe {PMTILES_BIN}. Descarga go-pmtiles (ver docstring de este script).", file=sys.stderr)
        sys.exit(1)

    salida_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir = salida_dir / "_tmp_regiones"
    tmp_dir.mkdir(exist_ok=True)

    municipios = cargar_municipios()
    if args.clave:
        municipios = [f for f in municipios if f["properties"]["CVEGEO"] == args.clave]
        if not municipios:
            print(f"Clave {args.clave} no encontrada", file=sys.stderr)
            sys.exit(1)

    manifest = []
    for i, feature in enumerate(municipios, 1):
        props = feature["properties"]
        clave, nombre = props["CVEGEO"], props["NOMGEO"]
        print(f"[{i}/{len(municipios)}] {args.capa}: {nombre} ({clave})")
        try:
            destino = extraer_municipio(feature, maestro, salida_dir, tmp_dir)
        except subprocess.CalledProcessError as e:
            print(f"  ERROR: {e.stderr}", file=sys.stderr)
            continue
        manifest.append({
            "clave": clave,
            "nombre": nombre,
            "size_bytes": destino.stat().st_size,
            "archivo": destino.name,
        })

    manifest_path = salida_dir / "manifest.json"
    # Al generar un solo municipio (--clave) se preserva el resto del manifest
    # existente en vez de sobrescribirlo con una sola entrada.
    if args.clave and manifest_path.exists():
        previo = {m["clave"]: m for m in json.loads(manifest_path.read_text())}
        for m in manifest:
            previo[m["clave"]] = m
        manifest = list(previo.values())

    manifest.sort(key=lambda m: m["nombre"])
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    print(f"\nManifest: {manifest_path} ({len(manifest)} municipios)")

    for f in tmp_dir.glob("*.geojson"):
        f.unlink()
    tmp_dir.rmdir()


if __name__ == "__main__":
    main()
