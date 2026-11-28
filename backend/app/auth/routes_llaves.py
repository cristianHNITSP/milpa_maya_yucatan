"""Llaves de API del usuario (ver app/auth/llaves.py). Sesión con cookie y CSRF; el invitado no puede crearlas."""
from datetime import datetime, timezone

from flask import jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from app import db
from app.auth.llaves import MAX_LLAVES_ACTIVAS, LlaveApi, generar_llave
from app.auth.models import Usuario
from app.auth.routes import auth_bp
from app.common.audit import log_accion


def _usuario_registrado():
    """(usuario, None) o (None, respuesta de rechazo)."""
    u = db.session.get(Usuario, int(get_jwt_identity()))
    if u is None or not u.activo:
        return None, (jsonify({"error": "Sesión no válida"}), 401)
    if u.es_invitado:
        return None, (jsonify({"error": "Para crear llaves de acceso necesitas una cuenta registrada",
                               "necesita_cuenta": True}), 403)
    return u, None


@auth_bp.get("/llaves")
@jwt_required()
def listar_llaves():
    u, rechazo = _usuario_registrado()
    if rechazo:
        return rechazo
    filas = (LlaveApi.query.filter_by(usuario_id=u.id, revocada_en=None)
             .order_by(LlaveApi.creada_en.desc()).all())
    return jsonify({"llaves": [f.to_dict() for f in filas], "maximo": MAX_LLAVES_ACTIVAS}), 200


@auth_bp.post("/llaves")
@jwt_required()
def crear_llave():
    u, rechazo = _usuario_registrado()
    if rechazo:
        return rechazo
    nombre = str((request.get_json(silent=True) or {}).get("nombre") or "").strip()
    if not nombre or len(nombre) > 60:
        return jsonify({"error": "Ponle un nombre de hasta 60 letras para reconocerla, por ejemplo «Mi script de clima»"}), 400
    from app.common.cupo import candado_de_usuario
    candado_de_usuario(u.id)  # contar y crear en la misma transacción, sin carrera
    activas = LlaveApi.query.filter_by(usuario_id=u.id, revocada_en=None).count()
    if activas >= MAX_LLAVES_ACTIVAS:
        return jsonify({"error": f"Ya tienes {MAX_LLAVES_ACTIVAS} llaves activas. Revoca una que ya no uses para crear otra."}), 409
    llave, prefijo, hash_ = generar_llave()
    fila = LlaveApi(usuario_id=u.id, nombre=nombre, prefijo=prefijo, llave_hash=hash_)
    db.session.add(fila)
    db.session.flush()
    log_accion(accion="LLAVE_API_CREADA", tabla_afectada="auth.llave_api", registro_id=fila.id, usuario_id=u.id,
               datos_despues={"nombre": nombre, "prefijo": prefijo})
    db.session.commit()
    # La única vez que existe la llave completa.
    return jsonify({**fila.to_dict(), "llave": llave}), 201


@auth_bp.delete("/llaves/<int:llave_id>")
@jwt_required()
def revocar_llave(llave_id):
    u, rechazo = _usuario_registrado()
    if rechazo:
        return rechazo
    fila = LlaveApi.query.filter_by(id=llave_id, usuario_id=u.id, revocada_en=None).first()
    if fila is None:
        return jsonify({"error": "No encontramos esa llave"}), 404
    fila.revocada_en = datetime.now(timezone.utc)
    log_accion(accion="LLAVE_API_REVOCADA", tabla_afectada="auth.llave_api", registro_id=fila.id, usuario_id=u.id,
               datos_antes={"nombre": fila.nombre, "prefijo": fila.prefijo})
    db.session.commit()
    return jsonify({"ok": True}), 200
