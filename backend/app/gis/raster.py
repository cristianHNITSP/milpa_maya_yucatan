"""
Calculadora raster — interpolación IDW sobre grilla regular de Yucatán.

Genera un GeoJSON FeatureCollection de celdas poligonales, cada una con
el valor interpolado de irradiación, evaporación o nivel freático.

No usa scipy — implementa IDW vectorizado con numpy puro.
"""

import numpy as np

from app.data import dias_del_mes
from sqlalchemy import text

from app import db
from app.gis._helpers import (
    LON_MIN, LON_MAX, LAT_MIN, LAT_MAX,
    NOMBRES_MES, FUENTE_IRRADIACION_PREFERIDA,
    idw, make_grid,
)
from app.gis.analisis import clip_raster_yucatan


def _cell_polygon(cx: float, cy: float, res: float) -> list:
    """GeoJSON coordinates para una celda cuadrada centrada en (cx, cy)."""
    h = res / 2
    return [[
        [cx - h, cy - h],
        [cx + h, cy - h],
        [cx + h, cy + h],
        [cx - h, cy + h],
        [cx - h, cy - h],
    ]]


def _build_geojson(
    grid_lon: np.ndarray,
    grid_lat: np.ndarray,
    values: np.ndarray,
    res: float,
    prop_key: str,
    ancho: int,
    alto: int,
    extra_props: dict | None = None,
) -> dict:
    """
    Construye el GeoJSON FeatureCollection de la grilla (luego se recorta al
    contorno real del estado — ver clip_raster_yucatan, llamado por cada
    raster_*() de este módulo) MÁS la grilla cruda y COMPLETA en
    `metadata.grid` — sin recortar, sin descartar ninguna celda.

    ¿Por qué mandar la grilla sin recortar si igual se va a recortar el
    GeoJSON? Porque el frontend necesita un ARRAY RECTANGULAR completo
    (ancho×alto, sin huecos) para reconstruir una superficie continua
    (utils/rasterCapaRelieve.js) — recortar ahí mismo dejaría celdas
    faltantes justo donde más importa (el borde del estado), y con eso no se
    puede interpolar nada. El recorte real a la geometría de Yucatán lo hace
    el FRONTEND, punto por punto, contra el mismo polígono exacto que ya usa
    para "¿este punto cae en Yucatán?" (frontend/src/utils/geo.js) — un solo
    lugar de verdad para esa frontera, sin duplicar el recorte en dos formas
    que puedan desalinearse.
    """
    features = []
    for cx, cy, val in zip(grid_lon, grid_lat, values):
        if np.isnan(val):
            continue
        props = {prop_key: round(float(val), 3)}
        if extra_props:
            props.update(extra_props)
        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": _cell_polygon(float(cx), float(cy), res),
            },
            "properties": props,
        })
    return {
        "type": "FeatureCollection",
        "features": features,
        "metadata": {
            "resolucion_grados": res,
            "num_celdas": len(features),
            "bbox": [LON_MIN, LAT_MIN, LON_MAX, LAT_MAX],
            "grid": {
                "ancho": ancho,
                "alto": alto,
                # None en vez de NaN: NaN no es JSON válido (json.dumps lo
                # emite como el literal `NaN`, que JS parsea pero rompe la
                # especificación) — con datos ya sembrados esto no debería
                # pasar nunca (IDW con al menos un punto fuente no da NaN),
                # pero se cubre igual.
                "valores": [None if np.isnan(v) else round(float(v), 3) for v in values],
            },
        },
    }


# ── Rasters públicos ─────────────────────────────────────────────────────────

def _filas_irradiacion(mes: int):
    """
    Puntos fuente de irradiación para el IDW, con PREFERENCIA de fuente:

      1. NASA-POWER-IRRAD — actualizada por la rutina anual de clima
         (backend/app/tasks.py::update_municipio_climatology), que ya pide
         ALLSKY_SFC_SW_DWN a la NASA para calcular ET0 y de paso guarda la
         irradiación. Es el dato real y vigente.
      2. Si esa fuente todavía no tiene registros para el mes pedido
         (instalación nueva, antes de la primera corrida de la rutina) cae a
         CUALQUIER fuente disponible — hoy, el seed INIFAP, de hace años.

    El seed NO se borra (sigue en la tabla, con su propio fuente_id) — solo
    deja de consultarse en cuanto la rutina NASA tiene datos reales.
    """
    rows = db.session.execute(text("""
        SELECT im.x, im.y, im.valor::float AS val
        FROM gis.irradiacion_municipio im
        JOIN gis.fuente_dato_climatico f ON f.id = im.fuente_id
        WHERE im.valor IS NOT NULL AND im.mes = :mes AND f.clave = :clave
    """), {"mes": mes, "clave": FUENTE_IRRADIACION_PREFERIDA}).fetchall()
    if rows:
        return rows
    return db.session.execute(text("""
        SELECT x, y, valor::float AS val
        FROM gis.irradiacion_municipio
        WHERE valor IS NOT NULL AND mes = :mes
    """), {"mes": mes}).fetchall()


def raster_irradiacion(mes: int, res: float = 0.1) -> dict:
    """
    Grilla IDW de irradiación solar (HSP/día) para el mes indicado.

    Args:
        mes: 1-12
        res: resolución en grados (default 0.1 ≈ 11 km)

    Returns GeoJSON FeatureCollection con propiedad 'irradiacion_hsp'.
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    rows = _filas_irradiacion(mes)

    if not rows:
        return {"type": "FeatureCollection", "features": []}

    src_lon = np.array([r.x   for r in rows])
    src_lat = np.array([r.y   for r in rows])
    src_val = np.array([r.val for r in rows])

    grid_lon, grid_lat, ancho, alto = make_grid(res)
    values = idw(src_lon, src_lat, src_val, grid_lon, grid_lat)

    geojson = _build_geojson(
        grid_lon, grid_lat, values, res,
        prop_key="irradiacion_hsp",
        ancho=ancho, alto=alto,
        extra_props={"mes": mes, "nombre_mes": NOMBRES_MES.get(mes, "")},
    )
    return clip_raster_yucatan(geojson)


def raster_evaporacion(mes: int, res: float = 0.1) -> dict:
    """
    Grilla IDW de evaporación mensual (mm) para el mes indicado.

    Returns GeoJSON FeatureCollection con propiedad 'evaporacion_mm'.
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    rows = db.session.execute(text("""
        SELECT x, y, valor::float AS val
        FROM gis.evaporacion_municipio
        WHERE valor IS NOT NULL AND mes = :mes
    """), {"mes": mes}).fetchall()

    if not rows:
        return {"type": "FeatureCollection", "features": []}

    src_lon = np.array([r.x   for r in rows])
    src_lat = np.array([r.y   for r in rows])
    src_val = np.array([r.val for r in rows])

    grid_lon, grid_lat, ancho, alto = make_grid(res)
    values = idw(src_lon, src_lat, src_val, grid_lon, grid_lat)

    geojson = _build_geojson(
        grid_lon, grid_lat, values, res,
        prop_key="evaporacion_mm",
        ancho=ancho, alto=alto,
        extra_props={"mes": mes, "nombre_mes": NOMBRES_MES.get(mes, "")},
    )
    return clip_raster_yucatan(geojson)


def raster_precipitacion(mes: int, res: float = 0.1) -> dict:
    """
    Grilla IDW de precipitación mensual (mm) para el mes indicado.
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    rows = db.session.execute(text("""
        SELECT ST_X(m.centroide::geometry) AS x,
               ST_Y(m.centroide::geometry) AS y,
               (c.precipitacion_mm_dia * :dias)::float AS val
        FROM gis.climatologia_et0_municipio c
        JOIN gis.municipio m ON m.id = c.municipio_id
        WHERE c.precipitacion_mm_dia IS NOT NULL AND c.mes = :mes
    """), {"mes": mes, "dias": dias_del_mes(mes)}).fetchall()

    if not rows:
        return {"type": "FeatureCollection", "features": []}

    src_lon = np.array([r.x   for r in rows])
    src_lat = np.array([r.y   for r in rows])
    src_val = np.array([r.val for r in rows])

    grid_lon, grid_lat, ancho, alto = make_grid(res)
    values = idw(src_lon, src_lat, src_val, grid_lon, grid_lat)

    geojson = _build_geojson(
        grid_lon, grid_lat, values, res,
        prop_key="precipitacion_mm",
        ancho=ancho, alto=alto,
        extra_props={"mes": mes, "nombre_mes": NOMBRES_MES.get(mes, "")},
    )
    return clip_raster_yucatan(geojson)


def raster_et0(mes: int, res: float = 0.1) -> dict:
    """
    Grilla IDW de ET0 mensual (mm) para el mes indicado.
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    rows = db.session.execute(text("""
        SELECT ST_X(m.centroide::geometry) AS x,
               ST_Y(m.centroide::geometry) AS y,
               (c.et0_mm_dia * :dias)::float AS val
        FROM gis.climatologia_et0_municipio c
        JOIN gis.municipio m ON m.id = c.municipio_id
        WHERE c.et0_mm_dia IS NOT NULL AND c.mes = :mes
    """), {"mes": mes, "dias": dias_del_mes(mes)}).fetchall()

    if not rows:
        return {"type": "FeatureCollection", "features": []}

    src_lon = np.array([r.x   for r in rows])
    src_lat = np.array([r.y   for r in rows])
    src_val = np.array([r.val for r in rows])

    grid_lon, grid_lat, ancho, alto = make_grid(res)
    values = idw(src_lon, src_lat, src_val, grid_lon, grid_lat)

    geojson = _build_geojson(
        grid_lon, grid_lat, values, res,
        prop_key="et0_mm",
        ancho=ancho, alto=alto,
        extra_props={"mes": mes, "nombre_mes": NOMBRES_MES.get(mes, "")},
    )
    return clip_raster_yucatan(geojson)


def raster_aptitud(
    mes: int,
    res: float = 0.1,
    pesos: dict | None = None,
) -> dict:
    """
    Raster compuesto de aptitud agrícola (índice 0–100) para el mes indicado.

    Combina tres capas normalizadas:
        - Irradiación solar   → mayor = mejor (más energía para el cultivo)
        - Evaporación         → menor = mejor (menos pérdida de agua)
        - Nivel freático      → menor profundidad = mejor (agua más accesible)

    Cada capa se normaliza min-max → [0, 1] y se pondera por `pesos`.
    El índice final se escala a [0, 100].

    Args:
        mes:   1-12
        res:   resolución en grados (default 0.1 ≈ 11 km)
        pesos: {"irradiacion": 0.4, "evaporacion": 0.3, "nivel_freatico": 0.3}
               Si no hay datos de pozos se redistribuyen los pesos entre irrad/evap.

    Returns:
        GeoJSON FeatureCollection con propiedad 'aptitud' (float 0–100).
    """
    if pesos is None:
        pesos = {"irradiacion": 0.4, "evaporacion": 0.3, "nivel_freatico": 0.3}

    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    # ── Cargar fuentes ───────────────────────────────────────────────────────
    rows_irrad = _filas_irradiacion(mes)

    rows_evap = db.session.execute(text("""
        SELECT x, y, valor::float AS val
        FROM gis.evaporacion_municipio
        WHERE valor IS NOT NULL AND mes = :mes
    """), {"mes": mes}).fetchall()

    rows_freatico = db.session.execute(text("""
        WITH ultima AS (
            SELECT pozo_id, nivel_estatico_m::float AS val,
                   ROW_NUMBER() OVER (PARTITION BY pozo_id ORDER BY fecha_medicion DESC) AS rn
            FROM gis.pozo_medicion
            WHERE nivel_estatico_m IS NOT NULL
        )
        SELECT ST_X(p.ubicacion::geometry) AS x,
               ST_Y(p.ubicacion::geometry) AS y,
               u.val
        FROM gis.pozo p
        JOIN ultima u ON u.pozo_id = p.id AND u.rn = 1
        WHERE p.activo = true
    """)).fetchall()

    if not rows_irrad or not rows_evap:
        return {"type": "FeatureCollection", "features": []}

    # ── IDW sobre grilla ─────────────────────────────────────────────────────
    grid_lon, grid_lat, ancho, alto = make_grid(res)

    irrad_vals = idw(
        np.array([r.x for r in rows_irrad]),
        np.array([r.y for r in rows_irrad]),
        np.array([r.val for r in rows_irrad]),
        grid_lon, grid_lat,
    )
    evap_vals = idw(
        np.array([r.x for r in rows_evap]),
        np.array([r.y for r in rows_evap]),
        np.array([r.val for r in rows_evap]),
        grid_lon, grid_lat,
    )

    # ── Normalización min-max ─────────────────────────────────────────────────
    def _norm(arr: np.ndarray) -> np.ndarray:
        mn, mx = arr.min(), arr.max()
        return (arr - mn) / (mx - mn) if mx > mn else np.zeros_like(arr)

    irrad_norm  = _norm(irrad_vals)          # alto = bueno
    evap_norm   = 1.0 - _norm(evap_vals)    # bajo = bueno (menos estrés hídrico)

    # ── Combinación ponderada ────────────────────────────────────────────────
    if rows_freatico:
        freatico_vals = idw(
            np.array([r.x for r in rows_freatico]),
            np.array([r.y for r in rows_freatico]),
            np.array([r.val for r in rows_freatico]),
            grid_lon, grid_lat,
        )
        freatico_norm = 1.0 - _norm(freatico_vals)  # poco profundo = mejor
        w_total = pesos["irradiacion"] + pesos["evaporacion"] + pesos["nivel_freatico"]
        aptitud = (
            pesos["irradiacion"]   * irrad_norm +
            pesos["evaporacion"]   * evap_norm +
            pesos["nivel_freatico"] * freatico_norm
        ) / w_total * 100.0
        capas_usadas = ["irradiacion", "evaporacion", "nivel_freatico"]
    else:
        # Sin datos de pozos: redistribuir pesos entre irrad y evap
        w_total = pesos["irradiacion"] + pesos["evaporacion"]
        aptitud = (
            pesos["irradiacion"] * irrad_norm +
            pesos["evaporacion"] * evap_norm
        ) / w_total * 100.0
        capas_usadas = ["irradiacion", "evaporacion"]

    geojson = _build_geojson(
        grid_lon, grid_lat, aptitud, res,
        prop_key="aptitud",
        ancho=ancho, alto=alto,
        extra_props={
            "mes":          mes,
            "nombre_mes":   NOMBRES_MES.get(mes, ""),
            "pesos":        pesos,
            "capas_usadas": capas_usadas,
            "descripcion":  "Índice de aptitud agrícola (0 = menor, 100 = mayor)",
        },
    )
    return clip_raster_yucatan(geojson)


def raster_nivel_freatico(res: float = 0.1) -> dict:
    """
    Grilla IDW de nivel freático estático (m profundidad).
    Usa el último registro de nivel_estatico_m de cada pozo activo.

    Returns GeoJSON FeatureCollection con propiedad 'nivel_freatico_m'.
    """
    rows = db.session.execute(text("""
        WITH ultima AS (
            SELECT pozo_id,
                   nivel_estatico_m::float AS nivel,
                   ROW_NUMBER() OVER (
                       PARTITION BY pozo_id ORDER BY fecha_medicion DESC
                   ) AS rn
            FROM gis.pozo_medicion
            WHERE nivel_estatico_m IS NOT NULL
        )
        SELECT
            ST_X(p.ubicacion::geometry) AS x,
            ST_Y(p.ubicacion::geometry) AS y,
            u.nivel AS val
        FROM gis.pozo p
        JOIN ultima u ON u.pozo_id = p.id AND u.rn = 1
        WHERE p.activo = true
    """)).fetchall()

    if not rows:
        return {"type": "FeatureCollection", "features": []}

    src_lon = np.array([r.x   for r in rows])
    src_lat = np.array([r.y   for r in rows])
    src_val = np.array([r.val for r in rows])

    grid_lon, grid_lat, ancho, alto = make_grid(res)
    values = idw(src_lon, src_lat, src_val, grid_lon, grid_lat)

    geojson = _build_geojson(
        grid_lon, grid_lat, values, res,
        prop_key="nivel_freatico_m",
        ancho=ancho, alto=alto,
        extra_props={"descripcion": "Nivel freático estático interpolado (IDW)"},
    )
    return clip_raster_yucatan(geojson)


# ── Suelo y pendiente (estimados, ~250 m: gis/suelo.py) ─────────────────────

CAPAS_SUELO = {
    "arcilla": ("arcilla_pct", "Arcilla del suelo estimada (0 a 30 cm)"),
    "arena": ("arena_pct", "Arena del suelo estimada (0 a 30 cm)"),
    "ph": ("ph", "pH del suelo estimado (0 a 30 cm)"),
    "pendiente": ("pendiente_pct", "Pendiente del terreno estimada"),
}


def raster_suelo(capa: str, res: float = 0.1) -> dict:
    """Grilla de arcilla, arena, pH o pendiente, promediada del raster de
    `RELIEVE_DATA_DIR/31_suelo.npz` (backend/scripts/suelo_openlandmap.py)."""
    from app.gis.suelo import en_rejilla

    prop_key, descripcion = CAPAS_SUELO[capa]
    grid_lon, grid_lat, ancho, alto = make_grid(res)
    valores = en_rejilla(capa, grid_lon, grid_lat, res)
    if np.isnan(valores).all():
        return {"type": "FeatureCollection", "features": []}
    geojson = _build_geojson(
        grid_lon, grid_lat, valores, res, prop_key=prop_key, ancho=ancho, alto=alto,
        extra_props={"descripcion": descripcion},
    )
    return clip_raster_yucatan(geojson)
