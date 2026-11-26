"""Fallos y rendimiento del cliente.

── Fallos ──
Un fallo de render en el navegador lo atrapa `LimiteDeError` (client/src/simdes/LimiteDeError.jsx) y solo quedaba
en la consola de ESE navegador: en producción no dejaba rastro. Ahora el cliente lo manda aquí y se escribe en el
log de la API (docker logs) Y en `audit.fallo_cliente`: el log se pierde al recrear los contenedores en cada
despliegue; la tabla (volumen pgdata) no, y sirve de historial para saber en qué versión empezó un fallo.

Pública a propósito: falla también sin sesión (el acceso, un invitado). Por eso nunca devuelve nada; cada campo va
topado y serializado con `json.dumps` (sin saltos de línea que falseen renglones del log), y la ruta lleva su
propio límite por IP. Si la base falla, el fallo igual queda en el log (y el error de guardado también).

── Rendimiento ──
`POST /rendimiento` recibe los lotes de client/src/lib/telemetria.js (ver rendimiento.py). La lectura es solo
para técnico o administrador.

── Secciones ──
`POST /seccion` deja en la auditoría que una cuenta abrió una sección de la app (ver `SECCIONES`).
"""
import json
import os

from flask import Blueprint, current_app, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy import text
from werkzeug.exceptions import RequestEntityTooLarge

from app import db, limiter
from app.common.audit import log_accion
from app.common.decorators import es_invitado, investigador_required
from app.diagnostico import rendimiento as rend

diagnostico_bp = Blueprint("diagnostico", __name__)

# Campo → tope de caracteres. Lo que no esté aquí no se registra.
CAMPOS = {"donde": 120, "mensaje": 500, "pila": 4000, "componentes": 2000,
          "ruta": 200, "version": 40, "equipo": 1500, "sesion": 40}


def _ruta_sin_consulta(v):
    """`url` (con ?consulta) o `ruta`: solo el camino, la consulta puede traer datos."""
    return str(v).split("?")[0].split("#")[0] if v else None


MAX_CUERPO_FALLO = 16 * 1024  # bytes: un fallo trae pila (4 KB) y componentes (2 KB); más es abuso


def _json_o_none():
    """El cuerpo JSON, o None si no se puede leer. `silent` solo atrapa ValueError: un JSON muy anidado
    ([[[[… en 60 KB) lanzaba RecursionError y la ruta respondía 500 con traza."""
    try:
        return request.get_json(silent=True, force=True)
    except RecursionError:
        return None


@diagnostico_bp.route("/fallos", methods=["POST"])
def fallo_del_cliente():
    request.max_content_length = MAX_CUERPO_FALLO
    try:
        datos = _json_o_none()
    except RequestEntityTooLarge:
        return {"error": "cuerpo demasiado grande"}, 413
    if not isinstance(datos, dict):
        return {"error": "cuerpo inválido"}, 400
    datos = {**datos, "ruta": _ruta_sin_consulta(datos.get("ruta") or datos.get("url"))}
    limpio = {c: rend.limpio(str(datos[c])[:tope]) for c, tope in CAMPOS.items()
              if datos.get(c) not in (None, "")}
    # Lo que se usa para agrupar y cruzar va validado: una versión o sesión inventada ensuciaba el historial.
    if limpio.get("version") and not rend.VERSION_RE.match(limpio["version"]):
        limpio.pop("version")
    if limpio.get("sesion") and not rend.SESION_RE.match(limpio["sesion"]):
        limpio.pop("sesion")
    if not limpio.get("mensaje"):
        return {"error": "falta mensaje"}, 400
    limpio["navegador"] = (request.headers.get("User-Agent") or "")[:200]
    current_app.logger.warning("[fallo-cliente] %s", json.dumps(limpio, ensure_ascii=False))
    try:
        db.session.execute(text(
            "INSERT INTO audit.fallo_cliente (version, version_servidor, donde, mensaje, pila, componentes, ruta, navegador, equipo, sesion) "
            "VALUES (:version, :vs, :donde, :mensaje, :pila, :componentes, :ruta, :navegador, :equipo, :sesion)"),
            {**{c: limpio.get(c) for c in ("version", "donde", "mensaje", "pila", "componentes", "ruta", "navegador", "equipo", "sesion")},
             "vs": (os.environ.get("APP_VERSION") or None)})
        db.session.commit()
    except Exception:  # noqa: BLE001 — el fallo ya está en el log; que la base falle no debe devolver error al navegador
        db.session.rollback()
        current_app.logger.exception("[fallo-cliente] no se pudo guardar en la base")
    return "", 204


@diagnostico_bp.route("/rendimiento", methods=["POST"])
@limiter.limit("300 per hour;20 per minute")  # por IP; una oficina entera tras una sola IP manda ~80 lotes por persona y hora
def rendimiento_del_cliente():
    request.max_content_length = rend.MAX_CUERPO  # werkzeug corta la lectura: 413 sin leer de más
    try:
        datos = _json_o_none()
    except RequestEntityTooLarge:
        current_app.logger.warning("[rendimiento-rechazado] %s", json.dumps({"motivo": "cuerpo grande"}))
        return {"error": "cuerpo demasiado grande"}, 413
    lote, motivo = rend.validar_lote(datos)
    if lote is None:
        sesion = datos.get("sesion") if isinstance(datos, dict) and isinstance(datos.get("sesion"), str) else None
        current_app.logger.warning("[rendimiento-rechazado] %s", json.dumps({"motivo": motivo, "sesion": (sesion or "")[:40]}, ensure_ascii=False))
        return {"error": motivo}, 400
    if lote["descartadas"]:
        current_app.logger.info("[rendimiento-parcial] %s", json.dumps({"sesion": lote["sesion"], "descartadas": lote["descartadas"]}))
    try:
        cupo, motivo = rend.hay_cupo(lote["sesion"])
        if not cupo:  # 204 igual: el cliente no reintenta algo que no se va a guardar
            current_app.logger.warning("[rendimiento-sin-cupo] %s", json.dumps({"motivo": motivo, "sesion": lote["sesion"]}))
            return "", 204
        rend.guardar_lote(lote)
    except Exception:  # noqa: BLE001
        db.session.rollback()
        current_app.logger.exception("[rendimiento] no se pudo guardar el lote")
        return {"error": "no se pudo guardar"}, 503  # el cliente lo trata como fallo y reintenta
    return "", 204


# Las secciones de la app que se registran al abrirlas (client/src/lib/seccionVista.js). Lista cerrada: lo que
# llega de fuera nunca entra a la bitácora tal cual.
SECCIONES = frozenset({
    "mapa", "parcelas", "detalle", "resumen", "perfil", "notificaciones", "hojita",
    "admin-operacion", "admin-usuarios", "admin-catalogo", "admin-candidatos", "admin-agronomia", "admin-auditoria",
})


@diagnostico_bp.route("/seccion", methods=["POST"])
@jwt_required()
@limiter.limit("60 per minute")  # por IP; el cliente ya espera 1 s entre envíos, esto solo frena a quien lo llame a mano
def seccion_vista():
    """Una persona con cuenta abrió una sección de la app: queda en la bitácora (`SECCION_VISTA`).
    Los invitados no se registran (204 sin fila): su paso ya lo cuenta su sesión."""
    datos = _json_o_none()
    seccion = datos.get("seccion") if isinstance(datos, dict) else None
    if not isinstance(seccion, str) or seccion not in SECCIONES:  # una lista no es hashable: sin esto `in` lanzaba TypeError
        return {"error": "sección inválida"}, 400
    if es_invitado():
        return "", 204
    try:
        log_accion(accion="SECCION_VISTA", tabla_afectada="ui", usuario_id=int(get_jwt_identity()),
                   datos_despues={"seccion": seccion})
        db.session.commit()
    except Exception:  # noqa: BLE001
        db.session.rollback()
        current_app.logger.exception("[seccion] no se pudo guardar")
        return {"error": "no se pudo guardar"}, 503
    return "", 204


def _filtros_o_400():
    # Las lecturas calculan percentiles: que una consulta pesada no se quede con la base (solo esta transacción).
    db.session.execute(text("SET LOCAL statement_timeout = '10s'"))
    try:
        return rend.filtros(request.args), None
    except (ValueError, OverflowError) as e:  # OverflowError: fechas extremas (0001-01-01 menos un día)
        return None, ({"error": f"fecha inválida (usa ISO, p. ej. 2026-11-24; rango máximo {rend.MAX_RANGO_DIAS} días): {e}"[:200]}, 400)


@diagnostico_bp.get("/rendimiento/resumen")
@investigador_required
def rendimiento_resumen():
    f, error = _filtros_o_400()
    if error:
        return error
    desde, hasta, version, plataforma = f
    return {"desde": desde.isoformat(), "hasta": hasta.isoformat(), "version": version,
            "aparatos": rend.resumen(desde, hasta, version, plataforma)}


@diagnostico_bp.get("/rendimiento/muestras")
@investigador_required
def rendimiento_muestras():
    sesion = request.args.get("sesion", "")
    if not rend.SESION_RE.match(sesion):
        return {"error": "falta sesion"}, 400
    return rend.sesion_cruda(sesion)


@diagnostico_bp.get("/historial")
@investigador_required
def historial():
    """Por versión y por día: errores, sesiones y FPS; y los errores agrupados (dónde y mensaje)."""
    f, error = _filtros_o_400()
    if error:
        return error
    desde, hasta, version, _ = f
    if "desde" not in request.args:  # el historial mira lejos por defecto
        desde = hasta.replace(hour=0, minute=0, second=0, microsecond=0) - rend.timedelta(days=30)
    return rend.historial(desde, hasta, version, (request.args.get("mensaje") or "")[:100] or None)


@diagnostico_bp.get("/fallos")
@investigador_required
def fallos_crudos():
    f, error = _filtros_o_400()
    if error:
        return error
    desde, hasta, version, _ = f
    if "desde" not in request.args:
        desde = hasta - rend.timedelta(days=30)
    return {"fallos": rend.fallos_crudos(desde, hasta, version, (request.args.get("mensaje") or "")[:100] or None)}
