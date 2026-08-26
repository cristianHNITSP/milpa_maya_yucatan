from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from marshmallow import ValidationError

from app import db
from app.parcelas.models import Cultivo, MetodoRiego
from app.parcelas.schemas import (
    CultivoCreateSchema, CultivoUpdateSchema,
    MetodoRiegoCreateSchema, MetodoRiegoUpdateSchema,
)
from app.common.audit import log_accion
from app.common.paginacion import paginar
from app.common.decorators import investigador_required
from app.common.error_handlers import safe_500

_cultivo_create = CultivoCreateSchema()
_cultivo_update = CultivoUpdateSchema()
_metodo_create = MetodoRiegoCreateSchema()
_metodo_update = MetodoRiegoUpdateSchema()

parcelas_bp = Blueprint("parcelas", __name__)


# ---------------------------------------------------------------------------
# Catálogos — sin auth: hasta un invitado trazando una parcela los necesita
# (el pintor de mecates y el selector de método de riego se pintan antes de
# que exista sesión, ver frontend/src/components/PintorMecates.jsx).
# ---------------------------------------------------------------------------

@parcelas_bp.get("/cultivos")
def listar_cultivos():
    """
    Catálogo de cultivos (Kc + color de chip).
    ---
    get:
      summary: Lista cultivos activos
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    try:
        # Sin `activo=True` fijo: la pantalla de administración necesita ver
        # también los retirados para poder reactivarlos. El pintor de mecates
        # no manda el parámetro y sigue recibiendo solo los activos.
        consulta = Cultivo.query
        if request.args.get("todos") != "1":
            consulta = consulta.filter_by(activo=True)
        cultivos, meta = paginar(consulta.order_by(Cultivo.nombre))
        return jsonify({"cultivos": [c.to_dict() for c in cultivos], "meta": meta}), 200
    except Exception:
        return safe_500("listar_cultivos")


@parcelas_bp.get("/metodos-riego")
def listar_metodos_riego():
    """
    Catálogo de métodos de riego (técnica + aprovechamiento).
    ---
    get:
      summary: Lista métodos de riego activos
      tags: [Parcelas]
      responses:
        '200':
          description: OK
    """
    try:
        consulta = MetodoRiego.query
        if request.args.get("todos") != "1":
            consulta = consulta.filter_by(activo=True)
        metodos, meta = paginar(consulta.order_by(MetodoRiego.nombre))
        return jsonify({"metodos_riego": [m.to_dict() for m in metodos], "meta": meta}), 200
    except Exception:
        return safe_500("listar_metodos_riego")


# ---------------------------------------------------------------------------
# Edición de los catálogos agronómicos
# ---------------------------------------------------------------------------
#
# El Kc del cultivo y el aprovechamiento/presión del método de riego son los
# datos que MÁS mueven el resultado del dimensionamiento, y hasta ahora solo
# se podían tocar por SQL o desde el panel de Flask, que es de admin. Quien
# los mantiene es el técnico, desde la app — igual que el resto del catálogo.
#
# `investigador_required` (admin y técnico), como el catálogo de equipos.
# NO hay borrado: se desactiva con `activo`. Un cultivo borrado dejaría
# parcelas apuntando a un id que ya no existe, y esas parcelas son de gente
# que las trazó.

@parcelas_bp.patch("/cultivos/<int:cultivo_id>")
@jwt_required()
@investigador_required
def editar_cultivo(cultivo_id: int):
    cultivo = db.session.get(Cultivo, cultivo_id)
    if cultivo is None:
        return jsonify({"error": "Cultivo no encontrado"}), 404

    data = request.get_json(silent=True) or {}
    try:
        data = _cultivo_update.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400

    antes = cultivo.to_dict()
    for campo, valor in data.items():
        setattr(cultivo, campo, valor)
    log_accion(
        accion="CULTIVO_EDITAR", tabla_afectada="parcelas.cultivo",
        registro_id=cultivo.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=cultivo.to_dict(),
    )
    db.session.commit()
    return jsonify({"cultivo": cultivo.to_dict()}), 200


@parcelas_bp.post("/cultivos")
@jwt_required()
@investigador_required
def crear_cultivo():
    data = request.get_json(silent=True) or {}
    try:
        data = _cultivo_create.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
    if Cultivo.query.filter_by(clave=data["clave"]).first():
        return jsonify({"error": "Ya existe un cultivo con esa clave"}), 409

    cultivo = Cultivo(**data)
    db.session.add(cultivo)
    db.session.flush()
    log_accion(accion="CULTIVO_CREAR", tabla_afectada="parcelas.cultivo",
               registro_id=cultivo.id, usuario_id=int(get_jwt_identity()),
               datos_despues=cultivo.to_dict())
    db.session.commit()
    return jsonify({"cultivo": cultivo.to_dict()}), 201


@parcelas_bp.patch("/metodos-riego/<int:metodo_id>")
@jwt_required()
@investigador_required
def editar_metodo_riego(metodo_id: int):
    metodo = db.session.get(MetodoRiego, metodo_id)
    if metodo is None:
        return jsonify({"error": "Método de riego no encontrado"}), 404

    data = request.get_json(silent=True) or {}
    try:
        data = _metodo_update.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400

    antes = metodo.to_dict()
    for campo, valor in data.items():
        setattr(metodo, campo, valor)
    log_accion(
        accion="METODO_RIEGO_EDITAR", tabla_afectada="parcelas.metodo_riego",
        registro_id=metodo.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=metodo.to_dict(),
    )
    db.session.commit()
    return jsonify({"metodo_riego": metodo.to_dict()}), 200


@parcelas_bp.post("/metodos-riego")
@jwt_required()
@investigador_required
def crear_metodo_riego():
    data = request.get_json(silent=True) or {}
    try:
        data = _metodo_create.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
    if MetodoRiego.query.filter_by(clave=data["clave"]).first():
        return jsonify({"error": "Ya existe un método con esa clave"}), 409

    metodo = MetodoRiego(**data)
    db.session.add(metodo)
    db.session.flush()
    log_accion(accion="METODO_RIEGO_CREAR", tabla_afectada="parcelas.metodo_riego",
               registro_id=metodo.id, usuario_id=int(get_jwt_identity()),
               datos_despues=metodo.to_dict())
    db.session.commit()
    return jsonify({"metodo_riego": metodo.to_dict()}), 201
