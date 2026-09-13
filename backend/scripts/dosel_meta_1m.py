#!/usr/bin/env python3
"""Altura de dosel para Yucatan a 1 metro, del High Resolution Canopy Height
Map de Meta + WRI.

Alternativa de MAXIMA resolucion a dosel_canopy.py (ETH Lang et al. 2022, 10 m
nativos). Misma salida, mismo formato, mismo consumidor: un raster-dem
Terrain-RGB servible por MapLibre. Lo unico que cambia es la fuente y, con
ella, cuanto detalle hay.

Por que importa el salto de 10 m a 1 m, medido en este proyecto:
  · Una carretera yucateca mide 6-10 m de ancho. A 10 m nativos (y peor, a los
    17.8 m/pixel que daba la piramide cortada en z13) NO CABE en un pixel: el
    dato no contiene calles, y por eso ningun filtro sobre el podia evitar que
    saliera vegetacion encima. A 1 m son 6-10 pixeles, un rasgo nitido.
  · Una nave industrial pasa de ser una mancha a ser un rectangulo.
  · Aparece la textura de copas individuales, que a 10 m sencillamente no
    existe.

Fuente (verificado leyendo el bucket, no de documentacion):
  · Indice:  https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/
             alsgedi_global_v6_float/tiles.geojson   (14 MB, 56 145 teselas
             globales, propiedad `tile` = quadkey de 9 digitos)
  · Tesela:  .../alsgedi_global_v6_float/chm/<quadkey>.tif
  · Formato: GeoTIFF Byte, 65536 x 65536 px, DEFLATE, ~217 MB cada una.
             1 valor = 1 metro de altura de dosel, sin NoData declarado.
  · CRS:     EPSG:3857 YA de origen — no hay que reproyectar, a diferencia de
             la fuente ETH. Pixel de 1.194 m en 3857 (~1.11 m reales a esta
             latitud).
  · 32 teselas cubren YUCATAN_BBOX = 6.8 GB de descarga.

Registro AWS: https://registry.opendata.aws/dataforgood-fb-forests/

── Cuanto pesa la salida, y por que el zoom por defecto no es 17 ────────────

El bbox son 545 x 464 km en 3857. Contando la piramide entera a ~1.5 KB por
tesela:

    z14   9.55 m/px       56 k teselas    ~0.08 GB
    z15   4.78 m/px      226 k teselas    ~0.34 GB
    z16   2.39 m/px      903 k teselas    ~1.35 GB
    z17   1.19 m/px     3610 k teselas    ~5.42 GB   <- resolucion nativa

z17 es donde la piramide alcanza al dato, pero 5.4 GB de PMTiles es una
decision de infraestructura (almacenamiento, ancho de banda, tiempo de
generacion), no un detalle tecnico. Por eso el defecto es z16: multiplica por
8 la resolucion efectiva de hoy (17.8 -> 2.39 m/px) por 1.35 GB. Se sube con
--zoom cuando se decida.

── Por que VRT y no un mosaico ──────────────────────────────────────────────

32 teselas de 65536^2 son 137 Gigapixeles. Materializar ese mosaico serian
137 GB sin comprimir — mas que el disco disponible. `gdalbuildvrt` arma un
mosaico VIRTUAL (un XML de unos KB) y las herramientas de abajo leen a traves
de el, tesela a tesela, sin escribir nada intermedio.

Uso:
    python3 backend/scripts/dosel_meta_1m.py                  # descarga + procesa
    python3 backend/scripts/dosel_meta_1m.py --skip-download  # reusa lo bajado
    python3 backend/scripts/dosel_meta_1m.py --zoom 6..17     # resolucion nativa
    python3 backend/scripts/dosel_meta_1m.py --solo-indice    # solo lista teselas

Salida: backend/scripts/data/relieve/31_dosel.pmtiles  (la MISMA ruta que
dosel_canopy.py — es un reemplazo, no una capa nueva; el frontend no cambia
salvo ZOOM_DOSEL_MAX, ver el final).
"""
import argparse
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
DATA_DIR = ROOT / "data"
RAW_DIR = DATA_DIR / "dosel_meta_raw"
SALIDA = DATA_DIR / "relieve" / "31_dosel.pmtiles"

BASE = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float"
INDICE = f"{BASE}/tiles.geojson"

# El MISMO recorte que dosel_canopy.py, a proposito: ver el comentario largo
# de aquel sobre por que es mas ancho que el maxBounds del mapa.
YUCATAN_BBOX = (-91.4, 18.7, -86.5, 22.6)


def _env_sistema():
    """Entorno limpio para las herramientas de GDAL — mismo criterio que
    dosel_canopy.py: evitar que un PROJ_LIB o un GDAL_DATA de un venv se
    cuelen y rompan la resolucion de CRS."""
    import os
    env = dict(os.environ)
    for k in ("PROJ_LIB", "GDAL_DATA", "PROJ_DATA"):
        env.pop(k, None)
    # Las teselas no declaran NoData y son enormes: sin esto, GDAL lista el
    # bucket entero en cada apertura.
    env["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"
    env["CPL_VSIL_CURL_ALLOWED_EXTENSIONS"] = ".tif"
    return env


def teselas_del_bbox(bbox, cache: Path) -> list[str]:
    """Quadkeys de las teselas de Meta que intersecan el bbox.

    El indice son 14 MB y no cambia; se cachea en disco para no volver a
    bajarlo en cada corrida.
    """
    if not cache.exists():
        cache.parent.mkdir(parents=True, exist_ok=True)
        print(f"Bajando indice de teselas ({INDICE}) ...")
        urllib.request.urlretrieve(INDICE, cache)
    datos = json.loads(cache.read_text())
    o, s, e, n = bbox
    encontradas = []
    for f in datos["features"]:
        anillo = f["geometry"]["coordinates"][0]
        xs = [p[0] for p in anillo]
        ys = [p[1] for p in anillo]
        if max(xs) < o or min(xs) > e or max(ys) < s or min(ys) > n:
            continue
        encontradas.append(f["properties"]["tile"])
    return sorted(encontradas)


def descargar(quadkeys: list[str]) -> list[Path]:
    """Baja las teselas que falten. Reanudable: una tesela ya completa se
    salta, y una a medias se vuelve a bajar entera (217 MB, no vale la pena
    complicar con rangos)."""
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    rutas = []
    for i, qk in enumerate(quadkeys, 1):
        destino = RAW_DIR / f"{qk}.tif"
        url = f"{BASE}/chm/{qk}.tif"
        if destino.exists() and destino.stat().st_size > 1_000_000:
            print(f"  [{i}/{len(quadkeys)}] {qk} ya esta")
            rutas.append(destino)
            continue
        print(f"  [{i}/{len(quadkeys)}] bajando {qk} ...", flush=True)
        parcial = destino.with_suffix(".tif.parcial")
        urllib.request.urlretrieve(url, parcial)
        parcial.rename(destino)
        rutas.append(destino)
    return rutas


def construir_vrt(tifs) -> Path:
    """Mosaico VIRTUAL recortado al bbox. Ver la nota de cabecera sobre por
    que no se materializa."""
    vrt = DATA_DIR / "dosel_meta_mosaico.vrt"
    lista = DATA_DIR / "dosel_meta_lista.txt"
    lista.write_text("\n".join(str(t) for t in tifs))
    subprocess.run(
        ["gdalbuildvrt", "-input_file_list", str(lista), "-overwrite", str(vrt)],
        check=True, env=_env_sistema(),
    )
    return vrt


def recortar(vrt: Path) -> Path:
    """Recorta el VRT al bbox. Sigue siendo virtual (-of VRT): no escribe
    pixeles, solo acota la ventana."""
    salida = DATA_DIR / "dosel_meta_yucatan.vrt"
    subprocess.run(
        ["gdalwarp", "-of", "VRT",
         "-t_srs", "EPSG:3857",
         "-te", *map(str, YUCATAN_BBOX), "-te_srs", "EPSG:4326",
         # `near`, no `bilinear`: mismo motivo documentado en dosel_canopy.py
         # — bilinear mezcla pixel real con relleno en el borde de cobertura y
         # produce alturas absurdas. A 1 m la diferencia visual es nula.
         "-r", "near", "-dstnodata", "255", "-overwrite",
         str(vrt), str(salida)],
        check=True, env=_env_sistema(),
    )
    return salida


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--skip-download", action="store_true")
    ap.add_argument("--vsicurl", action="store_true",
                    help="lee las teselas por HTTP sin bajarlas. Sirve para probar "
                         "el mosaico y el recorte en segundos, NO para tilear: las "
                         "teselas estan en tiras (bloque 65536x1), asi que un acceso "
                         "aleatorio pequeno arrastra la fila entera y el tileado "
                         "tardaria una eternidad")
    ap.add_argument("--solo-indice", action="store_true",
                    help="lista las teselas que hacen falta y termina")
    # z16 por defecto, no z17: ver la tabla de tamanos en la cabecera.
    ap.add_argument("--zoom", default="6..16")
    ap.add_argument("--vendor", default=str(ROOT / ".vendor"))
    ap.add_argument("--pmtiles-bin", default=str(ROOT / ".vendor-bin" / "pmtiles"))
    args = ap.parse_args()

    quadkeys = teselas_del_bbox(YUCATAN_BBOX, DATA_DIR / "meta_tiles_index.geojson")
    print(f"{len(quadkeys)} teselas de Meta cubren el bbox "
          f"(~{len(quadkeys) * 217 / 1024:.1f} GB de descarga)")
    if args.solo_indice:
        print("\n".join(quadkeys))
        return 0

    if args.vsicurl:
        # Cadenas, NO Path: `Path` normaliza y colapsa la doble barra de
        # `https://` a `https:/`, y entonces GDAL no reconoce la URL
        # ("Unsupported option: https / Missing url parameter").
        tifs = [f"/vsicurl/{BASE}/chm/{q}.tif" for q in quadkeys]
    else:
        tifs = ([RAW_DIR / f"{q}.tif" for q in quadkeys] if args.skip_download
                else descargar(quadkeys))
        faltan = [t for t in tifs if not t.exists()]
        if faltan:
            print(f"Faltan {len(faltan)} teselas; corre sin --skip-download", file=sys.stderr)
            return 1

    print("Armando mosaico virtual ...")
    recortado = recortar(construir_vrt(tifs))
    # Comprobado en vivo contra dos teselas remotas: el recorte sale de
    # 456 713 x 388 561 px a 1.194 m/px, con las esquinas exactas del bbox, en
    # un XML de 2.5 KB. El mosaico nunca se materializa.
    if args.vsicurl:
        print(f"Mosaico y recorte listos ({recortado}). Con --vsicurl se para aqui: "
              "tilear leyendo por HTTP no es viable, ver la ayuda de la opcion.")
        return 0

    # De aqui en adelante es IDENTICO a dosel_canopy.py — se reusa tal cual
    # para que las dos fuentes produzcan un pmtiles indistinguible para el
    # frontend. Importar en vez de copiar: si alguien ajusta la codificacion
    # Terrain-RGB o el empaquetado, se ajusta en un solo sitio.
    sys.path.insert(0, str(ROOT))
    from dosel_canopy import a_terrain_rgb, a_mbtiles, a_pmtiles  # noqa: E402

    print("Codificando Terrain-RGB ...")
    rgb = a_terrain_rgb(recortado, Path(args.vendor))
    print(f"Tileando {args.zoom} (esto tarda: ver la tabla de tamanos) ...")
    mb = a_mbtiles(rgb, Path(args.vendor), args.zoom)
    a_pmtiles(mb, Path(args.pmtiles_bin), SALIDA)
    print(f"Listo: {SALIDA}")
    print()
    print("SIGUIENTE PASO, Y EL ORDEN IMPORTA:")
    print("  1. publicar este pmtiles")
    print("  2. DESPUES subir ZOOM_DOSEL_MAX en")
    print("     frontend/src/utils/doselSuperficie.js al zoom maximo tileado")
    print("  Al reves, el cliente pide un zoom que no existe, superficieDosel")
    print("  devuelve null y no se dibuja NADA de vegetacion.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
