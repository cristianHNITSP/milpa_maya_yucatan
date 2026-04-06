from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity, get_jwt

from app import db
from app.gis.models import Parcela
from app.gis.services import (
    calcular_area_ha,
    analizar_superposicion,
    buffer_parcela,
    estadisticas_cultivo,
)
from app.common.decorators import admin_required

gis_bp = Blueprint("gis", __name__)


# ---------------------------------------------------------------------------
# CRUD de parcelas
# ---------------------------------------------------------------------------

@gis_bp.get("/parcelas")
@jwt_required()
def listar_parcelas():
    claims = get_jwt()
    identity = int(get_jwt_identity())

    if claims.get("role") == "admin":
        parcelas = Parcela.query.all()
    else:
        parcelas = Parcela.query.filter_by(propietario_id=identity).all()

    return jsonify({"parcelas": [p.to_dict() for p in parcelas]}), 200


@gis_bp.post("/parcelas")
@jwt_required()
def crear_parcela():
    identity = int(get_jwt_identity())
    data = request.get_json(silent=True) or {}

    geojson_geom = data.get("geometry")
    nombre = data.get("nombre", "").strip()

    if not geojson_geom or not nombre:
        return jsonify({"error": "nombre y geometry (GeoJSON) son requeridos"}), 400

    area_ha = calcular_area_ha(geojson_geom)

    # Convertir GeoJSON geometry a WKT para GeoAlchemy2
    from shapely.geometry import shape
    from shapely import wkt as shapely_wkt
    geom_wkt = shape(geojson_geom).wkt

    parcela = Parcela(
        nombre=nombre,
        propietario_id=identity,
        geom=f"SRID=4326;{geom_wkt}",
        area_ha=area_ha,
        cultivo=data.get("cultivo"),
        status=data.get("status", "activa"),
        notas=data.get("notas"),
    )
    db.session.add(parcela)
    db.session.commit()
    return jsonify({"parcela": parcela.to_dict()}), 201


@gis_bp.delete("/parcelas/<int:parcela_id>")
@jwt_required()
def eliminar_parcela(parcela_id: int):
    claims = get_jwt()
    identity = int(get_jwt_identity())

    parcela = db.session.get(Parcela, parcela_id)
    if not parcela:
        return jsonify({"error": "Parcela no encontrada"}), 404

    if parcela.propietario_id != identity and claims.get("role") != "admin":
        return jsonify({"error": "Sin permisos para eliminar esta parcela"}), 403

    db.session.delete(parcela)
    db.session.commit()
    return jsonify({"message": "Parcela eliminada"}), 200


# ---------------------------------------------------------------------------
# Análisis GIS
# ---------------------------------------------------------------------------

@gis_bp.post("/analysis/area")
@jwt_required()
def calcular_area():
    data = request.get_json(silent=True) or {}
    geojson_geom = data.get("geometry")
    if not geojson_geom:
        return jsonify({"error": "geometry requerida"}), 400
    area = calcular_area_ha(geojson_geom)
    return jsonify({"area_ha": area}), 200


@gis_bp.post("/analysis/buffer")
@jwt_required()
def generar_buffer():
    data = request.get_json(silent=True) or {}
    geojson_geom = data.get("geometry")
    distancia_m = float(data.get("distancia_m", 50))
    if not geojson_geom:
        return jsonify({"error": "geometry requerida"}), 400
    buffer_geom = buffer_parcela(geojson_geom, distancia_m)
    return jsonify({"buffer_geometry": buffer_geom}), 200


@gis_bp.post("/analysis/superposicion")
@admin_required
def detectar_superposicion():
    data = request.get_json(silent=True) or {}
    parcelas = data.get("parcelas", [])
    if len(parcelas) < 2:
        return jsonify({"error": "Se necesitan al menos 2 parcelas"}), 400
    conflictos = analizar_superposicion(parcelas)
    return jsonify({"conflictos": conflictos, "total": len(conflictos)}), 200


@gis_bp.get("/analysis/estadisticas")
@admin_required
def estadisticas():
    parcelas = Parcela.query.with_entities(
        Parcela.cultivo, Parcela.area_ha
    ).all()
    data = [{"cultivo": p.cultivo, "area_ha": p.area_ha} for p in parcelas]
    stats = estadisticas_cultivo(data)
    return jsonify(stats), 200


# ---------------------------------------------------------------------------
# Layers (GeoJSON FeatureCollection)
# ---------------------------------------------------------------------------

@gis_bp.get("/layers/parcelas")
@jwt_required()
def layer_parcelas():
    """Devuelve todas las parcelas como GeoJSON FeatureCollection."""
    from geoalchemy2.shape import to_shape
    from shapely.geometry import mapping

    parcelas = Parcela.query.all()
    features = []
    for p in parcelas:
        geom = to_shape(p.geom)
        features.append(
            {
                "type": "Feature",
                "geometry": mapping(geom),
                "properties": p.to_dict(),
            }
        )
    return jsonify({"type": "FeatureCollection", "features": features}), 200
