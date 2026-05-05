"""
Rutas del módulo de cálculo — SIMDES.

Expone el motor de dimensionamiento fotovoltaico vía API REST.
Integra los tres paradigmas (DOC1 SCC-1019):
  • Funcional : calculos.engine — funciones puras + serie_mensual (generador)
  • Lógico    : calculos.selector — resolución SLD sobre catálogo de componentes
  • OO/REST   : este Blueprint — encapsula acceso a datos y respuesta JSON

Endpoints:
  GET  /api/calculos/dimensionar          — simulación al vuelo (sin persistencia)
  POST /api/calculos/proyectos/guardar    — persiste un resultado en la BD vinculado a parcela
  GET  /api/calculos/catalogo/bombas      — lista bombas activas del catálogo
  GET  /api/calculos/catalogo/paneles     — lista paneles solares activos
  GET  /api/calculos/catalogo/controladores — lista controladores activos
  GET  /api/calculos/proyectos            — proyectos guardados del usuario
  POST /api/calculos/proyectos/<id>/guardar — persiste resultado en BD
"""
from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required

from app.common.error_handlers import safe_500

from app import db
from app.calculos.brain import dimensionar_proyecto
from app.calculos.models import ProyectoDimensionamiento, ResultadoCalculo
from app.catalogo.models import Bomba, Controlador, PanelSolar
from app.common.decorators import NIVEL_ADMIN
from app.common.maintenance import check_maintenance
from app.parcelas.models import Parcela

calculos_bp = Blueprint("calculos", __name__)


# ─────────────────────────────────────────────────────────────
# GET /api/calculos/dimensionar — Simulación al vuelo
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/dimensionar")
@jwt_required()
@check_maintenance
def dimensionar():
    """
    Simulación de dimensionamiento fotovoltaico sin persistencia.
    Recibe parámetros vía query string.
    ---
    tags:
      - calculos
    summary: Simulación de dimensionamiento al vuelo
    description: >
      Ejecuta el Cerebro de Diseño para dimensionar un sistema de riego solar 
      y selección de equipos basada en las variables proporcionadas. 
      No persiste la información.
    parameters:
      - in: query
        name: municipio_id
        schema:
          type: integer
        description: ID del municipio para extraer clima
      - in: query
        name: lat
        schema:
          type: number
          format: float
        description: Latitud geográfica
      - in: query
        name: lng
        schema:
          type: number
          format: float
        description: Longitud geográfica
      - in: query
        name: area_ha
        schema:
          type: number
          format: float
        required: true
        description: Área de la parcela en hectáreas
      - in: query
        name: kc
        schema:
          type: number
          format: float
        required: true
        description: Coeficiente de cultivo
      - in: query
        name: tipo_riego
        schema:
          type: string
          default: goteo
    responses:
      '200':
        description: Resultado del cálculo
        content:
          application/json:
            schema:
              type: object
              properties:
                status:
                  type: string
                  example: success
                simulacion:
                  type: object
      '400':
        description: Parámetros faltantes
      '422':
        description: Excepciones de dominio
      '500':
        description: Error de servidor
    """
    try:
        municipio_id = request.args.get("municipio_id", type=int)
        lat = request.args.get("lat", type=float)
        lng = request.args.get("lng", type=float)
        area_ha = request.args.get("area_ha", type=float)
        kc = request.args.get("kc", type=float)
        tipo_riego = request.args.get("tipo_riego", default="goteo")

        # Validación mínima
        if not area_ha or not kc:
            return jsonify({"error": "area_ha y kc son requeridos"}), 400
        
        if not municipio_id and (lat is None or lng is None):
            return jsonify({"error": "Se requiere municipio_id o coordenadas (lat, lng)"}), 400

        # Ejecutar Cerebro de Diseño
        resultado = dimensionar_proyecto(
            municipio_id=municipio_id,
            lat=lat,
            lng=lng,
            kc=kc,
            area_ha=area_ha,
            tipo_riego=tipo_riego
        )

        return jsonify({
            "status": "success",
            "simulacion": resultado
        }), 200

    except ValueError as e:
        # ValueError con mensaje validado: seguro de devolver al cliente
        return jsonify({"error": str(e)}), 422
    except Exception:
        return safe_500("calculos.dimensionar")


# ─────────────────────────────────────────────────────────────
# POST /api/calculos/proyectos/guardar — Persistencia dedicada
# ─────────────────────────────────────────────────────────────

@calculos_bp.post("/proyectos/guardar")
@jwt_required()
@check_maintenance
def guardar_proyecto():
    """
    Persiste un cálculo previo vinculado a una parcela real.
    ---
    tags:
      - calculos
    summary: Guardar proyecto de dimensionamiento
    description: Almacena en la base de datos el resultado del cálculo asociado a una parcela específica del usuario.
    requestBody:
      required: true
      content:
        application/json:
          schema:
            type: object
            required:
              - parcela_id
              - resultado
            properties:
              parcela_id:
                type: integer
              nombre_proyecto:
                type: string
                description: Nombre opcional para el proyecto
              resultado:
                type: object
                description: Objeto retornado por /dimensionar (agronomia, ingenieria, hidraulica, seleccion)
    responses:
      '201':
        description: Proyecto almacenado
        content:
          application/json:
            schema:
              type: object
              properties:
                message:
                  type: string
                proyecto_id:
                  type: integer
      '400':
        description: Faltan datos requeridos (parcela_id, resultado)
      '403':
        description: Sin permisos
      '404':
        description: Parcela inexistente
      '500':
        description: Error al persistir
    """
    data = request.get_json(silent=True) or {}
    identity = int(get_jwt_identity())
    claims = get_jwt()

    parcela_id = data.get("parcela_id")
    resultado = data.get("resultado") # El objeto 'seleccion' y 'agronomia' retornado por /dimensionar

    if not all([parcela_id, resultado]):
        return jsonify({"error": "parcela_id y el resultado del cálculo son requeridos"}), 400

    # Validar Parcela y Permisos
    parcela = db.session.get(Parcela, parcela_id)
    if not parcela:
        return jsonify({"error": "Parcela no encontrada"}), 404

    if parcela.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Sin permisos sobre esta parcela"}), 403

    try:
        # Extraer datos del resultado para persistir
        seleccion = resultado.get("seleccion", {})
        ingenieria = resultado.get("ingenieria", {})
        hidraulica = resultado.get("hidraulica", {})
        agronomia = resultado.get("agronomia", {})

        proyecto = ProyectoDimensionamiento(
            parcela_id=parcela_id,
            usuario_id=identity,
            nombre_proyecto=data.get("nombre_proyecto", f"Proyecto {parcela.alias or parcela_id}"),
            metodo_demanda="fao-56-nasa",
            area_ha=float(parcela.area_m2 / 10_000) if parcela.area_m2 else 0.5,
            deficit_m3_dia=ingenieria.get("demanda_max_m3_dia"),
            cdt_m=hidraulica.get("cdt_calculada_m"),
            potencia_hidraulica_w=ingenieria.get("potencia_hidraulica_w"),
            potencia_fv_kwp=ingenieria.get("potencia_fv_kwp"),
            hsp_promedio=sum(r["hsp"] for r in agronomia.get("desglose_mensual", [])) / 12 if agronomia.get("desglose_mensual") else 0,
            num_paneles=seleccion.get("num_paneles"),
            bomba_id=seleccion.get("bomba", {}).get("id") if seleccion.get("bomba") else None,
            panel_id=seleccion.get("panel", {}).get("id") if seleccion.get("panel") else None,
            controlador_id=seleccion.get("controlador", {}).get("id") if seleccion.get("controlador") else None,
            costo_total_mxn=seleccion.get("costo_total_mxn"),
            estado_proyecto="calculado",
        )
        db.session.add(proyecto)
        db.session.flush()

        for r in agronomia.get("desglose_mensual", []):
            res_mes = ResultadoCalculo(
                proyecto_id=proyecto.id,
                mes=r["mes"],
                eto_mm_dia=r["et0_mm"],
                deficit_hidrico_m3=r["demanda_m3"],
                irradiancia_kwh_m2=r["hsp"],
            )
            db.session.add(res_mes)
        
        db.session.commit()
        return jsonify({"message": "Proyecto guardado con éxito", "proyecto_id": proyecto.id}), 201

    except Exception:
        db.session.rollback()
        return safe_500("calculos.guardar_proyecto")



# ─────────────────────────────────────────────────────────────
# GET /api/calculos/catalogo/*  — consulta del catálogo
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/catalogo/bombas")
@jwt_required()
def listar_bombas():
    """
    Lista bombas activas del catálogo.
    ---
    tags:
      - calculos / catalogo
    summary: Listar bombas solares
    description: Devuelve el listado de bombas solares activas ordenadas por precio.
    responses:
      '200':
        description: Lista de bombas
        content:
          application/json:
            schema:
              type: object
              properties:
                bombas:
                  type: array
                  items:
                    type: object
    """
    bombas = Bomba.query.filter_by(activo=True).order_by(Bomba.precio_mxn).all()
    return jsonify({"bombas": [b.to_dict() for b in bombas]}), 200


@calculos_bp.get("/catalogo/paneles")
@jwt_required()
def listar_paneles():
    """
    Lista paneles solares activos.
    ---
    tags:
      - calculos / catalogo
    summary: Listar paneles solares
    description: Devuelve la lista de paneles activos ordenados por potencia.
    responses:
      '200':
        description: Lista de paneles
        content:
          application/json:
            schema:
              type: object
              properties:
                paneles:
                  type: array
                  items:
                    type: object
    """
    paneles = PanelSolar.query.filter_by(activo=True).order_by(PanelSolar.potencia_w).all()
    return jsonify({"paneles": [p.to_dict() for p in paneles]}), 200


@calculos_bp.get("/catalogo/controladores")
@jwt_required()
def listar_controladores():
    """
    Lista controladores activos.
    ---
    tags:
      - calculos / catalogo
    summary: Listar controladores solares
    description: Devuelve la lista de controladores de bomba activos ordenados por precio.
    responses:
      '200':
        description: Lista de controladores
        content:
          application/json:
            schema:
              type: object
              properties:
                controladores:
                  type: array
                  items:
                    type: object
    """
    ctrl = Controlador.query.filter_by(activo=True).order_by(Controlador.precio_mxn).all()
    return jsonify({"controladores": [c.to_dict() for c in ctrl]}), 200





# ─────────────────────────────────────────────────────────────
# GET /api/calculos/proyectos  — proyectos del usuario
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/proyectos")
@jwt_required()
def listar_proyectos():
    """
    Listar proyectos del usuario.
    ---
    tags:
      - calculos / proyectos
    summary: Listar mis proyectos guardados
    description: Obtiene todos los proyectos de dimensionamiento vinculados al usuario. Los administradores ven todos.
    responses:
      '200':
        description: Lista de proyectos
        content:
          application/json:
            schema:
              type: object
              properties:
                proyectos:
                  type: array
                  items:
                    type: object
    """
    identity = int(get_jwt_identity())
    claims = get_jwt()

    if claims.get("nivel", 0) >= NIVEL_ADMIN:
        proyectos = ProyectoDimensionamiento.query.filter(
            ProyectoDimensionamiento.deleted_at.is_(None)
        ).order_by(ProyectoDimensionamiento.created_at.desc()).all()
    else:
        proyectos = ProyectoDimensionamiento.query.filter_by(
            usuario_id=identity
        ).filter(
            ProyectoDimensionamiento.deleted_at.is_(None)
        ).order_by(ProyectoDimensionamiento.created_at.desc()).all()

    return jsonify({"proyectos": [p.to_dict() for p in proyectos]}), 200


@calculos_bp.get("/proyectos/<int:proyecto_id>")
@jwt_required()
def detalle_proyecto(proyecto_id: int):
    """
    Detalle y resultados de un proyecto guardado.
    ---
    tags:
      - calculos / proyectos
    summary: Obtener proyecto
    description: Retorna la información y simulaciones mensuales de un proyecto por ID.
    parameters:
      - in: path
        name: proyecto_id
        schema:
          type: integer
        required: true
        description: ID del proyecto
    responses:
      '200':
        description: Proyecto obtenido
        content:
          application/json:
            schema:
              type: object
      '403':
        description: No pertenece al usuario
      '404':
        description: Proyecto borrado o inexistente
    """
    identity = int(get_jwt_identity())
    claims = get_jwt()

    proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
    if not proyecto or proyecto.deleted_at:
        return jsonify({"error": "Proyecto no encontrado"}), 404

    if proyecto.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Sin permisos"}), 403

    resultados = [r.to_dict() for r in proyecto.resultados]
    return jsonify({**proyecto.to_dict(), "resultados_mensuales": resultados}), 200
