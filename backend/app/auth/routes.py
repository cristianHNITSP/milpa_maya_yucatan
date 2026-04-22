"""
Rutas de autenticación — SIGRIEGO.

Conforme a OWASP Top 10 (DOC4 CIB-2402 + DID-2401):
  A01 — Control de Acceso    : RBAC via JWT claims (nivel en token)
  A03 — Inyección            : marshmallow valida antes de tocar BD
  A07 — Fallos de Autenticación:
          • Verifica usuario activo y no bloqueado (bloqueado_hasta)
          • Usa verify_password (bcrypt, timing-safe)
  A09 — Logging y Monitoreo  : log_accion() en login/registro/logout
"""
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from app import db
from app.auth.models import Usuario
from app.auth.schemas import LoginSchema, RegisterSchema
from app.auth.utils import generate_tokens, hash_password, verify_password
from app.common.audit import log_accion

auth_bp = Blueprint("auth", __name__)

_register_schema = RegisterSchema()
_login_schema = LoginSchema()


# ─────────────────────────────────────────────────────────────
# POST /api/auth/register
# ─────────────────────────────────────────────────────────────

@auth_bp.post("/register")
def register():
    data = request.get_json(silent=True) or {}

    # A03 — Validación de entrada (marshmallow)
    errors = _register_schema.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    email = data["email"].strip().lower()
    username = data["username"].strip()
    password = data["password"]

    if Usuario.query.filter(
        (Usuario.email == email) | (Usuario.username == username)
    ).first():
        return jsonify({"error": "El email o username ya está registrado"}), 409

    usuario = Usuario(
        email=email,
        username=username,
        password_hash=hash_password(password),
    )
    db.session.add(usuario)
    db.session.flush()  # obtiene usuario.id antes del commit

    # A09 — Auditoría de registro
    log_accion(
        accion="REGISTER",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=usuario.id,
        datos_despues={"username": username, "email": email},
    )
    db.session.commit()

    tokens = generate_tokens(usuario.id)
    return jsonify({"user": usuario.to_dict(), **tokens}), 201


# ─────────────────────────────────────────────────────────────
# POST /api/auth/login
# ─────────────────────────────────────────────────────────────

@auth_bp.post("/login")
def login():
    """
    User login
    ---
    tags:
      - Authentication
    parameters:
      - name: body
        in: body
        required: true
        schema:
          id: Login
          required:
            - email
            - password
          properties:
            email:
              type: string
              format: email
              example: user@example.com
            password:
              type: string
              format: password
              example: password123
    responses:
      200:
        description: Login successful
      401:
        description: Invalid credentials
      423:
        description: Account locked
    """
    data = request.get_json(silent=True) or {}

    # A03 — Validación de entrada
    errors = _login_schema.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    email = data["email"].strip().lower()
    password = data["password"]

    usuario = Usuario.query.filter_by(email=email).first()

    # A07 — Respuesta genérica para no filtrar si el email existe
    if not usuario or not usuario.activo:
        return jsonify({"error": "Credenciales inválidas"}), 401

    # A07 — Verificar bloqueo temporal (brute-force mitigation)
    if usuario.bloqueado_hasta and usuario.bloqueado_hasta > datetime.now(timezone.utc):
        return jsonify({
            "error": "Cuenta bloqueada temporalmente",
            "bloqueado_hasta": usuario.bloqueado_hasta.isoformat(),
        }), 423

    if not verify_password(password, usuario.password_hash):
        # A09 — Auditar intento fallido
        log_accion(
            accion="LOGIN_FAIL",
            tabla_afectada="auth.usuario",
            registro_id=usuario.id,
            usuario_id=usuario.id,
        )
        db.session.commit()
        return jsonify({"error": "Credenciales inválidas"}), 401

    # Login exitoso — actualizar último acceso
    usuario.ultimo_login = datetime.now(timezone.utc)

    # A09 — Auditar login exitoso
    log_accion(
        accion="LOGIN_OK",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=usuario.id,
    )
    db.session.commit()

    tokens = generate_tokens(usuario.id)
    return jsonify({"user": usuario.to_dict(), **tokens}), 200


# ─────────────────────────────────────────────────────────────
# POST /api/auth/refresh
# ─────────────────────────────────────────────────────────────

@auth_bp.post("/refresh")
@jwt_required(refresh=True)
def refresh():
    identity = get_jwt_identity()
    usuario = db.session.get(Usuario, int(identity))
    if not usuario or not usuario.activo:
        return jsonify({"error": "Usuario no encontrado o inactivo"}), 404

    # Re-emite access token con claims de rol actualizados
    tokens = generate_tokens(usuario.id)
    return jsonify({"access_token": tokens["access_token"]}), 200


# ─────────────────────────────────────────────────────────────
# GET /api/auth/me
# ─────────────────────────────────────────────────────────────

@auth_bp.get("/me")
@jwt_required()
def me():
    identity = get_jwt_identity()
    usuario = db.session.get(Usuario, int(identity))
    if not usuario:
        return jsonify({"error": "Usuario no encontrado"}), 404
    return jsonify({"user": usuario.to_dict()}), 200
