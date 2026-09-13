#!/usr/bin/env python3
"""Descarga y procesa el Continuo de Elevaciones Mexicano (INEGI) para un estado.

La API pública (Ionic/OpenLayers) de https://www.inegi.org.mx/app/geo2/elevacionesmex/
no está documentada, pero es HTTP simple y no requiere llave. Se obtuvo leyendo su
propio JS (js/init.js -> js/funciones/funciones.js -> js/funciones/descarga.js):

    GET api/versiones                                   -> lista de versiones del CEM
    GET api/resoluciones?version=<id>                   -> resoluciones por versión
    GET api/archivo?version=<id>&opcion=<res>&clave=<edo> -> ficha del archivo (nombre, tamaño)
    GET DownloadFile.do?file=<nom_archivo>&res=<res>&entidad=<nombre_estado>  -> el ZIP real

Pipeline:
    1. Descarga el ZIP del DEM (GeoTIFF, elevación real en metros, no un mapa renderizado).
    2. Lo reproyecta a EPSG:3857 (Web Mercator, lo que usan los tiles de mapa).
    3. Lo codifica a Terrain-RGB (rio-rgbify) — mismo formato que Mapbox/AWS Terrarium
       usan para exponer elevación en un PNG de 8 bits por banda.
    4. Lo tilea a MBTiles (rio-mbtiles) y lo convierte a PMTiles (go-pmtiles) —
       un solo archivo servible por HTTP Range requests (sin backend de tiles,
       Nginx sirviéndolo como estático ya alcanza) y que además es el formato
       que backend/scripts/generar_relieve_offline.py recorta por municipio
       para el modo sin conexión.

Salida final: backend/scripts/data/relieve/<clave_edo>_15m.pmtiles

Dependencias no estándar (rasterio, rio-rgbify, rio-mbtiles) instaladas de
forma AISLADA en ./.vendor (no tocan el Python del sistema ni el de --user):

    pip install --break-system-packages --target backend/scripts/.vendor rasterio rio-rgbify rio-mbtiles

Y el binario go-pmtiles (build oficial, sin necesidad de Go instalado) en
./.vendor-bin/pmtiles:

    curl -sL "$(curl -s https://api.github.com/repos/protomaps/go-pmtiles/releases/latest \
      | grep browser_download_url | grep Linux_x86_64 | cut -d'"' -f4)" | tar xz -C backend/scripts/.vendor-bin

Uso:
    PYTHONPATH=backend/scripts/.vendor python3 backend/scripts/inegi_cem.py --clave 31 --nombre Yucatán
"""
import argparse
import os
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

BASE = "https://www.inegi.org.mx/app/geo2/elevacionesmex/"
DATA_DIR = Path(__file__).parent / "data"


def _env_sistema() -> dict:
    """Entorno sin PYTHONPATH: los binarios gdal*.py usan el osgeo del sistema
    (compilado contra su propio numpy). Si heredan el PYTHONPATH que apunta a
    .vendor, ven el numpy 2.x de ahí y el import de osgeo.gdal_array truena
    (ABI incompatible) — no es fatal (los scripts de GDAL lo atrapan y siguen
    sin aceleración), pero ensucia la salida y vale la pena evitarlo."""
    env = os.environ.copy()
    env.pop("PYTHONPATH", None)
    return env

# id de versión del CEM tal como los expone api/versiones. 2 = CEM 4.0 (más
# reciente, actualizado ene-2026 al momento de escribir esto), 1 = CEM 3.0.
VERSION_ID = 2


def descargar_zip(clave_edo: str, nombre_edo: str, resolucion: int = 15) -> Path:
    nom_archivo_url = f"{BASE}api/archivo?version={VERSION_ID}&opcion={resolucion}&clave={clave_edo}"
    with urllib.request.urlopen(nom_archivo_url) as r:
        import json
        ficha = json.load(r)
    if not ficha:
        raise RuntimeError(f"INEGI no tiene CEM para clave={clave_edo} res={resolucion}")
    nom_archivo = ficha[0]["nom_archivo"]
    print(f"Archivo INEGI: {nom_archivo} ({ficha[0]['size_archivo']})")

    qs = urllib.parse.urlencode({"file": nom_archivo, "res": resolucion, "entidad": nombre_edo})
    zip_url = f"{BASE}DownloadFile.do?{qs}"
    destino = DATA_DIR / nom_archivo
    destino.parent.mkdir(parents=True, exist_ok=True)

    req = urllib.request.Request(zip_url, headers={"User-Agent": "Mozilla/5.0"})
    print(f"Descargando {zip_url}")
    with urllib.request.urlopen(req) as r, open(destino, "wb") as f:
        shutil.copyfileobj(r, f)
    return destino


def extraer_tif(zip_path: Path) -> Path:
    carpeta = zip_path.with_suffix("")
    with zipfile.ZipFile(zip_path) as z:
        z.extractall(carpeta)
    tifs = list(carpeta.rglob("*.tif"))
    if not tifs:
        raise RuntimeError(f"No se encontró .tif dentro de {zip_path}")
    return tifs[0]


def reproyectar_3857(tif_path: Path) -> Path:
    # -dstnodata 0: el CEM de INEGI es un rectángulo con relleno NODATA
    # (32767) fuera del polígono real del estado (la costa/frontera no es un
    # rectángulo). Sin fijar esto, gdalwarp COPIA ese 32767 tal cual al
    # destino (ver el aviso "Copying nodata values from source..."), y más
    # abajo a_terrain_rgb() solo le quita la ETIQUETA de nodata, no cambia el
    # VALOR del píxel — ese 32767 terminaba codificado como si fuera una
    # elevación real: 32767m decodificados generan un "muro" vertical
    # gigante en el terreno 3D de MapLibre en cada borde del recorte. 0m es
    # un valor sano para esas zonas fuera de cobertura (no hay 0 real
    # peligroso: el agua/mar de Yucatán ya está en 0-bajo por su cuenta).
    #
    # -r near, NO bilinear: se encontró después (procesando el dosel, mismo
    # patrón) que bilinear PROMEDIA el píxel real con el sentinel de nodata
    # justo en el borde de cobertura — GDAL no excluye nodata del kernel de
    # interpolación de forma confiable ahí, así que el borde real puede
    # mezclarse con el relleno y dar valores intermedios absurdos. "near"
    # copia el píxel más cercano tal cual, nunca mezcla dato real con nodata.
    salida = tif_path.with_name(tif_path.stem + "_3857.tif")
    subprocess.run(
        ["gdalwarp", "-t_srs", "EPSG:3857", "-r", "near", "-dstnodata", "0", "-overwrite",
         str(tif_path), str(salida)],
        check=True, env=_env_sistema(),
    )
    return salida


def a_terrain_rgb(tif_3857: Path, vendor_path: Path) -> Path:
    # OJO: NO quitar la etiqueta de nodata aquí (antes se hacía con
    # `gdal_edit.py -unsetnodata` — fue un bug). Con -dstnodata 0 arriba, el
    # nodata YA es un valor válido para el uint8 de salida, así que
    # rio-rgbify no truena al copiar la etiqueta. Quitarla del todo dejaba a
    # GDAL sin saber qué rellenar en los tiles del paso de mbtiles/pmtiles
    # que caen fuera de la extensión real del raster (bordes del recorte
    # estatal): en vez de 0 sano, esos huecos leían memoria sin inicializar y
    # decodificaban como elevaciones absurdas (p. ej. 1,644,953m) — el bug
    # del "muro" gigante en el terreno 3D. Ver commit que agregó este comentario.
    salida = tif_3857.with_name(tif_3857.stem + "_rgb.tif")
    sys.path.insert(0, str(vendor_path))
    from rio_rgbify.scripts.cli import rgbify  # import diferido: solo existe tras instalar .vendor

    rgbify.main(
        ["-b", "-10000", "-i", "0.1", str(tif_3857), str(salida)],
        standalone_mode=False,
    )
    return salida


def a_mbtiles(rgb_tif: Path, vendor_path: Path, zoom: str = "6..13") -> Path:
    salida = rgb_tif.with_suffix(".mbtiles")
    salida.unlink(missing_ok=True)
    sys.path.insert(0, str(vendor_path))
    # rio-mbtiles se registra como plugin del grupo `rio` de rasterio (no
    # existe un entry-point standalone), así que se invoca el grupo completo
    # para que arme el ctx.obj (env de rasterio) que el comando espera.
    from rasterio.rio.main import main_group

    # ── WEBP sin pérdida, no PNG ──────────────────────────────────────
    #
    # Terrain-RGB codifica la ELEVACIÓN en los bytes del píxel: cada tesela
    # es un dato, no una foto, y por eso tiene que viajar SIN PÉRDIDA — con
    # pérdida se corrompería la altura real que el cliente decodifica.
    #
    # PNG ya es sin pérdida, y WEBP lossless da lo mismo (bit a bit) en
    # bastante menos espacio: medido sobre una tesela con el mismo perfil de
    # ruido, ~26% menos. El decodificador del cliente (`createImageBitmap`
    # y el `raster-dem` de MapLibre) no mira la extensión ni el tipo MIME:
    # sniffea los bytes, así que no hace falta tocar ni una línea de la app,
    # solo regenerar el archivo.
    main_group.main(
        ["mbtiles", "-o", str(salida), "-f", "WEBP", "--co", "LOSSLESS=TRUE",
         "--zoom-levels", zoom, "--overlay", str(rgb_tif)],
        standalone_mode=False,
    )
    return salida


def a_pmtiles(mbtiles_path: Path, pmtiles_bin: Path, salida: Path) -> Path:
    salida.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [str(pmtiles_bin), "convert", str(mbtiles_path), str(salida), "--force"],
        check=True, env=_env_sistema(),
    )
    return salida


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--clave", default="31", help="Clave de entidad INEGI (31 = Yucatán)")
    ap.add_argument("--nombre", default="Yucatán", help="Nombre de la entidad (va en la URL de descarga)")
    ap.add_argument("--resolucion", type=int, default=15, choices=[15, 30, 60, 90, 120])
    ap.add_argument("--zoom", default="6..13", help="Rango de zoom, formato rio-mbtiles (min..max)")
    ap.add_argument("--vendor", default=str(Path(__file__).parent / ".vendor"))
    ap.add_argument("--pmtiles-bin", default=str(Path(__file__).parent / ".vendor-bin" / "pmtiles"))
    ap.add_argument("--skip-download", action="store_true", help="Reusa el zip ya descargado en data/")
    args = ap.parse_args()

    if args.skip_download:
        existentes = list(DATA_DIR.glob("*.zip"))
        if not existentes:
            print("No hay .zip en data/, quita --skip-download", file=sys.stderr)
            sys.exit(1)
        zip_path = existentes[0]
    else:
        zip_path = descargar_zip(args.clave, args.nombre, args.resolucion)

    tif = extraer_tif(zip_path)
    print(f"DEM: {tif}")

    tif_3857 = reproyectar_3857(tif)
    print(f"Reproyectado: {tif_3857}")

    rgb_tif = a_terrain_rgb(tif_3857, Path(args.vendor))
    print(f"Terrain-RGB: {rgb_tif}")

    mbtiles_path = a_mbtiles(rgb_tif, Path(args.vendor), args.zoom)
    print(f"MBTiles: {mbtiles_path}")

    salida_final = DATA_DIR / "relieve" / f"{args.clave}_15m.pmtiles"
    pmtiles_path = a_pmtiles(mbtiles_path, Path(args.pmtiles_bin), salida_final)
    print(f"PMTiles listo: {pmtiles_path}")


if __name__ == "__main__":
    main()
