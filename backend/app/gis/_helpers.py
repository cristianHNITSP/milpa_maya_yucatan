"""
Constantes y funciones GIS compartidas (raster.py y analisis.py).
Un único lugar para cambiar bbox, factores de conversión o el algoritmo IDW.
"""
import numpy as np

# ── Bbox de Yucatán (WGS84) ──────────────────────────────────────────────────
LON_MIN, LON_MAX = -91.0, -87.4
LAT_MIN, LAT_MAX = 19.5, 21.7

# ── Factores de conversión grados → km en ~20°N ──────────────────────────────
KM_PER_DEG_LAT = 111.0
KM_PER_DEG_LON = 111.0 * np.cos(np.radians(20.5))  # ≈ 104 km

# ── Fuente de irradiación preferida ──────────────────────────────────────────
# La rutina anual de clima (app/tasks.py::update_municipio_climatology) ya
# pide ALLSKY_SFC_SW_DWN a NASA POWER para calcular ET0, y de paso guarda
# irradiación real y vigente con esta clave. Toda consulta de irradiación
# (raster.py, calculos/queries.py, gis/interpolacion.py) debe preferir esta
# fuente y caer al seed (INIFAP, desactualizado) solo si esta aún no tiene
# datos — un solo lugar donde cambiar la clave si algún día cambia.
FUENTE_IRRADIACION_PREFERIDA = "NASA-POWER-IRRAD"

# ── Nombres de meses ─────────────────────────────────────────────────────────
NOMBRES_MES: dict[int, str] = {
    1: "Enero",    2: "Febrero",   3: "Marzo",    4: "Abril",
    5: "Mayo",     6: "Junio",     7: "Julio",    8: "Agosto",
    9: "Septiembre", 10: "Octubre", 11: "Noviembre", 12: "Diciembre",
}


def idw(
    src_lon: np.ndarray,
    src_lat: np.ndarray,
    src_val: np.ndarray,
    tgt_lon: np.ndarray,
    tgt_lat: np.ndarray,
    power: float = 2.0,
) -> np.ndarray:
    """
    IDW vectorizado. Sirve tanto para grillas completas como para puntos
    arbitrarios — unifica _idw_grid (raster.py) e _idw_at_points (analisis.py).

    Convierte a km para distancias isotrópicas (~20°N).

    Args:
        src_*: (N,) — puntos fuente con valores conocidos
        tgt_*: (M,) — puntos destino donde interpolar
        power: exponente de distancia (default 2.0)

    Returns: (M,) array con valores interpolados.
    """
    sx = src_lon * KM_PER_DEG_LON
    sy = src_lat * KM_PER_DEG_LAT
    tx = tgt_lon * KM_PER_DEG_LON
    ty = tgt_lat * KM_PER_DEG_LAT

    dx = tx[:, np.newaxis] - sx[np.newaxis, :]   # (M, N)
    dy = ty[:, np.newaxis] - sy[np.newaxis, :]   # (M, N)
    dist = np.sqrt(dx**2 + dy**2)
    dist = np.where(dist < 0.001, 0.001, dist)

    w = 1.0 / dist**power
    return (w * src_val[np.newaxis, :]).sum(axis=1) / w.sum(axis=1)


def make_grid(res: float) -> tuple[np.ndarray, np.ndarray, int, int]:
    """
    Genera los centros de celda de la grilla regular sobre Yucatán.

    Returns: grid_lon (M,), grid_lat (M,), ancho, alto — ancho/alto son las
    dimensiones de la grilla (M == ancho*alto), en el MISMO orden row-major
    en que numpy.meshgrid().ravel() aplana (lon varía más rápido). Quien
    consuma el array plano de valores (ver raster.py) puede reconstruir la
    grilla 2D completa con solo estos dos números — necesario para el
    relieve continuo del frontend (utils/rasterCapaRelieve.js), que
    reconstruye un raster real a partir de esta grilla.
    """
    lons = np.arange(LON_MIN + res / 2, LON_MAX, res)
    lats = np.arange(LAT_MIN + res / 2, LAT_MAX, res)
    lon_grid, lat_grid = np.meshgrid(lons, lats)
    return lon_grid.ravel(), lat_grid.ravel(), len(lons), len(lats)
