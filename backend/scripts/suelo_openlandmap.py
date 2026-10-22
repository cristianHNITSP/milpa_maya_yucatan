"""Arma `31_suelo.npz`: arcilla, arena y pH del suelo de Yucatán, ligero.

Fuente: OpenLandMap, capas `predicted250m` (suelo global a ~250 m, v0.2),
públicas, SIN llave de API:

  https://s3.eu-central-1.wasabisys.com/openlandmap/predicted250m/

Son COG: GDAL lee solo la ventana de Yucatán por `/vsicurl/` (unos 700 KB por
capa), no los 70 000 × 170 000 píxeles del mundo. Una sola corrida, sin
servidor que saturar. El resultado queda en el repo (como los .pmtiles de
`relieve/`), así que la app NO depende de que el servicio externo esté vivo.

No busca exactitud: ~250 m por píxel y un margen de error de varios puntos
porcentuales. Sirve para SUGERIR («tu tierra parece arcillosa»), nunca para
calcular. No trae piedra ni profundidad a roca: eso no está en la fuente.

Capas (profundidades 0 y 30 cm, que es donde está la raíz de la milpa):
  arcilla_0, arcilla_30, arena_0, arena_30   % en peso
  ph_0, ph_30                                 pH en agua × 10 (73 = 7.3)
  pendiente_0                                 grados (MERIT DEM, ~250 m)
Nodata = 255.

Uso (desde la raíz del repo):
    python3 backend/scripts/suelo_openlandmap.py            # baja y arma
    python3 backend/scripts/suelo_openlandmap.py --desde DIR  # tifs ya bajados
Necesita GDAL con Python (`from osgeo import gdal`) solo para ARMARLO; leerlo
en la app solo pide numpy.
"""
import argparse
import os
import sys
import tempfile

import numpy as np

PENDIENTE_ARCHIVO = "dtm_slope_merit.dem_m_250m_s0..0cm_2017_v1.0.tif"
BASE = "https://s3.eu-central-1.wasabisys.com/openlandmap/predicted250m"
# Yucatán con un poco de mar alrededor (oeste, sur, este, norte).
CAJA = (-90.7, 19.4, -87.3, 21.8)
CAPAS = {
    "arcilla": "sol_clay.wfraction_usda.3a1a1a_m_250m_b{d}..{d}cm_1950..2017_v0.2.tif",
    "arena": "sol_sand.wfraction_usda.3a1a1a_m_250m_b{d}..{d}cm_1950..2017_v0.2.tif",
    "ph": "sol_ph.h2o_usda.4c1a2a_m_250m_b{d}..{d}cm_1950..2017_v0.2.tif",
    "pendiente": PENDIENTE_ARCHIVO,
}
PROFUNDIDADES = (0, 30)
NODATA = 255
BASE_RELIEVE = "https://s3.eu-central-1.wasabisys.com/openlandmap/layers250m"
SALIDA = os.path.join(os.path.dirname(__file__), "data", "relieve", "31_suelo.npz")


def _gdal():
    try:
        from osgeo import gdal
    except ImportError:
        sys.exit("Falta GDAL con Python (osgeo). Instálalo, o copia el 31_suelo.npz ya armado.")
    gdal.UseExceptions()
    # Reintentos: el servidor corta alguna conexión de vez en cuando.
    for k, v in {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MAX_RETRY": "6",
                 "GDAL_HTTP_RETRY_DELAY": "3", "GDAL_HTTP_TIMEOUT": "60",
                 "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif"}.items():
        gdal.SetConfigOption(k, v)
    return gdal


def _ventana(gdal, origen, destino):
    oeste, sur, este, norte = CAJA
    gdal.Translate(destino, origen, projWin=[oeste, norte, este, sur],
                   creationOptions=["COMPRESS=DEFLATE"])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--desde", help="carpeta con <capa>_<prof>.tif ya bajados")
    args = ap.parse_args()
    gdal = _gdal()

    carpeta = args.desde or tempfile.mkdtemp(prefix="suelo_")
    pilas, nombres, georef = [], [], None
    for capa, plantilla in CAPAS.items():
        for d in ((0,) if capa == "pendiente" else PROFUNDIDADES):
            tif = os.path.join(carpeta, f"{capa}_{d}.tif")
            if not os.path.exists(tif):
                print(f"bajando {capa} {d} cm…", flush=True)
                base = BASE_RELIEVE if capa == "pendiente" else BASE
                _ventana(gdal, f"/vsicurl/{base}/{plantilla.format(d=d)}", tif)
            ds = gdal.Open(tif)
            gt = ds.GetGeoTransform()
            banda = ds.GetRasterBand(1).ReadAsArray().astype(np.uint8)
            if capa == "pendiente":  # Int16 con nodata -32768: a uint8 con 255
                crudo = ds.GetRasterBand(1).ReadAsArray()
                banda = np.where(crudo < 0, NODATA, np.clip(crudo, 0, 60)).astype(np.uint8)
            if georef is None:
                georef = gt
            elif not np.allclose(gt, georef, atol=1e-9) or banda.shape != pilas[0].shape:
                sys.exit(f"{tif} no cuadra con las demás capas")
            pilas.append(banda)
            nombres.append(f"{capa}_{d}")
    os.makedirs(os.path.dirname(SALIDA), exist_ok=True)
    np.savez_compressed(
        SALIDA, datos=np.stack(pilas), nombres=np.array(nombres),
        # lon0, dlon, lat0, dlat (dlat negativo: el norte primero)
        georef=np.array([georef[0], georef[1], georef[3], georef[5]]),
    )
    print(f"{SALIDA}: {os.path.getsize(SALIDA) / 1e6:.1f} MB, {pilas[0].shape[1]}x{pilas[0].shape[0]} px")


if __name__ == "__main__":
    main()
