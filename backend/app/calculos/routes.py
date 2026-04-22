"""
Rutas del módulo de cálculo — SIGRIEGO.

Expone el motor de dimensionamiento fotovoltaico vía API REST.
Integra los tres paradigmas (DOC1 SCC-1019):
  • Funcional : calculos.engine — funciones puras + serie_mensual (generador)
  • Lógico    : calculos.selector — resolución SLD sobre catálogo de componentes
  • OO/REST   : este Blueprint — encapsula acceso a datos y respuesta JSON

Endpoints:
  POST /api/calculos/dimensionar          — pipeline completo de dimensionamiento
  GET  /api/calculos/catalogo/bombas      — lista bombas activas del catálogo
  GET  /api/calculos/catalogo/paneles     — lista paneles solares activos
  GET  /api/calculos/catalogo/controladores — lista controladores activos
  GET  /api/calculos/proyectos            — proyectos guardados del usuario
  POST /api/calculos/proyectos/<id>/guardar — persiste resultado en BD
"""
from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required

from app import db
from app.calculos.engine import calcular_proyecto_completo
from app.calculos.models import DatoReferenciaMensual, ProyectoDimensionamiento, ResultadoCalculo
from app.calculos.selector import seleccionar_componentes
from app.catalogo.models import Bomba, Controlador, PanelSolar
from app.common.decorators import NIVEL_ADMIN
from app.parcelas.models import Parcela

calculos_bp = Blueprint("calculos", __name__)


# ─────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────

def _datos_mensuales_parcela(municipio_id: int | None) -> list[dict]:
    """
    Recupera los 12 registros mensuales de referencia para un municipio.
    Si no hay datos por municipio, usa los valores globales (municipio_id NULL).
    """
    registros = (
        DatoReferenciaMensual.query
        .filter_by(municipio_id=municipio_id)
        .order_by(DatoReferenciaMensual.mes)
        .all()
    )
    if not registros:
        registros = (
            DatoReferenciaMensual.query
            .filter_by(municipio_id=None)
            .order_by(DatoReferenciaMensual.mes)
            .all()
        )
    return [
        {
            "mes": r.mes,
            "nombre": r.nombre_mes,
            # DatoReferenciaMensual guarda irradiancia_hsp directamente
            "hsp": float(r.irradiancia_hsp or 5.0),
            # deficit_equiv_mm es el déficit equivalente en mm/día → usamos como evaporacion proxy
            "evaporacion_mm": float(r.deficit_equiv_mm or 5.0),
            "dias": 30,
        }
        for r in registros
    ]


def _catalogo_to_dict_list(query_result) -> list[dict]:
    """Convierte lista de modelos SQLAlchemy a lista de dicts para el selector."""
    return [obj.to_dict() for obj in query_result]


# ─────────────────────────────────────────────────────────────
# POST /api/calculos/dimensionar
# ─────────────────────────────────────────────────────────────

@calculos_bp.post("/dimensionar")
@jwt_required()
def dimensionar():
    """
    Pipeline completo de dimensionamiento fotovoltaico.

    Body JSON:
        parcela_id      (int, requerido) — parcela a dimensionar
        kc              (float, requerido) — coeficiente de cultivo
        altura_total_m  (float, requerido) — CDT: nivel freático + altura descarga (m)
        eficiencia_bomba (float, opcional, default=0.70)
        eficiencia_riego (float, opcional, default=0.85)
        guardar         (bool,  opcional, default=false) — persiste en BD

    Response 200:
        {
          "parcela": {...},
          "parametros": {...},
          "proyecto": {
            "area_ha", "deficit_max_m3_dia", "potencia_hidraulica_w",
            "potencia_fv_kwp", "hsp_promedio",
            "resultados_mensuales": [...]
          },
          "seleccion": {
            "bomba", "panel", "controlador",
            "num_paneles", "costo_estimado_mxn"
          }
        }
    """
    data = request.get_json(silent=True) or {}
    identity = int(get_jwt_identity())
    claims = get_jwt()

    # ── Validación de entrada ─────────────────────────────────
    parcela_id = data.get("parcela_id")
    kc = data.get("kc")
    altura_total_m = data.get("altura_total_m")

    if not all([parcela_id, kc, altura_total_m]):
        return jsonify({"error": "parcela_id, kc y altura_total_m son requeridos"}), 400

    try:
        kc = float(kc)
        altura_total_m = float(altura_total_m)
    except (TypeError, ValueError):
        return jsonify({"error": "kc y altura_total_m deben ser numéricos"}), 400

    if not (0.1 <= kc <= 2.0):
        return jsonify({"error": "kc debe estar entre 0.1 y 2.0"}), 400
    if altura_total_m <= 0:
        return jsonify({"error": "altura_total_m debe ser positivo"}), 400

    eficiencia_bomba = float(data.get("eficiencia_bomba", 0.70))
    eficiencia_riego = float(data.get("eficiencia_riego", 0.85))
    guardar = bool(data.get("guardar", False))

    # ── Verificar acceso a la parcela ─────────────────────────
    parcela = db.session.get(Parcela, parcela_id)
    if not parcela:
        return jsonify({"error": "Parcela no encontrada"}), 404

    if parcela.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Sin permisos sobre esta parcela"}), 403

    area_ha = float(parcela.area_m2 / 10_000) if parcela.area_m2 else 0.5

    # ── Datos climáticos mensuales ────────────────────────────
    datos_mensuales = _datos_mensuales_parcela(parcela.municipio_id)
    if not datos_mensuales:
        return jsonify({"error": "Sin datos climáticos de referencia para este municipio"}), 422

    # ── Paradigma Funcional: pipeline de cálculo ──────────────
    resultado_proyecto = calcular_proyecto_completo(
        datos_mensuales=datos_mensuales,
        kc=kc,
        area_ha=area_ha,
        altura_total_m=altura_total_m,
        eficiencia_bomba=eficiencia_bomba,
        eficiencia_riego=eficiencia_riego,
    )

    # ── Paradigma Lógico: selección de componentes ────────────
    bombas = _catalogo_to_dict_list(Bomba.query.filter_by(activo=True).all())
    paneles = _catalogo_to_dict_list(PanelSolar.query.filter_by(activo=True).all())
    controladores = _catalogo_to_dict_list(Controlador.query.filter_by(activo=True).all())

    seleccion = seleccionar_componentes(
        bombas=bombas,
        paneles=paneles,
        controladores=controladores,
        potencia_hidraulica_w=resultado_proyecto["potencia_hidraulica_w"],
        potencia_fv_kwp=resultado_proyecto["potencia_fv_kwp"],
    )

    # ── Persistir en BD si se solicitó ───────────────────────
    proyecto_id = None
    if guardar:
        proyecto = ProyectoDimensionamiento(
            parcela_id=parcela_id,
            usuario_id=identity,
            nombre_proyecto=data.get("nombre_proyecto"),
            metodo_demanda="referencia",
            area_ha=area_ha,
            deficit_m3_dia=resultado_proyecto.get("deficit_max_m3_dia"),
            cdt_m=altura_total_m,
            potencia_hidraulica_w=resultado_proyecto.get("potencia_hidraulica_w"),
            potencia_fv_kwp=resultado_proyecto.get("potencia_fv_kwp"),
            hsp_promedio=resultado_proyecto.get("hsp_promedio"),
            num_paneles=seleccion.get("num_paneles"),
            bomba_id=seleccion["bomba"]["id"] if seleccion.get("bomba") else None,
            panel_id=seleccion["panel"]["id"] if seleccion.get("panel") else None,
            controlador_id=seleccion["controlador"]["id"] if seleccion.get("controlador") else None,
            costo_total_mxn=seleccion.get("costo_estimado_mxn"),
            estado_proyecto="calculado",
        )
        db.session.add(proyecto)
        db.session.flush()
        proyecto_id = proyecto.id

        for r in resultado_proyecto.get("resultados_mensuales", []):
            resultado_mes = ResultadoCalculo(
                proyecto_id=proyecto_id,
                mes=r["mes"],
                eto_mm_dia=r["eto_mm_dia"],
                deficit_hidrico_m3=r["demanda_m3"],
                energia_requerida_kwh=r["energia_req_kwh"],
                energia_disponible_kwh=r["energia_disp_kwh"],
                balance_energetico=r["balance_kwh"],
            )
            db.session.add(resultado_mes)

        db.session.commit()

    return jsonify({
        "parcela": parcela.to_dict(),
        "parametros": {
            "kc": kc,
            "area_ha": area_ha,
            "altura_total_m": altura_total_m,
            "eficiencia_bomba": eficiencia_bomba,
            "eficiencia_riego": eficiencia_riego,
        },
        "proyecto": resultado_proyecto,
        "seleccion": seleccion,
        "proyecto_id": proyecto_id,
    }), 200


# ─────────────────────────────────────────────────────────────
# GET /api/calculos/catalogo/*  — consulta del catálogo
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/catalogo/bombas")
@jwt_required()
def listar_bombas():
    bombas = Bomba.query.filter_by(activo=True).order_by(Bomba.precio_mxn).all()
    return jsonify({"bombas": [b.to_dict() for b in bombas]}), 200


@calculos_bp.get("/catalogo/paneles")
@jwt_required()
def listar_paneles():
    paneles = PanelSolar.query.filter_by(activo=True).order_by(PanelSolar.potencia_w).all()
    return jsonify({"paneles": [p.to_dict() for p in paneles]}), 200


@calculos_bp.get("/catalogo/controladores")
@jwt_required()
def listar_controladores():
    ctrl = Controlador.query.filter_by(activo=True).order_by(Controlador.precio_mxn).all()
    return jsonify({"controladores": [c.to_dict() for c in ctrl]}), 200


@calculos_bp.get("/catalogo/tuberias")
@jwt_required()
def listar_tuberias():
    from app.catalogo.models import Tuberia
    tubs = Tuberia.query.filter_by(activo=True).order_by(Tuberia.diametro_mm).all()
    return jsonify({"tuberias": [t.to_dict() for t in tubs]}), 200


# ─────────────────────────────────────────────────────────────
# GET /api/calculos/proyectos  — proyectos del usuario
# ─────────────────────────────────────────────────────────────

@calculos_bp.get("/proyectos")
@jwt_required()
def listar_proyectos():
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
    identity = int(get_jwt_identity())
    claims = get_jwt()

    proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
    if not proyecto or proyecto.deleted_at:
        return jsonify({"error": "Proyecto no encontrado"}), 404

    if proyecto.usuario_id != identity and claims.get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Sin permisos"}), 403

    resultados = [r.to_dict() for r in proyecto.resultados]
    return jsonify({**proyecto.to_dict(), "resultados_mensuales": resultados}), 200
