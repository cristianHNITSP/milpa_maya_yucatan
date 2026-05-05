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

from marshmallow import Schema, ValidationError, fields, validate, validates_schema

# Tipos de geometría permitidos (subset de la spec GeoJSON RFC 7946)
TIPOS_GEOMETRIA = {"Point", "LineString", "Polygon", "MultiPoint", "MultiLineString", "MultiPolygon"}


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

        # Validación estructural mínima: que la profundidad de anidación
        # corresponda al tipo de geometría. No comprueba la geometría completa
        # (Shapely lo hará después), sólo evita payloads obviamente maliciosos.
        tipo = data.get("type")
        prof_minima = {
            "Point": 1,             # [x, y]
            "LineString": 2,        # [[x,y], ...]
            "MultiPoint": 2,
            "Polygon": 3,           # [[[x,y], ...]]
            "MultiLineString": 3,
            "MultiPolygon": 4,
        }.get(tipo, 1)

        nodo = coords
        for nivel in range(prof_minima):
            if not isinstance(nodo, list) or not nodo:
                raise ValidationError({"coordinates": f"Profundidad inválida para {tipo}"})
            nodo = nodo[0]
        # En el nivel más profundo deben ser números (lat/lon)
        if not isinstance(nodo, (int, float)):
            raise ValidationError({"coordinates": f"Coordenadas no numéricas para {tipo}"})


_geometry_schema = GeometryInputSchema()


def validar_geometry(geom: object) -> dict | None:
    """Devuelve dict de errores si la geometría es inválida, o None si pasa."""
    if not isinstance(geom, dict):
        return {"geometry": "Debe ser un objeto GeoJSON Geometry"}
    errors = _geometry_schema.validate(geom)
    return errors or None
