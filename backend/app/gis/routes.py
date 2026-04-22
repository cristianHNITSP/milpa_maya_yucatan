from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity, get_jwt

from app import cache

from app import db
from app.parcelas.models import Parcela
from app.gis.services import (
    calcular_area_ha,
    analizar_superposicion,
    buffer_parcela,
    estadisticas_cultivo,
)
from app.gis.interpolacion import (
    clima_punto,
    layer_irradiacion_geojson,
    layer_pozos_geojson,
)
from app.gis.raster import (
    raster_irradiacion,
    raster_evaporacion,
    raster_nivel_freatico,
    raster_aptitud,
)
from app.gis.analisis import (
    sjoin_parcelas_municipios,
    parcelas_cerca_pozos,
    stats_por_municipio,
    parcelas_con_clima,
    score_parcelas_en_raster,
    correlacion_clima,
)
from app.common.decorators import admin_required, NIVEL_ADMIN

gis_bp = Blueprint("gis", __name__)


# ---------------------------------------------------------------------------
# CRUD de parcelas
# ---------------------------------------------------------------------------

@gis_bp.get("/parcelas")
@jwt_required()
def listar_parcelas():
    claims = get_jwt()
    identity = int(get_jwt_identity())

    if claims.get("nivel", 0) >= NIVEL_ADMIN:
        parcelas = Parcela.query.all()
    else:
        parcelas = Parcela.query.filter_by(usuario_id=identity).all()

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

    from shapely.geometry import shape
    geom_wkt = shape(geojson_geom).wkt

    parcela = Parcela(
        nombre=nombre,
        usuario_id=identity,
        geom=f"SRID=4326;{geom_wkt}",
        area_m2=round(area_ha * 10_000, 2),
        cultivo_id=data.get("cultivo_id"),
        ciclo_riego=data.get("ciclo_riego"),
        estado_parcela=data.get("estado_parcela", "activo"),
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

    if parcela.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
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
@jwt_required()
@admin_required
def detectar_superposicion():
    data = request.get_json(silent=True) or {}
    parcelas = data.get("parcelas", [])
    if len(parcelas) < 2:
        return jsonify({"error": "Se necesitan al menos 2 parcelas"}), 400
    conflictos = analizar_superposicion(parcelas)
    return jsonify({"conflictos": conflictos, "total": len(conflictos)}), 200


@gis_bp.get("/analysis/estadisticas")
@jwt_required()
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


# ---------------------------------------------------------------------------
# Interpolación climática (IDW)
# ---------------------------------------------------------------------------

@gis_bp.get("/interpolacion/clima")
@jwt_required()
def interpolacion_clima():
    """
    Interpola irradiación, evaporación y nivel freático para un punto.

    Query params:
        lat  (float, requerido) — latitud WGS84
        lon  (float, requerido) — longitud WGS84
        mes  (int 1-12, requerido) — mes del año

    Response 200:
        {
            "lat": float,
            "lon": float,
            "mes": int,
            "nombre_mes": str,
            "irradiacion_hsp": float,    // kWh/m²/día
            "evaporacion_mm": float,     // mm/mes
            "nivel_freatico_m": float    // m de profundidad
        }
    """
    try:
        lat = float(request.args["lat"])
        lon = float(request.args["lon"])
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetros requeridos: lat (float), lon (float), mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    # Bbox aproximado de Yucatán
    if not (19.5 <= lat <= 21.7 and -91.0 <= lon <= -87.4):
        return jsonify({"error": "Coordenadas fuera del estado de Yucatán"}), 400

    try:
        resultado = clima_punto(lat, lon, mes)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    return jsonify(resultado), 200


# ---------------------------------------------------------------------------
# Layers climáticos (GeoJSON para mapa)
# ---------------------------------------------------------------------------

@gis_bp.get("/layers/irradiacion")
@jwt_required()
def layer_irradiacion():
    """
    GeoJSON FeatureCollection con un punto por municipio y su valor HSP.

    Query params:
        mes (int 1-12, requerido)
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    try:
        geojson = layer_irradiacion_geojson(mes)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    return jsonify(geojson), 200


@gis_bp.get("/layers/pozos")
@jwt_required()
def layer_pozos():
    """
    GeoJSON FeatureCollection con todos los pozos activos y su último
    nivel freático estático registrado.
    """
    try:
        geojson = layer_pozos_geojson()
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    return jsonify(geojson), 200


# ---------------------------------------------------------------------------
# Raster calculadora (grilla IDW sobre Yucatán)
# ---------------------------------------------------------------------------

@gis_bp.get("/raster/irradiacion")
@jwt_required()
@cache.cached(timeout=3600, query_string=True)
def raster_irrad():
    """
    Grilla IDW de irradiación solar (HSP/día).

    Query params:
        mes  (int 1-12, requerido)
        res  (float, opcional, default=0.1) — resolución en grados (~11 km)
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))   # clamp: 0.02° (≈2km) → 0.5° (≈55km)

    try:
        geojson = raster_irradiacion(mes, res)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    return jsonify(geojson), 200


@gis_bp.get("/raster/evaporacion")
@jwt_required()
@cache.cached(timeout=3600, query_string=True)
def raster_evap():
    """
    Grilla IDW de evaporación mensual (mm).

    Query params:
        mes  (int 1-12, requerido)
        res  (float, opcional, default=0.1)
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    try:
        geojson = raster_evaporacion(mes, res)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    return jsonify(geojson), 200


# ---------------------------------------------------------------------------
# Análisis espacial (GeoPandas)
# ---------------------------------------------------------------------------

@gis_bp.get("/analisis/parcelas-municipios")
@jwt_required()
@admin_required
def analisis_parcelas_municipios():
    """
    Spatial join: asigna municipio a cada parcela.

    Response 200:
        {
            "parcelas": [
                {
                    "parcela_id": int,
                    "nombre_parcela": str,
                    "area_ha": float,
                    "estado_parcela": str,
                    "municipio_id": int | null,
                    "municipio_nombre": str | null,
                    "cvegeo": str | null
                }, ...
            ],
            "total": int
        }
    """
    try:
        resultado = sjoin_parcelas_municipios()
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"parcelas": resultado, "total": len(resultado)}), 200


@gis_bp.get("/analisis/pozos-cercanos")
@jwt_required()
def analisis_pozos_cercanos():
    """
    Parcelas cuyo centroide está dentro de `distancia_m` metros de algún pozo activo.

    Query params:
        distancia_m (float, opcional, default=500) — radio en metros (50–10 000)

    Response 200:
        {
            "distancia_m": float,
            "total": int,
            "parcelas": [
                {
                    "parcela_id": int,
                    "nombre_parcela": str,
                    "pozo_id": int,
                    "localidad_pozo": str,
                    "tipo_pozo": str,
                    "distancia_m": float
                }, ...
            ]
        }
    """
    distancia_m = float(request.args.get("distancia_m", 500))
    distancia_m = max(50.0, min(distancia_m, 10_000.0))
    try:
        resultado = parcelas_cerca_pozos(distancia_m)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"distancia_m": distancia_m, "total": len(resultado), "parcelas": resultado}), 200


@gis_bp.get("/analisis/parcelas-clima")
@jwt_required()
def analisis_parcelas_clima():
    """
    Enriquece las parcelas del usuario con datos climáticos de su municipio.

    Query params:
        mes (int 1-12, requerido) — mes del año

    Response 200:
        {
            "mes": int,
            "total": int,
            "parcelas": [
                {
                    "parcela_id": int,
                    "nombre_parcela": str,
                    "area_ha": float | null,
                    "estado_parcela": str,
                    "municipio_id": int | null,
                    "municipio_nombre": str | null,
                    "cvegeo": str | null,
                    "irradiacion_hsp": float | null,
                    "evaporacion_mm": float | null
                }, ...
            ]
        }
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    try:
        resultado = parcelas_con_clima(mes)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    # Filtrar por usuario si no es admin
    claims = get_jwt()
    identity = int(get_jwt_identity())
    if claims.get("nivel", 0) < NIVEL_ADMIN:
        from app.parcelas.models import Parcela as _Parcela
        ids_usuario = {p.id for p in _Parcela.query.filter_by(usuario_id=identity).all()}
        resultado = [r for r in resultado if r["parcela_id"] in ids_usuario]

    return jsonify({"mes": mes, "total": len(resultado), "parcelas": resultado}), 200


@gis_bp.get("/analisis/stats-municipio")
@jwt_required()
@admin_required
def analisis_stats_municipio():
    """
    Estadísticas de parcelas agrupadas por municipio.

    Response 200:
        {
            "stats": [
                {
                    "cvegeo": str,
                    "municipio": str,
                    "num_parcelas": int,
                    "area_total_ha": float,
                    "area_promedio_ha": float
                }, ...
            ]
        }
    """
    try:
        resultado = stats_por_municipio()
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify({"stats": resultado}), 200


@gis_bp.get("/raster/aptitud")
@jwt_required()
@cache.cached(timeout=3600, query_string=True)
def raster_aptitud_view():
    """
    Raster de aptitud agrícola compuesto (índice 0–100).
    Combina irradiación, evaporación y nivel freático via IDW.

    Query params:
        mes          (int 1-12, requerido)
        res          (float, opcional, default=0.1)
        w_irrad      (float, opcional, default=0.4) — peso irradiación
        w_evap       (float, opcional, default=0.3) — peso evaporación
        w_freatico   (float, opcional, default=0.3) — peso nivel freático
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    pesos = {
        "irradiacion":   max(0.0, float(request.args.get("w_irrad",    0.4))),
        "evaporacion":   max(0.0, float(request.args.get("w_evap",     0.3))),
        "nivel_freatico": max(0.0, float(request.args.get("w_freatico", 0.3))),
    }
    if sum(pesos.values()) == 0:
        return jsonify({"error": "Al menos un peso debe ser > 0"}), 400

    try:
        geojson = raster_aptitud(mes, res, pesos)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    return jsonify(geojson), 200


@gis_bp.get("/analisis/score-raster")
@jwt_required()
def analisis_score_raster():
    """
    Evalúa el valor IDW exacto (irradiación, evaporación, nivel freático)
    en el centroide de cada parcela, para el mes indicado.

    A diferencia de /analisis/parcelas-clima, usa el punto exacto de la parcela
    en lugar del promedio del municipio.

    Query params:
        mes (int 1-12, requerido)
    """
    try:
        mes = int(request.args["mes"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetro requerido: mes (1-12)"}), 400

    if not (1 <= mes <= 12):
        return jsonify({"error": "mes debe estar entre 1 y 12"}), 400

    try:
        resultado = score_parcelas_en_raster(mes)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    # Filtrar por usuario si no es admin
    claims = get_jwt()
    identity = int(get_jwt_identity())
    if claims.get("nivel", 0) < NIVEL_ADMIN:
        ids_usuario = {p.id for p in Parcela.query.filter_by(usuario_id=identity).all()}
        resultado = [r for r in resultado if r["parcela_id"] in ids_usuario]

    return jsonify({"mes": mes, "total": len(resultado), "parcelas": resultado}), 200


@gis_bp.get("/analisis/correlacion-clima")
@jwt_required()
@admin_required
def analisis_correlacion_clima():
    """
    Correlación mensual Pearson entre irradiación solar y evaporación,
    calculada por municipio y para toda la muestra.

    Útil para entender si los meses con más sol son también los que
    más evaporan (balance hídrico).

    Response 200:
        {
            "correlacion_global": float,
            "interpretacion": str,
            "promedio_mensual": [ {mes, mes_nombre, irradiacion_hsp, evaporacion_mm}, ... ],
            "correlacion_por_municipio": [ {municipio_id, correlacion}, ... ]
        }
    """
    try:
        resultado = correlacion_clima()
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    if not resultado:
        return jsonify({"error": "Sin datos suficientes para calcular correlación"}), 404

    return jsonify(resultado), 200


@gis_bp.get("/raster/nivel_freatico")
@jwt_required()
@cache.cached(timeout=3600, query_string=True)
def raster_freatico():
    """
    Grilla IDW de nivel freático estático (m profundidad).

    Query params:
        res  (float, opcional, default=0.1)
    """
    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    try:
        geojson = raster_nivel_freatico(res)
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

    return jsonify(geojson), 200
