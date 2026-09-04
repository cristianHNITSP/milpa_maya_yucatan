"""
Esquemas de validación — módulo gis.

Conforme a OWASP Top 10:
  A03 — Inyección  : valida estructura GeoJSON antes de pasar a Shapely/PostGIS
  A04 — Diseño Inseg.: validación en la frontera (geometría es input externo)

Uso:
    from app.gis.schemas import GeometryInputSchema, validar_geometry

    err = validar_geometry(data.get("geometry"))
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400
"""
from __future__ import annotations

import math

from marshmallow import Schema, ValidationError, fields, validate, validates_schema

# Tipos de geometría permitidos (subset de la spec GeoJSON RFC 7946)
TIPOS_GEOMETRIA = {"Point", "LineString", "Polygon", "MultiPoint", "MultiLineString", "MultiPolygon"}

# ── Tope de vértices y rango de lng/lat ─────────────────────────────────────
#
# Antes esta validación solo comprobaba la FORMA (que la profundidad de
# anidación calzara con el tipo y que el nodo más profundo fuera numérico) y
# nunca los VALORES: un `[99999, 99999]` pasaba igual que un `[-89.6, 20.9]`
# de verdad. `_punto_equipo_wkt` (gis/routes.py, la ubicación del pozo) sí
# acota lng/lat a [-180,180]/[-90,90] — la misma clase de dato (una
# coordenada geográfica) quedaba comprobada en un sitio y no en el otro.
#
# Tampoco había tope de CUÁNTOS vértices: un trazo hecho a mano tiene, como
# mucho, unas pocas decenas de esquinas (TrazadoPanel.jsx, un toque por
# vértice); nada real se acerca a mil. Sin tope, un GeoJSON con millones de
# coordenadas pasaba la validación de forma igual y llegaba entero hasta
# Shapely/PostGIS — construir y guardar esa geometría es memoria y CPU
# reales por cada intento, gratis para quien lo manda.
LNG_MIN, LNG_MAX = -180.0, 180.0
LAT_MIN, LAT_MAX = -90.0, 90.0
MAX_VERTICES = 5000


def _validar_coordenadas(nodo, *, profundidad, contador):
    """Recorre el árbol de `coordinates` hasta los pares [lng, lat] finales
    y valida cada uno — rango y que sea un número de verdad (ni NaN ni
    infinito: `json.loads` los admite como token válido, y ni `int` ni
    `float` los rechazan solos). `contador` es una lista de un elemento
    (mutable) usada como acumulador compartido entre llamadas recursivas,
    para poder cortar en cuanto se pasa `MAX_VERTICES` sin recorrer el
    resto de un payload ya de sobra grande.
    """
    if profundidad == 0:
        if not (isinstance(nodo, list) and len(nodo) >= 2
                and all(isinstance(v, (int, float)) for v in nodo[:2])):
            raise ValidationError({"coordinates": "Cada punto debe ser [lng, lat]"})
        lng, lat = float(nodo[0]), float(nodo[1])
        if not (math.isfinite(lng) and math.isfinite(lat)):
            raise ValidationError({"coordinates": "Coordenada no numérica (NaN/infinito)"})
        if not (LNG_MIN <= lng <= LNG_MAX and LAT_MIN <= lat <= LAT_MAX):
            raise ValidationError({
                "coordinates": f"Coordenada fuera de rango: [{lng}, {lat}]",
            })
        contador[0] += 1
        if contador[0] > MAX_VERTICES:
            raise ValidationError({
                "coordinates": f"Demasiados vértices (máximo {MAX_VERTICES})",
            })
        return
    if not isinstance(nodo, list) or not nodo:
        raise ValidationError({"coordinates": "Estructura de coordenadas inválida"})
    for hijo in nodo:
        _validar_coordenadas(hijo, profundidad=profundidad - 1, contador=contador)


class GeometryInputSchema(Schema):
    """Valida un objeto GeoJSON Geometry (no Feature/FeatureCollection)."""

    type = fields.Str(
        required=True,
        validate=validate.OneOf(sorted(TIPOS_GEOMETRIA)),
        error_messages={"required": "type es requerido"},
    )
    coordinates = fields.Raw(
        required=True,
        error_messages={"required": "coordinates es requerido"},
    )

    @validates_schema
    def _check_coordinates(self, data, **kwargs):
        coords = data.get("coordinates")
        if not isinstance(coords, list) or len(coords) == 0:
            raise ValidationError({"coordinates": "Debe ser una lista no vacía"})

        # Profundidad de anidación que le toca a este tipo de geometría —
        # "Point" es el único caso con el propio [lng, lat] en la raíz
        # (profundidad 0: se valida el nodo entero, no se desciende).
        tipo = data.get("type")
        prof_minima = {
            "Point": 0,              # [x, y]
            "LineString": 1,         # [[x,y], ...]
            "MultiPoint": 1,
            "Polygon": 2,            # [[[x,y], ...]]
            "MultiLineString": 2,
            "MultiPolygon": 3,
        }.get(tipo, 0)

        # Recorre el árbol COMPLETO (antes solo se bajaba por el primer
        # hijo de cada nivel para comprobar la forma, y ni eso llegaba a
        # mirar el VALOR de ningún punto) — ver `_validar_coordenadas` y el
        # porqué junto a `MAX_VERTICES`, arriba.
        _validar_coordenadas(coords, profundidad=prof_minima, contador=[0])


_geometry_schema = GeometryInputSchema()


def validar_geometry(geom: object) -> dict | None:
    """Devuelve dict de errores si la geometría es inválida, o None si pasa."""
    if not isinstance(geom, dict):
        return {"geometry": "Debe ser un objeto GeoJSON Geometry"}
    errors = _geometry_schema.validate(geom)
    return errors or None
