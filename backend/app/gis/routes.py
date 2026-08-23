from flask import Blueprint, request, jsonify, current_app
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
    raster_precipitacion,
    raster_et0,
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
from app.common.maintenance import check_maintenance
from app.common.error_handlers import safe_500
from app.gis.schemas import validar_geometry

gis_bp = Blueprint("gis", __name__)


# ---------------------------------------------------------------------------
# CRUD de parcelas
# ---------------------------------------------------------------------------

@gis_bp.get("/parcelas")
@jwt_required()
def listar_parcelas():
    """
    Lista las parcelas del usuario actual (o todas si es admin).
    ---
    get:
      summary: Lista parcelas
      tags: [Parcelas]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  parcelas:
                    type: array
                    items:
                      $ref: '#/components/schemas/ParcelaSchema'
    """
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
    """
    Crea una nueva parcela.
    ---
    post:
      summary: Crea parcela
      tags: [Parcelas]
      security:
        - BearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ParcelaInputSchema'
      responses:
        '201':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  parcela:
                    $ref: '#/components/schemas/ParcelaSchema'
        '400':
          description: Request inválido
    """
    identity = int(get_jwt_identity())
    data = request.get_json(silent=True) or {}

    geojson_geom = data.get("geometry")
    nombre = data.get("nombre", "").strip()

    if not geojson_geom or not nombre:
        return jsonify({"error": "nombre y geometry (GeoJSON) son requeridos"}), 400

    err = validar_geometry(geojson_geom)
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400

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
    """
    Elimina una parcela.
    ---
    delete:
      summary: Eliminar parcela
      tags: [Parcelas]
      security:
        - BearerAuth: []
      parameters:
        - in: path
          name: parcela_id
          schema:
            type: integer
          required: true
          description: ID de la parcela
      responses:
        '200':
          description: Parcela eliminada exitosamente
        '403':
          description: Sin permisos para eliminar
        '404':
          description: Parcela no encontrada
    """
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
    """
    Calcula el área en hectáreas de una geometría GeoJSON.
    ---
    post:
      summary: Calcular área
      tags: [Análisis GIS]
      security:
        - BearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                geometry:
                  type: object
                  description: GeoJSON Geometry
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  area_ha:
                    type: number
        '400':
          description: geometry requerida
    """
    data = request.get_json(silent=True) or {}
    geojson_geom = data.get("geometry")
    if not geojson_geom:
        return jsonify({"error": "geometry requerida"}), 400
    err = validar_geometry(geojson_geom)
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400
    area = calcular_area_ha(geojson_geom)
    return jsonify({"area_ha": area}), 200


@gis_bp.post("/analysis/buffer")
@jwt_required()
def generar_buffer():
    """
    Genera un buffer alrededor de una geometría.
    ---
    post:
      summary: Generar buffer
      tags: [Análisis GIS]
      security:
        - BearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                geometry:
                  type: object
                  description: GeoJSON Geometry
                distancia_m:
                  type: number
                  default: 50
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  buffer_geometry:
                    type: object
                    description: GeoJSON Geometry resultante
        '400':
          description: geometry requerida
    """
    data = request.get_json(silent=True) or {}
    geojson_geom = data.get("geometry")
    distancia_m = float(data.get("distancia_m", 50))
    if not geojson_geom:
        return jsonify({"error": "geometry requerida"}), 400
    err = validar_geometry(geojson_geom)
    if err:
        return jsonify({"error": "GeoJSON inválido", "detalle": err}), 400
    distancia_m = max(0.0, min(distancia_m, 100_000.0))   # clamp anti-DoS
    buffer_geom = buffer_parcela(geojson_geom, distancia_m)
    return jsonify({"buffer_geometry": buffer_geom}), 200


@gis_bp.post("/analysis/superposicion")
@jwt_required()
@admin_required
def detectar_superposicion():
    """
    Detecta superposiciones entre múltiples parcelas.
    ---
    post:
      summary: Detectar superposiciones
      tags: [Análisis GIS]
      security:
        - BearerAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                parcelas:
                  type: array
                  items:
                    type: object
                    description: Objeto de parcela con geometry
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  conflictos:
                    type: array
                    items:
                      type: object
                  total:
                    type: integer
        '400':
          description: Se necesitan al menos 2 parcelas
    """
    data = request.get_json(silent=True) or {}
    parcelas = data.get("parcelas", [])
    if len(parcelas) < 2:
        return jsonify({"error": "Se necesitan al menos 2 parcelas"}), 400
    if len(parcelas) > 500:
        return jsonify({"error": "Demasiadas parcelas (máx 500)"}), 400
    for i, p in enumerate(parcelas):
        geom = p.get("geometry") if isinstance(p, dict) else None
        if not geom:
            return jsonify({"error": f"Parcela #{i}: geometry faltante"}), 400
        err = validar_geometry(geom)
        if err:
            return jsonify({"error": f"Parcela #{i}: GeoJSON inválido", "detalle": err}), 400
    conflictos = analizar_superposicion(parcelas)
    return jsonify({"conflictos": conflictos, "total": len(conflictos)}), 200


@gis_bp.get("/analysis/estadisticas")
@jwt_required()
@admin_required
def estadisticas():
    """
    Calcula estadísticas de los cultivos en la base de datos (sólo admin).
    ---
    get:
      summary: Estadísticas de cultivos
      tags: [Análisis GIS]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                description: Stats result
    """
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
    """Devuelve las parcelas del usuario actual como GeoJSON FeatureCollection (todas si admin)."""
    from geoalchemy2.shape import to_shape
    from shapely.geometry import mapping

    claims = get_jwt()
    identity = int(get_jwt_identity())
    if claims.get("nivel", 0) >= NIVEL_ADMIN:
        parcelas = Parcela.query.all()
    else:
        parcelas = Parcela.query.filter_by(usuario_id=identity).all()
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
@check_maintenance
def interpolacion_clima():
    """
    Interpolación climática puntual (IDW)
    ---
    get:
      summary: Interpolar clima en un punto
      tags: [GIS - Interpolación]
      parameters:
        - in: query
          name: lat
          required: true
          schema: {type: number, format: float}
          description: Latitud WGS84
        - in: query
          name: lon
          required: true
          schema: {type: number, format: float}
          description: Longitud WGS84
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
          description: Mes del año
      responses:
        '200':
          description: Resultado de la interpolación
          content:
            application/json:
              schema:
                type: object
                properties:
                  lat: {type: number}
                  lon: {type: number}
                  mes: {type: integer}
                  nombre_mes: {type: string}
                  irradiacion_hsp: {type: number, description: "kWh/m²/día"}
                  evaporacion_mm: {type: number, description: "mm/mes"}
                  nivel_freatico_m: {type: number, description: "m profundidad"}
        '400':
          description: Parímetros inválidos o fuera de Yucatán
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
        return safe_500("GIS endpoint")

    return jsonify(resultado), 200


# ---------------------------------------------------------------------------
# Layers climáticos (GeoJSON para mapa)
# ---------------------------------------------------------------------------

@gis_bp.get("/layers/irradiacion")
@jwt_required()
@check_maintenance
def layer_irradiacion():
    """
    Capa de Irradiación Solar (GeoJSON)
    ---
    get:
      summary: Capa de irradiación por municipios
      tags: [GIS - Capas]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
      responses:
        '200':
          description: GeoJSON FeatureCollection
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/FeatureCollection'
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
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/layers/pozos")
@jwt_required()
def layer_pozos():
    """
    Capa de Pozos y Niveles Freáticos (GeoJSON)
    ---
    get:
      summary: Listado de pozos con último nivel estático
      tags: [GIS - Capas]
      responses:
        '200':
          description: GeoJSON FeatureCollection
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/FeatureCollection'
    """
    try:
        geojson = layer_pozos_geojson()
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


# ---------------------------------------------------------------------------
# Raster calculadora (grilla IDW sobre Yucatán)
#
# ABIERTOS AL PÚBLICO A PROPÓSITO, TEMPORALMENTE: sin @jwt_required() en las 6
# rutas de esta sección. Son solo lectura (nada de identidad de usuario ni
# datos de una parcela concreta se filtra por aquí, a diferencia de
# /layers/* y /analisis/*, que si siguen exigiendo token). El plan es
# restringirlos más adelante (API key propia o un rate-limit dedicado, no el
# genérico de config.RATELIMIT_DEFAULT que ya aplica de todas formas) — por
# ahora se dejan sin @jwt_required() para poder consumirlos ya desde el mapa.
# ---------------------------------------------------------------------------

@gis_bp.get("/raster/irradiacion")
@check_maintenance
@cache.cached(timeout=3600, query_string=True)
def raster_irrad():
    """
    Grilla IDW de Irradiación Solar
    ---
    get:
      summary: Raster de irradiación (HSP/día)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
          description: Resolución en grados (~11km default)
      responses:
        '200':
          description: GeoJSON con polígonos de la grilla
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
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/raster/evaporacion")
@check_maintenance
@cache.cached(timeout=3600, query_string=True)
def raster_evap():
    """
    Grilla IDW de Evaporación Mensual
    ---
    get:
      summary: Raster de evaporación (mm)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: GeoJSON con polígonos de la grilla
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
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


# ---------------------------------------------------------------------------
# Análisis espacial (GeoPandas)
# ---------------------------------------------------------------------------

@gis_bp.get("/analisis/parcelas-municipios")
@jwt_required()
@admin_required
def analisis_parcelas_municipios():
    """
    Spatial Join: Parcelas + Municipios
    ---
    get:
      summary: Asignar municipio a cada parcela mediante cruce espacial
      tags: [GIS - Análisis]
      security:
        - Bearer: []
      responses:
        '200':
          description: Listado de parcelas con su municipio detectado
          content:
            application/json:
              schema:
                type: object
                properties:
                  parcelas:
                    type: array
                    items:
                      type: object
                      properties:
                        parcela_id: {type: integer}
                        nombre_parcela: {type: string}
                        municipio_nombre: {type: string}
                  total: {type: integer}
    """
    try:
        resultado = sjoin_parcelas_municipios()
    except Exception as exc:
        return safe_500("GIS endpoint")
    return jsonify({"parcelas": resultado, "total": len(resultado)}), 200


@gis_bp.get("/analisis/pozos-cercanos")
@jwt_required()
def analisis_pozos_cercanos():
    """
    Análisis de Proximidad a Pozos
    ---
    get:
      summary: Buscar parcelas cerca de pozos activos
      tags: [GIS - Análisis]
      parameters:
        - in: query
          name: distancia_m
          schema: {type: number, default: 500}
          description: Radio de búsqueda en metros
      responses:
        '200':
          description: OK
    """
    distancia_m = float(request.args.get("distancia_m", 500))
    distancia_m = max(50.0, min(distancia_m, 10_000.0))
    try:
        resultado = parcelas_cerca_pozos(distancia_m)
    except Exception:
        return safe_500("analisis_pozos_cercanos")

    # Filtrar por usuario si no es admin (mismo patrón que /analisis/parcelas-clima)
    claims = get_jwt()
    identity = int(get_jwt_identity())
    if claims.get("nivel", 0) < NIVEL_ADMIN:
        ids_usuario = {p.id for p in Parcela.query.filter_by(usuario_id=identity).all()}
        resultado = [r for r in resultado if r.get("parcela_id") in ids_usuario]

    return jsonify({"distancia_m": distancia_m, "total": len(resultado), "parcelas": resultado}), 200


@gis_bp.get("/analisis/parcelas-clima")
@jwt_required()
def analisis_parcelas_clima():
    """
    Enriquecimiento Climático por Municipio
    ---
    get:
      summary: Obtener datos climáticos del municipio para cada parcela
      tags: [GIS - Análisis]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
      responses:
        '200':
          description: OK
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
        return safe_500("GIS endpoint")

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
    Estadísticas por Municipio
    ---
    get:
      summary: Agrupación de parcelas y áreas por municipio (Admin)
      tags: [GIS - Análisis]
      security:
        - Bearer: []
      responses:
        '200':
          description: Estadísticas agrupadas
    """
    try:
        resultado = stats_por_municipio()
    except Exception as exc:
        return safe_500("GIS endpoint")
    return jsonify({"stats": resultado}), 200


@gis_bp.get("/raster/aptitud")
@cache.cached(timeout=3600, query_string=True)
def raster_aptitud_view():
    """
    Raster de Aptitud Agrícola Compuesto
    ---
    get:
      summary: Generar mapa de aptitud (0-100) combinando variables
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
        - in: query
          name: w_irrad
          schema: {type: number, default: 0.4}
        - in: query
          name: w_evap
          schema: {type: number, default: 0.3}
        - in: query
          name: w_freatico
          schema: {type: number, default: 0.3}
      responses:
        '200':
          description: Capa GeoJSON de aptitud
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
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/analisis/score-raster")
@jwt_required()
def analisis_score_raster():
    """
    Scoring Climático por Parcela (IDW Exacto)
    ---
    get:
      summary: Evaluar variables climáticas en el punto exacto de la parcela
      tags: [GIS - Análisis]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer, minimum: 1, maximum: 12}
      responses:
        '200':
          description: OK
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
        return safe_500("GIS endpoint")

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
    Correlación Climática (Pearson)
    ---
    get:
      summary: Análisis de correlación entre Irradiación y Evaporación (Admin)
      tags: [GIS - Análisis]
      responses:
        '200':
          description: Estadísticas de correlación global y por municipio
          content:
            application/json:
              schema:
                type: object
                properties:
                  correlacion_global: {type: number}
                  interpretacion: {type: string}
    """
    try:
        resultado = correlacion_clima()
    except Exception as exc:
        return safe_500("GIS endpoint")

    if not resultado:
        return jsonify({"error": "Sin datos suficientes para calcular correlación"}), 404

    return jsonify(resultado), 200


@gis_bp.get("/raster/nivel_freatico")
@cache.cached(timeout=3600, query_string=True)
def raster_freatico():
    """
    Grilla IDW de Nivel Freático
    ---
    get:
      summary: Raster de profundidad acuífero (m)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: GeoJSON con polígonos del acuífero
    """
    res = float(request.args.get("res", 0.1))
    res = max(0.02, min(res, 0.5))

    try:
        geojson = raster_nivel_freatico(res)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/raster/precipitacion")
@check_maintenance
@cache.cached(timeout=3600, query_string=True)
def raster_precip():
    """
    Grilla IDW de Precipitación Mensual
    ---
    get:
      summary: Raster de lluvia (mm)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: Capa de lluvia GeoJSON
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
        geojson = raster_precipitacion(mes, res)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


@gis_bp.get("/raster/et0")
@check_maintenance
@cache.cached(timeout=3600, query_string=True)
def raster_et0_view():
    """
    Grilla IDW de Evapotranspiración (ET0)
    ---
    get:
      summary: Raster de ET0 mensual (mm)
      tags: [GIS - Raster]
      parameters:
        - in: query
          name: mes
          required: true
          schema: {type: integer}
        - in: query
          name: res
          schema: {type: number, default: 0.1}
      responses:
        '200':
          description: Capa de ET0 GeoJSON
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
        geojson = raster_et0(mes, res)
    except Exception as exc:
        return safe_500("GIS endpoint")

    return jsonify(geojson), 200


# ---------------------------------------------------------------------------
# Catálogo de municipios — buscador del mapa (frontend/src/utils/buscarLugar.js)
#
# Público a propósito, igual criterio que los rasters de arriba: son 106
# nombres + coordenadas, sin nada sensible, y el buscador del mapa los
# necesita ANTES de que el usuario tenga sesión (el mapa es la pantalla de
# entrada de la app). Caché larga (24h): esta tabla no cambia en producción.
# ---------------------------------------------------------------------------

@gis_bp.get("/municipios")
@check_maintenance
@cache.cached(timeout=86400)
def listar_municipios():
    """
    Catálogo de municipios de Yucatán (nombre + centroide) para el buscador del mapa
    ---
    get:
      summary: Lista de municipios con nombre y coordenadas del centroide
      tags: [GIS]
      responses:
        '200':
          description: '[{clave, nombre, lng, lat}]'
    """
    from geoalchemy2.shape import to_shape
    from app.gis.models import Municipio

    filas = (
        db.session.query(Municipio)
        .filter(Municipio.centroide.isnot(None))
        .order_by(Municipio.nomgeo)
        .all()
    )
    resultado = []
    for m in filas:
        punto = to_shape(m.centroide)
        resultado.append({
            "clave": m.cvegeo,
            "nombre": m.nomgeo,
            "lng": punto.x,
            "lat": punto.y,
        })
    return jsonify(resultado), 200


# ---------------------------------------------------------------------------
# Negocios reales (DENUE/INEGI) — complemento a los POI de OpenStreetMap
# (MapView.jsx, 'ciudad3d-poi-*'). Ver app/gis/denue.py para el porqué:
# verificado en vivo que OSM casi no tiene nada mapeado en pueblos chicos —
# esto trae el censo oficial de negocios en su lugar. Público (sin JWT),
# mismo criterio que /raster/* de arriba: solo lectura, nada de datos de
# usuario. El caché (1h) vive DENTRO de negocios_denue(), no aquí como
# @cache.cached() — a propósito: un timeout real contra INEGI (pasa de
# verdad, confirmado en vivo) no debe guardarse como si fuera un "aquí no
# hay negocios" genuino. Ver el comentario grande en app/gis/denue.py.
# ---------------------------------------------------------------------------

@gis_bp.get("/denue")
@check_maintenance
def denue_negocios():
    """
    Negocios reales cerca de un punto (DENUE/INEGI)
    ---
    get:
      summary: Negocios registrados en el censo oficial de INEGI, en un radio
      tags: [GIS]
      parameters:
        - in: query
          name: lat
          required: true
          schema: {type: number}
        - in: query
          name: lng
          required: true
          schema: {type: number}
        - in: query
          name: radio
          schema: {type: integer, default: 1500}
          description: Radio de búsqueda en metros (máx. 3000)
      responses:
        '200':
          description: '[{nombre, categoria, lat, lng}]'
    """
    from app.gis.denue import negocios_denue

    try:
        lat = float(request.args["lat"])
        lng = float(request.args["lng"])
    except (KeyError, ValueError):
        return jsonify({"error": "Parámetros requeridos: lat, lng"}), 400

    radio = int(request.args.get("radio", 1500))
    radio = max(200, min(radio, 3000))  # clamp: ni un punto (inútil) ni media ciudad (lento/pesado)

    try:
        negocios = negocios_denue(lat, lng, radio)
    except Exception:
        return safe_500("GIS endpoint")

    return jsonify(negocios), 200
