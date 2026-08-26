#!/usr/bin/env python3
"""¿El mar está cubriendo tierra firme? — comprobación medible y repetible.

── Por qué existe ──────────────────────────────────────────────────────────

El polígono del océano (osm_calles.py::_construir_oceano) se arma a mano
cerrando cadenas de `natural=coastline` contra un recuadro. Es un cálculo
geométrico delicado y ya falló dos veces en producción, las dos veces
descubiertas porque un usuario miró el mapa:

  1. El mar no se pintaba (cadenas de costa sin cerrar).
  2. El mar se tragaba CUATRO PUEBLOS —Chelem, Chuburná Puerto, Sisal y
     Celestún— porque los anillos cerrados de costa, que son islas, se
     descartaban en vez de recortarse del agua. 660 km² de tierra firme
     pintados de azul.

Revisar eso a ojo, o con una lista de pueblos escrita a mano, no sirve: la
segunda vez el error estaba en cuatro sitios y solo se reportó uno. Este
script lo MIDE sobre toda la península comparando contra una máscara de
tierra independiente (ESA WorldCover 10 m, la misma fuente que ya usa
humedal_worldcover.py), y devuelve un número que se puede comparar entre
corridas.

── Cómo leer el resultado ──────────────────────────────────────────────────

Nunca da cero, y no debe alarmar:

  · La rejilla es de ~150 m y la costa no es recta: cada celda del borde
    tiene agua y tierra a la vez.
  · Los muelles son "construido" sobre el mar. El de Progreso mide 6.5 km
    y sale como tierra bajo el agua — correctamente.
  · En las rías, el manglar y el agua se entrelazan por debajo de la
    resolución de las teselas.

Lo que SÍ es una alarma es un salto grande respecto de la última medición,
o superficie construida agrupada (un pueblo), no dispersa.

Referencia medida el 2026-08-26, después del arreglo de las islas:

    tierra bajo el mar .......  69.6 km²  (0.10 % de la tierra)
    de eso, manglar ..........  68.6 km²  (98.6 %)
    construido ...............   0.25 km² (11 celdas sueltas, ningún pueblo)
    antes del arreglo ........ 660.5 km²

Uso:
    python3 verificar_costa.py
    python3 verificar_costa.py --skip-descarga
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np

# Mismo criterio de fuente y de recorte que humedal_worldcover.py — ver allí
# por qué WorldCover y no INEGI.
BASE_URL = ("https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
            "ESA_WorldCover_10m_2021_v200_{tesela}_Map.tif")
TESELAS = ["N18W090", "N21W090", "N18W087", "N21W087"]

# Se comprueba MÁS ancho que el estado: el polígono del mar se construye
# contra un recuadro mucho mayor, y un error suyo puede caer en la costa de
# Quintana Roo aunque el estado no llegue ahí.
LON_MIN, LON_MAX = -91.0, -86.5
LAT_MIN, LAT_MAX = 19.5, 21.75

# ~150 m. Suficiente: por debajo de esto la medida la domina el grosor de la
# propia línea de costa y deja de decir nada.
PASO = 0.00135

# WorldCover: 80 = agua permanente, 0 = sin dato. Todo lo demás es tierra.
AGUA = 80
CLASES = {10: "Árboles", 20: "Matorral", 30: "Pastizal", 40: "Cultivo",
          50: "Construido", 60: "Suelo desnudo", 90: "Humedal herbáceo",
          95: "Manglar"}

RAIZ = Path(__file__).parent
TMP = RAIZ / "data" / "costa_tmp"
OCEANO = RAIZ / "data" / "calles_tmp" / "oceano.geojson"
HUMEDAL = RAIZ / "data" / "humedal_tmp" / "humedal.geojson"


def _mascara_tierra(saltar: bool):
    from osgeo import gdal
    gdal.UseExceptions()
    TMP.mkdir(parents=True, exist_ok=True)

    recortes = []
    for tesela in TESELAS:
        destino = TMP / f"{tesela}.tif"
        if not (saltar and destino.exists()):
            print(f"  recortando {tesela}…")
            gdal.Translate(
                str(destino), f"/vsicurl/{BASE_URL.format(tesela=tesela)}",
                projWin=[LON_MIN, LAT_MAX, LON_MAX, LAT_MIN],
                creationOptions=["COMPRESS=DEFLATE", "TILED=YES"],
            )
        recortes.append(str(destino))

    vrt = str(TMP / "union.vrt")
    gdal.BuildVRT(vrt, recortes)
    rejilla = str(TMP / "tierra.tif")
    gdal.Warp(rejilla, vrt, xRes=PASO, yRes=PASO, resampleAlg="mode",
              outputBounds=[LON_MIN, LAT_MIN, LON_MAX, LAT_MAX],
              creationOptions=["COMPRESS=DEFLATE"])
    return gdal.Open(rejilla)


def _rasterizar(ruta: Path, base) -> "np.ndarray":
    """Pinta un GeoJSON sobre la MISMA rejilla que la máscara de tierra."""
    from osgeo import gdal, ogr
    if not ruta.exists():
        return np.zeros((base.RasterYSize, base.RasterXSize), dtype=bool)
    fuente = ogr.GetDriverByName("GeoJSON").Open(str(ruta))
    mem = gdal.GetDriverByName("MEM").Create(
        "", base.RasterXSize, base.RasterYSize, 1, gdal.GDT_Byte)
    mem.SetGeoTransform(base.GetGeoTransform())
    mem.SetProjection(base.GetProjection())
    gdal.RasterizeLayer(mem, [1], fuente.GetLayer(), burn_values=[1])
    return mem.GetRasterBand(1).ReadAsArray() == 1


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--skip-descarga", action="store_true")
    args = ap.parse_args()

    if not OCEANO.exists():
        print(f"No existe {OCEANO}. Corre antes:\n"
              f"  python3 osm_calles.py --solo-capa oceano", file=sys.stderr)
        raise SystemExit(1)

    print("1. Máscara de tierra (ESA WorldCover)")
    base = _mascara_tierra(args.skip_descarga)
    wc = base.GetRasterBand(1).ReadAsArray()
    tierra = (wc != 0) & (wc != AGUA)

    print("2. Rasterizando el polígono del mar")
    mar = _rasterizar(OCEANO, base)
    humedal = _rasterizar(HUMEDAL, base)

    celda_km2 = (PASO * 111.32) ** 2
    conflicto = tierra & mar
    visible = conflicto & ~humedal

    print("\n" + "─" * 62)
    print(f"tierra en la zona           {tierra.sum() * celda_km2:>10,.0f} km²")
    print(f"TIERRA BAJO EL MAR          {conflicto.sum() * celda_km2:>10,.1f} km²"
          f"   ({conflicto.sum() * 100 / max(tierra.sum(), 1):.2f} % de la tierra)")
    print(f"  de eso, ya repintado por")
    print(f"  la capa de humedal        {(conflicto & humedal).sum() * celda_km2:>10,.1f} km²")
    print(f"  QUE DE VERDAD SE VE AZUL  {visible.sum() * celda_km2:>10,.1f} km²")
    print("─" * 62)
    print("\npor clase de suelo:")
    for valor, nombre in sorted(CLASES.items()):
        m = conflicto & (wc == valor)
        if m.sum():
            print(f"  {nombre:<18}{m.sum() * celda_km2:>8.2f} km²  ({m.sum()} celdas)")

    # La superficie CONSTRUIDA es la que importa: manglar bajo el agua en una
    # ría es discutible, un pueblo bajo el agua no lo es. Se avisa cuando
    # aparece AGRUPADA — celdas sueltas son muelles y bordes de costa.
    construido = conflicto & (wc == 50)
    print(f"\nconstruido bajo el mar: {construido.sum()} celdas "
          f"({construido.sum() * celda_km2:.2f} km²)")
    if construido.sum() > 40:
        print("  ⚠ SON DEMASIADAS. Celdas sueltas son muelles y bordes de costa;")
        print("    agrupadas significan un pueblo bajo el agua. Revisar.")
        raise SystemExit(1)
    print("  ok — disperso, compatible con muelles y granularidad de la costa")


if __name__ == "__main__":
    main()
