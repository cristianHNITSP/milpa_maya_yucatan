"""
Análisis espacial con GeoPandas y PostGIS.

Sin dependencia directa de pandas — las GeoDataFrames se construyen desde
WKT retornado por PostGIS (ST_AsText), evitando gpd.read_postgis() que
internamente invoca pd.read_sql() incompatible con SQLAlchemy 2.0.

Funciones disponibles:
  - clip_raster_yucatan(geojson)        — recorta grilla IDW al contorno del estado
  - sjoin_parcelas_municipios()         — asigna municipio a cada parcela vía spatial join
  - parcelas_cerca_pozos(dist_m)        — parcelas dentro de N metros de algún pozo (ST_DWithin)
  - parcelas_con_clima(mes)             — enriquece parcelas con irradiación y evaporación del municipio
  - score_parcelas_en_raster(mes)       — calcula IDW en el centroide de cada parcela
  - correlacion_clima()                 — correlación mensual irradiación ↔ evaporación por municipio
  - stats_por_municipio()               — estadísticas de parcelas agrupadas por municipio
"""

import json
import os
from collections import defaultdict

import numpy as np
import geopandas as gpd
import shapely
from shapely import wkt as shapely_wkt
from sqlalchemy import text

from app import db
from app.gis._helpers import NOMBRES_MES, idw

# Contorno REAL de Yucatán (INEGI, el mismo GeoJSON que usa el frontend para
# el chequeo "¿este punto cae dentro del estado?" — ver
# frontend/src/pages/data/yucatan-frontera.json). Copiado tal cual a
# backend/app/gis/data/ para que los dos lados usen exactamente el mismo
# polígono y nunca se desalineen entre "toca el mapa" y "recorta el raster".
_BOUNDARY_PATH = os.path.join(os.path.dirname(__file__), "data", "yucatan_frontera.json")


# ── Utilitario: convierte NaN/None → None (sin pandas) ──────────────────────

def _none(val):
    """Devuelve None si val es None o NaN numérico; de lo contrario devuelve val."""
    if val is None:
        return None
    try:
        if np.isnan(float(val)):
            return None
    except (TypeError, ValueError):
        pass
    return val


# ── Contorno de Yucatán (cacheado en módulo) ────────────────────────────────
# Se almacena como geometría Shapely (no GeoDataFrame) para ser compatible
# con gpd.clip() en geopandas 0.14 + shapely 2.0.

_yucatan_boundary = None  # Shapely geometry | None


def _get_boundary():
    """
    Carga y cachea el contorno REAL de Yucatán como geometría Shapely.

    Orden de preferencia:
      1. El GeoJSON de INEGI en data/yucatan_frontera.json — el estado
         exacto, sin invadir Campeche ni Quintana Roo. Es la fuente
         autoritativa (coincide pixel a pixel con la frontera que ya valida
         los toques del usuario en el mapa, frontend/utils/geo.js).
      2. ST_Union de gis.municipio.geom — solo si el archivo no está (no
         debería pasar; es parte del repo) Y esa columna sí está poblada.
         HOY esa columna nunca se llena (seed.py solo carga centroides), así
         que este paso históricamente caía siempre al bbox rectangular de
         abajo — recortando por "toda la caja que cubre la península
         completa" en vez del estado. Se deja como red de seguridad, no
         como camino esperado.
      3. Bbox rectangular de _helpers.py — último recurso para que el visor
         no truene si ninguna de las dos anteriores está disponible; ES la
         península completa, a sabiendas.

    Returns: Shapely geometry (Polygon/MultiPolygon) o None si no hay datos.
    """
    global _yucatan_boundary
    if _yucatan_boundary is None:
        geom = None
        try:
            with open(_BOUNDARY_PATH, encoding="utf-8") as f:
                feature = json.load(f)
            # shapely.from_geojson (parser nativo de Shapely 2.x), NO
            # shapely.geometry.shape(): con este MultiPolygon real (55
            # polígonos, costa recortada de INEGI) shape() tronaba con un
            # TypeError de numpy interno (create_collection) — bug de esa
            # ruta de construcción con geometrías de esta forma. from_geojson
            # es además el camino recomendado por Shapely 2.x para esto.
            geom = shapely.from_geojson(json.dumps(feature["geometry"]))
        except (OSError, KeyError, ValueError):
            geom = None

        if geom is None:
            row = db.session.execute(text(
                "SELECT ST_AsText(ST_Union(geom)) AS geom FROM gis.municipio"
            )).fetchone()
            geom = shapely_wkt.loads(row.geom) if row and row.geom else None

        if geom is None:
            # Último recurso: bbox rectangular — cubre TODA la península
            # (Yucatán + Campeche + Quintana Roo), a sabiendas.
            from shapely.geometry import box as shapely_box
            from app.gis._helpers import LON_MIN, LON_MAX, LAT_MIN, LAT_MAX
            geom = shapely_box(LON_MIN, LAT_MIN, LON_MAX, LAT_MAX)

        _yucatan_boundary = geom  # Shapely geometry directamente
    return _yucatan_boundary


# ── Clip raster al contorno estatal ─────────────────────────────────────────

def clip_raster_yucatan(geojson: dict) -> dict:
    """
    Recorta un GeoJSON FeatureCollection al contorno del estado de Yucatán.
    Elimina celdas sobre el mar, Campeche o Quintana Roo.

    Args:
        geojson: dict con estructura FeatureCollection (salida de _build_geojson)

    Returns:
        Nuevo FeatureCollection recortado, conservando el campo 'metadata'.
    """
    if not geojson.get("features"):
        return geojson

    boundary = _get_boundary()

    # Si no hay geometría disponible, devolver sin recortar
    if boundary is None:
        return geojson

    grid = gpd.GeoDataFrame.from_features(geojson["features"], crs="EPSG:4326")

    if grid.empty:
        return geojson

    # gpd.clip acepta Shapely geometry directamente (compatible con geopandas 0.14)
    clipped = gpd.clip(grid, boundary)

    metadata = geojson.get("metadata", {})
    if not clipped.empty:
        metadata["num_celdas"] = len(clipped)

    clipped_geojson = json.loads(clipped.to_json())

    return {
        "type": "FeatureCollection",
        "features": clipped_geojson["features"],
        "metadata": metadata,
    }


# ── Spatial join parcelas ↔ municipios ──────────────────────────────────────

def _compute_sjoin() -> list[dict]:
    """
    Cómputo real del sjoin parcelas ↔ municipios (sin caché).
    Construye ambos GeoDataFrames desde WKT (ST_AsText) para no invocar
    pd.read_sql() a través de gpd.read_postgis().
    """
    parcela_rows = db.session.execute(text("""
        SELECT id, nombre, area_m2, estado_parcela,
               ST_AsText(geom) AS geom_wkt
        FROM parcelas.parcela
        WHERE deleted_at IS NULL
    """)).fetchall()

    if not parcela_rows:
        return []

    parcelas = gpd.GeoDataFrame(
        [
            {
                "id":            r.id,
                "nombre":        r.nombre,
                "area_m2":       r.area_m2,
                "estado_parcela": r.estado_parcela,
            }
            for r in parcela_rows
        ],
        geometry=[shapely_wkt.loads(r.geom_wkt) for r in parcela_rows],
        crs="EPSG:4326",
    )

    municipio_rows = db.session.execute(text("""
        SELECT id AS municipio_id, cvegeo, nomgeo AS municipio_nombre,
               ST_AsText(geom) AS geom_wkt
        FROM gis.municipio
    """)).fetchall()

    municipios = gpd.GeoDataFrame(
        [
            {
                "municipio_id":    r.municipio_id,
                "cvegeo":          r.cvegeo,
                "municipio_nombre": r.municipio_nombre,
            }
            for r in municipio_rows
        ],
        geometry=[shapely_wkt.loads(r.geom_wkt) for r in municipio_rows],
        crs="EPSG:4326",
    )

    joined = gpd.sjoin(parcelas, municipios, how="left", predicate="within")

    result = []
    for _, row in joined.iterrows():
        mun_id  = _none(row.get("municipio_id"))
        area_m2 = _none(row.get("area_m2"))
        result.append({
            "parcela_id":      int(row["id"]),
            "nombre_parcela":  row["nombre"],
            "area_ha":         round(float(area_m2) / 10_000, 4) if area_m2 is not None else None,
            "estado_parcela":  row.get("estado_parcela"),
            "municipio_id":    int(mun_id) if mun_id is not None else None,
            "municipio_nombre": _none(row.get("municipio_nombre")),
            "cvegeo":          _none(row.get("cvegeo")),
        })

    return result


def sjoin_parcelas_municipios() -> list[dict]:
    """
    Asigna el municipio a cada parcela vía spatial join (predicate='within').
    Cachea el resultado en flask.g para el request actual.

    Returns:
        Lista de dicts:
            parcela_id, nombre_parcela, area_ha, estado_parcela,
            municipio_id, municipio_nombre, cvegeo
    """
    try:
        from flask import g
        if not hasattr(g, "_sjoin_parcelas"):
            g._sjoin_parcelas = _compute_sjoin()
        return g._sjoin_parcelas
    except RuntimeError:
        return _compute_sjoin()


# ── Parcelas cerca de pozos activos (PostGIS ST_DWithin) ─────────────────────

def parcelas_cerca_pozos(distancia_m: float = 500.0) -> list[dict]:
    """
    Devuelve parcelas cuyo centroide está dentro de `distancia_m` metros
    de algún pozo activo.

    Usa ST_DWithin sobre tipo geography (metros reales, índice espacial nativo).

    Args:
        distancia_m: radio de búsqueda en metros (default 500 m)

    Returns:
        Lista de dicts ordenada por distancia_m:
            parcela_id, nombre_parcela, pozo_id, localidad_pozo, tipo_pozo, distancia_m
    """
    rows = db.session.execute(text("""
        SELECT
            p.id              AS parcela_id,
            p.nombre          AS nombre_parcela,
            po.id             AS pozo_id,
            po.localidad      AS localidad_pozo,
            po.tipo           AS tipo_pozo,
            ROUND(
                ST_Distance(
                    ST_Centroid(p.geom)::geography,
                    po.ubicacion::geography
                )::numeric,
            1)                AS distancia_m
        FROM parcelas.parcela  p
        CROSS JOIN gis.pozo    po
        WHERE p.deleted_at IS NULL
          AND po.activo = true
          AND ST_DWithin(
                ST_Centroid(p.geom)::geography,
                po.ubicacion::geography,
                :distancia_m
              )
        ORDER BY distancia_m
    """), {"distancia_m": distancia_m}).fetchall()

    return [
        {
            "parcela_id":     int(r.parcela_id),
            "nombre_parcela": r.nombre_parcela,
            "pozo_id":        int(r.pozo_id),
            "localidad_pozo": r.localidad_pozo,
            "tipo_pozo":      r.tipo_pozo,
            "distancia_m":    float(r.distancia_m),
        }
        for r in rows
    ]


# ── Parcelas enriquecidas con datos climáticos del municipio ─────────────────

def parcelas_con_clima(mes: int) -> list[dict]:
    """
    Enriquece cada parcela con los datos climáticos (irradiación y evaporación)
    del municipio en que se encuentra, para el mes indicado.

    Estrategia:
        1. sjoin parcelas ↔ municipios → municipio_id por parcela
        2. Query a gis.irradiacion_municipio y gis.evaporacion_municipio
        3. Dict lookup por municipio_id (sin pandas merge)

    Args:
        mes: 1-12

    Returns:
        Lista de dicts:
            parcela_id, nombre_parcela, area_ha, estado_parcela,
            municipio_nombre, cvegeo,
            irradiacion_hsp (float | None),
            evaporacion_mm  (float | None)
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    base = sjoin_parcelas_municipios()
    if not base:
        return []

    irrad_rows = db.session.execute(text("""
        SELECT municipio_id, valor::float AS valor
        FROM gis.irradiacion_municipio
        WHERE municipio_id IS NOT NULL AND valor IS NOT NULL AND mes = :mes
    """), {"mes": mes}).fetchall()

    evap_rows = db.session.execute(text("""
        SELECT municipio_id, valor::float AS valor
        FROM gis.evaporacion_municipio
        WHERE municipio_id IS NOT NULL AND valor IS NOT NULL AND mes = :mes
    """), {"mes": mes}).fetchall()

    irrad_map = {r.municipio_id: float(r.valor) for r in irrad_rows}
    evap_map  = {r.municipio_id: float(r.valor) for r in evap_rows}

    result = []
    for row in base:
        mun_id = row.get("municipio_id")
        irrad  = irrad_map.get(mun_id)
        evap   = evap_map.get(mun_id)
        result.append({
            "parcela_id":      int(row["parcela_id"]),
            "nombre_parcela":  row["nombre_parcela"],
            "area_ha":         row.get("area_ha"),
            "estado_parcela":  row.get("estado_parcela"),
            "municipio_id":    mun_id,
            "municipio_nombre": row.get("municipio_nombre"),
            "cvegeo":          row.get("cvegeo"),
            "irradiacion_hsp": round(irrad, 3) if irrad is not None else None,
            "evaporacion_mm":  round(evap,  2) if evap  is not None else None,
        })

    return result


# ── Score IDW en centroide de cada parcela ───────────────────────────────────

def score_parcelas_en_raster(mes: int) -> list[dict]:
    """
    Evalúa el valor interpolado IDW (irradiación, evaporación, nivel freático)
    en el centroide de cada parcela activa, para el mes indicado.

    Args:
        mes: 1-12

    Returns:
        Lista de dicts por parcela:
            parcela_id, nombre_parcela, lat, lon,
            irradiacion_hsp, evaporacion_mm, nivel_freatico_m
    """
    if not (1 <= mes <= 12):
        raise ValueError(f"mes debe ser 1-12, recibido: {mes}")

    parcelas = db.session.execute(text("""
        SELECT id, nombre,
               ST_X(ST_Centroid(geom)::geometry) AS lon,
               ST_Y(ST_Centroid(geom)::geometry) AS lat
        FROM parcelas.parcela
        WHERE deleted_at IS NULL
    """)).fetchall()

    if not parcelas:
        return []

    target_lon = np.array([r.lon for r in parcelas])
    target_lat = np.array([r.lat for r in parcelas])

    rows_irrad = db.session.execute(text("""
        SELECT x, y, valor::float AS val
        FROM gis.irradiacion_municipio
        WHERE valor IS NOT NULL AND mes = :mes
    """), {"mes": mes}).fetchall()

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

    irrad_vals = idw(
        np.array([r.x   for r in rows_irrad]),
        np.array([r.y   for r in rows_irrad]),
        np.array([r.val for r in rows_irrad]),
        target_lon, target_lat,
    ) if rows_irrad else np.full(len(parcelas), np.nan)

    evap_vals = idw(
        np.array([r.x   for r in rows_evap]),
        np.array([r.y   for r in rows_evap]),
        np.array([r.val for r in rows_evap]),
        target_lon, target_lat,
    ) if rows_evap else np.full(len(parcelas), np.nan)

    freatico_vals = idw(
        np.array([r.x   for r in rows_freatico]),
        np.array([r.y   for r in rows_freatico]),
        np.array([r.val for r in rows_freatico]),
        target_lon, target_lat,
    ) if rows_freatico else np.full(len(parcelas), np.nan)

    result = []
    for i, r in enumerate(parcelas):
        result.append({
            "parcela_id":       int(r.id),
            "nombre_parcela":   r.nombre,
            "lat":              round(float(r.lat), 6),
            "lon":              round(float(r.lon), 6),
            "irradiacion_hsp":  round(float(irrad_vals[i]),    3) if not np.isnan(irrad_vals[i])    else None,
            "evaporacion_mm":   round(float(evap_vals[i]),     2) if not np.isnan(evap_vals[i])     else None,
            "nivel_freatico_m": round(float(freatico_vals[i]), 2) if not np.isnan(freatico_vals[i]) else None,
        })

    return result


# ── Correlación irradiación ↔ evaporación por municipio ──────────────────────

def correlacion_clima() -> dict:
    """
    Calcula la correlación mensual entre irradiación solar y evaporación
    para cada municipio con datos en ambas tablas.

    Estrategia (sin pandas):
        - Lee irradiación y evaporación como filas crudas de SQLAlchemy
        - Construye dicts {municipio_id: {mes: valor}} en Python puro
        - Pearson r con numpy.corrcoef por municipio y global
        - Promedio mensual con sumas y conteos Python

    Returns:
        {
            "correlacion_global": float,
            "interpretacion": str,
            "promedio_mensual": [ {mes, mes_nombre, irradiacion_hsp, evaporacion_mm}, ... ],
            "correlacion_por_municipio": [ {municipio_id, correlacion}, ... ]
        }
    """
    meses_label = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"]

    irrad_rows = db.session.execute(text("""
        SELECT municipio_id, mes, valor::float AS valor 
        FROM gis.irradiacion_municipio 
        WHERE municipio_id IS NOT NULL AND valor IS NOT NULL
    """)).fetchall()

    evap_rows = db.session.execute(text("""
        SELECT municipio_id, mes, valor::float AS valor 
        FROM gis.evaporacion_municipio 
        WHERE municipio_id IS NOT NULL AND valor IS NOT NULL
    """)).fetchall()

    if not irrad_rows or not evap_rows:
        return {}

    # {municipio_id: {mes (1-12): float}}
    irrad_by_mun: dict[int, dict[int, float]] = {}
    for r in irrad_rows:
        mun_id = r.municipio_id
        if mun_id not in irrad_by_mun:
            irrad_by_mun[mun_id] = {}
        irrad_by_mun[mun_id][r.mes] = float(r.valor)

    evap_by_mun: dict[int, dict[int, float]] = {}
    for r in evap_rows:
        mun_id = r.municipio_id
        if mun_id not in evap_by_mun:
            evap_by_mun[mun_id] = {}
        evap_by_mun[mun_id][r.mes] = float(r.valor)

    # Pares (irradiacion, evaporacion) globales y por municipio
    pairs_global: list[tuple[float, float]] = []
    corr_by_mun: dict[int, float] = {}

    for mun_id, irrad_mes in irrad_by_mun.items():
        evap_mes = evap_by_mun.get(mun_id, {})
        pairs = [
            (irrad_mes[m], evap_mes[m])
            for m in range(1, 13)
            if m in irrad_mes and m in evap_mes
        ]
        pairs_global.extend(pairs)
        if len(pairs) >= 2:
            x = np.array([p[0] for p in pairs])
            y = np.array([p[1] for p in pairs])
            r_val = float(np.corrcoef(x, y)[0, 1])
            if not np.isnan(r_val):
                corr_by_mun[mun_id] = round(r_val, 4)

    if not pairs_global:
        return {}

    x_all = np.array([p[0] for p in pairs_global])
    y_all = np.array([p[1] for p in pairs_global])
    correlacion_global = round(float(np.corrcoef(x_all, y_all)[0, 1]), 4)

    # Promedio mensual
    mes_irrad: dict[int, list[float]] = defaultdict(list)
    mes_evap:  dict[int, list[float]] = defaultdict(list)
    for mun_id, irrad_mes in irrad_by_mun.items():
        evap_mes = evap_by_mun.get(mun_id, {})
        for m in range(1, 13):
            if m in irrad_mes:
                mes_irrad[m].append(irrad_mes[m])
            if m in evap_mes:
                mes_evap[m].append(evap_mes[m])

    promedio_list = []
    for m in range(1, 13):
        iv = mes_irrad[m]
        ev = mes_evap[m]
        promedio_list.append({
            "mes":            m,
            "mes_nombre":     meses_label[m - 1],
            "irradiacion_hsp": round(sum(iv) / len(iv), 3) if iv else None,
            "evaporacion_mm":  round(sum(ev) / len(ev), 3) if ev else None,
        })

    corr_mun_list = sorted(
        [{"municipio_id": mid, "correlacion": corr} for mid, corr in corr_by_mun.items()],
        key=lambda d: d["correlacion"],
        reverse=True,
    )

    return {
        "correlacion_global": correlacion_global,
        "interpretacion": (
            "Coeficiente de Pearson entre irradiación solar (HSP) y evaporación (mm). "
            "Valores positivos altos indican que los municipios con más sol tienden a evaporar más."
        ),
        "promedio_mensual":          promedio_list,
        "correlacion_por_municipio": corr_mun_list,
    }


# ── Estadísticas de parcelas por municipio ───────────────────────────────────

def stats_por_municipio() -> list[dict]:
    """
    Estadísticas de parcelas agrupadas por municipio (sin pandas).

    Returns:
        Lista de dicts ordenada por área total descendente:
            cvegeo, municipio, num_parcelas, area_total_ha, area_promedio_ha
    """
    rows = sjoin_parcelas_municipios()
    if not rows:
        return []

    groups: dict[tuple, dict] = defaultdict(
        lambda: {"municipio": None, "cvegeo": None, "parcelas": 0, "area_total": 0.0}
    )

    for row in rows:
        mun_nombre = row.get("municipio_nombre")
        if mun_nombre is None:
            continue
        key = (row.get("cvegeo", ""), mun_nombre)
        g = groups[key]
        g["municipio"] = mun_nombre
        g["cvegeo"]    = row.get("cvegeo", "")
        g["parcelas"] += 1
        area = row.get("area_ha")
        if area is not None:
            g["area_total"] += area

    result = []
    for g in groups.values():
        n          = g["parcelas"]
        area_total = round(g["area_total"], 4)
        result.append({
            "cvegeo":           g["cvegeo"],
            "municipio":        g["municipio"],
            "num_parcelas":     n,
            "area_total_ha":    area_total,
            "area_promedio_ha": round(area_total / n, 4) if n > 0 else 0.0,
        })

    result.sort(key=lambda d: d["area_total_ha"], reverse=True)
    return result
