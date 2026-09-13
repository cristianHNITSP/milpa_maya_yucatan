#!/usr/bin/env python3
"""Uso de suelo / cobertura terrestre para Yucatán, a partir de ESA WorldCover
v200 (2021), 10 m de resolución.

Para qué: el raster de dosel (dosel_canopy.py) dice CUÁNTO mide la vegetación,
pero no QUÉ es. Un pastizal, una carretera, un techo y un estacionamiento
miden todos 0 m de dosel — indistinguibles. Por eso las zonas de potrero
salían "pelonas" en el mapa: la capa de color de dosel no pinta nada por
debajo de 0.5 m (ver `opacidadPorAltura` en frontend/src/utils/dosel.js) y no
tenía forma de saber que ahí SÍ hay vegetación, solo que es baja.

WorldCover sí lo distingue, y a 10 m/píxel — un claro de 2 ha son ~200
píxeles, así que los potreros y praderas que se ven en las capturas existen
de verdad como superficie, no quedan tragados por la generalización.

── Por qué WorldCover y no la Serie VII del INEGI ──────────────────────────

Las dos se usan, cada una para lo que sabe hacer, y las DOS se sirven desde
este backend (nada de pegarle a una API del INEGI en ejecución: se descarga
una vez, se convierte, y se sirve de aquí — mismo criterio que el resto de
capas de este proyecto).

  · WorldCover (este script) PINTA: 10 m/píxel, decide el tono del suelo
    píxel a píxel.
  · INEGI Serie VII NOMBRA: escala 1:250 000, con la nomenclatura mexicana
    real ("Pastizal cultivado", "Selva mediana subperennifolia"). A esa
    escala la unidad mínima cartografiable ronda 25-100 ha, así que NO
    resuelve un claro de 2-5 ha — sirve para etiquetar la zona, no para
    decidir el color de un píxel. Va en su propio script aparte.

Fuente (verificada en vivo, no de memoria): bucket S3 público, sin
credenciales ni requester-pays —

    https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/
        ESA_WorldCover_10m_2021_v200_<NxxWyyy>_Map.tif

Teselas de 3°x3° nombradas por su esquina SW (mismo esquema que el dosel de
ETH). Yucatán cae en 6: N18/N21 × W087/W090/W093, 83 MB en total.

Formato de origen (comprobado con gdalinfo sobre el bucket): GeoTIFF Byte,
36000x36000, EPSG:4326, DEFLATE, **Block=1024x1024** (ya viene teselado
internamente, así que no sufre el problema de relectura masiva que sí tuvo
el mosaico del dosel — ver la nota de TILED=YES en dosel_canopy.py),
NoData=0, ColorInterp=Palette.

Clases de WorldCover v200 (el VALOR del píxel, no un índice de paleta):

    10  Tree cover          70  Snow and ice
    20  Shrubland           80  Permanent water bodies
    30  Grassland           90  Herbaceous wetland
    40  Cropland            95  Mangroves
    50  Built-up           100  Moss and lichen
    60  Bare / sparse vegetation

Salida: backend/scripts/data/relieve/31_usosuelo.pmtiles

Uso:
    python3 backend/scripts/uso_suelo.py                 # descarga + procesa
    python3 backend/scripts/uso_suelo.py --skip-download # reusa data/usosuelo_raw/*.tif
    python3 backend/scripts/uso_suelo.py --solo N21W090  # una sola tesela (prueba)
"""
import argparse
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "usosuelo_raw"
SALIDA = DATA_DIR / "relieve" / "31_usosuelo.pmtiles"

TILES = ["N18W087", "N18W090", "N18W093", "N21W087", "N21W090", "N21W093"]
BASE_URL = ("https://esa-worldcover.s3.eu-central-1.amazonaws.com"
            "/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif")

# El MISMO extent que dosel_canopy.py, y por el mismo motivo (ver el
# comentario largo allá): más ancho que el maxBounds real del mapa, para que
# el borde del raster —donde termina la cobertura y empieza el relleno de
# nodata— caiga FUERA de donde la cámara puede llegar.
YUCATAN_BBOX = (-91.4, 18.7, -86.5, 22.6)  # (xmin, ymin, xmax, ymax) en EPSG:4326


def _env_sistema():
    env = os.environ.copy()
    env.pop("PYTHONPATH", None)
    return env


def descargar_tiles(solo=None):
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for nombre in (solo or TILES):
        destino = RAW_DIR / f"{nombre}.tif"
        if destino.exists():
            print(f"Ya existe {destino}, se omite.")
            continue
        url = BASE_URL.format(tile=nombre)
        print(f"Descargando {nombre}...")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req) as r, open(destino, "wb") as f:
            import shutil
            shutil.copyfileobj(r, f)


def mosaico_recortado_3857(solo=None) -> Path:
    """Mosaico de las teselas, reproyectado a Web Mercator y recortado.

    ── `-r near` NO ES OPCIONAL AQUÍ ────────────────────────────────────────

    Este raster es CATEGÓRICO: el valor del píxel es un código de clase
    (10 = árboles, 30 = pastizal, 50 = construido...), no una magnitud.
    Promediar dos clases no da "una clase intermedia", da BASURA: la media
    de 10 (Tree cover) y 50 (Built-up) es 30, que resulta ser exactamente
    "Grassland" — un pastizal inventado en el borde entre un bosque y una
    casa, en cada frontera de cada polígono del mapa. Con `average` o
    `bilinear` el resultado no se ve roto, se ve PLAUSIBLE, que es peor.

    Es el mismo tipo de error que ya costó una ronda en dosel_canopy.py
    (bilinear mezclando dato real con el sentinel de nodata), pero aquí es
    aún menos perdonable porque no hay ningún valor intermedio válido.

    `-co TILED=YES`: mismo motivo medido que en dosel_canopy.py — sin
    bloques cuadrados, el tileo de los zooms bajos relee casi el archivo
    entero por cada tesela de salida (medido allá: 435 GB leídos para un
    archivo de 8 GB).
    """
    salida = DATA_DIR / "usosuelo_yucatan_3857.tif"
    tifs = [str(RAW_DIR / f"{n}.tif") for n in (solo or TILES)]
    faltan = [t for t in tifs if not Path(t).exists()]
    if faltan:
        raise SystemExit(f"Faltan teselas descargadas: {faltan}")
    subprocess.run(
        [
            "gdalwarp", "-t_srs", "EPSG:3857",
            "-te", *map(str, YUCATAN_BBOX), "-te_srs", "EPSG:4326",
            "-r", "near",            # CATEGÓRICO — ver el docstring de arriba
            "-dstnodata", "0",       # 0 es el nodata propio de WorldCover, no colisiona con ninguna clase (van de 10 a 100)
            "-overwrite",
            "-co", "TILED=YES", "-co", "BLOCKXSIZE=512", "-co", "BLOCKYSIZE=512",
            *tifs, str(salida),
        ],
        check=True, env=_env_sistema(),
    )
    return salida


def a_terrain_rgb(tif_3857: Path, vendor_path: Path) -> Path:
    """Codifica el código de clase en RGB, con el MISMO esquema que el dosel.

    No es que la clase sea una "altura": es que el cliente ya sabe decodificar
    este formato (`decodeAltura` en frontend/src/utils/doselSuperficie.js) y
    MapLibre ya sabe servirlo como raster-dem. Reusar el formato probado sale
    más barato y más seguro que inventar uno nuevo para 11 valores enteros.
    El cliente decodifica 30 y eso significa "Grassland", no "30 metros".

    `base=-65792` NO es un número arbitrario — es la misma defensa que
    documenta dosel_canopy.py con detalle: GDAL, durante el tileo, convierte
    el valor de píxel 0 en 1 para que no se confunda con transparencia, y si
    un canal queda CONSTANTE en 0 en todo el archivo (que es lo que pasaría
    con R y G para valores de 10 a 100) ese "arreglo" corrompe cada píxel.
    Con este offset, R=1 y G=1 quedan constantes y B lleva la clase.
    """
    salida = tif_3857.with_name(tif_3857.stem + "_rgb.tif")
    sys.path.insert(0, str(vendor_path))
    from rio_rgbify.scripts.cli import rgbify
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
    """Tilea a mbtiles en WEBP SIN PÉRDIDA.

    Sin pérdida no es negociable y aquí incluso menos que en el dosel: un
    píxel comprimido con pérdida no da "una clase parecida", da otra clase
    distinta — un pastizal convertido en zona construida, o al revés.

    z14 (8.9 m/píxel a la latitud de Yucatán) es donde la pirámide alcanza
    al dato nativo de 10 m. Más profundo sería guardar dato sobremuestreado.
    """
    salida = rgb_tif.with_suffix(".mbtiles")
    salida.unlink(missing_ok=True)
    sys.path.insert(0, str(vendor_path))
    from rasterio.rio.main import main_group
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
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--zoom", default="6..14")
    ap.add_argument("--vendor", default=str(ROOT / ".vendor"))
    ap.add_argument("--pmtiles-bin", default=str(ROOT / ".vendor-bin" / "pmtiles"))
    ap.add_argument("--skip-download", action="store_true")
    ap.add_argument("--solo", nargs="*", default=None,
                    help="Procesar solo estas teselas (para probar el pipeline entero rápido)")
    args = ap.parse_args()

    if not args.skip_download:
        descargar_tiles(args.solo)

    mosaico = mosaico_recortado_3857(args.solo)
    print(f"Mosaico recortado: {mosaico}")

    rgb_tif = a_terrain_rgb(mosaico, Path(args.vendor))
    print(f"Codificado: {rgb_tif}")

    mbtiles_path = a_mbtiles(rgb_tif, Path(args.vendor), args.zoom)
    print(f"MBTiles: {mbtiles_path}")

    pmtiles_path = a_pmtiles(mbtiles_path, Path(args.pmtiles_bin), SALIDA)
    print(f"PMTiles listo: {pmtiles_path}")


if __name__ == "__main__":
    main()
