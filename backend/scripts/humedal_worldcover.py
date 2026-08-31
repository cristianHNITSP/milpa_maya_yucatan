#!/usr/bin/env python3
"""Humedales de Yucatán (manglar y ciénaga) desde ESA WorldCover 10 m, 2021.

── Por qué existe este script ──────────────────────────────────────────────

Se reportó que "hay partes de ciénaga que no se renderizan". Se investigó
hasta el origen y NO era un fallo de nuestro pipeline:

  · OSM simplemente NO TIENE mapeada esa ciénaga. Comprobado renderizando
    los tiles oficiales de openstreetmap.org de la misma zona: ahí sale
    igual de vacía. En un recuadro de 6×3 km al sur de Progreso, OSM tiene
    calles, cuatro polígonos de agua y ni un solo `natural=wetland`. Lo
    único que la nombra es una LÍNEA de área protegida ("Reserva Estatal
    Ciénagas y Manglares de la Costa Norte de Yucatán"), que es un límite
    administrativo, no la extensión del humedal.

  · La capa verde de la app tampoco la cubre: es ALTURA DE DOSEL
    (dosel_canopy.py). La ciénaga baja no tiene árboles, así que ahí vale
    cero y no pinta nada. Correcto para lo que mide, inútil para esto.

O sea: el dato no existía en ninguna de las dos fuentes. Añadir más
consultas a Overpass no lo iba a arreglar nunca.

ESA WorldCover sí lo tiene, y separa justo lo que hace falta:
    95 = Mangroves            (manglar)
    90 = Herbaceous wetland   (ciénaga / marisma / tular)
Medido en la zona reportada: 16.4 % manglar + 4.6 % humedal herbáceo, o
sea una quinta parte del área que en nuestro mapa salía en blanco.

Se eligió WorldCover y no INEGI Serie VII (que también trae "vegetación
hidrófila") por lo mismo que dosel_canopy.py eligió el dataset de la ETH:
descarga directa por HTTP, sin registro ni portal, y en un formato que ya
sabemos procesar. INEGI sigue siendo la referencia para relieve y para el
DENUE, donde sí es superior.

── Qué produce ─────────────────────────────────────────────────────────────

Un PMTiles VECTORIAL (no raster) con polígonos de humedal y una propiedad
`clase` de dos valores: 'manglar' | 'cienaga'. Vectorial porque el mapa ya
tiene la capa de agua en vector y así se estiliza con los mismos tokens y
se dibuja en el mismo orden; un raster obligaría a un segundo mecanismo de
color y a que el humedal no pudiera ir por debajo del agua.

Salida: backend/scripts/data/relieve/31_humedal.pmtiles

Uso:
    python3 humedal_worldcover.py
    python3 humedal_worldcover.py --skip-descarga   # reusa lo ya bajado
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

# Mismo bbox que osm_calles.py — ver el comentario de allí sobre por qué
# está duplicado en vez de importado.
LON_MIN, LON_MAX = -91.0, -87.4
LAT_MIN, LAT_MAX = 19.5, 21.7

BASE_URL = ("https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
            "ESA_WorldCover_10m_2021_v200_{tesela}_Map.tif")

# Teselas de 3°×3° nombradas por su esquina SW. Yucatán cae en cuatro.
TESELAS = ["N18W093", "N18W090", "N21W093", "N21W090"]

# Clases de WorldCover que nos interesan → nombre que verá el frontend.
CLASES = {95: "manglar", 90: "cienaga"}

# A cuántos metros se reagrupa antes de vectorizar. A 10 m nativos, Yucatán
# son ~390 millones de píxeles y el polígono resultante tendría un vértice
# por escalón de 10 m: cientos de MB de GeoJSON para un contorno que a los
# zooms del mapa (6-15) nadie distingue. A 40 m son 16 veces menos píxeles
# y el borde de un manglar —que es difuso por naturaleza— no pierde nada
# que se pueda ver.
#
# ── Bajado de 40 a 20 m ─────────────────────────────────────────────────────
# A 40 m una celda son 16 píxeles nativos, y el manglar de Yucatán es en buena
# parte una FRANJA de 10-20 m a lo largo de los canales y las bocas de laguna.
# Esa franja nunca era mayoría de su celda, así que desaparecía entera. A 20 m
# la celda son 4 píxeles y, con el criterio de presencia de abajo, una franja
# de un solo píxel ya se conserva. El coste es 4x más celdas, que sigue siendo
# 4x menos que el nativo.
RESOLUCION_M = 20
GRADOS_POR_METRO = 1.0 / 111_320.0

# Tolerancia de simplificación, en grados (~20 m). Por debajo del tamaño de
# celda: quita vértices colineales sin mover el contorno a otro sitio.
TOLERANCIA = 20 * GRADOS_POR_METRO

# Islas más chicas que esto se descartan. Un manglar de media hectárea no se
# ve a ningún zoom del mapa y son miles: engordan el archivo y ensucian el
# borde con motas.
#
# Bajado de 5.000 a 1.000 m². A 20 m una celda son 400 m², así que 1.000
# sigue exigiendo dos o tres celdas juntas —una mota suelta de ruido no
# pasa— pero deja vivir los manchones de manglar de un cuarto de hectárea,
# que en la costa son muchos y son reales.
AREA_MINIMA_M2 = 1_000

ZOOM_MIN, ZOOM_MAX = 6, 15

RAIZ = Path(__file__).parent
TMP = RAIZ / "data" / "humedal_tmp"
SALIDA = RAIZ / "data" / "relieve"
PMTILES_BIN = RAIZ / ".vendor-bin" / "pmtiles"


def _correr(cmd: list[str], descripcion: str) -> None:
    print(f"  {descripcion}…")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print(res.stderr[-2000:], file=sys.stderr)
        raise SystemExit(f"Falló: {descripcion}")


def recortar_teselas(saltar_descarga: bool) -> list[Path]:
    """Recorta cada tesela al bbox de Yucatán, leyendo por HTTP.

    `/vsicurl/` en vez de descargar los 13 MB de cada tesela entera: son
    GeoTIFF en la nube (COG) y GDAL pide solo los bloques que caen dentro
    del recorte. Para Yucatán, que ocupa una esquina de cada tesela, eso es
    una fracción del archivo.
    """
    TMP.mkdir(parents=True, exist_ok=True)
    recortes = []
    for tesela in TESELAS:
        destino = TMP / f"{tesela}.tif"
        if saltar_descarga and destino.exists():
            print(f"  {tesela}: ya estaba")
            recortes.append(destino)
            continue
        _correr([
            "gdal_translate", "-q",
            # COMPRIMIDO. Sin esto, cada recorte sale como un GeoTIFF plano
            # del bbox entero a 10 m: 1.1 GB por tesela, 4.5 GB en total
            # para un resultado final de 4.8 MB. Con DEFLATE bajan a unos
            # pocos MB, porque es un raster de clases con grandes zonas de
            # un mismo valor — se comprime muchísimo.
            "-co", "COMPRESS=DEFLATE", "-co", "TILED=YES",
            "-projwin", str(LON_MIN), str(LAT_MAX), str(LON_MAX), str(LAT_MIN),
            # Fuera del área de la tesela el recorte queda vacío; -epo lo
            # rechazaría, así que se deja recortar y se descarta después si
            # no tiene nada dentro.
            f"/vsicurl/{BASE_URL.format(tesela=tesela)}", str(destino),
        ], f"{tesela}: recortando al bbox de Yucatán")
        recortes.append(destino)
    return recortes


def unir_y_reagrupar(recortes: list[Path]) -> Path:
    """Une las teselas y baja la resolución con UN CRITERIO POR CLASE.

    ── Por qué no vale un solo remuestreo ──────────────────────────────────
    Antes esto era una sola pasada por MODA: cada celda se queda con la clase
    que domina. Para un raster de clases suena bien —y para la ciénaga lo es—
    pero al manglar lo borraba.

    El manglar de Yucatán es en buena parte una franja estrecha en el borde
    de canales y lagunas. En su celda casi nunca es mayoría: pierde contra el
    agua que tiene al lado. Reportado tal cual: zonas donde en la foto se ve
    manglar y el mapa no dibujaba nada.

    Lo que hace falta no es "qué domina" sino "hay manglar aquí". Son dos
    preguntas distintas y necesitan dos remuestreos distintos:

      · MANGLAR  → por PRESENCIA (`max`). Si en la celda hay un solo píxel de
        manglar, la celda es manglar. Funciona porque 95 es el valor más alto
        de WorldCover, así que `max` es exactamente "¿aparece?".

      · CIÉNAGA  → por MAYORÍA (`mode`), como siempre. Aquí la presencia SÍ
        sería dañina: la ciénaga (90) gana por valor a bosque, cultivo y
        matorral, así que con `max` se comería de una celda cualquier mancha
        de vegetación que la roce. Y desde que el humedal impide marcar una
        parcela (ver frontend utils/aguaEnMapa.js), inflarla es bloquearle
        tierra buena al agricultor.

    El manglar manda sobre la ciénaga al combinar: donde hay los dos, es
    manglar — es la clase más específica y la que de verdad describe el sitio.

    ── En streaming, no en memoria ─────────────────────────────────────────
    Las tres pasadas son de GDAL y van por bloques. A resolución nativa esto
    son ~390 millones de píxeles y cargarlos en un array no cabe en la
    máquina; `gdalwarp` y `gdal_calc.py` no necesitan que quepan.
    """
    vrt = TMP / "union.vrt"
    _correr(["gdalbuildvrt", "-q", str(vrt), *[str(r) for r in recortes]],
            "uniendo las teselas")

    paso = RESOLUCION_M * GRADOS_POR_METRO
    encuadre = ["-te", str(LON_MIN), str(LAT_MIN), str(LON_MAX), str(LAT_MAX)]

    def _remuestrear(metodo: str, destino: Path, descripcion: str) -> Path:
        _correr([
            "gdalwarp", "-q", "-overwrite",
            "-tr", str(paso), str(paso), "-r", metodo,
            *encuadre, "-co", "COMPRESS=DEFLATE",
            str(vrt), str(destino),
        ], descripcion)
        return destino

    por_presencia = _remuestrear(
        "max", TMP / "presencia.tif",
        f"reagrupando a {RESOLUCION_M} m por presencia (manglar)")
    por_mayoria = _remuestrear(
        "mode", TMP / "mayoria.tif",
        f"reagrupando a {RESOLUCION_M} m por mayoría (ciénaga)")

    # Combinación. Se queda SOLO con las dos clases que interesan: cualquier
    # otro valor que asome por `max` (agua, bosque, cultivo) se descarta aquí,
    # que es lo que impide que el criterio de presencia contamine el resultado
    # con clases que no son humedal.
    reagrupado = TMP / "reagrupado.tif"
    if reagrupado.exists():
        reagrupado.unlink()
    _correr([
        "gdal_calc.py", "--quiet", "--overwrite",
        "-A", str(por_presencia), "-B", str(por_mayoria),
        "--calc", "where(A==95, 95, where(B==90, 90, 0))",
        "--outfile", str(reagrupado),
        "--type", "Byte", "--NoDataValue", "0",
        "--co", "COMPRESS=DEFLATE",
    ], "combinando manglar (presencia) con ciénaga (mayoría)")
    return reagrupado


def a_geojson(raster: Path) -> Path:
    """Vectoriza SOLO las clases de humedal y devuelve GeoJSON."""
    from osgeo import gdal, ogr, osr

    gdal.UseExceptions()
    ds = gdal.Open(str(raster))
    banda = ds.GetRasterBand(1)
    datos = banda.ReadAsArray()

    salida = TMP / "humedal.geojson"
    if salida.exists():
        salida.unlink()

    driver = ogr.GetDriverByName("GeoJSON")
    fuente = driver.CreateDataSource(str(salida))
    srs = osr.SpatialReference()
    srs.ImportFromEPSG(4326)
    capa = fuente.CreateLayer("humedal", srs, ogr.wkbPolygon)
    capa.CreateField(ogr.FieldDefn("clase", ogr.OFTString))

    total = 0
    for valor, nombre in CLASES.items():
        # Una máscara por clase y no un polygonize del raster entero: así
        # cada polígono nace ya con su clase, sin tener que volver a
        # consultarla después por su valor de píxel.
        mascara = gdal.GetDriverByName("MEM").Create(
            "", ds.RasterXSize, ds.RasterYSize, 1, gdal.GDT_Byte)
        mascara.SetGeoTransform(ds.GetGeoTransform())
        mascara.SetProjection(ds.GetProjection())
        mascara.GetRasterBand(1).WriteArray((datos == valor).astype("uint8"))

        temporal = ogr.GetDriverByName("Memory").CreateDataSource("tmp")
        capa_tmp = temporal.CreateLayer("t", srs, ogr.wkbPolygon)
        capa_tmp.CreateField(ogr.FieldDefn("v", ogr.OFTInteger))
        # El segundo argumento es la máscara de validez: con ella, el 0
        # (todo lo que no es esta clase) no genera polígonos. Sin pasarla,
        # polygonize devuelve TAMBIÉN el enorme polígono del fondo.
        gdal.Polygonize(mascara.GetRasterBand(1), mascara.GetRasterBand(1),
                        capa_tmp, 0, [])

        n = 0
        for f in capa_tmp:
            geom = f.GetGeometryRef()
            if geom is None:
                continue
            # Área en m² aproximada: grados² × (111 km)². Basta para
            # descartar motas; no se necesita una proyección métrica para
            # decidir si algo mide medio campo de fútbol.
            if geom.GetArea() / (GRADOS_POR_METRO ** 2) < AREA_MINIMA_M2:
                continue
            simple = geom.SimplifyPreserveTopology(TOLERANCIA)
            if simple is None or simple.IsEmpty():
                continue
            nueva = ogr.Feature(capa.GetLayerDefn())
            nueva.SetField("clase", nombre)
            # .Clone(): la geometría que devuelve GetGeometryRef es una
            # VISTA sobre el feature de origen. Guardarla sin clonar y dejar
            # morir el feature es lo que provocó un segfault en osm_calles.py
            # con el océano.
            nueva.SetGeometry(simple.Clone())
            capa.CreateFeature(nueva)
            n += 1
        print(f"    {nombre}: {n} polígonos")
        total += n

    fuente = None
    print(f"  {total} polígonos → {salida.name}")
    return salida


def a_pmtiles(geojson: Path) -> Path:
    mbtiles = TMP / "humedal.mbtiles"
    if mbtiles.exists():
        mbtiles.unlink()
    _correr([
        "ogr2ogr", "-f", "MBTILES", str(mbtiles), str(geojson),
        "-dsco", "NAME=humedal", "-dsco", "DESCRIPTION=Yucatan humedal",
        "-dsco", f"MINZOOM={ZOOM_MIN}", "-dsco", f"MAXZOOM={ZOOM_MAX}",
    ], f"teselando (z{ZOOM_MIN}-{ZOOM_MAX})")

    SALIDA.mkdir(parents=True, exist_ok=True)
    destino = SALIDA / "31_humedal.pmtiles"
    if destino.exists():
        destino.unlink()
    _correr([str(PMTILES_BIN), "convert", str(mbtiles), str(destino)],
            "convirtiendo a PMTiles")
    return destino


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--skip-descarga", action="store_true",
                    help="Reusa los recortes ya bajados en data/humedal_tmp/")
    args = ap.parse_args()

    print("1. Recortando teselas de ESA WorldCover")
    recortes = recortar_teselas(args.skip_descarga)
    print("2. Uniendo y reagrupando")
    raster = unir_y_reagrupar(recortes)
    print("3. Vectorizando las clases de humedal")
    geojson = a_geojson(raster)
    print("4. Teselando")
    destino = a_pmtiles(geojson)
    print(f"\nListo: {destino} ({destino.stat().st_size / 1e6:.1f} MB)")
    print(f"Los intermedios quedan en {TMP} por si hace falta rehacer solo "
          f"el teselado; se pueden borrar sin problema.")


if __name__ == "__main__":
    main()
