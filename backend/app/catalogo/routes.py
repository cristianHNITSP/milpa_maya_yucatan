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
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from urllib.parse import urlparse

import sqlalchemy as sa
from flask import Blueprint, current_app, jsonify, request
from marshmallow import ValidationError
from flask_jwt_extended import get_jwt_identity, jwt_required

from app import db
from app.catalogo.models import (
    HistorialPrecio,
    Bomba, PanelSolar, Controlador, Tuberia, EnlaceProducto, ProductoCandidato,
    enlace_en_pesos, enlaces_de, enlaces_por_producto, precios_confiables, candidatos_pendientes_por_producto,
    guardar_version, restaurar_version,
    VersionProducto, CandidatoEvento, registrar_evento_candidato,
    CandidatoDocumento, FormaAprendida,
)
from app.catalogo.schemas import (
    BombaCreateSchema, BombaUpdateSchema,
    PanelSolarCreateSchema, PanelSolarUpdateSchema,
    ControladorCreateSchema, ControladorUpdateSchema,
    TuberiaCreateSchema, TuberiaUpdateSchema, PuntoCurvaSchema,
    EnlaceCreateSchema, EnlaceUpdateSchema,
)
from app.catalogo.duplicados import posibles_duplicados
from app.common.audit import log_accion
from app.common.candado import tomar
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
    return _entre_fechas(query, Modelo.created_at)


def _entre_fechas(query, columna):
    """`?desde=` (inclusivo) y `?hasta=` (exclusivo), ISO 8601. Un valor mal
    formado se ignora: es un filtro de cortesía, no un dato crítico."""
    for nombre, op in (("desde", "__ge__"), ("hasta", "__lt__")):
        texto = request.args.get(nombre)
        corte = _fecha_iso_o_none(texto) if texto else None
        if corte is not None:
            query = query.filter(getattr(columna, op)(corte))
    return query


ZONA_CALENDARIO = ZoneInfo("America/Merida")


def _celdas_por_hora(query, columna):
    """Conteo por (día, hora) LOCALES de Mérida de `columna`, de los últimos
    `?dias=` (1..90, por omisión 30) días locales incluido hoy. Solo las
    celdas con n > 0, agrupadas en SQL. Ignora desde/hasta de la query: la
    ventana la fija `dias`."""
    dias = min(max(request.args.get("dias", 30, type=int) or 30, 1), 90)
    hoy = datetime.now(ZONA_CALENDARIO).replace(hour=0, minute=0, second=0, microsecond=0)
    desde = hoy - timedelta(days=dias - 1)
    hasta = hoy + timedelta(days=1)
    local = sa.func.timezone("America/Merida", columna)
    dia = sa.cast(local, sa.Date)
    hora = sa.extract("hour", local)
    filas = (query.order_by(None)
             .filter(columna >= desde, columna < hasta)
             .with_entities(dia, hora, sa.func.count())
             .group_by(dia, hora).order_by(dia, hora).all())
    celdas = [{"dia": d.isoformat(), "hora": int(h), "n": n} for d, h, n in filas]
    return jsonify({"desde": desde.isoformat(), "hasta": hasta.isoformat(),
                    "celdas": celdas, "total": sum(c["n"] for c in celdas)}), 200


def _serializar(tipo_producto: str, filas: list) -> list[dict]:
    """`to_dict()` de una lista con sus enlaces de compra y su conteo de
    candidatos pendientes ya cargados de UNA sola consulta cada uno — si
    no, cada fila dispararía su propio SELECT (N+1) solo para pintar la
    comparación de precios / el chip de "por aprobar"."""
    ids = [f.id for f in filas]
    porproducto = enlaces_por_producto(tipo_producto, ids)
    pendientes = candidatos_pendientes_por_producto(tipo_producto, ids)
    return [
        f.to_dict(enlaces=porproducto.get(f.id, []), candidatos_pendientes=pendientes.get(f.id, 0))
        for f in filas
    ]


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
    # Solo los que CONSTAN en pesos: un enlace en dólares tiene el número
    # sin convertir en `precio_mxn`, y por ser el más chico ganaba este
    # `min` y se publicaba como precio del producto. Ver `enlace_en_pesos`
    # en catalogo/models.py.
    # Y sin fichas de otra página ni lecturas atípicas: ver
    # `precios_confiables` en catalogo/models.py.
    precios = precios_confiables(enlaces_de(tipo_producto, producto.id))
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
    est, err_est = _separar_estimados(data, "bomba", int(get_jwt_identity()))
    if err_est:
        return err_est
    errors = _bomba_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if Bomba.query.filter_by(clave=data["clave"]).first():
        return jsonify({"error": "Ya existe una bomba con esa clave"}), 409

    bomba = Bomba(**data, estimados=est)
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
    est, err_est = _separar_estimados(data, "bomba", int(get_jwt_identity()))
    if err_est:
        return err_est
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
    bomba.estimados = _estimados_tras(bomba.estimados, data, est)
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
    est, err_est = _separar_estimados(data, "panel_solar", int(get_jwt_identity()))
    if err_est:
        return err_est
    errors = _panel_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if PanelSolar.query.filter_by(modelo=data["modelo"]).first():
        return jsonify({"error": "Ya existe un panel con ese modelo"}), 409

    panel = PanelSolar(**data, estimados=est)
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
    est, err_est = _separar_estimados(data, "panel_solar", int(get_jwt_identity()))
    if err_est:
        return err_est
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
    panel.estimados = _estimados_tras(panel.estimados, data, est)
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
    est, err_est = _separar_estimados(data, "controlador", int(get_jwt_identity()))
    if err_est:
        return err_est
    errors = _ctrl_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if Controlador.query.filter_by(modelo=data["modelo"]).first():
        return jsonify({"error": "Ya existe un controlador con ese modelo"}), 409

    ctrl = Controlador(**data, estimados=est)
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
    est, err_est = _separar_estimados(data, "controlador", int(get_jwt_identity()))
    if err_est:
        return err_est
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
    ctrl.estimados = _estimados_tras(ctrl.estimados, data, est)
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

# Los 7 valores reales de `Tuberia.material` (ck_tuberia_material en
# models.py) — de ahí sale el filtro de abajo. No son solo tubos: la tabla
# también guarda mangueras, cinta de goteo, aspersores y estructura de
# montaje, que es justo por lo que "Tuberías" como nombre del recurso se
# quedó corto (ver el renombre a "Accesorios" en el frontend).
MATERIALES_TUBERIA = ("pvc", "pead", "poliducto", "manguera", "cinta_goteo",
                      "aspersor", "estructura")


@catalogo_bp.get("/tuberias")
@jwt_required()
@investigador_required
def listar_tuberias_admin():
    query = _query_lista(Tuberia)
    # Filtro por material — server-side y paginado, no recortado en
    # memoria: con el catálogo creciendo, filtrar del lado del cliente
    # solo vería los diez de la página actual (mismo criterio que el
    # filtro de Candidatos, ver listar_candidatos más abajo).
    material = request.args.get("material", "").strip().lower()
    if material in MATERIALES_TUBERIA:
        query = query.filter(Tuberia.material == material)
    filas, meta = paginar(
        query.order_by(Tuberia.material, Tuberia.diametro_interior_mm))
    return jsonify({"tuberias": _serializar("tuberia", filas), "meta": meta}), 200


def _normalizar_curva(data: dict) -> None:
    """La tabla de la ficha ya validada, como NÚMEROS y ordenada por presión.

    `validate` acepta "40" como número pero no lo convierte, y lo que no se
    convierte llega tal cual al JSONB: el motor compararía textos. Una tabla
    vacía es lo mismo que no tenerla."""
    if "curva_operacion" in data:
        filas = PuntoCurvaSchema(many=True).load(data["curva_operacion"] or [])
        data["curva_operacion"] = sorted(filas, key=lambda f: f["presion_m"]) or None


@catalogo_bp.post("/tuberias")
@jwt_required()
@investigador_required
def crear_tuberia():
    data = request.get_json(silent=True) or {}
    est, err_est = _separar_estimados(data, "tuberia", int(get_jwt_identity()))
    if err_est:
        return err_est
    errors = _tub_create.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if Tuberia.query.filter_by(modelo=data["modelo"]).first():
        return jsonify({"error": "Ya existe una tubería con ese modelo"}), 409

    _normalizar_curva(data)
    tub = Tuberia(**data, estimados=est)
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
    est, err_est = _separar_estimados(data, "tuberia", int(get_jwt_identity()))
    if err_est:
        return err_est
    errors = _tub_update.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400
    if "modelo" in data and data["modelo"] != tub.modelo:
        if Tuberia.query.filter_by(modelo=data["modelo"]).first():
            return jsonify({"error": "Ya existe una tubería con ese modelo"}), 409

    _normalizar_curva(data)
    guardar_version("tuberia", tub, motivo="edicion",
                    usuario_id=int(get_jwt_identity()))
    antes = tub.to_dict()
    tub.estimados = _estimados_tras(tub.estimados, data, est)
    for campo, valor in data.items():
        setattr(tub, campo, valor)
    # La misma regla del alta, sobre el resultado de la edición: un gotero
    # o aspersor no puede quedar ACTIVO sin su presión de operación (ni
    # activándolo, ni borrándole la presión). Sin esto el dimensionador lo
    # apartaría en silencio.
    if tub.material in ("cinta_goteo", "aspersor") and tub.activo and tub.presion_operacion_m is None:
        db.session.rollback()
        return jsonify({"error": "Un gotero o aspersor activo necesita su presión de operación (m.c.a.) de la ficha.",
                        "detalle": {"presion_operacion_m": ["obligatoria con el emisor activo"]}}), 400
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
# ── Datos estimados ──────────────────────────────────────────────────────
# `estimados` = {campo: {valor, metodo, n, por, en}}. El valor también se
# escribe en la columna (el cálculo lee columnas); el campo queda marcado
# hasta que alguien lo edite a mano con un dato real.
_MODELO_DE_TIPO = {"bomba": Bomba, "panel_solar": PanelSolar, "controlador": Controlador, "tuberia": Tuberia}


def _separar_estimados(data: dict, tipo: str, usuario_id: int):
    """Saca `estimados` de `data` y escribe sus valores en `data` (así el esquema
    ve cumplidos los obligatorios). Devuelve ({campo: estimado}, None) o
    (None, respuesta_400). Solo acepta campos que existan como columna."""
    entrante = data.pop("estimados", None)
    if entrante is None:
        return {}, None
    columnas = {c.name for c in _MODELO_DE_TIPO[tipo].__table__.columns} - {"id", "estimados"}
    if not isinstance(entrante, dict):
        return None, (jsonify({"error": "Datos inválidos", "detalle": {"estimados": ["Debe ser un objeto."]}}), 400)
    ahora = datetime.now(timezone.utc).isoformat()
    est = {}
    for campo, e in entrante.items():
        if campo not in columnas or not isinstance(e, dict) or e.get("valor") is None:
            return None, (jsonify({"error": "Datos inválidos",
                                   "detalle": {"estimados": [f"Campo no estimable: {campo}"]}}), 400)
        est[campo] = {"valor": e["valor"], "metodo": str(e.get("metodo") or "")[:300],
                      "n": e.get("n") if isinstance(e.get("n"), int) else None,
                      "por": usuario_id, "en": ahora}
        data[campo] = e["valor"]
    return est, None


def _igual(a, b) -> bool:
    try:
        return float(a) == float(b)
    except (TypeError, ValueError):
        return str(a).strip() == str(b).strip()


def _heredar_estimados(candidato, datos: dict, est: dict) -> dict:
    """Los estimados del candidato pasan al producto si el valor que se aprueba
    sigue siendo el estimado (si el técnico lo cambió, ya es dato real)."""
    heredados = {c: e for c, e in (candidato.estimados or {}).items()
                 if c not in est and c in datos and _igual(datos[c], e.get("valor"))}
    return {**heredados, **est}


def _estimados_tras(previos: dict | None, data: dict, est: dict) -> dict:
    """Los estimados que quedan: se borra el de todo campo que `data` trae sin
    estimado (ya es dato real) y se suman los nuevos."""
    return {**{c: e for c, e in (previos or {}).items() if c not in data or c in est}, **est}


@catalogo_bp.post("/estimar")
@jwt_required()
@investigador_required
def estimar_datos():
    """Propone valores para lo que falta. No escribe nada."""
    from app.catalogo.estimador import estimar
    body = request.get_json(silent=True) or {}
    tipo, datos = body.get("tipo_producto"), body.get("datos")
    if tipo not in _MODELO_DE_TIPO or not isinstance(datos, dict):
        return jsonify({"error": "Datos inválidos",
                        "detalle": {"tipo_producto": ["bomba, panel_solar, controlador o tuberia"]}}), 400
    Modelo = _MODELO_DE_TIPO[tipo]
    catalogo = [p.to_dict() for p in Modelo.query.filter(Modelo.deleted_at.is_(None)).all()]
    from app.catalogo.completitud import deducidos_del_nombre
    from app.catalogo.estimador import sin_estimar
    estimados = estimar(tipo, datos, catalogo)
    deducidos = {c: {"valor": v, "metodo": "dicho en el nombre del producto (norma RD/clase/PN)"}
                 for c, v in deducidos_del_nombre(tipo, datos).items()}
    motivos = {c: m for c, m in sin_estimar(tipo, datos, catalogo, estimados).items() if c not in deducidos}
    return jsonify({"estimados": estimados, "sin_estimar": motivos, "deducidos": deducidos}), 200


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
    # `origen` NO va aquí: `EnlaceCreateSchema` solo admite campos que captura
    # una persona, y meterlo hacía fallar la aprobación entera con
    # "Unknown field". La procedencia la fija el servidor al construir el
    # `EnlaceProducto` (`origen="rutina"` en las dos llamadas de
    # aprobar_candidato / comparar_y_aprobar_candidatos) — lo trajo el bot,
    # no lo capturó nadie a mano.
    return {
        "tienda": candidato.tienda or "Descubierto en la web",
        "url": candidato.url,
        "precio_mxn": candidato.precio_mxn,
        "principal": False,
        "activo": True,
    }


def _enlaces_del_candidato(candidato: ProductoCandidato) -> list[dict]:
    """El de origen MÁS cada tienda activa de `fuentes_adicionales`, sin
    URLs repetidas.

    Existe por un dato perdido, comprobado en producción: el candidato
    #84 tenía 6 tiendas encontradas con "Buscar más tiendas" (tres con
    precio) y al aprobarlo el controlador quedó con UN enlace, el PDF de
    origen sin precio — las seis se quedaban en el JSONB del candidato,
    que ya nadie mira. Reportado tal cual: "al buscar más tiendas no sale
    opción múltiple para seleccionar lo que más me convenga, solo me
    salía una fuente".

    La elección la hace el revisor ANTES de aprobar, en la lista de
    tiendas del candidato (EnlacesCandidato.jsx): lo que dé de baja ahí
    (`activo: false`) no pasa; lo que deje activo pasa entero, con su
    precio, y `_sincronizar_precio` toma el más barato.
    """
    enlaces = [_enlace_del_candidato(candidato)]
    vistas = {candidato.url}
    for f in candidato.fuentes_adicionales or []:
        url = (f.get("url") or "").strip()
        if not url or url in vistas or f.get("activo") is False or f.get("enlace_muerto_en"):
            continue
        vistas.add(url)
        enlaces.append({
            "tienda": f.get("tienda") or f.get("etiqueta") or "Descubierto en la web",
            "url": url,
            "precio_mxn": f.get("precio_mxn"),
            "principal": False,
            "activo": True,
        })
    return enlaces


def _crear_enlaces_del_candidato(candidato: ProductoCandidato, producto) -> list:
    """Da de alta en el producto los enlaces de `_enlaces_del_candidato`
    que aún no tenga (por URL). Devuelve los creados. Lanza
    `ValidationError` si alguno no pasa el esquema — quien llama decide
    el 400 y el rollback."""
    creados = []
    for datos in _enlaces_del_candidato(candidato):
        ya_existe = EnlaceProducto.query.filter_by(
            tipo_producto=candidato.tipo_producto, producto_id=producto.id,
            url=datos["url"]).first()
        if ya_existe:
            continue
        datos = _enlace_create.load(datos)
        enlace = EnlaceProducto(tipo_producto=candidato.tipo_producto,
                                producto_id=producto.id, origen="rutina", **datos)
        db.session.add(enlace)
        db.session.flush()
        _snapshot_historial(enlace, "rutina")
        creados.append(enlace)
    return creados


# Campos OBLIGATORIOS de cada tipo, según sus propios esquemas de alta
# (CreateSchema, más arriba) — la misma fuente de verdad que ya usa el
# backend para decidir si un alta manual pasa o no, no una lista aparte
# inventada aquí. `clave` de bomba se queda fuera a propósito: ninguna
# página web declara la clave interna con la que un técnico va a nombrar
# el producto en ESTE catálogo, así que exigirla dejaría a TODA bomba sin
# poder marcarse "completa" jamás — es un dato que nace en la revisión,
# no uno que la búsqueda pueda encontrar.
_CAMPOS_OBLIGATORIOS_CANDIDATO = {
    "bomba": ("marca", "modelo", "alimentacion", "tipo_motor"),
    "panel_solar": ("marca", "modelo", "potencia_w"),
    "controlador": ("modelo", "tipo"),
    "tuberia": ("modelo", "material", "diametro_interior_mm"),
}
# Cuáles de esos campos SÍ son columnas reales de ProductoCandidato — el
# resto solo puede venir en `specs_detectadas` (JSONB), que es donde cae
# todo lo que no tiene su propia columna en la tabla de candidatos.
_CAMPOS_COLUMNA_CANDIDATO = frozenset({"marca", "modelo", "precio_mxn"})


def _condicion_candidato_completo():
    """Un candidato está "completo" si ya trae, PARA SU PROPIO TIPO, todos
    los campos que `_CAMPOS_OBLIGATORIOS_CANDIDATO` marca — sin eso no se
    puede aprobar tal cual, hay que completarlo a mano primero. Se arma
    como filtro SQL (no en Python después de paginar) para que "Listos
    para aprobar" pagine de verdad sobre el total que cumple, no solo
    sobre los diez que ya se habían cargado. Reportado tal cual: "el
    filtrado es a nivel frontend y no backend [...] y adicionalmente
    páginas de 10 en 10 los resultados filtrados".
    """
    ramas = []
    for tipo, campos in _CAMPOS_OBLIGATORIOS_CANDIDATO.items():
        condiciones = [ProductoCandidato.tipo_producto == tipo]
        for campo in campos:
            if campo in _CAMPOS_COLUMNA_CANDIDATO:
                columna = getattr(ProductoCandidato, campo)
                condiciones.append(columna.isnot(None))
                condiciones.append(columna != "")
            else:
                condiciones.append(ProductoCandidato.specs_detectadas.has_key(campo))
        ramas.append(sa.and_(*condiciones))
    return sa.or_(*ramas)


def _condicion_mas_de_una_tienda():
    """Hay ACTIVA al menos una fuente en `fuentes_adicionales` — el
    candidato ya se vio en más de una tienda (la de origen, más esta).
    Solo cuenta las activas: una fuente eliminada (ver
    `eliminar_fuente_candidato`) no debería hacer que el candidato
    aparezca aquí, igual que ya no cuenta en el badge "Tiendas (N)" del
    frontend. `jsonb_array_elements` como tabla derivada para poder
    filtrar en SQL (mismo motivo que `_condicion_candidato_completo`: que
    el paginado sea sobre el total real, no sobre los diez ya cargados).
    """
    elemento = sa.func.jsonb_array_elements(
        ProductoCandidato.fuentes_adicionales,
    ).table_valued("value").render_derived()
    return sa.exists(
        sa.select(1).select_from(elemento)
        .where(sa.text("(value->>'activo') IS DISTINCT FROM 'false'")),
    )


def _fecha_iso_o_none(texto: str) -> datetime | None:
    """ISO 8601 → datetime, o `None` si no lo es.

    El `+` del huso (`…T10:05:00+00:00`) llega como ESPACIO si quien pide
    no lo codificó (`%2B`): `request.args` decodifica `+` como espacio.
    El navegador sí lo codifica (`URLSearchParams`), pero un cliente a
    mano o una prueba no, y el filtro se ignoraba en silencio. Se prueba
    con el espacio vuelto a `+` antes de rendirse.
    """
    for candidato in (texto, texto.replace(" ", "+")):
        try:
            return datetime.fromisoformat(candidato)
        except ValueError:
            continue
    return None


@catalogo_bp.get("/candidatos/por-hora")
@jwt_required()
@investigador_required
def candidatos_por_hora():
    """Calendario de hallazgos: cuántos candidatos por día y hora (Mérida)."""
    query = ProductoCandidato.query
    estado = request.args.get("estado", "pendiente")
    if estado in ("pendiente", "aprobado", "descartado"):
        query = query.filter_by(estado=estado)
    tipo_producto = request.args.get("tipo_producto")
    if tipo_producto in _ESQUEMAS_POR_TIPO:
        query = query.filter_by(tipo_producto=tipo_producto)
    return _celdas_por_hora(query, ProductoCandidato.encontrado_en)


@catalogo_bp.get("/<recurso>/por-hora")
@jwt_required()
@investigador_required
def productos_por_hora(recurso: str):
    """Calendario de altas del catálogo: productos por día y hora (Mérida)."""
    if recurso not in _RECURSOS:
        return jsonify({"error": "Recurso desconocido"}), 404
    Modelo = _RECURSOS[recurso][1]
    return _celdas_por_hora(Modelo.query.filter(Modelo.deleted_at.is_(None)), Modelo.created_at)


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
    if request.args.get("completo") == "1":
        query = query.filter(_condicion_candidato_completo())
    # Reportado: "no me indica si se consigue en la península o no" — ya
    # se guardaba (`en_peninsula`/`envia_zona_rural`), pero no había forma
    # de filtrar por eso, solo de leerlo fila por fila.
    # `origen`: de dónde sale el producto. `peninsula`/`fuera` miran `en_peninsula`;
    # `extranjero`: la tienda es de otro país o cotiza en otra moneda que MXN.
    # `en_peninsula=1` sigue valiendo como sinónimo de `origen=peninsula`.
    origen = request.args.get("origen") or ("peninsula" if request.args.get("en_peninsula") == "1" else None)
    if origen == "peninsula":
        query = query.filter_by(en_peninsula=True)
    elif origen == "fuera":
        query = query.filter_by(en_peninsula=False)
    elif origen == "extranjero":
        query = query.filter(sa.or_(
            sa.and_(ProductoCandidato.pais_origen.isnot(None), ProductoCandidato.pais_origen != "MX"),
            sa.and_(ProductoCandidato.moneda.isnot(None), ProductoCandidato.moneda != "MXN"),
        ))
    if request.args.get("envia_zona_rural") == "1":
        query = query.filter_by(envia_zona_rural=True)
    if request.args.get("reingresado") == "1":
        query = query.filter_by(reingresado=True)
    if request.args.get("mas_de_una_tienda") == "1":
        query = query.filter(_condicion_mas_de_una_tienda())
    # `desde=<ISO 8601>`: solo los encontrados a partir de ese momento. Es
    # lo que usa "Ver en Candidatos" desde el aviso de una búsqueda para
    # enseñar LOS DE ESA BÚSQUEDA y no la cola entera — reportado: "al
    # presionar ver candidatos no hay una sección que me los filtre". El
    # momento lo manda el servidor en el aviso final (`iniciada_en`, ver
    # `buscar_categoria_paso`), así que no depende del reloj del teléfono.
    # Un valor mal formado se ignora en vez de contestar 400: es un filtro
    # de cortesía, no un dato del que dependa nada.
    query = _entre_fechas(query, ProductoCandidato.encontrado_en)
    query = query.order_by(ProductoCandidato.encontrado_en.desc())
    filas, meta = paginar(query)
    # ── Cuántos están LISTOS para aprobar, con los filtros puestos ──────
    #
    # Es el número que decide a qué dedicar el rato: un candidato completo
    # se aprueba de un tirón (el formulario sale prellenado y solo hay que
    # ponerle su clave interna), y uno incompleto pide ir a buscar datos a
    # mano. Sin esta cuenta, la única forma de saber cuántos hay era
    # activar el filtro y leer el total — así que había que cambiar de
    # vista para decidir si valía la pena.
    #
    # Se cuenta sobre la MISMA consulta ya filtrada por tipo/península/
    # tiendas, no sobre la cola entera: si no, diría 12 mientras la lista
    # de delante enseña 3.
    #
    # Decisión tomada con el usuario: los candidatos SIEMPRE pasan por
    # revisión humana, así que lo que se optimiza es el tiempo de esa
    # revisión, no saltársela.
    meta = {**meta, "listos": query.filter(_condicion_candidato_completo()).count()}
    dups = _duplicados_de_la_pagina(filas)
    lista = [{**c.to_dict(), "posible_duplicado": dups.get(c.id)} for c in filas]
    return jsonify({"candidatos": lista, "meta": meta}), 200


def _duplicados_de_la_pagina(filas) -> dict:
    """Posible duplicado de cada candidato SIN producto relacionado de la página
    (una consulta por tipo). Solo avisa; si falla, la lista sale igual sin avisos."""
    try:
        sin_ligar = [c for c in filas if not c.producto_relacionado_id]
        productos = {}
        for tipo in {c.tipo_producto for c in sin_ligar if c.tipo_producto in _MODELO_DE_TIPO}:
            M = _MODELO_DE_TIPO[tipo]
            productos[tipo] = M.query.filter(M.deleted_at.is_(None), M.activo.is_(True)).all()
        return posibles_duplicados(sin_ligar, productos)
    except Exception:
        current_app.logger.warning("No se pudo calcular posibles duplicados", exc_info=True)
        db.session.rollback()
        return {}


def _normalizar_url(texto: str) -> str | None:
    """Un enlace escrito a mano casi nunca trae "https://" — la gente lo
    omite al escribir a ojo, no solo al copiar de la barra de direcciones.
    Sin esquema, `<a href="solarbex.com/...">` es una URL RELATIVA: el
    navegador la resuelve contra el dominio de ESTA app, no contra el
    sitio de verdad. Reportado tal cual (y comprobado contra la fila real
    en la base): "puse un link y por alguna razón no envió correctamente,
    sino que subió con la URL de la aplicación" — no era un fallo al
    guardar, era esto: se guardó tal cual se escribió, y al abrirlo,
    "sadasdsadasd" (o cualquier texto sin esquema) se resuelve como una
    ruta dentro de simdes-mx-cicy.duckdns.org.

    Devuelve `None` si ni con "https://" al frente parece un dominio real
    (sin punto en el netloc) — así no se archiva un enlace que de todos
    modos nunca va a llevar a ningún lado.
    """
    texto = (texto or "").strip()
    if not texto:
        return None
    if not texto.lower().startswith(("http://", "https://")):
        texto = f"https://{texto}"
    partes = urlparse(texto)
    if not partes.netloc or "." not in partes.netloc:
        return None
    return texto[:500]


_ESCALARES = (str, int, float)


def _cambios_a_aprender(antes: dict, data: dict) -> dict:
    """{campo: valor_correcto} de lo que ESTE «Guardar corrección» cambió de
    verdad (marca, modelo, precio y cada spec), para que el bot aprenda cómo
    estaba escrito. Valores iguales a los de antes no enseñan nada."""
    def distinto(viejo, nuevo):
        try:
            return float(viejo) != float(nuevo)
        except (TypeError, ValueError):
            return str(viejo).strip() != str(nuevo).strip()

    pedido = {c: data[c] for c in ("marca", "modelo", "precio_mxn") if c in data}
    specs = data.get("specs_detectadas")
    if isinstance(specs, dict):
        pedido.update(specs)
    previas = {**(antes.get("specs_detectadas") or {}),
               **{c: antes.get(c) for c in ("marca", "modelo", "precio_mxn")}}
    cambios = {}
    for campo, valor in pedido.items():
        if (isinstance(campo, str) and 0 < len(campo) <= 60 and isinstance(valor, _ESCALARES)
                and not isinstance(valor, bool) and str(valor).strip()
                and (campo not in previas or distinto(previas[campo], valor))):
            cambios[campo] = valor[:200] if isinstance(valor, str) else valor
        if len(cambios) >= 30:
            break
    return cambios


def _encolar_aprendizaje(candidato_id: int, cambios: dict, usuario_id: int) -> None:
    """Aprender de la corrección va aparte de guardarla: si no hay broker, la
    corrección ya está guardada y solo se pierde esa lección."""
    try:
        from app.tasks import aprender_de_correccion
        aprender_de_correccion.delay(candidato_id, cambios, usuario_id)
    except Exception:  # noqa: BLE001
        current_app.logger.warning("No se pudo encolar el aprendizaje del candidato %s",
                                   candidato_id, exc_info=True)


@catalogo_bp.patch("/candidatos/<int:candidato_id>")
@jwt_required()
@investigador_required
def editar_candidato(candidato_id: int):
    """Completa un candidato PENDIENTE a mano —típicamente un enlace que el
    técnico sí encontró y el bot no (ficha técnica, otra tienda)— sin
    aprobarlo ni descartarlo todavía. Reportado tal cual: "los candidatos
    no pueden modificarse ahí mismo [...] proporcionar links que se pueden
    traer y completar por si tú mismo no lo pudiste encontrar, se guarda y
    ya luego se pasa para aprobarlos".

    Solo toca lo que manda el cliente — un PATCH parcial de verdad, no
    reemplaza el candidato entero. `specs_detectadas` se FUSIONA (no se
    sobrescribe): lo que ya detectó el bot no se pierde porque el técnico
    solo quería agregar un dato más.
    """
    candidato = db.session.get(ProductoCandidato, candidato_id)
    if not candidato:
        return jsonify({"error": "Candidato no encontrado"}), 404
    if candidato.estado != "pendiente":
        return jsonify({"error": f"Este candidato ya está '{candidato.estado}'"}), 409

    data = request.get_json(silent=True) or {}
    antes = candidato.to_dict()

    # Los valores estimados viajan como specs, pero no son una corrección del
    # técnico: el bot no aprende de ellos.
    est, err_est = _separar_estimados(data, candidato.tipo_producto, int(get_jwt_identity()))
    if err_est:
        return err_est
    specs_nuevas = data.get("specs_detectadas") if isinstance(data.get("specs_detectadas"), dict) else {}
    data["specs_detectadas"] = {**specs_nuevas, **{c: e["valor"] for c, e in est.items()
                                                    if c not in ("marca", "modelo", "precio_mxn")}}
    cambios = _cambios_a_aprender(antes, {**data, "specs_detectadas": {
        c: v for c, v in data["specs_detectadas"].items() if c not in est}})
    candidato.estimados = _estimados_tras(candidato.estimados, data["specs_detectadas"] | {
        c: data[c] for c in ("marca", "modelo", "precio_mxn") if c in data}, est)
    campos_editados = [c for c in ("marca", "modelo", "precio_mxn", "tienda") if c in data]
    for campo in campos_editados:
        setattr(candidato, campo, data[campo])
    if "nota_revision" in data:
        candidato.nota_revision = (data.get("nota_revision") or "").strip()[:300] or None
    if isinstance(data.get("specs_detectadas"), dict) and data["specs_detectadas"]:
        candidato.specs_detectadas = {
            **(candidato.specs_detectadas or {}), **data["specs_detectadas"],
        }
        campos_editados.append("specs")
    if campos_editados:
        registrar_evento_candidato(
            candidato.id, "specs_actualizadas",
            f"Editado a mano: {', '.join(campos_editados)}.",
        )
    # Un enlace nuevo (ficha técnica, otra tienda…) que el técnico
    # encontró a mano — se archiva como fuente, MISMO lugar que usa el
    # upsert por marca+modelo del bot (ver tasks.py::_candidato_hermano),
    # así el panel no necesita dos secciones distintas para "fuentes que
    # trajo el bot" y "fuentes que agregó una persona".
    nueva_fuente = data.get("nueva_fuente") or {}
    if nueva_fuente.get("url"):
        url_normalizada = _normalizar_url(nueva_fuente["url"])
        if url_normalizada is None:
            return jsonify({
                "error": "Datos inválidos",
                "detalle": {"nueva_fuente": ["Ese enlace no parece un dominio válido."]},
            }), 400
        fuentes = list(candidato.fuentes_adicionales or [])
        fuentes.append({
            "id": uuid.uuid4().hex,
            "url": url_normalizada,
            "tienda": (nueva_fuente.get("tienda") or "").strip()[:200] or None,
            "etiqueta": (nueva_fuente.get("etiqueta") or "").strip()[:100] or None,
            "encontrado_en": datetime.now(timezone.utc).isoformat(),
            "agregado_a_mano": True,
            "activo": True,
        })
        candidato.fuentes_adicionales = fuentes
        registrar_evento_candidato(
            candidato.id, "fuente_agregada", f"Agregada a mano: {nueva_fuente.get('tienda') or url_normalizada}.",
        )

    log_accion(
        accion="CATALOGO_CANDIDATO_EDITAR", tabla_afectada="catalogo.producto_candidato",
        registro_id=candidato.id, usuario_id=int(get_jwt_identity()),
        datos_antes=antes, datos_despues=candidato.to_dict(),
    )
    db.session.commit()
    if cambios:
        _encolar_aprendizaje(candidato.id, cambios, int(get_jwt_identity()))
    return jsonify({"candidato": candidato.to_dict()}), 200


def _enviar_pdf(ruta_guardada: str | None, nombre: str):
    """Sirve un documento guardado. Solo lo que está dentro de `FICHAS_DIR`:
    la ruta que dice la base se vuelve a validar (nombre `<sha256>.pdf`, sin
    barras ni `..`, ya resuelta sigue dentro del directorio) en lugar de
    fiarse de ella. 404 si no hay archivo, sin decir cuál de las razones fue."""
    from flask import send_file

    from app.catalogo.fichas import ruta_absoluta, tipo_mime

    archivo = ruta_absoluta(ruta_guardada)
    if archivo is None:
        return jsonify({"error": "Este documento no está guardado."}), 404
    respuesta = send_file(archivo, mimetype=tipo_mime(archivo.name), as_attachment=False,
                          download_name=nombre, max_age=0)
    # Es un archivo de una web ajena: que el navegador no lo reinterprete.
    respuesta.headers["X-Content-Type-Options"] = "nosniff"
    return respuesta


@catalogo_bp.get("/candidatos/<int:candidato_id>/documentos/<int:doc_id>")
@jwt_required()
@investigador_required
def documento_de_candidato(candidato_id: int, doc_id: int):
    """Uno de los documentos (ficha, manual, curva...) que el bot guardó de
    este candidato (ver `catalogo/fichas.py`). El documento tiene que ser DE
    ESE candidato: el id suelto no abre el de otro."""
    doc = db.session.get(CandidatoDocumento, doc_id)
    if doc is None or doc.candidato_id != candidato_id:
        return jsonify({"error": "Este documento no está guardado."}), 404
    return _enviar_pdf(doc.ruta, f"{doc.tipo}-candidato-{candidato_id}-{doc.id}.pdf")


@catalogo_bp.get("/candidatos/<int:candidato_id>/ficha")
@jwt_required()
@investigador_required
def ficha_de_candidato(candidato_id: int):
    """Alias de siempre: la primera ficha guardada de este candidato (el
    primer documento de tipo 'ficha' que ya se bajó; si no, las columnas
    viejas)."""
    candidato = db.session.get(ProductoCandidato, candidato_id)
    if candidato is None:
        return jsonify({"error": "Este candidato no tiene una ficha guardada."}), 404
    ruta = next((d.ruta for d in candidato.documentos if d.tipo == "ficha" and d.ruta),
                candidato.ficha_pdf_ruta)
    return _enviar_pdf(ruta, f"ficha-candidato-{candidato_id}.pdf")


@catalogo_bp.get("/<recurso>/<int:producto_id>/documentos")
@jwt_required()
@investigador_required
def documentos_de_producto(recurso: str, producto_id: int):
    """Los PDF (ficha, manual, curva...) que trajo el candidato con que se aprobó este
    producto (`_ligar_documentos` los liga al aprobar). Solo los ya guardados: lo demás
    no se puede abrir en el visor. Pedido: un botón en Catálogo para ver sus PDF."""
    tipo, producto = _resolver_producto(recurso, producto_id)
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404
    docs = (CandidatoDocumento.query
            .filter_by(producto_tipo=tipo, producto_id=producto_id)
            .filter(CandidatoDocumento.ruta.isnot(None))
            .order_by(CandidatoDocumento.id).all())
    vistos, salida = set(), []
    for d in docs:
        if d.ruta in vistos:  # el mismo PDF de dos tiendas se guarda una vez
            continue
        vistos.add(d.ruta)
        salida.append({**d.to_dict(), "ruta": f"/api/catalogo/{recurso}/{producto_id}/documentos/{d.id}"})
    return jsonify({"documentos": salida}), 200


@catalogo_bp.get("/<recurso>/<int:producto_id>/documentos/<int:doc_id>")
@jwt_required()
@investigador_required
def documento_de_producto(recurso: str, producto_id: int, doc_id: int):
    tipo, producto = _resolver_producto(recurso, producto_id)
    doc = db.session.get(CandidatoDocumento, doc_id)
    if producto is None or doc is None or (doc.producto_tipo, doc.producto_id) != (tipo, producto_id):
        return jsonify({"error": "Este documento no está guardado."}), 404
    return _enviar_pdf(doc.ruta, f"{doc.tipo}-{recurso}-{producto_id}-{doc.id}.pdf")


# ── Formas aprendidas y diccionario ──────────────────────────────────────
#
# Lo que el bot aprendió de las correcciones de las personas (ver
# `catalogo/formas.py`) y cómo se revisa a mano.

@catalogo_bp.get("/formas-aprendidas")
@jwt_required()
@investigador_required
def listar_formas_aprendidas():
    """`?estado=aprendida|aprobada|rechazada&tipo=<tipo_producto>&campo=<campo>`,
    paginada (`?pagina=`, `?por_pagina=`), más veces vista primero."""
    from app.catalogo.formas import ESTADOS, TIPOS

    estado, tipo, campo = (request.args.get(k) for k in ("estado", "tipo", "campo"))
    if estado is not None and estado not in ESTADOS:
        return jsonify({"error": f"estado debe ser uno de: {', '.join(ESTADOS)}"}), 400
    if tipo is not None and tipo not in TIPOS:
        return jsonify({"error": f"tipo debe ser uno de: {', '.join(TIPOS)}"}), 400
    consulta = FormaAprendida.query
    if estado:
        consulta = consulta.filter_by(estado=estado)
    if tipo:
        consulta = consulta.filter_by(tipo_producto=tipo)
    if campo:
        consulta = consulta.filter_by(campo=campo[:60])
    consulta = consulta.order_by(FormaAprendida.veces.desc(), FormaAprendida.id)
    formas, meta = paginar(consulta, serializar=lambda f: f.to_dict())
    return jsonify({"items": formas, "total": meta["total"], "meta": meta}), 200


@catalogo_bp.patch("/formas-aprendidas/<int:forma_id>")
@jwt_required()
@investigador_required
def revisar_forma_aprendida(forma_id: int):
    """La revisión a mano: `{"estado": "aprobada" | "rechazada"}`. Una
    rechazada deja de usarla el bot (en menos de un minuto: caché corta)."""
    from app.catalogo.formas import limpiar_cache

    forma = db.session.get(FormaAprendida, forma_id)
    if forma is None:
        return jsonify({"error": "Forma no encontrada"}), 404
    estado = (request.get_json(silent=True) or {}).get("estado")
    if estado not in ("aprobada", "rechazada"):
        return jsonify({"error": "Datos inválidos",
                        "detalle": {"estado": ["Debe ser 'aprobada' o 'rechazada'."]}}), 400
    actor_id = int(get_jwt_identity())
    antes = forma.to_dict()
    forma.estado = estado
    forma.revisada_en = datetime.now(timezone.utc)
    forma.revisada_por = actor_id
    log_accion(
        accion="CATALOGO_FORMA_REVISAR", tabla_afectada="catalogo.forma_aprendida",
        registro_id=forma.id, usuario_id=actor_id,
        datos_antes=antes, datos_despues=forma.to_dict(),
    )
    db.session.commit()
    limpiar_cache()
    return jsonify({"forma": forma.to_dict()}), 200


# Tope de formas que viajan en el diccionario: las más vistas primero.
_MAX_FORMAS_EN_DICCIONARIO = 2000


@catalogo_bp.get("/diccionario")
@jwt_required()
@investigador_required
def diccionario():
    """Lo que el bot sabe leer: el diccionario del extractor, las formas que
    aprendió (todas menos las rechazadas, cada una con su `origen`: 'bot' si
    nadie la ha revisado, 'persona' si una la aprobó) y, por cada campo del
    catálogo, si el cálculo lo usa y su unidad."""
    from app.catalogo.campos import campos_del_catalogo

    try:
        try:
            from app.scraping.extraccion_specs import diccionario_publico
        except ImportError:
            from app.scraping.diccionario import diccionario_publico
        base = dict(diccionario_publico())
    except ImportError:
        base = {}
    magnitudes = {m["clave"]: {"canonica": m.get("unidad_base"), "nombre": m.get("nombre"),
                               "unidades": [{"grafias": u["grafias"], "factor": u["factor"]}
                                            for u in m.get("unidades", [])]}
                  for m in base.pop("magnitudes", [])}
    del_extractor = {(c["tipo_producto"], c["campo"]): c for c in base.pop("campos", [])}
    campos = []
    for fila in campos_del_catalogo():
        e = del_extractor.get((fila["tipo_producto"], fila["campo"]), {})
        sinonimos: dict[str, list[str]] = {}
        for g in e.get("etiquetas", []):
            for idioma, terminos in g.get("terminos", {}).items():
                sinonimos.setdefault(idioma, []).extend(t for t in terminos if t not in sinonimos.get(idioma, []))
        campos.append({**fila, "magnitud": e.get("magnitud"), "sinonimos": sinonimos})
    filas = (FormaAprendida.query.filter(FormaAprendida.estado != "rechazada")
             .order_by(FormaAprendida.veces.desc(), FormaAprendida.id)
             .limit(_MAX_FORMAS_EN_DICCIONARIO).all())
    aprendidas = [{**f.to_dict(), "origen": "persona" if f.estado == "aprobada" else "bot"} for f in filas]
    return jsonify({"magnitudes": magnitudes, "campos": campos, "aprendidas": aprendidas,
                    "diccionario": base}), 200


@catalogo_bp.get("/candidatos/<int:candidato_id>/historial")
@jwt_required()
@investigador_required
def historial_candidato(candidato_id: int):
    """Eventos de este candidato, más reciente primero, paginado de 10 en
    10 por defecto (`paginar()`, mismo criterio que el resto de la app).
    Reportado tal cual: "no veo ninguna actualización [...] estaría cool
    tenerlos y organizarlo, nuevamente paginado de 10 en 10 [...] con
    fecha". No exige que el candidato siga existiendo — los eventos son un
    registro histórico por su cuenta (ver `CandidatoEvento`)."""
    query = (
        CandidatoEvento.query
        .filter_by(candidato_id=candidato_id)
        .order_by(CandidatoEvento.creado_en.desc())
    )
    eventos, meta = paginar(query, serializar=lambda e: e.to_dict())
    return jsonify({"eventos": eventos, "meta": meta}), 200


def _candidato_y_fuente(candidato_id: int, fuente_id: str):
    """El candidato y el ÍNDICE de una de sus `fuentes_adicionales` — no
    el dict directo, porque `fuentes_adicionales` es JSONB: mutar el dict
    que ya está en memoria no hace que SQLAlchemy note el cambio, hay que
    reasignar la lista entera a la columna (mismo patrón que el resto de
    esta ruta al agregar una fuente).

    El enlace de ORIGEN del candidato (`candidato.url`/`tienda`) no vive
    en esta lista — es la propia identidad del candidato, no un enlace
    que se pueda deshabilitar sin deshabilitar el candidato entero — así
    que estos tres endpoints solo tocan `fuentes_adicionales`.
    """
    candidato = db.session.get(ProductoCandidato, candidato_id)
    if not candidato:
        return None, None, (jsonify({"error": "Candidato no encontrado"}), 404)
    if candidato.estado != "pendiente":
        return None, None, (jsonify({"error": f"Este candidato ya está '{candidato.estado}'"}), 409)
    fuentes = list(candidato.fuentes_adicionales or [])
    idx = next((i for i, f in enumerate(fuentes) if f.get("id") == fuente_id), None)
    if idx is None:
        return None, None, (jsonify({"error": "Enlace no encontrado"}), 404)
    return candidato, fuentes, None


@catalogo_bp.post("/candidatos/<int:candidato_id>/enlaces/<fuente_id>/eliminar")
@jwt_required()
@investigador_required
def eliminar_fuente_candidato(candidato_id: int, fuente_id: str):
    """Baja REVERSIBLE de una fuente agregada al candidato — mismo trato
    que `eliminarEnlace` en el catálogo real: no se borra, se marca
    inactiva y se puede restaurar. Reportado: "falta el sistema para
    deshabilitar enlaces o eliminar [...] como básicamente hace el
    catálogo"."""
    candidato, fuentes, error = _candidato_y_fuente(candidato_id, fuente_id)
    if error:
        return error
    idx = next(i for i, f in enumerate(fuentes) if f.get("id") == fuente_id)
    fuentes[idx] = {
        **fuentes[idx], "activo": False,
        "eliminado_en": datetime.now(timezone.utc).isoformat(),
    }
    candidato.fuentes_adicionales = fuentes
    log_accion(
        accion="CATALOGO_CANDIDATO_ENLACE_ELIMINAR", tabla_afectada="catalogo.producto_candidato",
        registro_id=candidato.id, usuario_id=int(get_jwt_identity()),
        datos_despues={"fuente_id": fuente_id},
    )
    db.session.commit()
    return jsonify({"candidato": candidato.to_dict()}), 200


@catalogo_bp.post("/candidatos/<int:candidato_id>/enlaces/<fuente_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_fuente_candidato(candidato_id: int, fuente_id: str):
    candidato, fuentes, error = _candidato_y_fuente(candidato_id, fuente_id)
    if error:
        return error
    idx = next(i for i, f in enumerate(fuentes) if f.get("id") == fuente_id)
    fuentes[idx] = {**fuentes[idx], "activo": True, "eliminado_en": None}
    candidato.fuentes_adicionales = fuentes
    log_accion(
        accion="CATALOGO_CANDIDATO_ENLACE_RESTAURAR", tabla_afectada="catalogo.producto_candidato",
        registro_id=candidato.id, usuario_id=int(get_jwt_identity()),
        datos_despues={"fuente_id": fuente_id},
    )
    db.session.commit()
    return jsonify({"candidato": candidato.to_dict()}), 200


@catalogo_bp.delete("/candidatos/<int:candidato_id>/enlaces/<fuente_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_fuente_candidato_permanente(candidato_id: int, fuente_id: str):
    """Irreversible, y solo sobre una fuente ya dada de baja — mismo
    requisito que `eliminarEnlacePermanente` del catálogo: no se puede
    llegar aquí sin pasar por el paso reversible primero."""
    candidato, fuentes, error = _candidato_y_fuente(candidato_id, fuente_id)
    if error:
        return error
    idx = next(i for i, f in enumerate(fuentes) if f.get("id") == fuente_id)
    if fuentes[idx].get("activo", True):
        return jsonify({"error": "Primero hay que eliminar el enlace (reversible) antes de borrarlo para siempre"}), 409
    fuentes.pop(idx)
    candidato.fuentes_adicionales = fuentes
    log_accion(
        accion="CATALOGO_CANDIDATO_ENLACE_PURGAR", tabla_afectada="catalogo.producto_candidato",
        registro_id=candidato.id, usuario_id=int(get_jwt_identity()),
        datos_despues={"fuente_id": fuente_id},
    )
    db.session.commit()
    return jsonify({"candidato": candidato.to_dict()}), 200


@catalogo_bp.post("/candidatos/<int:candidato_id>/descartar")
@jwt_required()
@investigador_required
def descartar_candidato(candidato_id: int):
    data = request.get_json(silent=True) or {}
    try:
        soltadas = set()
        candidato = _descartar_candidato_fila(candidato_id, data.get("nota"), soltadas)
    except ErrorFila as e:
        return jsonify({"error": str(e)}), e.status
    db.session.commit()
    from app.catalogo.fichas import borrar_huerfanas
    borrar_huerfanas(soltadas)
    return jsonify({"candidato": candidato.to_dict()}), 200


def _descartar_candidato_fila(candidato_id: int, nota: str | None, soltadas: set | None = None) -> ProductoCandidato:
    """La regla de negocio de un descarte, sin el `commit` — compartida
    entre el descarte de uno solo y el masivo (ver `common/masivo.py`),
    para que las dos rutas exijan exactamente lo mismo (pendiente, no otra
    cosa) letra por letra."""
    candidato = db.session.get(ProductoCandidato, candidato_id)
    if not candidato:
        raise ErrorFila("Candidato no encontrado", status=404)
    if candidato.estado != "pendiente":
        raise ErrorFila(f"Este candidato ya está '{candidato.estado}'", status=409)

    candidato.estado = "descartado"
    # Sus PDF se van con él (los archivos se borran tras el commit, ver fichas.py).
    from app.catalogo.fichas import soltar_documentos
    rutas = soltar_documentos(candidato)
    if soltadas is not None:
        soltadas |= rutas
    candidato.nota_revision = (nota or "").strip()[:300] or None
    candidato.revisado_por = int(get_jwt_identity())
    candidato.revisado_en = datetime.now(timezone.utc)
    log_accion(
        accion="CATALOGO_CANDIDATO_DESCARTAR", tabla_afectada="catalogo.producto_candidato",
        registro_id=candidato.id, usuario_id=int(get_jwt_identity()),
        datos_despues=candidato.to_dict(),
    )
    return candidato


@catalogo_bp.post("/candidatos/descartar-varios")
@jwt_required()
@investigador_required
def descartar_varios_candidatos():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Se esperaba 'ids': [int, ...]"}), 400
    nota = (request.get_json(silent=True) or {}).get("nota")
    soltadas = set()
    resultado = ejecutar_masivo(ids, lambda i: _descartar_candidato_fila(i, nota, soltadas))
    from app.catalogo.fichas import borrar_huerfanas
    borrar_huerfanas(soltadas)
    return jsonify(resultado), 200


# ─────────────────────────────────────────────────────────────
# Buscar más tiendas, A DEMANDA
# ─────────────────────────────────────────────────────────────
#
# Reportado tal cual: "no insiste en buscar más links de un mismo
# producto [...] no busca correctamente con productos del catálogo que ya
# hay para buscar otras alternativas de tienda". El bot ya hace esto solo,
# pero pasivamente (la "tercera pasada" mensual de `descubrir_productos_
# candidatos`, o el reencuentro casual de un "hermano" en el barrido) — un
# reviewer que quiere insistir AHORA, sobre ESTE producto puntual, no tenía
# forma de pedirlo. Dos rutas gemelas, una por lado del catálogo:
#
#   /candidatos/<id>/buscar-mas-tiendas   → nuevas fuentes del MISMO candidato
#   /<recurso>/<id>/buscar-mas-tiendas    → candidatos NUEVOS de un producto YA aprobado
#
# Las dos son síncronas (segundos, no una tarea de Celery) porque son un
# click deliberado de un humano, acotadas a `LIMITE_TIENDAS_POR_PRODUCTO`
# resultados — el mismo tope que ya usa la tercera pasada del bot.
# Cuánto hay que esperar para repetir la MISMA búsqueda, y cuántas caben por
# hora: en `catalogo/busquedas.py`, que es donde viven las demás reglas del
# bot. Era una hora fija desde la primera, lo que castigaba igual a quien
# corrige la marca y quiere volver a buscar que a quien machaca el botón.

# Cuánto dura el candado que impide encolar DOS búsquedas del mismo producto
# a la vez. Es un tope de seguridad, no la duración esperada: la tarea lo
# suelta al terminar (`_terminar_busqueda` en tasks.py), y esto solo cubre el
# caso de que el worker muera a mitad y no lo suelte nadie.
#
# ── Lo que dura UN trozo, no la cadena ──────────────────────────────────
#
# Era de 25 minutos, "la cadena completa de trozos". Y 25 minutos fue
# exactamente lo que quedó bloqueado el botón cuando el worker se reinició
# con un trozo a medias (medido en los logs: `[celery_dev] cambió el
# código: reiniciando` a los 57 s del paso 2, sin `succeeded` después, y
# ningún `BUSQUEDA_TIENDAS_LISTA`): la barra se quedó en 90 % y el
# reintento contestaba "Ya se está buscando" sin nadie buscando.
#
# Ahora la cadena RENUEVA el candado al empezar cada trozo
# (`candado.renovar` en `buscar_categoria_paso`), así que basta con que
# dure lo que tarda un trozo más su espera en cola. Los topes duros ahora
# son de 660 s (`SEGUNDOS_BUSQUEDA_TIENDAS_DURO`, `SEGUNDOS_PASO_CATEGORIA_DURO`),
# más que estos 7 minutos, así que el aviso de progreso (`_avisador`) lo
# renueva cada 10 s mientras el trabajo sigue vivo. Una búsqueda viva lo
# mantiene tomado; una muerta lo suelta sola en 7 minutos en vez de 25.
_CANDADO_BUSQUEDA_S = 7 * 60


@catalogo_bp.post("/candidatos/<int:candidato_id>/buscar-mas-tiendas")
@jwt_required()
@investigador_required
def buscar_mas_tiendas_candidato(candidato_id: int):
    candidato = db.session.get(ProductoCandidato, candidato_id)
    if not candidato:
        return jsonify({"error": "Candidato no encontrado"}), 404
    if candidato.estado != "pendiente":
        return jsonify({"error": f"Este candidato ya está '{candidato.estado}'"}), 409
    # Con lo que haya: un candidato llega JUSTO cuando no se sabe su marca
    # ni su modelo, y encontrárselos es para lo que sirve el bot. Antes se
    # exigían los dos, así que quien revisaba se topaba una y otra vez con
    # "hace falta marca y modelo" sin más datos con qué llenarlo. Basta con
    # tener una consulta: el modelo si lo hay, y si no, el título de la
    # página (lo mismo que ya enseña la pantalla como nombre).
    nombre_busqueda = candidato.modelo or candidato.titulo_pagina
    if not nombre_busqueda:
        return jsonify({
            "error": "Este candidato no tiene nombre con qué buscar",
            "detalle": {"modelo": ["Escribe el modelo, o lo que diga la página, para poder buscar."]},
        }), 400

    actor_id = int(get_jwt_identity())
    ahora = datetime.now(timezone.utc)
    from app.catalogo import busquedas
    # La misma que ya corre (o que acaba de terminar) se devuelve para engancharse a ella.
    frena = busquedas.freno_de_repeticion(f"candidato:{candidato.id}", actor_id)
    if frena:
        return jsonify(frena[0]), frena[1]

    # ── Se encola; no se hace aquí ──────────────────────────────────────
    #
    # La búsqueda tarda segundos (varios motores, y cada resultado se abre
    # con su pausa; alguno es una ficha en PDF). Hacerla dentro de la
    # petición ocupaba un worker de gunicorn todo ese rato — con cuatro
    # workers, cuatro búsquedas dejaban el API sin atender a nadie— y una
    # que pasara del tiempo de espera del proxy se perdía entera aunque el
    # trabajo estuviera hecho.
    #
    # El paso a paso y el resultado llegan por el bus de eventos
    # (BUSQUEDA_TIENDAS_PROGRESO / BUSQUEDA_TIENDAS_LISTA), que es por
    # donde ya viajaba el progreso. Ver `buscar_mas_tiendas_candidato_tarea`
    # en app/tasks.py.
    clave = f"candidato:{candidato.id}"
    if not tomar(f"busqueda-tiendas:{clave}", _CANDADO_BUSQUEDA_S):
        # Ya hay una corriendo. Con varios workers, el "no vuelvas a pulsar"
        # del navegador no basta: el segundo clic puede caer en otro worker.
        return jsonify({"error": "Ya se está buscando para este candidato."}), 409
    fila = busquedas.abrir(clave, actor_id, f"Más tiendas de {nombre_busqueda}"[:160])
    restan = busquedas.anotar_busqueda(clave, actor_id)

    # La marca de tiempo se pone AL ENCOLAR y no al terminar: es lo que
    # sostiene la espera de una hora, y ponerla al final dejaría una ventana
    # de varios segundos en la que el botón se puede pulsar otra vez.
    candidato.ultima_busqueda_manual_en = ahora
    db.session.commit()

    from app.tasks import buscar_mas_tiendas_candidato_tarea
    tarea = buscar_mas_tiendas_candidato_tarea.delay(
        candidato.id, actor_id, busqueda_id=fila.id if fila else None)
    return jsonify({
        "mensaje": "Búsqueda en curso. Se irá informando del avance.",
        "tarea_id": tarea.id,
        "clave": clave,
        "candidato": candidato.to_dict(),
        "cupo_restante": restan,
        **({"busqueda": fila.to_dict()} if fila else {}),
    }), 202


@catalogo_bp.post("/<recurso>/<int:producto_id>/buscar-mas-tiendas")
@jwt_required()
@investigador_required
def buscar_mas_tiendas_producto(recurso: str, producto_id: int):
    tipo_producto, producto = _resolver_producto(recurso, producto_id)
    if tipo_producto is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404
    if not producto.modelo:
        return jsonify({"error": "Este producto no tiene modelo con qué buscar"}), 400

    # Mismo motivo que en la ruta del candidato: se encola. Ver el
    # comentario largo de arriba y `buscar_mas_tiendas_producto_tarea` en
    # app/tasks.py.
    #
    # La clave se arma con el RECURSO de la URL ('bombas', 'paneles'…) y no
    # con el `tipo_producto` interno ('panel_solar'): así la pantalla puede
    # componerla con lo que ya tiene en la mano y no hace falta repetir en
    # el frontend el mapa `_RECURSOS`. Dos copias de esa tabla serían dos
    # copias que se separan, y la avería sería silenciosa: la barra no se
    # movería para un recurso y nadie sabría por qué.
    clave = f"{recurso}:{producto.id}"
    from app.catalogo import busquedas
    actor_id = int(get_jwt_identity())
    frena = busquedas.freno_de_repeticion(clave, actor_id)
    if frena:
        return jsonify(frena[0]), frena[1]
    if not tomar(f"busqueda-tiendas:{clave}", _CANDADO_BUSQUEDA_S):
        return jsonify({"error": "Ya se está buscando para este producto."}), 409
    fila = busquedas.abrir(clave, actor_id, f"Más tiendas de {getattr(producto, 'modelo', '') or ''}"[:160])
    restan = busquedas.anotar_busqueda(clave, actor_id)

    from app.tasks import buscar_mas_tiendas_producto_tarea
    tarea = buscar_mas_tiendas_producto_tarea.delay(
        recurso, producto.id, int(get_jwt_identity()), busqueda_id=fila.id if fila else None)
    return jsonify({
        "mensaje": "Búsqueda en curso. Se irá informando del avance.",
        "tarea_id": tarea.id,
        "clave": clave,
        "cupo_restante": restan,
        **({"busqueda": fila.to_dict()} if fila else {}),
    }), 202


# 'estructura' entra directo al catálogo (cuarta pasada de
# `descubrir_productos_candidatos`, app/tasks.py) y no pasa por aquí — la
# ruta valida ANTES de encolar (un tipo que no existe, o 'estructura', no
# debe ni tomar el candado).
_TIPOS_BUSCABLES = ("bomba", "panel_solar", "controlador", "tuberia")


@catalogo_bp.get("/asistente/estado")
@jwt_required()
@investigador_required
def estado_del_asistente():
    """¿Está trabajando el asistente que busca en tiendas (el worker de Celery)?

    Sin esto la pantalla no tenía forma de saberlo: la búsqueda se encolaba y
    se quedaba "en la cola" sin que nada dijera que nadie la iba a tomar
    (pasó: el worker llevaba 10 días caído). Contesta siempre 200; lo que
    cambia es el contenido, para que la app distinga "apagado" de "atrasado".

    `worker`: su latido está vigente (lo escribe cada 20 s y caduca a los 60;
    ver LLAVE_LATIDO en app/tasks.py). `fila`: tareas esperando en la cola por
    omisión; mucha fila = la búsqueda va a tardar.
    """
    import time
    import redis
    from app.tasks import LLAVE_LATIDO, REDIS_URL
    latido = fila = None
    try:
        cliente = redis.from_url(REDIS_URL, socket_timeout=1)
        latido = cliente.get(LLAVE_LATIDO)
        fila = int(cliente.llen("celery"))
    except Exception:  # noqa: BLE001 — sin Redis tampoco hay worker que lo atienda
        return jsonify({"worker": False, "fila": None, "redis": False}), 200
    hace = int(time.time()) - int(latido) if latido else None
    return jsonify({"worker": latido is not None, "hace_s": hace, "fila": fila, "redis": True}), 200


@catalogo_bp.post("/candidatos/buscar-categoria/<tipo_producto>")
@jwt_required()
@investigador_required
def buscar_candidatos_de_categoria(tipo_producto: str):
    """A demanda: busca candidatos NUEVOS de UNA sola categoría, en vez de
    esperar a `descubrir_productos_candidatos` (mensual, las cinco a la
    vez). Reportado tal cual: "en cada categoría anexa un botón que diga
    solo buscar para esa categoría... en vez de buscar en toda la web de
    todo, solo busca cierto punto".

    'estructura' no tiene este botón: no pasa por la cola de candidatos
    (ver el comentario grande de la cuarta pasada en
    `descubrir_productos_candidatos`, app/tasks.py) — su catálogo se
    completa solo, sin revisión, con la corrida mensual.
    """
    if tipo_producto not in _TIPOS_BUSCABLES:
        return jsonify({"error": "Categoría desconocida"}), 404

    # Mismo prefijo de candado que "Buscar más tiendas"
    # (`busqueda-tiendas:{clave}`, ver `_terminar_busqueda` en
    # app/tasks.py) — es la función que lo suelta al terminar, y tiene el
    # prefijo fijo. Con uno propio aquí, `_terminar_busqueda` habría
    # soltado un candado que nadie tomó y este habría quedado puesto hasta
    # que expirara solo, el botón sin volver a funcionar 10 minutos.
    clave = f"categoria:{tipo_producto}"
    from app.catalogo import busquedas
    busquedas.rescatar_colgadas()
    # Una en pausa no se pisa con otra nueva: se reanuda.
    previa = busquedas.viva(clave)
    if previa is not None and previa.estado == "pausada":
        return jsonify({"error": "Esta búsqueda está en pausa: reanúdala.", "busqueda": previa.to_dict()}), 409
    # Cuenta para el tope por hora como las otras dos rutas (antes se lo
    # saltaba, y es la que más páginas ajenas abre). Sin la espera de
    # repetición: cada clic aquí es la consulta siguiente de la categoría.
    actor_id = int(get_jwt_identity())
    frena = busquedas.espera_para_buscar(clave, actor_id, repetir=False)
    if frena:
        segundos, motivo = frena
        return jsonify({"error": busquedas.decir_espera(segundos, motivo),
                        "motivo": motivo, "reintentar_en": segundos}), 429
    if not tomar(f"busqueda-tiendas:{clave}", _CANDADO_BUSQUEDA_S):
        return jsonify({"error": "Ya se está buscando para esta categoría.",
                        **({"busqueda": previa.to_dict()} if previa else {})}), 409
    if previa is not None:
        # El candado estaba libre: nadie trabaja en ella (worker muerto antes
        # de que el rescate la viera). Se cierra con su motivo y se abre otra.
        busquedas.terminar(clave, previa.usuario_id, {
            "error": "Se perdió: el asistente dejó de trabajar en ella."})
    fila = busquedas.abrir(clave, actor_id, f"Buscando {tipo_producto}")
    if fila is None:
        from app.common.candado import soltar
        soltar(f"busqueda-tiendas:{clave}")
        return jsonify({"error": "Ya se está buscando para esta categoría."}), 409
    restan = busquedas.anotar_busqueda(clave, actor_id, repetir=False)

    # ── Una consulta por clic ────────────────────────────────────────
    #
    # Cada clic hace UNA consulta de texto (~1 min) y termina con su
    # recuento; la siguiente la pide el siguiente clic. Por dónde va la
    # categoría (qué consulta toca, lo ya visitado) vive en Redis, ver
    # `buscar_categoria_paso` en app/tasks.py. Antes era una cadena de
    # ~10 tareas que se encolaban solas: 12-15 minutos con la barra
    # subiendo y bajando, sin nada que la parara — "se pone a buscar
    # infinitamente", reportado tal cual.
    #
    # El candado (`categoria:<tipo>`) cubre esa consulta y lo suelta
    # `_terminar_busqueda` al acabar.
    from app.tasks import buscar_categoria_paso
    tarea = buscar_categoria_paso.delay(
        tipo_producto, int(get_jwt_identity()), busqueda_id=fila.id)
    return jsonify({
        "mensaje": "Buscando. Se avisará al terminar esta consulta.",
        "tarea_id": tarea.id,
        "clave": clave,
        "cupo_restante": restan,
        "busqueda": fila.to_dict(),
    }), 202


# ── Las búsquedas del bot en la base: avisos y pausa ─────────────────────
#
# Ver app/catalogo/busquedas.py para las reglas (estados, idempotencia,
# castigo por insistir). Todo vive en la fila, así que da igual desde qué
# aparato se pida o si el API o el worker se reiniciaron entre tanto.

@catalogo_bp.get("/busquedas")
@jwt_required()
@investigador_required
def mis_busquedas():
    """Las de quien pregunta: las vivas y las últimas terminadas (los avisos)."""
    from datetime import datetime, timedelta, timezone
    from app.catalogo import busquedas
    from app.catalogo.models import BusquedaTiendas
    busquedas.rescatar_colgadas()
    filas = (BusquedaTiendas.query
             .filter(BusquedaTiendas.usuario_id == int(get_jwt_identity()),
                     BusquedaTiendas.oculta_en.is_(None))
             .order_by(BusquedaTiendas.creada_en.desc()).limit(20).all())
    # Con su bitácora las vivas y las que terminaron hace nada: quien recarga
    # (o el teléfono que soltó la pestaña) vuelve a ver por dónde iba.
    yo, reciente = int(get_jwt_identity()), datetime.now(timezone.utc) - timedelta(minutes=10)
    return jsonify({"busquedas": [busquedas.con_pasos(f, yo) if f.estado in BusquedaTiendas.VIVOS
                                  or (f.terminada_en and f.terminada_en > reciente) else f.to_dict()
                                  for f in filas],
                    "ahora": datetime.now(timezone.utc).isoformat()}), 200


def _mi_busqueda(busqueda_id: int, bloquear: bool = False):
    from app.catalogo.models import BusquedaTiendas
    q = BusquedaTiendas.query.filter_by(id=busqueda_id)
    fila = (q.with_for_update() if bloquear else q).first()
    if fila is None or fila.usuario_id != int(get_jwt_identity()):
        return None
    return fila


@catalogo_bp.post("/busquedas/<int:busqueda_id>/pausa")
@jwt_required()
@investigador_required
def pausar_busqueda(busqueda_id: int):
    """`{"pausar": true|false}` → el estado REAL que quedó en la base.

    Idempotente: pedir lo que ya está contesta 200 sin cambiar nada. 429
    con `Retry-After` si se insiste dentro del castigo. Solo las de
    categoría se pausan: las de "más tiendas" duran segundos.
    """
    from datetime import datetime, timezone
    from app.catalogo import busquedas
    datos = request.get_json(silent=True) or {}
    if not isinstance(datos.get("pausar"), bool):
        return jsonify({"error": "Falta decir si pausar (true) o reanudar (false)."}), 400
    busquedas.rescatar_colgadas()
    fila = _mi_busqueda(busqueda_id, bloquear=True)
    if fila is None:
        db.session.rollback()
        return jsonify({"error": "Búsqueda no encontrada"}), 404
    if not fila.clave.startswith("categoria:"):
        db.session.rollback()
        return jsonify({"error": "Esta búsqueda no se puede pausar.", "busqueda": fila.to_dict()}), 409
    if fila.estado in busquedas.TERMINALES:
        db.session.rollback()
        return jsonify({"error": "Esta búsqueda ya terminó.", "busqueda": fila.to_dict()}), 409

    def encolar_reanudar(f):
        from app.common.candado import renovar
        from app.tasks import buscar_categoria_paso
        renovar(f"busqueda-tiendas:{f.clave}", _CANDADO_BUSQUEDA_S)
        buscar_categoria_paso.delay(f.clave.split(":", 1)[1], f.usuario_id, busqueda_id=f.id)

    try:
        fila, cambio = busquedas.pedir_pausa(fila, datos["pausar"], encolar_reanudar=encolar_reanudar)
    except busquedas.BloqueoPausa as b:
        db.session.rollback()
        r = jsonify({"error": f"Espera {b.segundos} s antes de volver a cambiarla.",
                     "reintentar_en": b.segundos, "busqueda": b.fila.to_dict()})
        r.headers["Retry-After"] = str(b.segundos)
        return r, 429
    if not cambio:
        db.session.rollback()  # suelta el FOR UPDATE de la petición idempotente
    return jsonify({"busqueda": fila.to_dict(), "cambio": cambio,
                    "ahora": datetime.now(timezone.utc).isoformat()}), 200


@catalogo_bp.post("/busquedas/vistas")
@jwt_required()
@investigador_required
def ver_busquedas():
    """Abrir la campana: lo terminado ya se vio (en todos los aparatos)."""
    from datetime import datetime, timezone
    from app.catalogo.models import BusquedaTiendas
    n = (BusquedaTiendas.query
         .filter(BusquedaTiendas.usuario_id == int(get_jwt_identity()),
                 BusquedaTiendas.estado.in_(("terminada", "error")),
                 BusquedaTiendas.vista_en.is_(None))
         .update({"vista_en": datetime.now(timezone.utc)}, synchronize_session=False))
    db.session.commit()
    return jsonify({"vistas": n}), 200


@catalogo_bp.delete("/busquedas/<int:busqueda_id>")
@jwt_required()
@investigador_required
def ocultar_busqueda(busqueda_id: int):
    """Quitar el aviso. Solo las terminadas: una viva no se esconde."""
    from datetime import datetime, timezone
    from app.catalogo import busquedas
    fila = _mi_busqueda(busqueda_id, bloquear=True)
    if fila is None:
        db.session.rollback()
        return jsonify({"error": "Búsqueda no encontrada"}), 404
    if fila.estado not in busquedas.TERMINALES:
        db.session.rollback()
        return jsonify({"error": "Sigue trabajando: no se puede quitar todavía."}), 409
    fila.oculta_en = fila.oculta_en or datetime.now(timezone.utc)
    db.session.commit()
    return jsonify({"busqueda": fila.to_dict()}), 200


@catalogo_bp.get("/<recurso>/<int:producto_id>/candidatos-pendientes")
@jwt_required()
@investigador_required
def candidatos_pendientes_de_producto(recurso: str, producto_id: int):
    """Hallazgos de "Buscar más tiendas" de ESTE producto, esperando
    revisión — para enseñarlos junto a sus tiendas (EnlacesProducto.jsx),
    no en la pestaña Candidatos.

    Candidatos es para productos NUEVOS que nadie había registrado; esto es
    justo lo contrario, una tienda o un dato de ficha nuevo para un
    producto que YA está en el catálogo. Antes de esto, el único camino
    para revisarlos era ir a Candidatos y encontrarlos entre los de
    verdad nuevos — dos cosas sin relación mezcladas en una sola cola.
    Reportado tal cual: "no quiero que se vaya a candidato, candidato es
    otra cosa, no tienen nada que ver con eso".

    Sin paginar: `LIMITE_TIENDAS_POR_PRODUCTO` (busqueda_abierta.py) ya
    acota cuántos puede dejar una sola búsqueda, y son candidatos de UN
    producto — nunca la cola entera.
    """
    tipo_producto, producto = _resolver_producto(recurso, producto_id)
    if tipo_producto is None:
        return jsonify({"error": "Recurso desconocido"}), 404
    if producto is None:
        return jsonify({"error": "Producto no encontrado"}), 404
    candidatos = ProductoCandidato.query.filter_by(
        tipo_producto=tipo_producto, producto_relacionado_id=producto.id,
        estado="pendiente",
    ).order_by(ProductoCandidato.encontrado_en.desc()).all()
    return jsonify({"candidatos": [c.to_dict() for c in candidatos]}), 200


def _ligar_documentos(candidato: ProductoCandidato, producto) -> None:
    """Al aprobar, los documentos del candidato quedan ligados al producto
    del catálogo con la misma pareja (tipo, id) que usa `EnlaceProducto`."""
    for doc in candidato.documentos:
        doc.producto_tipo, doc.producto_id = candidato.tipo_producto, producto.id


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

    fuente = dict(data.get("campos" if modo == "actualizar_ficha" else "datos") or {})
    if "estimados" not in fuente and "estimados" in data:
        fuente["estimados"] = data["estimados"]
    est, err_est = _separar_estimados(fuente, candidato.tipo_producto, actor_id)
    if err_est:
        return err_est
    est = _heredar_estimados(candidato, fuente, est)

    if modo == "nuevo":
        try:
            datos = schema_alta.load(fuente)
        except ValidationError as err:
            return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
        # Solo la bomba tiene `clave`: filtrar por ella en un panel, un
        # controlador o una tubería reventaba con InvalidRequestError
        # (500) — aprobar como "nuevo" solo funcionaba para bombas.
        if hasattr(Modelo, "clave") and datos.get("clave") \
                and Modelo.query.filter_by(clave=datos["clave"]).first():
            return jsonify({"error": "Ya existe un producto con esa clave"}), 409
        producto = Modelo(**datos, estimados=est)
        db.session.add(producto)
        db.session.flush()
        log_accion(
            accion=f"CATALOGO_{candidato.tipo_producto.upper()}_CREAR", tabla_afectada=f"catalogo.{candidato.tipo_producto}",
            registro_id=producto.id, usuario_id=actor_id,
            datos_despues={
                **producto.to_dict(),
                "_desde_candidato": f"#{candidato.id} ({candidato.url})",
            },
        )

    elif modo == "actualizar_ficha":
        producto_id = data.get("producto_id") or candidato.producto_relacionado_id
        if not producto_id:
            return jsonify({"error": "Falta el producto: este candidato no sugiere ninguno"}), 400
        producto = db.session.get(Modelo, producto_id)
        if not producto or producto.deleted_at is not None:
            return jsonify({"error": "Producto no encontrado"}), 404
        try:
            campos = schema_edicion.load(fuente, partial=True)
        except ValidationError as err:
            return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
        # Instantánea ANTES de aplicar nada — mismo motivo que editar_bomba:
        # una ficha "actualizada" con datos de una página ajena tiene que
        # poder deshacerse si resulta que la página se equivocaba.
        guardar_version(candidato.tipo_producto, producto,
                        motivo="candidato_aprobado", usuario_id=actor_id,
                        detalle=f"Candidato #{candidato.id} ({candidato.url})")
        antes = producto.to_dict()
        producto.estimados = _estimados_tras(producto.estimados, campos, est)
        for campo, valor in campos.items():
            setattr(producto, campo, valor)
        log_accion(
            accion=f"CATALOGO_{candidato.tipo_producto.upper()}_EDITAR", tabla_afectada=f"catalogo.{candidato.tipo_producto}",
            registro_id=producto.id, usuario_id=actor_id,
            datos_antes=antes,
            datos_despues={
                **producto.to_dict(),
                "_desde_candidato": f"#{candidato.id} ({candidato.url})",
            },
        )
    else:
        return jsonify({"error": "modo debe ser 'nuevo' o 'actualizar_ficha'"}), 400

    # Los enlaces de compra, en los dos modos: el de origen Y las tiendas
    # activas que se le encontraron (ver _enlaces_del_candidato). Los que
    # ya existan por URL (candidato re-encontrado tras haberlo aprobado
    # antes de otra forma) no se duplican.
    try:
        creados = _crear_enlaces_del_candidato(candidato, producto)
    except ValidationError as err:
        db.session.rollback()
        return jsonify({"error": "Un enlace del candidato no es válido", "detalle": err.messages}), 400
    if creados:
        principal = next((e for e in creados if e.principal), None)
        if principal is not None:
            _dejar_un_solo_principal(candidato.tipo_producto, producto.id, principal.id)
        _sincronizar_precio(candidato.tipo_producto, producto)

    candidato.estado = "aprobado"
    candidato.revisado_por = actor_id
    candidato.revisado_en = datetime.now(timezone.utc)
    candidato.nota_revision = (data.get("nota") or "").strip()[:300] or None
    _ligar_documentos(candidato, producto)
    db.session.commit()
    return jsonify({"producto": producto.to_dict(), "candidato": candidato.to_dict()}), 200


@catalogo_bp.post("/candidatos/comparar-y-aprobar")
@jwt_required()
@investigador_required
def comparar_y_aprobar_candidatos():
    """La tabla comparativa: varios candidatos del MISMO producto existente,
    revisados JUNTOS en una sola decisión — pedido explícito: "una cosa es
    aprobar los links y otra por separado que se modifiquen los cambios...
    una tabla comparativa para decir qué quiero usar de cada tienda, y
    aparte qué tiendas sí saldrán".

    `aprobar_candidato` (arriba) conflaba las dos cosas: aprobar SIEMPRE
    agregaba un EnlaceProducto Y aplicaba specs, los dos a la vez, de UN
    candidato. Aquí son tres decisiones separadas, tomadas juntas:

      `campos`   — los valores FINALES a aplicar al producto. No vienen
                   de un candidato en particular: el técnico ya los eligió
                   comparando columna por columna (de dónde salió cada uno
                   no le importa al backend, solo el resultado).
      `aprobar`  — ids de candidato que SÍ se agregan como
                   EnlaceProducto (tienda real, "aquí se puede comprar").
      `descartar`— ids de candidato que NO se agregan como tienda, pero
                   quedan revisados igual — ya no vuelven a aparecer en
                   "Por revisar". No es un juicio de que estaban mal: es
                   solo que esta vez no se usan como punto de venta (p. ej.
                   sus specs sí sirvieron para completar la ficha, pero la
                   tienda no se quiere listar).

    Todos los ids en `aprobar`/`descartar` tienen que apuntar al MISMO
    producto (`producto_relacionado_id`) que `producto_id` — mezclar
    candidatos de productos distintos en una sola comparación no tiene
    sentido, la tabla es POR producto.
    """
    data = request.get_json(silent=True) or {}
    tipo_producto = data.get("tipo_producto")
    producto_id = data.get("producto_id")
    ids_aprobar = [int(i) for i in (data.get("aprobar") or [])]
    ids_descartar = [int(i) for i in (data.get("descartar") or [])]
    campos_nuevos = data.get("campos") or {}

    esquemas = _ESQUEMAS_POR_TIPO.get(tipo_producto)
    if esquemas is None:
        return jsonify({"error": "Tipo de producto sin soporte"}), 400
    _schema_alta, schema_edicion = esquemas
    recurso = _TIPO_A_RECURSO[tipo_producto]
    Modelo = _RECURSOS[recurso][1]

    producto = db.session.get(Modelo, producto_id)
    if not producto or producto.deleted_at is not None:
        return jsonify({"error": "Producto no encontrado"}), 404

    ids_todos = ids_aprobar + ids_descartar
    if not ids_todos:
        return jsonify({"error": "No se mandó ningún candidato"}), 400
    candidatos = ProductoCandidato.query.filter(ProductoCandidato.id.in_(ids_todos)).all()
    if len(candidatos) != len(set(ids_todos)):
        return jsonify({"error": "Alguno de los candidatos ya no existe"}), 404
    por_id = {c.id: c for c in candidatos}
    for cid in ids_todos:
        c = por_id[cid]
        if c.tipo_producto != tipo_producto or c.producto_relacionado_id != producto.id:
            return jsonify({"error": f"El candidato #{cid} no es de este producto"}), 400
        if c.estado != "pendiente":
            return jsonify({"error": f"El candidato #{cid} ya está '{c.estado}'"}), 409

    actor_id = int(get_jwt_identity())

    # ── Los campos, UNA sola vez, con su propia versión de respaldo ──────
    if campos_nuevos:
        try:
            campos = schema_edicion.load(campos_nuevos, partial=True)
        except ValidationError as err:
            return jsonify({"error": "Datos inválidos", "detalle": err.messages}), 400
        guardar_version(tipo_producto, producto, motivo="candidato_aprobado", usuario_id=actor_id,
                        detalle=f"Comparación de candidatos: {', '.join(f'#{i}' for i in ids_todos)}")
        antes = producto.to_dict()
        for campo, valor in campos.items():
            setattr(producto, campo, valor)
        log_accion(
            accion=f"CATALOGO_{tipo_producto.upper()}_EDITAR", tabla_afectada=f"catalogo.{tipo_producto}",
            registro_id=producto.id, usuario_id=actor_id,
            datos_antes=antes,
            datos_despues={
                **producto.to_dict(),
                "_desde_comparacion": ", ".join(f"#{i}" for i in ids_todos),
            },
        )

    # ── Los enlaces: el de origen y las tiendas activas de cada aprobado ──
    ultimo_enlace = None
    for cid in ids_aprobar:
        candidato = por_id[cid]
        try:
            creados = _crear_enlaces_del_candidato(candidato, producto)
        except ValidationError as err:
            db.session.rollback()
            return jsonify({"error": f"Un enlace del candidato #{cid} no es válido",
                            "detalle": err.messages}), 400
        if creados:
            ultimo_enlace = creados[-1]
        candidato.estado = "aprobado"
        candidato.revisado_por = actor_id
        candidato.revisado_en = datetime.now(timezone.utc)
        _ligar_documentos(candidato, producto)

    # Un solo enlace principal para el lote, no uno por candidato — mismo
    # criterio que `_dejar_un_solo_principal` ya exige en cualquier otro
    # camino de alta.
    if ultimo_enlace is not None and ultimo_enlace.principal:
        _dejar_un_solo_principal(tipo_producto, producto.id, ultimo_enlace.id)
    if ids_aprobar:
        _sincronizar_precio(tipo_producto, producto)

    for cid in ids_descartar:
        candidato = por_id[cid]
        candidato.estado = "descartado"
        candidato.revisado_por = actor_id
        candidato.revisado_en = datetime.now(timezone.utc)
        candidato.nota_revision = "Revisado en comparación. No se agregó como tienda."

    db.session.commit()
    return jsonify({"producto": producto.to_dict()}), 200
