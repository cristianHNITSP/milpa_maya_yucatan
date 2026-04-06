"""
Capa de servicios GIS.

Toda la lógica de GeoPandas/Shapely vive aquí, desacoplada de las rutas Flask.
Las rutas solo llaman estas funciones y devuelven los resultados como JSON.
"""

import geopandas as gpd
import pandas as pd
from shapely.geometry import shape, mapping
from shapely.ops import unary_union  # disponible para uso futuro (dissolve, etc.)


# ---------------------------------------------------------------------------
# Proyección helper
# ---------------------------------------------------------------------------

def _to_utm(gdf: gpd.GeoDataFrame, epsg_utm: int = 32616) -> gpd.GeoDataFrame:
    """Reproyecta un GeoDataFrame de WGS84 → UTM para cálculos métricos."""
    return gdf.to_crs(epsg=epsg_utm)


# ---------------------------------------------------------------------------
# Análisis de parcelas
# ---------------------------------------------------------------------------

def calcular_area_ha(geojson_geometry: dict) -> float:
    """Recibe un dict con la geometría GeoJSON y retorna el área en hectáreas."""
    geom = shape(geojson_geometry)
    gdf = gpd.GeoDataFrame(geometry=[geom], crs="EPSG:4326")
    gdf_utm = _to_utm(gdf)
    area_m2 = gdf_utm.geometry.iloc[0].area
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
    Detecta superposiciones entre parcelas.
    Retorna pares (id_a, id_b) que se intersectan con el área solapada en ha.
    """
    gdf = parcelas_a_geodataframe(parcelas)
    conflictos = []
    for i in range(len(gdf)):
        for j in range(i + 1, len(gdf)):
            if gdf.geometry.iloc[i].intersects(gdf.geometry.iloc[j]):
                interseccion = gdf.geometry.iloc[i].intersection(gdf.geometry.iloc[j])
                area_ha = calcular_area_ha(mapping(interseccion))
                conflictos.append(
                    {
                        "parcela_a": gdf.iloc[i].get("id"),
                        "parcela_b": gdf.iloc[j].get("id"),
                        "area_solapada_ha": area_ha,
                    }
                )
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
    return mapping(gdf_wgs.geometry.iloc[0])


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
