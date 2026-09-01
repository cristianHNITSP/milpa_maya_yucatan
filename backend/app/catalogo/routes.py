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
from marshmallow import ValidationError
from flask_jwt_extended import get_jwt_identity, jwt_required

from app import db
from app.catalogo.models import (
    HistorialPrecio,
    Bomba, PanelSolar, Controlador, Tuberia, EnlaceProducto, ProductoCandidato,
    enlaces_de, enlaces_por_producto, guardar_version, restaurar_version,
    VersionProducto,
)
from app.catalogo.schemas import (
    BombaCreateSchema, BombaUpdateSchema,
    PanelSolarCreateSchema, PanelSolarUpdateSchema,
    ControladorCreateSchema, ControladorUpdateSchema,
    TuberiaCreateSchema, TuberiaUpdateSchema,
    EnlaceCreateSchema, EnlaceUpdateSchema,
)
from app.common.audit import log_accion
from app.common.decorators import investigador_required
from app.common.masivo import ErrorFila, ejecutar_masivo, ids_del_cuerpo
from app.common.paginacion import paginar

catalogo_bp = Blueprint("catalogo", __name__)

_bomba_create = BombaCreateSchema()
_bomba_update = BombaUpdateSchema()
_panel_create = PanelSolarCreateSchema()
_panel_update = PanelSolarUpdateSchema()
_ctrl_create = ControladorCreateSchema()
_ctrl_update = ControladorUpdateSchema()
_tub_create = TuberiaCreateSchema()
_tub_update = TuberiaUpdateSchema()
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


def _snapshot_historial(enlace, origen: str) -> None:
    """Guarda en `historial_precio` cómo estaba el enlace en este momento.

    Existe por una pérdida real: se borró un enlace y no quedó forma de
    consultar qué descuento tenía. La auditoría lo salvó esa vez porque la
    ruta guardaba `datos_antes`, pero la auditoría es el registro de quién
    hizo qué, no un mecanismo de recuperación — depender de ella para
    recobrar datos es depender de la suerte.

    Se llama al CREAR, al EDITAR y al dar de BAJA. Se llama siempre y no
    solo cuando cambia el precio: "el descuento se quitó" es exactamente el
    dato que hacía falta y no se estaba guardando, y un cambio a NULL no se
    distingue de "no cambió nada" si solo se mira el precio.
    """
    db.session.add(HistorialPrecio(
        tipo_producto=enlace.tipo_producto,
        producto_id=enlace.producto_id,
        enlace_id=enlace.id,
        tienda=enlace.tienda,
        url=enlace.url,
        precio_mxn=enlace.precio_mxn,
        precio_anterior_mxn=enlace.descuento_precio_antes_mxn,
        descuento_detectado=enlace.descuento_pct is not None,
        descuento_pct=enlace.descuento_pct,
        descuento_vigente_hasta=enlace.descuento_vigente_hasta,
        # `metodo_extraccion` describe CÓMO se obtuvo el precio; en una
        # captura de una persona no hay extracción, y por eso queda en None
        # en vez de inventar un método.
        metodo_extraccion=None,
        origen=origen,
        exito=True,
    ))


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


def _dar_de_baja_producto(
    Modelo, tipo_producto: str, item_id: int, *,
    accion: str, tabla: str, no_encontrado: str, actor_id: int,
) -> None:
    """Soft delete de una fila de catálogo (bomba/panel/controlador/
    tubería): archiva la versión actual antes de tocar nada y marca
    `deleted_at`. Las cuatro comparten esta MISMA regla letra por letra, así
    que vive en un solo sitio y no en cuatro copias — la usan tanto el
    endpoint por-id de cada producto como su borrado MASIVO (ver
    `common/masivo.py`)."""
    item = db.session.get(Modelo, item_id)
    if not item or item.deleted_at is not None:
        raise ErrorFila(no_encontrado, 404)
    guardar_version(tipo_producto, item, motivo="baja", usuario_id=actor_id)
    item.deleted_at = datetime.now(timezone.utc)
    log_accion(accion=accion, tabla_afectada=tabla, registro_id=item.id, usuario_id=actor_id)


def _restaurar_producto(
    Modelo, item_id: int, *, accion: str, tabla: str, no_encontrado: str, no_eliminado: str, actor_id: int,
) -> None:
    """`deleted_at = None`. Un solo cuerpo para los cuatro productos,
    compartido entre el endpoint por-id y el restaurado masivo."""
    item = db.session.get(Modelo, item_id)
    if not item:
        raise ErrorFila(no_encontrado, 404)
    if item.deleted_at is None:
        raise ErrorFila(no_eliminado, 400)
    item.deleted_at = None
    log_accion(accion=accion, tabla_afectada=tabla, registro_id=item.id, usuario_id=actor_id)


def _purgar_producto(
    Modelo, tipo_producto: str, item_id: int, *,
    accion: str, tabla: str, no_encontrado: str, falta_baja: str, actor_id: int,
) -> None:
    """Hard delete real de una fila de catálogo — exige que ya esté
    soft-eliminada. Mismo motivo que `_dar_de_baja_producto`: un solo
    cuerpo para los cuatro productos, compartido entre el endpoint por-id y
    el borrado masivo."""
    item = db.session.get(Modelo, item_id)
    if not item:
        raise ErrorFila(no_encontrado, 404)
    if item.deleted_at is None:
        raise ErrorFila(falta_baja, 400)
    log_accion(
        accion=accion, tabla_afectada=tabla, registro_id=item.id, usuario_id=actor_id,
        datos_antes=item.to_dict(),
    )
    # Los enlaces de compra son hijos del producto y NO tienen FK real (la
    # llave es polimórfica), así que Postgres no los borra en cascada: se
    # limpian aquí o quedan huérfanos apuntando a un id que ya no existe —
    # y ese id se puede reusar en un alta futura.
    EnlaceProducto.query.filter_by(tipo_producto=tipo_producto, producto_id=item.id).delete()
    db.session.delete(item)


# ─────────────────────────────────────────────────────────────
# Bombas
# ─────────────────────────────────────────────────────────────

@catalogo_bp.get("/bombas")
@jwt_required()
@investigador_required
def listar_bombas():
    bombas, meta = paginar(_query_lista(Bomba).order_by(Bomba.marca, Bomba.modelo))
    return jsonify({"bombas": _serializar("bomba", bombas), "meta": meta}), 200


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

    # Instantánea ANTES de tocar nada: es el estado al que se puede volver.
    # No estaba, y por eso una edición equivocada sobre un producto del
    # catálogo era irreversible — el mismo agujero que costó un enlace.
    guardar_version("bomba", bomba, motivo="edicion",
                    usuario_id=int(get_jwt_identity()))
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
    try:
        _dar_de_baja_producto(
            Bomba, "bomba", bomba_id,
            accion="CATALOGO_BOMBA_BAJA", tabla="catalogo.bomba",
            no_encontrado="Bomba no encontrada", actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Bomba eliminada"}), 200


@catalogo_bp.post("/bombas/eliminar-varios")
@jwt_required()
@investigador_required
def eliminar_bombas_varias():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _dar_de_baja_producto(
        Bomba, "bomba", i,
        accion="CATALOGO_BOMBA_BAJA", tabla="catalogo.bomba",
        no_encontrado="Bomba no encontrada", actor_id=actor_id,
    ))
    return jsonify(resultado), 200


@catalogo_bp.post("/bombas/<int:bomba_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_bomba(bomba_id: int):
    try:
        _restaurar_producto(
            Bomba, bomba_id,
            accion="CATALOGO_BOMBA_RESTAURAR", tabla="catalogo.bomba",
            no_encontrado="Bomba no encontrada", no_eliminado="Esta bomba no está eliminada",
            actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"bomba": db.session.get(Bomba, bomba_id).to_dict()}), 200


@catalogo_bp.post("/bombas/restaurar-varios")
@jwt_required()
@investigador_required
def restaurar_bombas_varias():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _restaurar_producto(
        Bomba, i,
        accion="CATALOGO_BOMBA_RESTAURAR", tabla="catalogo.bomba",
        no_encontrado="Bomba no encontrada", no_eliminado="Esta bomba no está eliminada",
        actor_id=actor_id,
    ))
    return jsonify(resultado), 200


@catalogo_bp.delete("/bombas/<int:bomba_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_bomba_permanente(bomba_id: int):
    try:
        _purgar_producto(
            Bomba, "bomba", bomba_id,
            accion="CATALOGO_BOMBA_BAJA_PERMANENTE", tabla="catalogo.bomba",
            no_encontrado="Bomba no encontrada",
            falta_baja="Primero hay que eliminarla (soft delete) antes de purgarla",
            actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Bomba eliminada permanentemente"}), 200


@catalogo_bp.post("/bombas/eliminar-varios/permanente")
@jwt_required()
@investigador_required
def eliminar_bombas_permanente_varias():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _purgar_producto(
        Bomba, "bomba", i,
        accion="CATALOGO_BOMBA_BAJA_PERMANENTE", tabla="catalogo.bomba",
        no_encontrado="Bomba no encontrada",
        falta_baja="Primero hay que eliminarla (soft delete) antes de purgarla",
        actor_id=actor_id,
    ))
    return jsonify(resultado), 200


# ─────────────────────────────────────────────────────────────
# Paneles solares
# ─────────────────────────────────────────────────────────────

@catalogo_bp.get("/paneles")
@jwt_required()
@investigador_required
def listar_paneles_admin():
    paneles, meta = paginar(_query_lista(PanelSolar).order_by(PanelSolar.marca, PanelSolar.modelo))
    return jsonify({"paneles": _serializar("panel_solar", paneles), "meta": meta}), 200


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

    # Instantánea ANTES de tocar nada: es el estado al que se puede volver.
    # No estaba, y por eso una edición equivocada sobre un producto del
    # catálogo era irreversible — el mismo agujero que costó un enlace.
    guardar_version("panel_solar", panel, motivo="edicion",
                    usuario_id=int(get_jwt_identity()))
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
    try:
        _dar_de_baja_producto(
            PanelSolar, "panel_solar", panel_id,
            accion="CATALOGO_PANEL_BAJA", tabla="catalogo.panel_solar",
            no_encontrado="Panel no encontrado", actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Panel eliminado"}), 200


@catalogo_bp.post("/paneles/eliminar-varios")
@jwt_required()
@investigador_required
def eliminar_paneles_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _dar_de_baja_producto(
        PanelSolar, "panel_solar", i,
        accion="CATALOGO_PANEL_BAJA", tabla="catalogo.panel_solar",
        no_encontrado="Panel no encontrado", actor_id=actor_id,
    ))
    return jsonify(resultado), 200


@catalogo_bp.post("/paneles/<int:panel_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_panel(panel_id: int):
    try:
        _restaurar_producto(
            PanelSolar, panel_id,
            accion="CATALOGO_PANEL_RESTAURAR", tabla="catalogo.panel_solar",
            no_encontrado="Panel no encontrado", no_eliminado="Este panel no está eliminado",
            actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"panel": db.session.get(PanelSolar, panel_id).to_dict()}), 200


@catalogo_bp.post("/paneles/restaurar-varios")
@jwt_required()
@investigador_required
def restaurar_paneles_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _restaurar_producto(
        PanelSolar, i,
        accion="CATALOGO_PANEL_RESTAURAR", tabla="catalogo.panel_solar",
        no_encontrado="Panel no encontrado", no_eliminado="Este panel no está eliminado",
        actor_id=actor_id,
    ))
    return jsonify(resultado), 200


@catalogo_bp.delete("/paneles/<int:panel_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_panel_permanente(panel_id: int):
    try:
        _purgar_producto(
            PanelSolar, "panel_solar", panel_id,
            accion="CATALOGO_PANEL_BAJA_PERMANENTE", tabla="catalogo.panel_solar",
            no_encontrado="Panel no encontrado",
            falta_baja="Primero hay que eliminarlo (soft delete) antes de purgarlo",
            actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Panel eliminado permanentemente"}), 200


@catalogo_bp.post("/paneles/eliminar-varios/permanente")
@jwt_required()
@investigador_required
def eliminar_paneles_permanente_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _purgar_producto(
        PanelSolar, "panel_solar", i,
        accion="CATALOGO_PANEL_BAJA_PERMANENTE", tabla="catalogo.panel_solar",
        no_encontrado="Panel no encontrado",
        falta_baja="Primero hay que eliminarlo (soft delete) antes de purgarlo",
        actor_id=actor_id,
    ))
    return jsonify(resultado), 200


# ─────────────────────────────────────────────────────────────
# Controladores
# ─────────────────────────────────────────────────────────────

@catalogo_bp.get("/controladores")
@jwt_required()
@investigador_required
def listar_controladores_admin():
    ctrl, meta = paginar(_query_lista(Controlador).order_by(Controlador.marca, Controlador.modelo))
    return jsonify({"controladores": _serializar("controlador", ctrl), "meta": meta}), 200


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

    # Instantánea ANTES de tocar nada: es el estado al que se puede volver.
    # No estaba, y por eso una edición equivocada sobre un producto del
    # catálogo era irreversible — el mismo agujero que costó un enlace.
    guardar_version("controlador", ctrl, motivo="edicion",
                    usuario_id=int(get_jwt_identity()))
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
    try:
        _dar_de_baja_producto(
            Controlador, "controlador", controlador_id,
            accion="CATALOGO_CONTROLADOR_BAJA", tabla="catalogo.controlador",
            no_encontrado="Controlador no encontrado", actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Controlador eliminado"}), 200


@catalogo_bp.post("/controladores/eliminar-varios")
@jwt_required()
@investigador_required
def eliminar_controladores_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _dar_de_baja_producto(
        Controlador, "controlador", i,
        accion="CATALOGO_CONTROLADOR_BAJA", tabla="catalogo.controlador",
        no_encontrado="Controlador no encontrado", actor_id=actor_id,
    ))
    return jsonify(resultado), 200


@catalogo_bp.post("/controladores/<int:controlador_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_controlador(controlador_id: int):
    try:
        _restaurar_producto(
            Controlador, controlador_id,
            accion="CATALOGO_CONTROLADOR_RESTAURAR", tabla="catalogo.controlador",
            no_encontrado="Controlador no encontrado", no_eliminado="Este controlador no está eliminado",
            actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"controlador": db.session.get(Controlador, controlador_id).to_dict()}), 200


@catalogo_bp.post("/controladores/restaurar-varios")
@jwt_required()
@investigador_required
def restaurar_controladores_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _restaurar_producto(
        Controlador, i,
        accion="CATALOGO_CONTROLADOR_RESTAURAR", tabla="catalogo.controlador",
        no_encontrado="Controlador no encontrado", no_eliminado="Este controlador no está eliminado",
        actor_id=actor_id,
    ))
    return jsonify(resultado), 200


@catalogo_bp.delete("/controladores/<int:controlador_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_controlador_permanente(controlador_id: int):
    try:
        _purgar_producto(
            Controlador, "controlador", controlador_id,
            accion="CATALOGO_CONTROLADOR_BAJA_PERMANENTE", tabla="catalogo.controlador",
            no_encontrado="Controlador no encontrado",
            falta_baja="Primero hay que eliminarlo (soft delete) antes de purgarlo",
            actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Controlador eliminado permanentemente"}), 200


@catalogo_bp.post("/controladores/eliminar-varios/permanente")
@jwt_required()
@investigador_required
def eliminar_controladores_permanente_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _purgar_producto(
        Controlador, "controlador", i,
        accion="CATALOGO_CONTROLADOR_BAJA_PERMANENTE", tabla="catalogo.controlador",
        no_encontrado="Controlador no encontrado",
        falta_baja="Primero hay que eliminarlo (soft delete) antes de purgarlo",
        actor_id=actor_id,
    ))
    return jsonify(resultado), 200


# ─────────────────────────────────────────────────────────────
# Tuberías
#
# Mismo juego que los demás productos. La diferencia está en lo que NO
# tiene: no hay campo de caudal. El caudal de una tubería no es un dato
# suyo — sale del diámetro interior y de la velocidad que se acepte, y
# eso lo decide el escenario del cálculo, no el catálogo. Guardarlo aquí
# sería congelar una decisión en un lugar donde parece un hecho.
# ─────────────────────────────────────────────────────────────

@catalogo_bp.get("/tuberias")
@jwt_required()
@investigador_required
def listar_tuberias_admin():
    filas, meta = paginar(
        _query_lista(Tuberia).order_by(Tuberia.material, Tuberia.diametro_interior_mm))
    return jsonify({"tuberias": _serializar("tuberia", filas), "meta": meta}), 200


@catalogo_bp.post("/tuberias")
@jwt_required()
@investigador_required
def crear_tuberia():
    data = request.get_json(silent=True) or {}
    errors = _tub_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if Tuberia.query.filter_by(modelo=data["modelo"]).first():
        return jsonify({"error": "Ya existe una tubería con ese modelo"}), 409

    tub = Tuberia(**data)
    db.session.add(tub)
    db.session.flush()
    log_accion(
        accion="CATALOGO_TUBERIA_CREAR", tabla_afectada="catalogo.tuberia",
        registro_id=tub.id, usuario_id=int(get_jwt_identity()),
        datos_despues=tub.to_dict(),
    )
    db.session.commit()
    return jsonify({"tuberia": tub.to_dict()}), 201


@catalogo_bp.patch("/tuberias/<int:tuberia_id>")
@jwt_required()
@investigador_required
def editar_tuberia(tuberia_id: int):
    tub = db.session.get(Tuberia, tuberia_id)
    if not tub:
        return jsonify({"error": "Tubería no encontrada"}), 404
    data = request.get_json(silent=True) or {}
    errors = _tub_update.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if "modelo" in data and data["modelo"] != tub.modelo:
        if Tuberia.query.filter_by(modelo=data["modelo"]).first():
            return jsonify({"error": "Ya existe una tubería con ese modelo"}), 409

    guardar_version("tuberia", tub, motivo="edicion",
                    usuario_id=int(get_jwt_identity()))
    antes = tub.to_dict()
    for campo, valor in data.items():
        setattr(tub, campo, valor)
    log_accion(
        accion="CATALOGO_TUBERIA_EDITAR", tabla_afectada="catalogo.tuberia",
        registro_id=tub.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=tub.to_dict(),
    )
    db.session.commit()
    return jsonify({"tuberia": tub.to_dict()}), 200


@catalogo_bp.delete("/tuberias/<int:tuberia_id>")
@jwt_required()
@investigador_required
def eliminar_tuberia(tuberia_id: int):
    try:
        _dar_de_baja_producto(
            Tuberia, "tuberia", tuberia_id,
            accion="CATALOGO_TUBERIA_BAJA", tabla="catalogo.tuberia",
            no_encontrado="Tubería no encontrada", actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Tubería eliminada"}), 200


@catalogo_bp.post("/tuberias/eliminar-varios")
@jwt_required()
@investigador_required
def eliminar_tuberias_varias():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _dar_de_baja_producto(
        Tuberia, "tuberia", i,
        accion="CATALOGO_TUBERIA_BAJA", tabla="catalogo.tuberia",
        no_encontrado="Tubería no encontrada", actor_id=actor_id,
    ))
    return jsonify(resultado), 200


@catalogo_bp.post("/tuberias/<int:tuberia_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_tuberia(tuberia_id: int):
    try:
        _restaurar_producto(
            Tuberia, tuberia_id,
            accion="CATALOGO_TUBERIA_RESTAURAR", tabla="catalogo.tuberia",
            no_encontrado="Tubería no encontrada", no_eliminado="Esta tubería no está eliminada",
            actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"tuberia": db.session.get(Tuberia, tuberia_id).to_dict()}), 200


@catalogo_bp.post("/tuberias/restaurar-varios")
@jwt_required()
@investigador_required
def restaurar_tuberias_varias():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _restaurar_producto(
        Tuberia, i,
        accion="CATALOGO_TUBERIA_RESTAURAR", tabla="catalogo.tuberia",
        no_encontrado="Tubería no encontrada", no_eliminado="Esta tubería no está eliminada",
        actor_id=actor_id,
    ))
    return jsonify(resultado), 200


@catalogo_bp.delete("/tuberias/<int:tuberia_id>/permanente")
@jwt_required()
@investigador_required
def purgar_tuberia(tuberia_id: int):
    try:
        _purgar_producto(
            Tuberia, "tuberia", tuberia_id,
            accion="CATALOGO_TUBERIA_BAJA_PERMANENTE", tabla="catalogo.tuberia",
            no_encontrado="Tubería no encontrada",
            falta_baja="Primero hay que eliminarla (soft delete) antes de purgarla",
            actor_id=int(get_jwt_identity()),
        )
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Tubería eliminada permanentemente"}), 200


@catalogo_bp.post("/tuberias/eliminar-varios/permanente")
@jwt_required()
@investigador_required
def purgar_tuberias_varias():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    resultado = ejecutar_masivo(ids, lambda i: _purgar_producto(
        Tuberia, "tuberia", i,
        accion="CATALOGO_TUBERIA_BAJA_PERMANENTE", tabla="catalogo.tuberia",
        no_encontrado="Tubería no encontrada",
        falta_baja="Primero hay que eliminarla (soft delete) antes de purgarla",
        actor_id=actor_id,
    ))
    return jsonify(resultado), 200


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
    "tuberias": ("tuberia", Tuberia),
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


# ═══════════════════════════════════════════════════════════════════════════
# Versiones de un producto
# ═══════════════════════════════════════════════════════════════════════════
# La maquinaria (guardar_version/restaurar_version) llevaba tiempo escrita
# pero NADIE la llamaba desde el CRUD: solo un script de investigación. O
# sea que editar o dar de baja una bomba desde la app no dejaba nada a lo
# que volver, y las dos versiones que había en la base ni siquiera se
# podían consultar. Estas rutas cierran eso.


@catalogo_bp.get("/<recurso>/<int:producto_id>/versiones")
@jwt_required()
@investigador_required
def listar_versiones(recurso: str, producto_id: int):
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404

    filas = (VersionProducto.query
             .filter_by(tipo_producto=tipo, producto_id=producto_id)
             .order_by(VersionProducto.version.desc()))
    filas, meta = paginar(filas)
    return jsonify({"versiones": [{
        "version": v.version,
        "motivo": v.motivo,
        "detalle": v.detalle,
        "usuario_id": v.usuario_id,
        "creado_en": v.creado_en.isoformat() if v.creado_en else None,
        # El contenido completo va aparte: la lista se usa para ELEGIR una
        # versión, y mandar el objeto entero de cada una convertiría una
        # lista de 50 en varios cientos de KB.
        "datos": v.datos,
    } for v in filas], "meta": meta}), 200


@catalogo_bp.post("/<recurso>/<int:producto_id>/versiones/<int:version>/restaurar")
@jwt_required()
@investigador_required
def restaurar_version_producto(recurso: str, producto_id: int, version: int):
    """Devuelve el producto al estado de esa versión.

    `restaurar_version` archiva primero el estado ACTUAL (motivo
    'restauracion'), así que restaurar por error tampoco es definitivo —
    que es justo lo que le faltaba a todo esto.
    """
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404

    fila = VersionProducto.query.filter_by(
        tipo_producto=tipo, producto_id=producto_id, version=version,
    ).first()
    if fila is None:
        return jsonify({"error": "Versión no encontrada"}), 404

    antes = producto.to_dict(enlaces=[])
    restaurar_version(tipo, producto, fila, usuario_id=int(get_jwt_identity()))
    log_accion(
        accion="CATALOGO_VERSION_RESTAURAR", tabla_afectada=f"catalogo.{tipo}",
        registro_id=producto_id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=producto.to_dict(enlaces=[]),
    )
    db.session.commit()
    return jsonify({"producto": producto.to_dict()}), 200


@catalogo_bp.get("/<recurso>/<int:producto_id>/enlaces")
@jwt_required()
@investigador_required
def listar_enlaces(recurso: str, producto_id: int):
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404
    # ?eliminados=1 invierte el filtro: es la vista de "Eliminados", la
    # misma consulta al revés, no una tabla aparte.
    if request.args.get("eliminados") == "1":
        filas = (EnlaceProducto.query
                 .filter_by(tipo_producto=tipo, producto_id=producto_id)
                 .filter(EnlaceProducto.deleted_at.isnot(None))
                 .order_by(EnlaceProducto.deleted_at.desc()))
        filas, meta = paginar(filas)
        return jsonify({"enlaces": [e.to_dict() for e in filas], "meta": meta}), 200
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

    # `.load()` y NO `.validate()`. La diferencia parecía cosmética y no lo
    # era: `.validate()` solo revisa la forma y devuelve el dict TAL CUAL
    # llegó, así que `descuento_vigente_hasta` entraba como la cadena
    # "2026-12-31" y se asignaba así al modelo. Al construir la respuesta,
    # `descuento_vigente()` comparaba esa cadena con `date.today()` y
    # reventaba con TypeError — o sea que registrar un descuento con fecha
    # de vencimiento devolvía un 500 y nunca llegaba a guardarse. Eso
    # explica que ningún enlace de la base tuviera vigencia.
    # `.load()` valida Y convierte.
    data = request.get_json(silent=True) or {}
    try:
        data = _enlace_create.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400

    enlace = EnlaceProducto(tipo_producto=tipo, producto_id=producto_id, **data)
    db.session.add(enlace)
    db.session.flush()
    if enlace.principal:
        _dejar_un_solo_principal(tipo, producto_id, enlace.id)
    _sincronizar_precio(tipo, producto)
    _snapshot_historial(enlace, "manual")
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

    # `.load()` por lo mismo que en crear_enlace (ver allí). Ninguno de los
    # dos esquemas declara `load_default`, así que un campo que no venga en
    # el cuerpo sigue sin aparecer en el resultado: la edición parcial no
    # pisa lo que no se mandó.
    data = request.get_json(silent=True) or {}
    try:
        data = _enlace_update.load(data)
    except ValidationError as err:
        return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400

    antes = enlace.to_dict()
    for campo, valor in data.items():
        setattr(enlace, campo, valor)
    if enlace.principal:
        _dejar_un_solo_principal(tipo, producto_id, enlace.id)
    _sincronizar_precio(tipo, producto)
    _snapshot_historial(enlace, "manual")
    log_accion(
        accion="CATALOGO_ENLACE_EDITAR", tabla_afectada="catalogo.enlace_producto",
        registro_id=enlace.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=enlace.to_dict(),
    )
    db.session.commit()
    return jsonify({"enlace": enlace.to_dict()}), 200


def _enlace_del_producto(recurso: str, producto_id: int, enlace_id: int):
    """(tipo, producto, enlace, error). Comprueba que el enlace sea REALMENTE
    de este producto: sin eso, un id de otro producto pasaría el
    `db.session.get` y se actuaría sobre el enlace equivocado desde una URL
    que parece correcta."""
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return None, None, None, (jsonify({"error": "Recurso desconocido"}), 404)
    if producto is None:
        return None, None, None, (jsonify({"error": "Producto no encontrado"}), 404)
    enlace = db.session.get(EnlaceProducto, enlace_id)
    if not enlace or enlace.tipo_producto != tipo or enlace.producto_id != producto_id:
        return None, None, None, (jsonify({"error": "Enlace no encontrado"}), 404)
    return tipo, producto, enlace, None


@catalogo_bp.delete("/<recurso>/<int:producto_id>/enlaces/<int:enlace_id>")
@jwt_required()
@investigador_required
def eliminar_enlace(recurso: str, producto_id: int, enlace_id: int):
    """Baja REVERSIBLE del enlace.

    Antes esto borraba la fila de la base en el acto. Se perdió un enlace
    real así: sin confirmación previa, sin paso por "Eliminados" y sin
    forma de consultar el descuento que tenía. Se pudo reconstruir solo
    porque quedaba `datos_antes` en la auditoría — por suerte, no por
    diseño.

    El razonamiento que justificaba el borrado directo ("un enlace es un
    dato de contacto, no un registro con historia propia") era falso: el
    enlace es justamente donde viven el precio, el descuento, su vigencia
    y de dónde salió el dato. Es de lo que MÁS historia tiene del catálogo.
    """
    tipo, producto, enlace, error = _enlace_del_producto(recurso, producto_id, enlace_id)
    if error:
        return error
    if enlace.deleted_at is not None:
        return jsonify({"error": "El enlace ya estaba eliminado"}), 400

    # Instantánea ANTES de marcar la baja: es la última foto del enlace
    # con su descuento vigente, y es lo que se consulta después para ver
    # qué ofertas hubo.
    _snapshot_historial(enlace, "baja")
    enlace.deleted_at = datetime.now(timezone.utc)
    db.session.flush()
    _sincronizar_precio(tipo, producto)
    log_accion(
        accion="CATALOGO_ENLACE_BAJA", tabla_afectada="catalogo.enlace_producto",
        registro_id=enlace.id, usuario_id=int(get_jwt_identity()),
        datos_antes=enlace.to_dict(),
    )
    db.session.commit()
    return jsonify({"message": "Enlace eliminado. Se puede restaurar."}), 200


@catalogo_bp.post("/<recurso>/<int:producto_id>/enlaces/<int:enlace_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_enlace(recurso: str, producto_id: int, enlace_id: int):
    tipo, producto, enlace, error = _enlace_del_producto(recurso, producto_id, enlace_id)
    if error:
        return error
    if enlace.deleted_at is None:
        return jsonify({"error": "El enlace no estaba eliminado"}), 400

    enlace.deleted_at = None
    db.session.flush()
    _sincronizar_precio(tipo, producto)
    log_accion(
        accion="CATALOGO_ENLACE_RESTAURAR", tabla_afectada="catalogo.enlace_producto",
        registro_id=enlace.id, usuario_id=int(get_jwt_identity()),
        datos_despues=enlace.to_dict(),
    )
    db.session.commit()
    return jsonify({"enlace": enlace.to_dict()}), 200


@catalogo_bp.delete("/<recurso>/<int:producto_id>/enlaces/<int:enlace_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_enlace_permanente(recurso: str, producto_id: int, enlace_id: int):
    """Borrado definitivo. Exige que YA esté dado de baja.

    El 400 cuando no lo está no es burocracia: es lo que impide que un
    cliente equivocado —o una URL escrita a mano— salte el paso reversible
    y borre algo de una sola llamada, que es como se perdió el enlace que
    motivó todo esto.
    """
    tipo, producto, enlace, error = _enlace_del_producto(recurso, producto_id, enlace_id)
    if error:
        return error
    if enlace.deleted_at is None:
        return jsonify({
            "error": "Primero hay que eliminar el enlace; después se puede borrar para siempre.",
        }), 400

    log_accion(
        accion="CATALOGO_ENLACE_BAJA_PERMANENTE", tabla_afectada="catalogo.enlace_producto",
        registro_id=enlace.id, usuario_id=int(get_jwt_identity()),
        datos_antes=enlace.to_dict(),
    )
    # El historial NO se borra con él: la FK es ON DELETE SET NULL y cada
    # fila guarda su propia `tienda` y `url`, así que los descuentos que
    # tuvo este enlace se siguen pudiendo consultar.
    db.session.delete(enlace)
    db.session.flush()
    _sincronizar_precio(tipo, producto)
    db.session.commit()
    return jsonify({"message": "Enlace borrado para siempre"}), 200


@catalogo_bp.get("/<recurso>/<int:producto_id>/enlaces/historial")
@jwt_required()
@investigador_required
def historial_enlaces(recurso: str, producto_id: int):
    """Precios y descuentos que ha tenido este producto, más recientes
    primero. Incluye los de enlaces ya borrados — que es justo para lo que
    existe."""
    tipo, producto = _resolver_producto(recurso, producto_id)
    if tipo is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404

    filas = (HistorialPrecio.query
             .filter_by(tipo_producto=tipo, producto_id=producto_id)
             .order_by(HistorialPrecio.capturado_en.desc()))
    filas, meta = paginar(filas)
    return jsonify({"historial": [{
        "id": h.id,
        "enlace_id": h.enlace_id,
        "tienda": h.tienda,
        "url": h.url,
        "precio_mxn": float(h.precio_mxn) if h.precio_mxn is not None else None,
        "precio_anterior_mxn": float(h.precio_anterior_mxn) if h.precio_anterior_mxn is not None else None,
        "descuento_pct": float(h.descuento_pct) if h.descuento_pct is not None else None,
        "descuento_vigente_hasta": h.descuento_vigente_hasta.isoformat() if h.descuento_vigente_hasta else None,
        "origen": h.origen,
        "exito": h.exito,
        "capturado_en": h.capturado_en.isoformat(),
    } for h in filas], "meta": meta}), 200


# ═══════════════════════════════════════════════════════════════════════════
# Candidatos — lo que `descubrir_productos_candidatos` (app/tasks.py)
# encontró buscando en la web abierta, pendiente de que un técnico lo
# revise. Ver el docstring de ProductoCandidato (app/catalogo/models.py):
# nunca se promueve solo, siempre por una de estas dos rutas.
# ═══════════════════════════════════════════════════════════════════════════

_TIPO_A_RECURSO = {tipo: recurso for recurso, (tipo, _Modelo) in _RECURSOS.items()}

# (schema de alta, schema de edición) por tipo — los MISMOS que ya usa el
# CRUD normal de arriba: un candidato aprobado tiene que pasar la misma
# validación que un alta o edición hecha a mano, no una más floja.
_ESQUEMAS_POR_TIPO = {
    "bomba": (_bomba_create, _bomba_update),
    "panel_solar": (_panel_create, _panel_update),
    "controlador": (_ctrl_create, _ctrl_update),
    "tuberia": (_tub_create, _tub_update),
}


def _enlace_del_candidato(candidato: ProductoCandidato) -> dict:
    """Los datos que YA se saben del candidato, en forma de alta de
    EnlaceProducto — para no hacer que el técnico vuelva a escribir la
    tienda/URL/precio que el propio candidato ya trae."""
    return {
        "tienda": candidato.tienda or "Descubierto en la web",
        "url": candidato.url,
        "precio_mxn": candidato.precio_mxn,
        "principal": False,
        "activo": True,
        # 'rutina' y no 'manual': lo trajo el bot, no lo capturó una
        # persona a mano — mismo criterio que usa buscar_tiendas_catalogo
        # para sus propios hallazgos (ver EnlaceProducto.origen).
        "origen": "rutina",
    }


@catalogo_bp.get("/candidatos")
@jwt_required()
@investigador_required
def listar_candidatos():
    query = ProductoCandidato.query
    estado = request.args.get("estado", "pendiente")
    if estado in ("pendiente", "aprobado", "descartado"):
        query = query.filter_by(estado=estado)
    tipo_producto = request.args.get("tipo_producto")
    if tipo_producto in _ESQUEMAS_POR_TIPO:
        query = query.filter_by(tipo_producto=tipo_producto)
    query = query.order_by(ProductoCandidato.encontrado_en.desc())
    filas, meta = paginar(query)
    return jsonify({"candidatos": [c.to_dict() for c in filas], "meta": meta}), 200


@catalogo_bp.post("/candidatos/<int:candidato_id>/descartar")
@jwt_required()
@investigador_required
def descartar_candidato(candidato_id: int):
    candidato = db.session.get(ProductoCandidato, candidato_id)
    if not candidato:
        return jsonify({"error": "Candidato no encontrado"}), 404
    if candidato.estado != "pendiente":
        return jsonify({"error": f"Este candidato ya está '{candidato.estado}'"}), 409

    data = request.get_json(silent=True) or {}
    candidato.estado = "descartado"
    candidato.nota_revision = (data.get("nota") or "").strip()[:300] or None
    candidato.revisado_por = int(get_jwt_identity())
    candidato.revisado_en = datetime.now(timezone.utc)
    log_accion(
        accion="CATALOGO_CANDIDATO_DESCARTAR", tabla_afectada="catalogo.producto_candidato",
        registro_id=candidato.id, usuario_id=int(get_jwt_identity()),
        datos_despues=candidato.to_dict(),
    )
    db.session.commit()
    return jsonify({"candidato": candidato.to_dict()}), 200


@catalogo_bp.post("/candidatos/<int:candidato_id>/aprobar")
@jwt_required()
@investigador_required
def aprobar_candidato(candidato_id: int):
    """Dos modos, en `data["modo"]`:

      'nuevo'            — da de alta un producto NUEVO. `data["datos"]`
                            son los campos del alta (mismo schema que
                            POST /<recurso>), completados por el técnico a
                            partir de lo que el candidato trajo.
      'actualizar_ficha'  — el candidato es en realidad un producto que YA
                            existe (`producto_id`, o el sugerido en
                            `candidato.producto_relacionado_id` si no se
                            manda). `data["campos"]` son los que el
                            técnico decidió aplicar — no todo lo que se
                            haya detectado se aplica solo.

    En los dos casos se agrega además un EnlaceProducto con la tienda/URL/
    precio que ya traía el candidato: aprobar sin eso dejaría un producto
    sin ni una tienda de dónde comprarlo.
    """
    candidato = db.session.get(ProductoCandidato, candidato_id)
    if not candidato:
        return jsonify({"error": "Candidato no encontrado"}), 404
    if candidato.estado != "pendiente":
        return jsonify({"error": f"Este candidato ya está '{candidato.estado}'"}), 409

    esquemas = _ESQUEMAS_POR_TIPO.get(candidato.tipo_producto)
    if esquemas is None:
        return jsonify({"error": "Tipo de producto sin soporte"}), 400
    schema_alta, schema_edicion = esquemas
    recurso = _TIPO_A_RECURSO[candidato.tipo_producto]
    Modelo = _RECURSOS[recurso][1]

    data = request.get_json(silent=True) or {}
    modo = data.get("modo")
    actor_id = int(get_jwt_identity())

    if modo == "nuevo":
        try:
            datos = schema_alta.load(data.get("datos") or {})
        except ValidationError as err:
            return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
        if Modelo.query.filter_by(clave=datos.get("clave")).first():
            return jsonify({"error": "Ya existe un producto con esa clave"}), 409
        producto = Modelo(**datos)
        db.session.add(producto)
        db.session.flush()
        log_accion(
            accion=f"CATALOGO_{candidato.tipo_producto.upper()}_CREAR", tabla_afectada=f"catalogo.{candidato.tipo_producto}",
            registro_id=producto.id, usuario_id=actor_id,
            datos_despues=producto.to_dict(),
            detalle=f"Alta desde candidato #{candidato.id} ({candidato.url})",
        )

    elif modo == "actualizar_ficha":
        producto_id = data.get("producto_id") or candidato.producto_relacionado_id
        if not producto_id:
            return jsonify({"error": "Falta producto_id — este candidato no sugiere ninguno"}), 400
        producto = db.session.get(Modelo, producto_id)
        if not producto or producto.deleted_at is not None:
            return jsonify({"error": "Producto no encontrado"}), 404
        try:
            campos = schema_edicion.load(data.get("campos") or {}, partial=True)
        except ValidationError as err:
            return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
        # Instantánea ANTES de aplicar nada — mismo motivo que editar_bomba:
        # una ficha "actualizada" con datos de una página ajena tiene que
        # poder deshacerse si resulta que la página se equivocaba.
        guardar_version(candidato.tipo_producto, producto,
                        motivo="candidato_aprobado", usuario_id=actor_id,
                        detalle=f"Candidato #{candidato.id} ({candidato.url})")
        antes = producto.to_dict()
        for campo, valor in campos.items():
            setattr(producto, campo, valor)
        log_accion(
            accion=f"CATALOGO_{candidato.tipo_producto.upper()}_EDITAR", tabla_afectada=f"catalogo.{candidato.tipo_producto}",
            registro_id=producto.id, usuario_id=actor_id,
            datos_antes=antes, datos_despues=producto.to_dict(),
            detalle=f"Ficha actualizada desde candidato #{candidato.id} ({candidato.url})",
        )
    else:
        return jsonify({"error": "modo debe ser 'nuevo' o 'actualizar_ficha'"}), 400

    # El enlace de compra, en los dos modos — ver _enlace_del_candidato.
    # Si ya existiera un enlace con esa URL para este producto (candidato
    # re-encontrado tras haberlo aprobado antes de otra forma), no se
    # duplica.
    ya_existe = EnlaceProducto.query.filter_by(
        tipo_producto=candidato.tipo_producto, producto_id=producto.id, url=candidato.url,
    ).first()
    if not ya_existe:
        datos_enlace = _enlace_del_candidato(candidato)
        try:
            datos_enlace = _enlace_create.load(datos_enlace)
        except ValidationError as err:
            db.session.rollback()
            return jsonify({"error": "El enlace del candidato no es válido", "detalle": err.messages}), 400
        enlace = EnlaceProducto(tipo_producto=candidato.tipo_producto, producto_id=producto.id, **datos_enlace)
        db.session.add(enlace)
        db.session.flush()
        if enlace.principal:
            _dejar_un_solo_principal(candidato.tipo_producto, producto.id, enlace.id)
        _sincronizar_precio(candidato.tipo_producto, producto)
        _snapshot_historial(enlace, "rutina")

    candidato.estado = "aprobado"
    candidato.revisado_por = actor_id
    candidato.revisado_en = datetime.now(timezone.utc)
    candidato.nota_revision = (data.get("nota") or "").strip()[:300] or None
    db.session.commit()
    return jsonify({"producto": producto.to_dict(), "candidato": candidato.to_dict()}), 200
