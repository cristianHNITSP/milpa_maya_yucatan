"""
Capa de servicios GIS.

Toda la lógica de GeoPandas/Shapely vive aquí, desacoplada de las rutas Flask.
Las rutas solo llaman estas funciones y devuelven los resultados como JSON.
"""

from functools import lru_cache

import geopandas as gpd
import pandas as pd
from pyproj import Transformer
from shapely.geometry import shape, mapping
from shapely.ops import transform, unary_union  # unary_union: para uso futuro (dissolve, etc.)


# ---------------------------------------------------------------------------
# Proyección helper
# ---------------------------------------------------------------------------

def _to_utm(gdf: gpd.GeoDataFrame, epsg_utm: int = 32616) -> gpd.GeoDataFrame:
    """Reproyecta un GeoDataFrame de WGS84 → UTM para cálculos métricos."""
    return gdf.to_crs(epsg=epsg_utm)


# ---------------------------------------------------------------------------
# Análisis de parcelas
# ---------------------------------------------------------------------------

@lru_cache(maxsize=4)
def _a_utm(epsg_utm: int = 32616):
    """WGS84 → UTM, creado UNA vez (lon, lat como x, y: igual que `to_crs`)."""
    return Transformer.from_crs(4326, epsg_utm, always_xy=True).transform


def calcular_area_ha(geojson_geometry: dict) -> float:
    """Recibe un dict con la geometría GeoJSON y retorna el área en hectáreas.

    Sin GeoDataFrame: armar uno y reproyectarlo POR CELDA costaba ~10 ms, y
    guardar una parcela de 8.7 ha (445 mecates) tardaba 5.2 s, 4.3 de ellos
    aquí — reportado: "doy a guardar, no hay feedback, y se cierra de la nada".
    Mismo resultado que `to_crs` (mismo transformador de pyproj).
    """
    area_m2 = transform(_a_utm(), shape(geojson_geometry)).area
    return round(area_m2 / 10_000, 4)


def parcelas_a_geodataframe(parcelas: list[dict]) -> gpd.GeoDataFrame:
    """
    Convierte una lista de dicts con claves 'geojson' y atributos
    en un GeoDataFrame listo para análisis.
    """
    geometries = [shape(p["geojson"]) for p in parcelas]
    attrs = [{k: v for k, v in p.items() if k != "geojson"} for p in parcelas]
    gdf = gpd.GeoDataFrame(attrs, geometry=geometries, crs="EPSG:4326")
    return gdf


def analizar_superposicion(parcelas: list[dict]) -> list[dict]:
    """
    Detecta superposiciones entre parcelas usando sjoin vectorizado.
    Retorna pares (id_a, id_b) que se solapan con el área solapada en ha.
    """
    gdf = parcelas_a_geodataframe(parcelas)
    gdf_utm = _to_utm(gdf)
    gdf_utm["_idx"] = range(len(gdf_utm))

    # sjoin vectorizado: encuentra todos los pares que se superponen
    joined = gpd.sjoin(
        gdf_utm.reset_index(drop=True),
        gdf_utm.reset_index(drop=True),
        how="inner",
        predicate="overlaps",
    )

    conflictos = []
    vistos = set()
    for _, row in joined.iterrows():
        id_a = row.get("id_left") or row.get("id")
        id_b = row.get("id_right")
        if id_a is None or id_b is None or id_a == id_b:
            continue
        par = tuple(sorted([id_a, id_b]))
        if par in vistos:
            continue
        vistos.add(par)

        geom_a = gdf_utm[gdf_utm["id"] == id_a].geometry.iloc[0]
        geom_b = gdf_utm[gdf_utm["id"] == id_b].geometry.iloc[0]
        interseccion_utm = geom_a.intersection(geom_b)
        area_ha = round(interseccion_utm.area / 10_000, 4)
        conflictos.append({
            "parcela_a": id_a,
            "parcela_b": id_b,
            "area_solapada_ha": area_ha,
        })

    return conflictos


def buffer_parcela(geojson_geometry: dict, distancia_m: float) -> dict:
    """
    Genera un buffer de `distancia_m` metros alrededor de una parcela.
    Retorna la geometría en GeoJSON.
    """
    geom = shape(geojson_geometry)
    gdf = gpd.GeoDataFrame(geometry=[geom], crs="EPSG:4326")
    gdf_utm = _to_utm(gdf)
    gdf_utm["geometry"] = gdf_utm.geometry.buffer(distancia_m)
    gdf_wgs = gdf_utm.to_crs(epsg=4326)
    return mapping(gdf_wgs.geometry.iloc[0])  # type: ignore[arg-type]


def estadisticas_cultivo(parcelas: list[dict]) -> dict:
    """
    Recibe lista de parcelas con campos 'cultivo' y 'area_ha'.
    Retorna estadísticas agregadas por tipo de cultivo.
    """
    df = pd.DataFrame(parcelas)
    if df.empty or "cultivo" not in df.columns:
        return {}
    stats = (
        df.groupby("cultivo")["area_ha"]
        .agg(total_ha="sum", num_parcelas="count", promedio_ha="mean")
        .round(4)
        .reset_index()
        .to_dict(orient="records")
    )
    return {"por_cultivo": stats, "total_parcelas": len(df), "total_ha": round(df["area_ha"].sum(), 4)}
