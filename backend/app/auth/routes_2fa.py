"""Doble factor (TOTP), códigos de recuperación y recuperar la contraseña sin correo.

Se registra sobre el mismo blueprint de auth (`/api/auth/...`); ver app/auth/doble_factor.py para el porqué de cada
pieza. Todos los fallos de segundo factor cuentan para el MISMO bloqueo que la contraseña (5 intentos, 15 min).
"""
from datetime import datetime, timezone

from flask import jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from app import db
from app.auth import doble_factor as df
from app.auth.models import CodigoRecuperacion, Sesion, Usuario, Usuario2FA
from app.auth.routes import (DURACION_BLOQUEO, MAX_INTENTOS_FALLIDOS, _cambiar_password_schema,
                             _confirmar_contrasena, _iniciar_sesion, auth_bp)
from app.auth.utils import hash_password, verificar_sin_usuario
from app.common.audit import log_accion


def _bloqueada(usuario):
    ahora = datetime.now(timezone.utc)
    if usuario.bloqueado_hasta and usuario.bloqueado_hasta > ahora:
        return jsonify({"error": "Cuenta bloqueada temporalmente",
                        "bloqueado_hasta": usuario.bloqueado_hasta.isoformat()}), 423
    return None


def _contar_fallo(usuario, accion):
    """Un código malo suma al bloqueo de la cuenta. Devuelve la respuesta de error."""
    usuario.intentos_fallidos = (usuario.intentos_fallidos or 0) + 1
    bloqueo = usuario.intentos_fallidos >= MAX_INTENTOS_FALLIDOS
    if bloqueo:
        usuario.bloqueado_hasta = datetime.now(timezone.utc) + DURACION_BLOQUEO
        usuario.intentos_fallidos = 0
    log_accion(accion=("LOCK_" if bloqueo else "") + accion, tabla_afectada="auth.usuario",
               registro_id=usuario.id, usuario_id=usuario.id)
    db.session.commit()
    if bloqueo:
        return jsonify({"error": "Cuenta bloqueada temporalmente",
                        "bloqueado_hasta": usuario.bloqueado_hasta.isoformat()}), 423
    return jsonify({"error": "Código incorrecto"}), 401


def _gastar_codigo_de_recuperacion(usuario_id: int, codigo: str) -> bool:
    fila = (CodigoRecuperacion.query
            .filter_by(usuario_id=usuario_id, codigo_hash=df.hash_codigo(codigo), usado_en=None).first())
    if not fila:
        return False
    fila.usado_en = datetime.now(timezone.utc)
    return True


def _segundo_factor_valido(usuario, codigo: str) -> str | None:
    """'recuperacion' o 'totp' si el código vale (y lo consume / anota su paso); None si no."""
    if df.parece_codigo_de_recuperacion(codigo):
        return "recuperacion" if _gastar_codigo_de_recuperacion(usuario.id, codigo) else None
    f = db.session.get(Usuario2FA, usuario.id)
    if not (f and f.activo):
        return None
    secreto = df.descifrar(f.secreto_cifrado)
    paso = df.verificar_totp(secreto, codigo, ultimo_paso=f.ultimo_paso) if secreto else None
    if paso is None:
        return None
    f.ultimo_paso = paso
    return "totp"


def _juego_nuevo(usuario_id: int) -> list[str]:
    CodigoRecuperacion.query.filter_by(usuario_id=usuario_id).delete()
    codigos = df.generar_codigos()
    for c in codigos:
        db.session.add(CodigoRecuperacion(usuario_id=usuario_id, codigo_hash=df.hash_codigo(c)))
    return codigos


def _usuario_actual():
    return db.session.get(Usuario, int(get_jwt_identity()))


# ── El segundo paso del login ──────────────────────────────────────────────
@auth_bp.post("/login/2fa")
def login_segundo_factor():
    datos = request.get_json(silent=True) or {}
    d = df.leer_desafio(str(datos.get("desafio") or ""))
    codigo = str(datos.get("codigo") or "")[:40]
    if not d or not codigo:
        return jsonify({"error": "La verificación venció. Vuelve a escribir tu contraseña."}), 401
    usuario = db.session.get(Usuario, d["u"])
    if not usuario or not usuario.activo:
        return jsonify({"error": "La verificación venció. Vuelve a escribir tu contraseña."}), 401
    bloqueo = _bloqueada(usuario)
    if bloqueo:
        return bloqueo
    metodo = _segundo_factor_valido(usuario, codigo)
    if not metodo:
        return _contar_fallo(usuario, "LOGIN_2FA_FAIL")
    log_accion(accion="LOGIN_2FA_OK", tabla_afectada="auth.usuario", registro_id=usuario.id,
               usuario_id=usuario.id, datos_despues={"metodo": metodo})
    return _iniciar_sesion(usuario, bool(d.get("r", True)))


# ── Mi seguridad: estado y alta del TOTP ───────────────────────────────────
@auth_bp.get("/2fa")
@jwt_required()
def estado_2fa():
    usuario = _usuario_actual()
    f = db.session.get(Usuario2FA, usuario.id)
    libres = CodigoRecuperacion.query.filter_by(usuario_id=usuario.id, usado_en=None).count()
    return jsonify({"totp_activo": bool(f and f.activo), "codigos_disponibles": libres}), 200


@auth_bp.post("/2fa/totp/iniciar")
@jwt_required()
def iniciar_totp():
    usuario = _usuario_actual()
    datos = request.get_json(silent=True) or {}
    fallo = _confirmar_contrasena(usuario, str(datos.get("password") or ""))
    if fallo:
        return fallo
    f = db.session.get(Usuario2FA, usuario.id)
    if f and f.activo:
        return jsonify({"error": "El doble factor ya está activo"}), 409
    secreto = df.nuevo_secreto()
    if f:
        f.secreto_cifrado = df.cifrar(secreto)
    else:
        db.session.add(Usuario2FA(usuario_id=usuario.id, secreto_cifrado=df.cifrar(secreto), activo=False))
    db.session.commit()
    return jsonify({"secreto": secreto, "otpauth_uri": df.uri_otpauth(secreto, usuario.email)}), 200


@auth_bp.post("/2fa/totp/activar")
@jwt_required()
def activar_totp():
    usuario = _usuario_actual()
    f = db.session.get(Usuario2FA, usuario.id)
    if not f or f.activo:
        return jsonify({"error": "Primero empieza el alta del doble factor"}), 409
    bloqueo = _bloqueada(usuario)
    if bloqueo:
        return bloqueo
    datos = request.get_json(silent=True) or {}
    secreto = df.descifrar(f.secreto_cifrado)
    paso = df.verificar_totp(secreto, str(datos.get("codigo") or "")) if secreto else None
    if paso is None:
        return _contar_fallo(usuario, "ACTIVAR_2FA_FAIL")
    f.activo, f.ultimo_paso, f.activado_en = True, paso, datetime.now(timezone.utc)
    codigos = _juego_nuevo(usuario.id)
    log_accion(accion="ACTIVAR_2FA", tabla_afectada="auth.usuario", registro_id=usuario.id, usuario_id=usuario.id)
    db.session.commit()
    return jsonify({"message": "Doble factor activado", "codigos": codigos}), 200


@auth_bp.post("/2fa/totp/desactivar")
@jwt_required()
def desactivar_totp():
    usuario = _usuario_actual()
    f = db.session.get(Usuario2FA, usuario.id)
    if not f:
        return jsonify({"error": "El doble factor no está activo"}), 409
    datos = request.get_json(silent=True) or {}
    fallo = _confirmar_contrasena(usuario, str(datos.get("password") or ""))
    if fallo:
        return fallo
    if f.activo and not _segundo_factor_valido(usuario, str(datos.get("codigo") or "")):
        return _contar_fallo(usuario, "DESACTIVAR_2FA_FAIL")
    db.session.delete(f)
    log_accion(accion="DESACTIVAR_2FA", tabla_afectada="auth.usuario", registro_id=usuario.id, usuario_id=usuario.id)
    db.session.commit()
    return jsonify({"message": "Doble factor desactivado"}), 200


@auth_bp.post("/2fa/codigos")
@jwt_required()
def regenerar_codigos():
    """Un juego nuevo de códigos de recuperación (los anteriores dejan de valer). Pide la contraseña."""
    usuario = _usuario_actual()
    datos = request.get_json(silent=True) or {}
    fallo = _confirmar_contrasena(usuario, str(datos.get("password") or ""))
    if fallo:
        return fallo
    codigos = _juego_nuevo(usuario.id)
    log_accion(accion="CODIGOS_RECUPERACION_NUEVOS", tabla_afectada="auth.usuario", registro_id=usuario.id,
               usuario_id=usuario.id)
    db.session.commit()
    return jsonify({"codigos": codigos}), 200


# ── Poner contraseña nueva sin correo, con un código ───────────────────────
@auth_bp.post("/recuperacion/con-codigo")
def recuperar_con_codigo():
    """El usuario no recuerda su contraseña pero conserva un código de recuperación (o su app del doble factor)."""
    datos = request.get_json(silent=True) or {}
    ident = str(datos.get("identificador") or "").strip()[:150]
    codigo = str(datos.get("codigo") or "")[:40]
    nueva = str(datos.get("password_nueva") or "")
    errores = _cambiar_password_schema.validate({"actual": "x", "nueva": nueva})
    if errores.get("nueva"):
        return jsonify({"error": "Datos inválidos", "detalle": {"password_nueva": errores["nueva"]}}), 400
    generico = (jsonify({"error": "El usuario o el código no son correctos"}), 401)
    usuario = Usuario.query.filter(
        (db.func.lower(Usuario.email) == ident.lower()) | (db.func.lower(Usuario.username) == ident.lower())
    ).first() if ident else None
    if not usuario or not usuario.activo:
        verificar_sin_usuario(nueva)  # el mismo gasto de tiempo que con cuenta
        return generico
    bloqueo = _bloqueada(usuario)
    if bloqueo:
        return bloqueo
    if not _segundo_factor_valido(usuario, codigo):
        _contar_fallo(usuario, "RECUPERACION_FAIL")
        return generico
    usuario.password_hash = hash_password(nueva)
    usuario.intentos_fallidos, usuario.bloqueado_hasta = 0, None
    # Una sesión abierta con la contraseña vieja no debe sobrevivir.
    Sesion.query.filter(Sesion.usuario_id == usuario.id, Sesion.revocada.is_(False)).update(
        {"revocada": True}, synchronize_session=False)
    log_accion(accion="RECUPERACION_CON_CODIGO", tabla_afectada="auth.usuario", registro_id=usuario.id,
               usuario_id=usuario.id)
    db.session.commit()
    return jsonify({"message": "Contraseña actualizada. Ya puedes entrar."}), 200
