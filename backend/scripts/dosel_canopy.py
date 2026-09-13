#!/usr/bin/env python3
"""Altura de dosel (canopy height) para Yucatán, a partir del Global Canopy
Height Map (Lang et al. 2022, ETH Zurich), 2020, 10m de resolución.

Por qué esta fuente y no el DEM de INEGI: el CEM es un modelo de TERRENO
(bare-earth) — no distingue copas de árboles del suelo. Para eso hace falta
un modelo de SUPERFICIE (o, como aquí, un producto de altura de dosel ya
derivado de GEDI/LIDAR satelital). INEGI solo tiene pares MDS/MDT vía LIDAR
aéreo a 5m/1.5m, con cobertura parcial (no garantiza todo Yucatán); este
dataset es global, gratis, y ya viene como altura de dosel directa (no hay
que restar MDS-MDT).

Descarga: se encontró leyendo el índice de teselas de
https://langnico.github.io/globalcanopyheight/assets/tile_index.html (mapa
Leaflet cuyos popups contienen los enlaces reales) — el patrón es:

    https://libdrive.ethz.ch/index.php/s/cO8or7iOe5dT2Rt/download
        ?path=/3deg_cogs&files=ETH_GlobalCanopyHeight_10m_2020_<NxxWyyy>_Map.tif

Teselas de 3°x3°, nombradas por su esquina SW. Yucatán (lat 19-22N, lon
87-91W) cae en 6 teselas: N18/N21 × W087/W090/W093.

Formato de origen: GeoTIFF Byte, 1 valor = 1 metro de altura de dosel,
NoData=255 (0 = sin dosel: terreno abierto, agua, milpa recién limpiada).
Como el rango cabe entero en 1 byte, no hace falta la codificación
Terrain-RGB multi-banda que sí usa inegi_cem.py para elevación (que necesita
valores negativos); aun así se codifica igual (rio-rgbify, base=0, interval=1)
para que el resultado sea un raster-dem servible por MapLibre igual que el
DEM de terreno, con el mismo pipeline de tiles/pmtiles.

Salida: backend/scripts/data/relieve/31_dosel.pmtiles

Uso:
    python3 backend/scripts/dosel_canopy.py                 # descarga + procesa
    python3 backend/scripts/dosel_canopy.py --skip-download # reusa data/dosel_raw/*.tif
"""
import argparse
import os
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "dosel_raw"
SALIDA = DATA_DIR / "relieve" / "31_dosel.pmtiles"

TILES = ["N18W087", "N18W090", "N18W093", "N21W087", "N21W090", "N21W093"]
BASE_URL = "https://libdrive.ethz.ch/index.php/s/cO8or7iOe5dT2Rt/download"

# Extent de recorte del RASTER — deliberadamente más ancho que
# YUCATAN_BOUNDS de frontend/src/pages/MapPage.jsx (el área real que el mapa
# deja visitar, maxBounds). Motivo: el borde real del raster (donde termina
# la cobertura real y empieza el relleno nodata) sufre un bug de
# rio-mbtiles/GDAL — al armar cada tile de la pirámide, si el tile cae A
# CABALLO entre cobertura real y "fuera del raster" (no solo nodata DENTRO
# del raster, sino literalmente fuera de su extensión georreferenciada), el
# resultado puede salir corrupto (alturas de dosel de decenas de miles de
# metros). La única mitigación práctica encontrada es que ese borde caiga
# FUERA de maxBounds, para que la cámara nunca pueda llegar ahí. Con margen
# de 0.5° sobra: las 6 teselas descargadas cubren -93/-84 lon y 18/24 lat,
# así que hay margen de sobra sin necesitar más teselas.
YUCATAN_BBOX = (-91.4, 18.7, -86.5, 22.6)  # (xmin, ymin, xmax, ymax) en EPSG:4326


def _env_sistema():
    env = os.environ.copy()
    env.pop("PYTHONPATH", None)
    return env


def descargar_tiles():
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for nombre in TILES:
        destino = RAW_DIR / f"{nombre}.tif"
        if destino.exists():
            print(f"Ya existe {destino}, se omite.")
            continue
        qs = urllib.parse.urlencode({"path": "/3deg_cogs", "files": f"ETH_GlobalCanopyHeight_10m_2020_{nombre}_Map.tif"})
        url = f"{BASE_URL}?{qs}"
        print(f"Descargando {nombre}...")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req) as r, open(destino, "wb") as f:
            import shutil
            shutil.copyfileobj(r, f)


def mosaico_recortado_3857() -> Path:
    # -dstnodata 255 (el sentinel ORIGINAL del dataset, no 0). Se probó 0
    # primero, mismo criterio que inegi_cem.py — pero acá "0 = sin dosel" es
    # un valor real y MAYORITARIO (la mayor parte del estado no tiene copa de
    # árbol en un pixel de 10m dado: milpa, potrero, urbano). Al taguear 0
    # como nodata, GDAL/rio-mbtiles trataban casi TODO el raster como "sin
    # datos" y el paso de mbtiles generaba un archivo con CERO tiles. 255 es
    # el nodata que el dataset ya trae de fábrica (fuera del rango real
    # 0-254), así que no colisiona con ningún valor legítimo.
    # -r near, NO bilinear: se probó bilinear primero y produjo el bug más
    # esquivo de los tres — bilinear promedia el píxel real con el sentinel
    # de nodata justo en el borde de la cobertura (GDAL no excluye nodata del
    # kernel de interpolación de forma confiable ahí), así que un borde real
    # de altura ~10m mezclado con nodata=255 podía dar un valor intermedio
    # absurdo (decodificado: decenas de miles de "metros"). "near" copia el
    # píxel más cercano tal cual, sin mezclar nunca dato real con nodata — a
    # 10m de resolución nativa, tileando hasta zoom 13, la diferencia visual
    # con bilinear es imperceptible.
    salida = DATA_DIR / "dosel_yucatan_3857.tif"
    tifs = [str(RAW_DIR / f"{n}.tif") for n in TILES]
    subprocess.run(
        [
            "gdalwarp", "-t_srs", "EPSG:3857",
            "-te", *map(str, YUCATAN_BBOX), "-te_srs", "EPSG:4326",
            "-r", "near", "-dstnodata", "255", "-overwrite",
            # TILED=YES (bloques cuadrados 512x512), NO el default de GDAL:
            # sin esto, un GeoTIFF sale en FRANJAS del ancho COMPLETO de la
            # imagen (medido: "Block=200x40" en una prueba chica, y a escala
            # real del mosaico esto es una franja de decenas de miles de
            # píxeles de ancho por unas pocas filas). Extraer una tesela de
            # zoom bajo de un archivo así obliga a leer casi la imagen
            # entera una y otra vez — medido en vivo: 435 GB leídos en 30
            # min para un archivo de 8 GB, sin terminar de tilear z6..14.
            # Con bloques cuadrados, una tesela solo toca los bloques que
            # de verdad la cubren.
            "-co", "TILED=YES", "-co", "BLOCKXSIZE=512", "-co", "BLOCKYSIZE=512",
            *tifs, str(salida),
        ],
        check=True, env=_env_sistema(),
    )
    return salida


def a_terrain_rgb(tif_3857: Path, vendor_path: Path) -> Path:
    # NO quitar la etiqueta de nodata (ver el comentario largo en
    # inegi_cem.py::a_terrain_rgb — mismo bug raíz, misma razón). Con
    # -dstnodata 255 arriba, la etiqueta es válida para uint8 (cabe en la
    # banda B tal cual) y no colisiona con datos reales.
    # base=-65536, NO 0: encontrado el bug real después de mucho pelear con
    # "bordes corruptos" que en realidad aparecían en TODO el archivo, no
    # solo en los bordes — GDAL, durante el tileo (rio-mbtiles, más abajo en
    # a_mbtiles), PROTEGE el valor de píxel 0 convirtiéndolo en 1 para que no
    # se confunda con transparencia/nodata (mismo aviso "Value 0 in the
    # source dataset has been changed to 1..." que ya se había visto y se
    # asumió inofensivo). Para una imagen normal es correcto; para una
    # codificación NUMÉRICA como esta es destructivo: con base=0 la altura de
    # dosel (0-40m típico) cae ENTERA en la banda B, así que R y G son 0 en
    # casi todo el archivo — y GDAL los sube a 1 en el tileo, sumando
    # 65536+256=65792 a CADA píxel (65792m decodificados en vez de 0-40m).
    # El terreno (inegi_cem.py) nunca lo sufrió porque ahí R nunca es 0 por
    # el rango de elevación de Yucatán (siempre cae justo arriba de 65536).
    #
    # base=-65792 (no -65536 a secas): con -65536, R queda fijo en 1 (bien),
    # pero G queda fijo en 0 para TODO el rango real (0-254m cabe entero en
    # la banda B) — mismo problema, un canal más abajo. -65792 = -(65536+256)
    # desplaza el rango real completo para que TANTO R=1 como G=1 queden
    # constantes (0-254m con este offset cae en 65792-66046, o sea
    # R=1,G=1,B=altura) — ningún canal queda fijo en 0, GDAL no tiene qué
    # "proteger". La banda B sí pasa por 0 (cuando altura=0m, el caso más
    # común: sin dosel) pero como NO es un valor constante en toda la imagen
    # — se alterna con el resto de alturas real, píxel a píxel — GDAL no lo
    # detecta como "banda vacía" y no lo toca (verificado con las stats tras
    # generar, ver dosel.js/tileDentroDeBounds — decodificado exacto).
    salida = tif_3857.with_name(tif_3857.stem + "_rgb.tif")
    sys.path.insert(0, str(vendor_path))
    from rio_rgbify.scripts.cli import rgbify
    # Mismo motivo que en `mosaico_recortado_3857`: sin `--co TILED=YES` el
    # GeoTIFF de salida sale en franjas del ancho completo, y `a_mbtiles`
    # (rio-mbtiles, más abajo) necesita acceso por regiones cuadradas para
    # generar cada zoom — con franjas, cada tesela de zoom bajo relee casi
    # todo el archivo.
    rgbify.main(
        [
            "-b", "-65792", "-i", "1",
            "--co", "TILED=YES", "--co", "BLOCKXSIZE=512", "--co", "BLOCKYSIZE=512",
            str(tif_3857), str(salida),
        ],
        standalone_mode=False,
    )
    return salida


def a_mbtiles(rgb_tif: Path, vendor_path: Path, zoom: str = "6..14", workers: int = 2) -> Path:
    # workers=2, no el default (todos los núcleos): esta máquina tiene 5.5GB
    # de RAM. El raster regional (45461x36130) con 8 workers en paralelo
    # entró en swap thrashing severo (9GB+ en swap, 45-81% de espera de I/O,
    # medido con vmstat) — cada worker mantiene su propia ventana del raster
    # en memoria, y con RAM insuficiente el sistema pasó más tiempo
    # intercambiando páginas que tileando. Con menos workers cada uno tiene
    # margen real y termina más rápido, aunque en teoría "desaproveche" CPU.
    salida = rgb_tif.with_suffix(".mbtiles")
    salida.unlink(missing_ok=True)
    sys.path.insert(0, str(vendor_path))
    from rasterio.rio.main import main_group
    # ── WEBP sin pérdida, no PNG ──────────────────────────────────────
    #
    # Terrain-RGB codifica la altura del dosel en los bytes del píxel: cada
    # tesela es un dato, no una foto, así que tiene que viajar SIN PÉRDIDA
    # — con pérdida se corrompería el valor que decodifica el cliente.
    #
    # PNG ya es sin pérdida, y WEBP lossless da lo mismo (bit a bit) en
    # bastante menos espacio: medido sobre una tesela con el mismo perfil de
    # ruido, ~26% menos — sobre los 148 MB de este archivo, decenas de MB.
    # El decodificador del cliente (`createImageBitmap`, en
    # utils/doselSuperficie.js) no mira la extensión ni el tipo MIME:
    # sniffea los bytes, así que no hace falta tocar ni una línea de la app,
    # solo regenerar el archivo.
    main_group.main(
        ["mbtiles", "-o", str(salida), "-f", "WEBP", "--co", "LOSSLESS=TRUE",
         "--zoom-levels", zoom, "-j", str(workers), "--overlay", str(rgb_tif)],
        standalone_mode=False,
    )
    return salida


def a_pmtiles(mbtiles_path: Path, pmtiles_bin: Path, salida: Path) -> Path:
    salida.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([str(pmtiles_bin), "convert", str(mbtiles_path), str(salida), "--force"],
                    check=True, env=_env_sistema())
    return salida


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
        # 6..14, no 6..13. La fuente (ETH Lang et al. 2022) es de 10 m NATIVOS y
    # tilear solo hasta z13 da 17.8 m/pixel a la latitud de Yucatan: se estaba
    # tirando la mitad de la resolucion que ya teniamos descargada. z14 son
    # 8.9 m/pixel, que es donde la piramide alcanza al dato y por encima de
    # lo cual ya solo se estaria guardando dato sobremuestreado.
    #
    # OJO: subir esto obliga a subir ZOOM_DOSEL_MAX en
    # frontend/src/utils/doselSuperficie.js DESPUES de regenerar y publicar el
    # pmtiles, no antes — el cliente pide el tile del zoom exacto y si no
    # existe se queda sin dosel (superficieDosel devuelve null y no se dibuja
    # vegetacion).
    ap.add_argument("--zoom", default="6..14")
    ap.add_argument("--vendor", default=str(ROOT / ".vendor"))
    ap.add_argument("--pmtiles-bin", default=str(ROOT / ".vendor-bin" / "pmtiles"))
    ap.add_argument("--skip-download", action="store_true")
    args = ap.parse_args()

    if not args.skip_download:
        descargar_tiles()

    mosaico = mosaico_recortado_3857()
    print(f"Mosaico recortado: {mosaico}")

    rgb_tif = a_terrain_rgb(mosaico, Path(args.vendor))
    print(f"Codificado: {rgb_tif}")

    mbtiles_path = a_mbtiles(rgb_tif, Path(args.vendor), args.zoom)
    print(f"MBTiles: {mbtiles_path}")

    pmtiles_path = a_pmtiles(mbtiles_path, Path(args.pmtiles_bin), SALIDA)
    print(f"PMTiles listo: {pmtiles_path}")


if __name__ == "__main__":
    main()
