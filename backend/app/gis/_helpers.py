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

# ── Columnas por mes ─────────────────────────────────────────────────────────
MES_IRRAD: dict[int, str] = {
    1: "iene", 2: "ifeb", 3: "imar",  4: "iabr",
    5: "imay", 6: "ijun", 7: "ijul",  8: "iago",
    9: "isep", 10: "ioct", 11: "inov", 12: "idic",
}
MES_EVAP: dict[int, str] = {
    1: "eene", 2: "efeb", 3: "emar",  4: "eabr",
    5: "emay", 6: "ejun", 7: "ejul",  8: "eago",
    9: "esep", 10: "eoct", 11: "enov", 12: "edic",
}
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


def make_grid(res: float) -> tuple[np.ndarray, np.ndarray]:
    """
    Genera los centros de celda de la grilla regular sobre Yucatán.
    Returns: grid_lon (M,), grid_lat (M,)
    """
    lons = np.arange(LON_MIN + res / 2, LON_MAX, res)
    lats = np.arange(LAT_MIN + res / 2, LAT_MAX, res)
    lon_grid, lat_grid = np.meshgrid(lons, lats)
    return lon_grid.ravel(), lat_grid.ravel()
