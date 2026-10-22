"""Arcilla, arena y pH del suelo, estimados (backend/scripts/suelo_openlandmap.py).

Un raster ligero (~250 m por píxel) que viaja con el resto de los datos de
`RELIEVE_DATA_DIR`: la app no consulta ningún servicio externo. Es una
ESTIMACIÓN con margen de error de varios puntos porcentuales: sirve para
sugerir, no entra al cálculo. Sin el archivo no se sabe nada y no se avisa nada.
"""
import logging
import os
import threading
import warnings

import numpy as np
from flask import current_app
from shapely import contains_xy

log = logging.getLogger(__name__)
NODATA = 255
_candado = threading.Lock()
_cache = {}  # ruta -> (mtime, datos, nombres, georef)


def _cargar():
    ruta = os.path.join(current_app.config["RELIEVE_DATA_DIR"], "31_suelo.npz")
    try:
        mtime = os.stat(ruta).st_mtime
    except OSError:
        log.error("suelo: falta %s; no hay sugerencias de suelo", ruta)
        return None
    with _candado:
        hit = _cache.get(ruta)
        if hit and hit[0] == mtime:
            return hit[1:]
        with np.load(ruta) as z:
            carga = (z["datos"], [str(n) for n in z["nombres"]], z["georef"])
        _cache[ruta] = (mtime, *carga)
        return carga


def _mediana(datos, nombres, capa, filas, cols):
    """Mediana de las dos profundidades en los píxeles dados, o None."""
    vals = []
    for prof in (0, 30):
        a = datos[nombres.index(f"{capa}_{prof}")][filas, cols]
        vals.append(a[a != NODATA])
    v = np.concatenate(vals) if vals else np.array([])
    return float(np.median(v)) if v.size else None


def suelo_de(geom):
    """`{arcilla, arena, ph}` (arcilla y arena en %, pH en unidades de pH) de
    la parcela o el punto `geom` (shapely, lon/lat); `None` sin dato."""
    cargado = _cargar()
    if cargado is None:
        return None
    datos, nombres, (lon0, dlon, lat0, dlat) = cargado
    _, alto, ancho = datos.shape
    x0, y0, x1, y1 = geom.bounds
    c0 = int((x0 - lon0) / dlon)
    c1 = int((x1 - lon0) / dlon)
    f0 = int((y1 - lat0) / dlat)
    f1 = int((y0 - lat0) / dlat)
    if c1 < 0 or f1 < 0 or c0 >= ancho or f0 >= alto:
        return None  # fuera de la caja de Yucatán
    c0, c1 = max(c0, 0), min(c1, ancho - 1)
    f0, f1 = max(f0, 0), min(f1, alto - 1)
    filas, cols = np.meshgrid(np.arange(f0, f1 + 1), np.arange(c0, c1 + 1), indexing="ij")
    centros_x = lon0 + (cols + 0.5) * dlon
    centros_y = lat0 + (filas + 0.5) * dlat
    dentro = contains_xy(geom, centros_x, centros_y) if geom.area > 0 else np.zeros(filas.shape, bool)
    if not dentro.any():
        # Más chica que un píxel (o un punto): el píxel del centro.
        c = geom.centroid
        f = min(max(int((c.y - lat0) / dlat), 0), alto - 1)
        k = min(max(int((c.x - lon0) / dlon), 0), ancho - 1)
        filas, cols = np.array([f]), np.array([k])
    else:
        filas, cols = filas[dentro], cols[dentro]
    arcilla = _mediana(datos, nombres, "arcilla", filas, cols)
    arena = _mediana(datos, nombres, "arena", filas, cols)
    ph = _mediana(datos, nombres, "ph", filas, cols)
    if arcilla is None or arena is None:
        return None
    return {"arcilla": round(arcilla), "arena": round(arena),
            "ph": None if ph is None else round(ph / 10, 1)}


def textura_sugerida(arcilla, arena):
    """Cuál de las cinco tierras del catálogo (`parcelas.textura_suelo`)
    se le parece más. Aproximada: la fuente no ve piedra ni laja."""
    if arcilla >= 40:
        return "arcilloso"
    if arcilla >= 27:
        return "franco_arcilloso"
    if arena >= 70:
        return "arenoso"
    if arena >= 50:
        return "franco_arenoso"
    return "franco"


def en_rejilla(capa, lon, lat, res):
    """Valor medio de `capa` (`arcilla`, `arena` en %, `ph`, `pendiente` en %)
    en cada celda cuadrada de lado `res` (grados) centrada en `lon`/`lat`
    (arrays planos). NaN donde no hay dato. Es la misma estimación de ~250 m,
    promediada: con celdas de varios km un solo píxel diría poco."""
    cargado = _cargar()
    if cargado is None:
        return np.full(len(lon), np.nan)
    datos, nombres, (lon0, dlon, lat0, dlat) = cargado
    nombres_capa = ["pendiente_0"] if capa == "pendiente" else [f"{capa}_0", f"{capa}_30"]
    pila = np.stack([datos[nombres.index(n)] for n in nombres_capa]).astype(float)
    pila[pila == NODATA] = np.nan
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # celdas sin ningún dato
        plano = np.nanmean(pila, axis=0)
    valido = ~np.isnan(plano)
    # Imágenes integrales (con una fila y columna de ceros delante): la suma
    # de cualquier rectángulo es cuatro lecturas.
    suma = np.pad(np.where(valido, plano, 0.0).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    cuenta = np.pad(valido.astype(float).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    alto, ancho = plano.shape
    c0 = np.clip(np.floor((lon - res / 2 - lon0) / dlon).astype(int), 0, ancho)
    c1 = np.clip(np.ceil((lon + res / 2 - lon0) / dlon).astype(int), 0, ancho)
    f0 = np.clip(np.floor((lat + res / 2 - lat0) / dlat).astype(int), 0, alto)
    f1 = np.clip(np.ceil((lat - res / 2 - lat0) / dlat).astype(int), 0, alto)

    def rect(m):
        return m[f1, c1] - m[f0, c1] - m[f1, c0] + m[f0, c0]
    n = rect(cuenta)
    with np.errstate(invalid="ignore", divide="ignore"):
        medio = np.where(n > 0, rect(suma) / n, np.nan)
    if capa == "ph":
        medio = medio / 10
    elif capa == "pendiente":
        medio = np.tan(np.radians(medio)) * 100
    return medio


_mapa_cache = {}  # mtime -> bytes
ZOOM_URBANO = 12  # el uso de suelo a ~38 m: sobra para decir dónde hay ciudad
FRACCION_URBANA = 0.04  # de una celda de ~500 m construida para no pintarla


def mascara_urbana(lon0, dlon, lat0, dlat, ancho, alto):
    """Celdas (alto × ancho, la rejilla del mapa) donde hay ciudad, según el uso de
    suelo (WorldCover, clase 50), con un anillo de una celda alrededor. El suelo
    pintado ahí no dice nada (es todo construido) y satura el mapa. Se calcula
    una vez y se guarda junto a los datos (`31_suelo_urbano.npy`, que se sube como
    el resto): ver `scripts/suelo_mascara_urbana.py`."""
    from shapely.geometry import box

    from app.gis import suelo_urbano as su
    ruta = os.path.join(current_app.config["RELIEVE_DATA_DIR"], "31_suelo_urbano.npy")
    fuente = os.path.join(current_app.config["RELIEVE_DATA_DIR"], "31_suelo.npz")
    if os.path.exists(ruta) and os.stat(ruta).st_mtime >= os.stat(fuente).st_mtime:
        m = np.load(ruta)
        if m.shape == (alto, ancho):
            return m
    lector = su._lector("usosuelo")
    if lector is None:
        return np.zeros((alto, ancho), bool)
    z = ZOOM_URBANO
    n = 2 ** z
    caja = box(lon0, lat0 + alto * dlat, lon0 + ancho * dlon, lat0)
    construido = np.zeros(alto * ancho)
    total = np.zeros(alto * ancho)
    for _, tx, ty in su._teselas(caja, z, 0.0):
        clases = su._clases_de(lector.ruta, lector.version, z, tx, ty)
        if clases is None:
            continue
        h, w = clases.shape
        lon = (tx + (np.arange(w) + 0.5) / w) / n * 360 - 180
        lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (ty + (np.arange(h) + 0.5) / h) / n))))
        col = np.floor((lon - lon0) / dlon).astype(int)
        fila = np.floor((lat - lat0) / dlat).astype(int)
        dentro = ((fila >= 0) & (fila < alto))[:, None] & ((col >= 0) & (col < ancho))[None, :]
        idx = (fila[:, None] * ancho + col[None, :])[dentro]
        es = (clases == su.CLASE_CONSTRUIDO)[dentro]
        total += np.bincount(idx, minlength=alto * ancho)
        construido += np.bincount(idx[es], minlength=alto * ancho)
    with np.errstate(invalid="ignore", divide="ignore"):
        urbano = (np.where(total > 0, construido / total, 0) >= FRACCION_URBANA).reshape(alto, ancho)
    # Un anillo de DOS celdas (~1 km) alrededor: la orilla de la ciudad, con sus
    # calles y sus negocios, también satura.
    ampliada = urbano.copy()
    for _ in range(2):
        previa = ampliada.copy()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            ampliada |= np.roll(np.roll(previa, dy, 0), dx, 1)
    # La carpeta de datos va montada de solo lectura: no se guarda aquí. Sin el
    # archivo se recalcula (unos 15 s) la primera vez de cada proceso.
    log.warning("suelo: falta %s; se calculó al vuelo (scripts/suelo_mascara_urbana.py)", ruta)
    return ampliada


def mapa_binario():
    """El suelo para PINTAR el mapa: arcilla y arena (% , 255 = sin dato) a
    ~500 m (2 × 2 píxeles promediados), en bytes crudos y no en una imagen: así
    no pasa por un lienzo del navegador (que en Safari 26 y Brave devuelve los
    píxeles con ruido). Formato: `<4d2H` (lon0, dlon, lat0, dlat, ancho, alto)
    y luego las filas de arcilla y las de arena. `None` sin el archivo."""
    import struct
    cargado = _cargar()
    if cargado is None:
        return None
    datos, nombres, (lon0, dlon, lat0, dlat) = cargado
    ruta_m = os.path.join(current_app.config["RELIEVE_DATA_DIR"], "31_suelo_urbano.npy")
    clave = (id(datos), os.stat(ruta_m).st_mtime if os.path.exists(ruta_m) else None)
    if clave in _mapa_cache:
        return _mapa_cache[clave]

    def medio(capa):
        pila = np.stack([datos[nombres.index(f"{capa}_{p}")] for p in (0, 30)]).astype(float)
        pila[pila == NODATA] = np.nan
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            plano = np.nanmean(pila, axis=0)
            alto, ancho = (plano.shape[0] // 2) * 2, (plano.shape[1] // 2) * 2
            bloque = np.nanmean(plano[:alto, :ancho].reshape(alto // 2, 2, ancho // 2, 2), axis=(1, 3))
        return np.where(np.isnan(bloque), NODATA, np.clip(np.rint(bloque), 0, 100)).astype(np.uint8)

    arcilla, arena = medio("arcilla"), medio("arena")
    alto, ancho = arcilla.shape
    # Sin ciudad: ahí el suelo no se pinta (satura el mapa y no dice nada).
    urbano = mascara_urbana(lon0, dlon * 2, lat0, dlat * 2, ancho, alto)
    arcilla[urbano] = NODATA
    arena[urbano] = NODATA
    cuerpo = struct.pack("<4d2H", lon0, dlon * 2, lat0, dlat * 2, ancho, alto) + arcilla.tobytes() + arena.tobytes()
    _mapa_cache.clear()
    _mapa_cache[clave] = cuerpo
    return cuerpo
