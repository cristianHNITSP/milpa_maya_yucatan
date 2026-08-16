#!/usr/bin/env python3
"""Recorta el PMTiles maestro de relieve (yucatan_15m.pmtiles) en un archivo
por municipio, para el modo offline: el cliente descarga UN .pmtiles chico
por municipio en vez de streamear el estatal completo.

Requiere haber corrido antes inegi_cem.py (genera el .pmtiles maestro) y el
binario go-pmtiles en backend/scripts/.vendor-bin/pmtiles (ver ese script
para cómo se obtuvo — build oficial de github.com/protomaps/go-pmtiles,
no requiere Go instalado).

Los límites municipales (backend/scripts/recursos/municipios_yucatan.geojson)
son el Marco Geoestadístico 2020 de INEGI (capa 31mun del mismo paquete ZIP
que ya se usó para el límite estatal en el frontend, ver
frontend/src/pages/data/yucatan-frontera.json) — 106 municipios, CVEGEO real.

Salida: backend/scripts/data/relieve/municipios/<CVEGEO>.pmtiles + manifest.json
con {clave, nombre, size_bytes} para que el frontend liste qué se puede
descargar sin tener que leer los .pmtiles binarios. backend/scripts/data/relieve/
es el directorio completo que se monta en Nginx (ver backend/nginx/nginx.conf,
location /relieve/) para servir tanto el maestro estatal (streaming online)
como los recortes por municipio (descarga offline).

Uso:
    python3 backend/scripts/generar_relieve_offline.py
    python3 backend/scripts/generar_relieve_offline.py --clave 31050  # solo Mérida
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).parent
PMTILES_BIN = ROOT / ".vendor-bin" / "pmtiles"
MAESTRO = ROOT / "data" / "relieve" / "31_15m.pmtiles"
MUNICIPIOS_GEOJSON = ROOT / "recursos" / "municipios_yucatan.geojson"
SALIDA_DIR = ROOT / "data" / "relieve" / "municipios"


def cargar_municipios():
    datos = json.loads(MUNICIPIOS_GEOJSON.read_text())
    return datos["features"]


def extraer_municipio(feature, tmp_dir: Path) -> Path:
    clave = feature["properties"]["CVEGEO"]
    region_path = tmp_dir / f"{clave}.geojson"
    # pmtiles extract --region espera un Polygon/MultiPolygon "pelado" (no un
    # Feature ni FeatureCollection), así que se envuelve la sola geometría.
    region_path.write_text(json.dumps(feature["geometry"]))

    destino = SALIDA_DIR / f"{clave}.pmtiles"
    subprocess.run(
        [str(PMTILES_BIN), "extract", str(MAESTRO), str(destino),
         "--region", str(region_path), "--overfetch", "0.2"],
        check=True, capture_output=True, text=True,
    )
    return destino


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--clave", help="Genera solo un municipio (CVEGEO, p. ej. 31050 = Mérida)")
    args = ap.parse_args()

    if not MAESTRO.exists():
        print(f"No existe {MAESTRO}. Corre primero inegi_cem.py.", file=sys.stderr)
        sys.exit(1)
    if not PMTILES_BIN.exists():
        print(f"No existe {PMTILES_BIN}. Descarga go-pmtiles (ver docstring de este script).", file=sys.stderr)
        sys.exit(1)

    SALIDA_DIR.mkdir(parents=True, exist_ok=True)
    tmp_dir = SALIDA_DIR / "_tmp_regiones"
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
        print(f"[{i}/{len(municipios)}] {nombre} ({clave})")
        try:
            destino = extraer_municipio(feature, tmp_dir)
        except subprocess.CalledProcessError as e:
            print(f"  ERROR: {e.stderr}", file=sys.stderr)
            continue
        manifest.append({
            "clave": clave,
            "nombre": nombre,
            "size_bytes": destino.stat().st_size,
            "archivo": destino.name,
        })

    manifest_path = SALIDA_DIR / "manifest.json"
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
