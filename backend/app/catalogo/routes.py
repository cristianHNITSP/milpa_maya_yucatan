"""Rutas REST del catálogo (Bomba/PanelSolar/Controlador) para el panel de
administración de la app Ionic — admin Y técnico (mismo criterio que
/api/auth/admin/usuarios). Reemplaza al panel Flask-Admin para esto:
técnico ya no entra a /admin (Flask) en absoluto, el catálogo se
administra desde aquí.

Ciclo de vida de cada recurso — mismo patrón en los 3, y el mismo que
Usuario/Parcela/Proyecto (ver auth/routes.py, gis/routes.py,
calculos/routes.py):
  GET    /<recurso>                  — lista (?eliminados=1 invierte el filtro)
  POST   /<recurso>                  — crear
  PATCH  /<recurso>/<id>             — editar (nunca toca deleted_at)
  DELETE /<recurso>/<id>             — soft delete (deleted_at = ahora)
  POST   /<recurso>/<id>/restaurar   — deleted_at = None
  DELETE /<recurso>/<id>/permanente  — hard delete real; exige que ya
                                        esté soft-eliminado
"""
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from app import db
from app.catalogo.models import (
    Bomba, PanelSolar, Controlador, EnlaceProducto,
    enlaces_de, enlaces_por_producto,
)
from app.catalogo.schemas import (
    BombaCreateSchema, BombaUpdateSchema,
    PanelSolarCreateSchema, PanelSolarUpdateSchema,
    ControladorCreateSchema, ControladorUpdateSchema,
    EnlaceCreateSchema, EnlaceUpdateSchema,
)
from app.common.audit import log_accion
from app.common.decorators import investigador_required

catalogo_bp = Blueprint("catalogo", __name__)

_bomba_create = BombaCreateSchema()
_bomba_update = BombaUpdateSchema()
_panel_create = PanelSolarCreateSchema()
_panel_update = PanelSolarUpdateSchema()
_ctrl_create = ControladorCreateSchema()
_ctrl_update = ControladorUpdateSchema()
_enlace_create = EnlaceCreateSchema()
_enlace_update = EnlaceUpdateSchema()


def _query_lista(Modelo):
    """?eliminados=1 invierte el filtro — es la vista de "Eliminados",
    la misma consulta con deleted_at IS NOT NULL en vez de IS NULL. No es
    una tabla ni un log aparte (eso es Auditoría, algo distinto)."""
    eliminados = request.args.get("eliminados") == "1"
    query = Modelo.query
    if eliminados:
        query = query.filter(Modelo.deleted_at.isnot(None))
    else:
        query = query.filter(Modelo.deleted_at.is_(None))
    return query


def _serializar(tipo_producto: str, filas: list) -> list[dict]:
    """`to_dict()` de una lista con sus enlaces de compra ya cargados de
    UNA sola consulta — si no, cada fila dispararía su propio SELECT sobre
    enlace_producto (N+1) solo para pintar la comparación de precios."""
    porproducto = enlaces_por_producto(tipo_producto, [f.id for f in filas])
    return [f.to_dict(enlaces=porproducto.get(f.id, [])) for f in filas]


def _dejar_un_solo_principal(tipo_producto: str, producto_id: int, enlace_id: int):
    """`principal` es "el enlace oficial de este producto", así que solo
    puede haber uno: marcar otro apaga el anterior en vez de dejar dos
    compitiendo (que haría impredecible cuál se muestra primero)."""
    EnlaceProducto.query.filter(
        EnlaceProducto.tipo_producto == tipo_producto,
        EnlaceProducto.producto_id == producto_id,
        EnlaceProducto.id != enlace_id,
        EnlaceProducto.principal.is_(True),
    ).update({"principal": False}, synchronize_session=False)


def _sincronizar_precio(tipo_producto: str, producto):
    """El `precio_mxn` del producto pasa a ser un DERIVADO: el más barato
    de sus enlaces activos con precio.

    Se mantiene la columna (en vez de calcularla siempre al vuelo) porque
    el dimensionador ordena y compara por ella en SQL
    (calculos/brain.py) — dejarla desincronizada haría que recomiende por
    un precio que ya nadie cobra. Si NINGÚN enlace tiene precio, no se
    toca: puede ser un precio capturado a mano que sigue siendo válido.
    """
    precios = [
        e.precio_mxn for e in enlaces_de(tipo_producto, producto.id)
        if e.precio_mxn is not None
    ]
    if precios:
        producto.precio_mxn = min(precios)


# ─────────────────────────────────────────────────────────────
# Bombas
# ─────────────────────────────────────────────────────────────

@catalogo_bp.get("/bombas")
@jwt_required()
@investigador_required
def listar_bombas():
    bombas = _query_lista(Bomba).order_by(Bomba.marca, Bomba.modelo).all()
    return jsonify({"bombas": _serializar("bomba", bombas)}), 200


@catalogo_bp.post("/bombas")
@jwt_required()
@investigador_required
def crear_bomba():
    data = request.get_json(silent=True) or {}
    errors = _bomba_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if Bomba.query.filter_by(clave=data["clave"]).first():
        return jsonify({"error": "Ya existe una bomba con esa clave"}), 409

    bomba = Bomba(**data)
    db.session.add(bomba)
    db.session.flush()
    log_accion(
        accion="CATALOGO_BOMBA_CREAR", tabla_afectada="catalogo.bomba",
        registro_id=bomba.id, usuario_id=int(get_jwt_identity()),
        datos_despues=bomba.to_dict(),
    )
    db.session.commit()
    return jsonify({"bomba": bomba.to_dict()}), 201


@catalogo_bp.patch("/bombas/<int:bomba_id>")
@jwt_required()
@investigador_required
def editar_bomba(bomba_id: int):
    bomba = db.session.get(Bomba, bomba_id)
    if not bomba:
        return jsonify({"error": "Bomba no encontrada"}), 404
    data = request.get_json(silent=True) or {}
    errors = _bomba_update.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if "clave" in data and data["clave"] != bomba.clave:
        if Bomba.query.filter_by(clave=data["clave"]).first():
            return jsonify({"error": "Ya existe una bomba con esa clave"}), 409

    antes = bomba.to_dict()
    for campo, valor in data.items():
        setattr(bomba, campo, valor)
    log_accion(
        accion="CATALOGO_BOMBA_EDITAR", tabla_afectada="catalogo.bomba",
        registro_id=bomba.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=bomba.to_dict(),
    )
    db.session.commit()
    return jsonify({"bomba": bomba.to_dict()}), 200


@catalogo_bp.delete("/bombas/<int:bomba_id>")
@jwt_required()
@investigador_required
def eliminar_bomba(bomba_id: int):
    bomba = db.session.get(Bomba, bomba_id)
    if not bomba or bomba.deleted_at is not None:
        return jsonify({"error": "Bomba no encontrada"}), 404
    bomba.deleted_at = datetime.now(timezone.utc)
    log_accion(
        accion="CATALOGO_BOMBA_BAJA", tabla_afectada="catalogo.bomba",
        registro_id=bomba.id, usuario_id=int(get_jwt_identity()),
    )
    db.session.commit()
    return jsonify({"message": "Bomba eliminada"}), 200


@catalogo_bp.post("/bombas/<int:bomba_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_bomba(bomba_id: int):
    bomba = db.session.get(Bomba, bomba_id)
    if not bomba:
        return jsonify({"error": "Bomba no encontrada"}), 404
    if bomba.deleted_at is None:
        return jsonify({"error": "Esta bomba no está eliminada"}), 400
    bomba.deleted_at = None
    log_accion(
        accion="CATALOGO_BOMBA_RESTAURAR", tabla_afectada="catalogo.bomba",
        registro_id=bomba.id, usuario_id=int(get_jwt_identity()),
    )
    db.session.commit()
    return jsonify({"bomba": bomba.to_dict()}), 200


@catalogo_bp.delete("/bombas/<int:bomba_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_bomba_permanente(bomba_id: int):
    bomba = db.session.get(Bomba, bomba_id)
    if not bomba:
        return jsonify({"error": "Bomba no encontrada"}), 404
    if bomba.deleted_at is None:
        return jsonify({"error": "Primero hay que eliminarla (soft delete) antes de purgarla"}), 400
    log_accion(
        accion="CATALOGO_BOMBA_BAJA_PERMANENTE", tabla_afectada="catalogo.bomba",
        registro_id=bomba.id, usuario_id=int(get_jwt_identity()),
        datos_antes=bomba.to_dict(),
    )
    # Los enlaces de compra son hijos del producto y NO tienen FK real
    # (la llave es polimórfica), así que Postgres no los borra en
    # cascada: se limpian aquí o quedan huérfanos apuntando a un id
    # que ya no existe — y ese id se puede reusar en un alta futura.
    EnlaceProducto.query.filter_by(tipo_producto="bomba", producto_id=bomba.id).delete()
    db.session.delete(bomba)
    db.session.commit()
    return jsonify({"message": "Bomba eliminada permanentemente"}), 200


# ─────────────────────────────────────────────────────────────
# Paneles solares
# ─────────────────────────────────────────────────────────────

@catalogo_bp.get("/paneles")
@jwt_required()
@investigador_required
def listar_paneles_admin():
    paneles = _query_lista(PanelSolar).order_by(PanelSolar.marca, PanelSolar.modelo).all()
    return jsonify({"paneles": _serializar("panel_solar", paneles)}), 200


@catalogo_bp.post("/paneles")
@jwt_required()
@investigador_required
def crear_panel():
    data = request.get_json(silent=True) or {}
    errors = _panel_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if PanelSolar.query.filter_by(modelo=data["modelo"]).first():
        return jsonify({"error": "Ya existe un panel con ese modelo"}), 409

    panel = PanelSolar(**data)
    db.session.add(panel)
    db.session.flush()
    log_accion(
        accion="CATALOGO_PANEL_CREAR", tabla_afectada="catalogo.panel_solar",
        registro_id=panel.id, usuario_id=int(get_jwt_identity()),
        datos_despues=panel.to_dict(),
    )
    db.session.commit()
    return jsonify({"panel": panel.to_dict()}), 201


@catalogo_bp.patch("/paneles/<int:panel_id>")
@jwt_required()
@investigador_required
def editar_panel(panel_id: int):
    panel = db.session.get(PanelSolar, panel_id)
    if not panel:
        return jsonify({"error": "Panel no encontrado"}), 404
    data = request.get_json(silent=True) or {}
    errors = _panel_update.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if "modelo" in data and data["modelo"] != panel.modelo:
        if PanelSolar.query.filter_by(modelo=data["modelo"]).first():
            return jsonify({"error": "Ya existe un panel con ese modelo"}), 409

    antes = panel.to_dict()
    for campo, valor in data.items():
        setattr(panel, campo, valor)
    log_accion(
        accion="CATALOGO_PANEL_EDITAR", tabla_afectada="catalogo.panel_solar",
        registro_id=panel.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=panel.to_dict(),
    )
    db.session.commit()
    return jsonify({"panel": panel.to_dict()}), 200


@catalogo_bp.delete("/paneles/<int:panel_id>")
@jwt_required()
@investigador_required
def eliminar_panel(panel_id: int):
    panel = db.session.get(PanelSolar, panel_id)
    if not panel or panel.deleted_at is not None:
        return jsonify({"error": "Panel no encontrado"}), 404
    panel.deleted_at = datetime.now(timezone.utc)
    log_accion(
        accion="CATALOGO_PANEL_BAJA", tabla_afectada="catalogo.panel_solar",
        registro_id=panel.id, usuario_id=int(get_jwt_identity()),
    )
    db.session.commit()
    return jsonify({"message": "Panel eliminado"}), 200


@catalogo_bp.post("/paneles/<int:panel_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_panel(panel_id: int):
    panel = db.session.get(PanelSolar, panel_id)
    if not panel:
        return jsonify({"error": "Panel no encontrado"}), 404
    if panel.deleted_at is None:
        return jsonify({"error": "Este panel no está eliminado"}), 400
    panel.deleted_at = None
    log_accion(
        accion="CATALOGO_PANEL_RESTAURAR", tabla_afectada="catalogo.panel_solar",
        registro_id=panel.id, usuario_id=int(get_jwt_identity()),
    )
    db.session.commit()
    return jsonify({"panel": panel.to_dict()}), 200


@catalogo_bp.delete("/paneles/<int:panel_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_panel_permanente(panel_id: int):
    panel = db.session.get(PanelSolar, panel_id)
    if not panel:
        return jsonify({"error": "Panel no encontrado"}), 404
    if panel.deleted_at is None:
        return jsonify({"error": "Primero hay que eliminarlo (soft delete) antes de purgarlo"}), 400
    log_accion(
        accion="CATALOGO_PANEL_BAJA_PERMANENTE", tabla_afectada="catalogo.panel_solar",
        registro_id=panel.id, usuario_id=int(get_jwt_identity()),
        datos_antes=panel.to_dict(),
    )
    # Los enlaces de compra son hijos del producto y NO tienen FK real
    # (la llave es polimórfica), así que Postgres no los borra en
    # cascada: se limpian aquí o quedan huérfanos apuntando a un id
    # que ya no existe — y ese id se puede reusar en un alta futura.
    EnlaceProducto.query.filter_by(tipo_producto="panel_solar", producto_id=panel.id).delete()
    db.session.delete(panel)
    db.session.commit()
    return jsonify({"message": "Panel eliminado permanentemente"}), 200


# ─────────────────────────────────────────────────────────────
# Controladores
# ─────────────────────────────────────────────────────────────

@catalogo_bp.get("/controladores")
@jwt_required()
@investigador_required
def listar_controladores_admin():
    ctrl = _query_lista(Controlador).order_by(Controlador.marca, Controlador.modelo).all()
    return jsonify({"controladores": _serializar("controlador", ctrl)}), 200


@catalogo_bp.post("/controladores")
@jwt_required()
@investigador_required
def crear_controlador():
    data = request.get_json(silent=True) or {}
    errors = _ctrl_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if Controlador.query.filter_by(modelo=data["modelo"]).first():
        return jsonify({"error": "Ya existe un controlador con ese modelo"}), 409

    ctrl = Controlador(**data)
    db.session.add(ctrl)
    db.session.flush()
    log_accion(
        accion="CATALOGO_CONTROLADOR_CREAR", tabla_afectada="catalogo.controlador",
        registro_id=ctrl.id, usuario_id=int(get_jwt_identity()),
        datos_despues=ctrl.to_dict(),
    )
    db.session.commit()
    return jsonify({"controlador": ctrl.to_dict()}), 201


@catalogo_bp.patch("/controladores/<int:controlador_id>")
@jwt_required()
@investigador_required
def editar_controlador(controlador_id: int):
    ctrl = db.session.get(Controlador, controlador_id)
    if not ctrl:
        return jsonify({"error": "Controlador no encontrado"}), 404
    data = request.get_json(silent=True) or {}
    errors = _ctrl_update.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if "modelo" in data and data["modelo"] != ctrl.modelo:
        if Controlador.query.filter_by(modelo=data["modelo"]).first():
            return jsonify({"error": "Ya existe un controlador con ese modelo"}), 409

    antes = ctrl.to_dict()
    for campo, valor in data.items():
        setattr(ctrl, campo, valor)
    log_accion(
        accion="CATALOGO_CONTROLADOR_EDITAR", tabla_afectada="catalogo.controlador",
        registro_id=ctrl.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=ctrl.to_dict(),
    )
    db.session.commit()
    return jsonify({"controlador": ctrl.to_dict()}), 200


@catalogo_bp.delete("/controladores/<int:controlador_id>")
@jwt_required()
@investigador_required
def eliminar_controlador(controlador_id: int):
    ctrl = db.session.get(Controlador, controlador_id)
    if not ctrl or ctrl.deleted_at is not None:
        return jsonify({"error": "Controlador no encontrado"}), 404
    ctrl.deleted_at = datetime.now(timezone.utc)
    log_accion(
        accion="CATALOGO_CONTROLADOR_BAJA", tabla_afectada="catalogo.controlador",
        registro_id=ctrl.id, usuario_id=int(get_jwt_identity()),
    )
    db.session.commit()
    return jsonify({"message": "Controlador eliminado"}), 200


@catalogo_bp.post("/controladores/<int:controlador_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_controlador(controlador_id: int):
    ctrl = db.session.get(Controlador, controlador_id)
    if not ctrl:
        return jsonify({"error": "Controlador no encontrado"}), 404
    if ctrl.deleted_at is None:
        return jsonify({"error": "Este controlador no está eliminado"}), 400
    ctrl.deleted_at = None
    log_accion(
        accion="CATALOGO_CONTROLADOR_RESTAURAR", tabla_afectada="catalogo.controlador",
        registro_id=ctrl.id, usuario_id=int(get_jwt_identity()),
    )
    db.session.commit()
    return jsonify({"controlador": ctrl.to_dict()}), 200


@catalogo_bp.delete("/controladores/<int:controlador_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_controlador_permanente(controlador_id: int):
    ctrl = db.session.get(Controlador, controlador_id)
    if not ctrl:
        return jsonify({"error": "Controlador no encontrado"}), 404
    if ctrl.deleted_at is None:
        return jsonify({"error": "Primero hay que eliminarlo (soft delete) antes de purgarlo"}), 400
    log_accion(
        accion="CATALOGO_CONTROLADOR_BAJA_PERMANENTE", tabla_afectada="catalogo.controlador",
        registro_id=ctrl.id, usuario_id=int(get_jwt_identity()),
        datos_antes=ctrl.to_dict(),
    )
    # Los enlaces de compra son hijos del producto y NO tienen FK real
    # (la llave es polimórfica), así que Postgres no los borra en
    # cascada: se limpian aquí o quedan huérfanos apuntando a un id
    # que ya no existe — y ese id se puede reusar en un alta futura.
    EnlaceProducto.query.filter_by(tipo_producto="controlador", producto_id=ctrl.id).delete()
    db.session.delete(ctrl)
    db.session.commit()
    return jsonify({"message": "Controlador eliminado permanentemente"}), 200


# ─────────────────────────────────────────────────────────────
# Enlaces de compra — varios por producto
# ─────────────────────────────────────────────────────────────
#
# Rutas anidadas bajo el producto (`/<recurso>/<id>/enlaces`) y no un
# `/enlaces` suelto: un enlace no existe por su cuenta, siempre es "dónde
# comprar ESTE producto". El par polimórfico (tipo_producto, producto_id)
# lo resuelve `_RECURSOS` a partir del segmento de la URL, sin repetir tres
# veces el mismo bloque de rutas.
_RECURSOS = {
    "bombas": ("bomba", Bomba),
    "paneles": ("panel_solar", PanelSolar),
    "controladores": ("controlador", Controlador),
}


def _resolver_producto(recurso: str, producto_id: int):
    """(tipo_producto, producto) o (None, None) si no existe / está eliminado."""
    if recurso not in _RECURSOS:
        return None, None
    tipo, Modelo = _RECURSOS[recurso]
    producto = db.session.get(Modelo, producto_id)
    if not producto or producto.deleted_at is not None:
        return tipo, None
    return tipo, producto


@catalogo_bp.get("/<recurso>/<int:producto_id>/enlaces")
@jwt_required()
@investigador_required
def listar_enlaces(recurso: str, producto_id: int):
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404
    return jsonify({"enlaces": [e.to_dict() for e in enlaces_de(tipo, producto_id)]}), 200


@catalogo_bp.post("/<recurso>/<int:producto_id>/enlaces")
@jwt_required()
@investigador_required
def crear_enlace(recurso: str, producto_id: int):
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404

    data = request.get_json(silent=True) or {}
    errors = _enlace_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    enlace = EnlaceProducto(tipo_producto=tipo, producto_id=producto_id, **data)
    db.session.add(enlace)
    db.session.flush()
    if enlace.principal:
        _dejar_un_solo_principal(tipo, producto_id, enlace.id)
    _sincronizar_precio(tipo, producto)
    log_accion(
        accion="CATALOGO_ENLACE_CREAR", tabla_afectada="catalogo.enlace_producto",
        registro_id=enlace.id, usuario_id=int(get_jwt_identity()),
        datos_despues=enlace.to_dict(),
    )
    db.session.commit()
    return jsonify({"enlace": enlace.to_dict()}), 201


@catalogo_bp.patch("/<recurso>/<int:producto_id>/enlaces/<int:enlace_id>")
@jwt_required()
@investigador_required
def editar_enlace(recurso: str, producto_id: int, enlace_id: int):
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404
    enlace = db.session.get(EnlaceProducto, enlace_id)
    # Se comprueba que el enlace sea REALMENTE de este producto: sin esto,
    # un id de otro producto pasaría el `db.session.get` y se editaría el
    # enlace equivocado desde una URL que parece correcta.
    if not enlace or enlace.tipo_producto != tipo or enlace.producto_id != producto_id:
        return jsonify({"error": "Enlace no encontrado"}), 404

    data = request.get_json(silent=True) or {}
    errors = _enlace_update.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    antes = enlace.to_dict()
    for campo, valor in data.items():
        setattr(enlace, campo, valor)
    if enlace.principal:
        _dejar_un_solo_principal(tipo, producto_id, enlace.id)
    _sincronizar_precio(tipo, producto)
    log_accion(
        accion="CATALOGO_ENLACE_EDITAR", tabla_afectada="catalogo.enlace_producto",
        registro_id=enlace.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=enlace.to_dict(),
    )
    db.session.commit()
    return jsonify({"enlace": enlace.to_dict()}), 200


@catalogo_bp.delete("/<recurso>/<int:producto_id>/enlaces/<int:enlace_id>")
@jwt_required()
@investigador_required
def eliminar_enlace(recurso: str, producto_id: int, enlace_id: int):
    # Aquí SÍ es un borrado real de una vez, sin el paso intermedio de
    # soft delete que llevan los productos: un enlace es un dato de
    # contacto, no un registro con historia propia — y su historial de
    # precios vive en `historial_precio`, que no se toca.
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404
    enlace = db.session.get(EnlaceProducto, enlace_id)
    if not enlace or enlace.tipo_producto != tipo or enlace.producto_id != producto_id:
        return jsonify({"error": "Enlace no encontrado"}), 404

    log_accion(
        accion="CATALOGO_ENLACE_BAJA", tabla_afectada="catalogo.enlace_producto",
        registro_id=enlace.id, usuario_id=int(get_jwt_identity()),
        datos_antes=enlace.to_dict(),
    )
    db.session.delete(enlace)
    db.session.flush()
    _sincronizar_precio(tipo, producto)
    db.session.commit()
    return jsonify({"message": "Enlace eliminado"}), 200
