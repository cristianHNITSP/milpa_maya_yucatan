"""
Rutas de autenticación — SIMDES.

Conforme a OWASP Top 10 (DOC4 CIB-2402 + DID-2401):
  A01 — Control de Acceso    : RBAC via JWT claims (nivel en token)
  A03 — Inyección            : marshmallow valida antes de tocar BD
  A07 — Fallos de Autenticación:
          • Verifica usuario activo y no bloqueado (bloqueado_hasta)
          • Usa verify_password (bcrypt, timing-safe)
  A09 — Logging y Monitoreo  : log_accion() en login/registro/logout
"""
from datetime import datetime, timedelta, timezone

# OWASP A07 — Política de lockout por fuerza bruta.
MAX_INTENTOS_FALLIDOS = 5
DURACION_BLOQUEO = timedelta(minutes=15)

from flask import Blueprint, jsonify, request
from flask_jwt_extended import (
    get_jwt,
    get_jwt_identity,
    jwt_required,
    set_access_cookies,
    set_refresh_cookies,
    unset_jwt_cookies
)

from app import db
from app.auth.models import TokenBlocklist, Usuario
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
    """
    Registro de nuevo usuario
    ---
    tags:
      - Autenticación
    summary: "Crear una cuenta nueva"
    description: "Registra un usuario proporcionando email, username y password. Al tener éxito, retorna los tokens y detalles del usuario."
    requestBody:
      required: true
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/RegisterSchema'
    responses:
      201:
        description: Registro exitoso
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/LoginResponse'
      400:
        description: Error de validación en los datos
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ErrorResponse'
      409:
        description: Conflicto - Email o username ya en uso
    """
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
    response = jsonify({"user": usuario.to_dict(), "message": "Registro exitoso"})
    set_access_cookies(response, tokens["access_token"])
    set_refresh_cookies(response, tokens["refresh_token"])
    return response, 201


# ─────────────────────────────────────────────────────────────
# POST /api/auth/login
# ─────────────────────────────────────────────────────────────

@auth_bp.post("/login")
def login():
    """
    Login de usuario
    ---
    tags:
      - Autenticación
    summary: "Autenticar un usuario existente"
    description: "Inicia sesión con email y password. Retorna tokens de acceso y actualización, así como la información del usuario."
    requestBody:
      required: true
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/LoginSchema'
    responses:
      200:
        description: Login exitoso
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/LoginResponse'
      400:
        description: Datos inválidos
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ErrorResponse'
      401:
        description: Credenciales inválidas
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ErrorResponse'
      423:
        description: Cuenta bloqueada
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
        # A07 — Lockout: incrementar contador y bloquear al alcanzar el umbral
        usuario.intentos_fallidos = (usuario.intentos_fallidos or 0) + 1
        bloqueo_activado = False
        if usuario.intentos_fallidos >= MAX_INTENTOS_FALLIDOS:
            usuario.bloqueado_hasta = datetime.now(timezone.utc) + DURACION_BLOQUEO
            usuario.intentos_fallidos = 0
            bloqueo_activado = True
        # A09 — Auditar intento fallido
        log_accion(
            accion="LOGIN_LOCK" if bloqueo_activado else "LOGIN_FAIL",
            tabla_afectada="auth.usuario",
            registro_id=usuario.id,
            usuario_id=usuario.id,
        )
        db.session.commit()
        if bloqueo_activado:
            return jsonify({
                "error": "Cuenta bloqueada temporalmente",
                "bloqueado_hasta": usuario.bloqueado_hasta.isoformat(),
            }), 423
        return jsonify({"error": "Credenciales inválidas"}), 401

    # Login exitoso — resetear contadores de fallos y bloqueo
    usuario.intentos_fallidos = 0
    usuario.bloqueado_hasta = None
    usuario.ultimo_login = datetime.now(timezone.utc)

    # A09 — Auditar login exitoso
    log_accion(
        accion="LOGIN_OK",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=usuario.id,
    )
    db.session.commit()

    from flask_jwt_extended import decode_token
    tokens = generate_tokens(usuario.id)
    access_csrf = decode_token(tokens["access_token"]).get("csrf")
    refresh_csrf = decode_token(tokens["refresh_token"]).get("csrf")
    
    response = jsonify({
        "user": usuario.to_dict(), 
        "message": "Login exitoso",
        "csrf_access_token": access_csrf,
        "csrf_refresh_token": refresh_csrf
    })
    set_access_cookies(response, tokens["access_token"])
    set_refresh_cookies(response, tokens["refresh_token"])
    return response, 200


# ─────────────────────────────────────────────────────────────
# POST /api/auth/refresh
# ─────────────────────────────────────────────────────────────

@auth_bp.post("/refresh")
@jwt_required(refresh=True)
def refresh():
    """
    Renovar Token de Acceso
    ---
    tags:
      - Autenticación
    summary: "Generar un nuevo token de acceso válido"
    description: "Provee un token de acceso fresco usando un refresh token válido enviado como Bearer."
    security:
      - Bearer: []
    responses:
      200:
        description: Token renovado exitosamente
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/TokenRefreshResponse'
      401:
        description: Token expirado o inválido
      404:
        description: Usuario no encontrado o inactivo
    """
    identity = get_jwt_identity()
    usuario = db.session.get(Usuario, int(identity))
    if not usuario or not usuario.activo:
        return jsonify({"error": "Usuario no encontrado o inactivo"}), 404

    # Re-emite access token con claims de rol actualizados
    from flask_jwt_extended import decode_token
    tokens = generate_tokens(usuario.id)
    access_csrf = decode_token(tokens["access_token"]).get("csrf")

    # ── Rotación deslizante del refresh token ─────────────────────────────
    # Pensado para campo (ver JWT_REFRESH_TOKEN_EXPIRES en config.py): antes
    # este endpoint solo reemitía el access token y el refresh original
    # seguía contando desde el login — es decir, la sesión SIEMPRE expiraba
    # a los 30/90 días exactos del login, sin importar cuánto se usara la
    # app. Reemitiendo también el refresh en cada llamada, la ventana se
    # corre hacia adelante cada vez que hay conectividad: mientras el
    # técnico se conecte aunque sea una vez dentro del plazo, la sesión no
    # muere nunca de verdad — solo expira si el aparato pasa el plazo
    # ENTERO sin ni una conexión exitosa.
    #
    # El refresh usado en ESTA llamada se manda a la blocklist: es rotación
    # real, no solo "extender la fecha" — un refresh token viejo filtrado no
    # sirve una vez que se usó para pedir uno nuevo.
    payload_previo = get_jwt()
    jti_previo = payload_previo.get("jti")
    exp_previo = payload_previo.get("exp")
    if jti_previo and exp_previo:
        db.session.add(TokenBlocklist(
            jti=jti_previo,
            usuario_id=usuario.id,
            expira_en=datetime.fromtimestamp(int(exp_previo), tz=timezone.utc),
        ))
        db.session.commit()

    response = jsonify({
        "message": "Token renovado exitosamente",
        "csrf_access_token": access_csrf
    })
    set_access_cookies(response, tokens["access_token"])
    set_refresh_cookies(response, tokens["refresh_token"])
    return response, 200

# ─────────────────────────────────────────────────────────────
# POST /api/auth/logout
# ─────────────────────────────────────────────────────────────

@auth_bp.post("/logout")
@jwt_required()
def logout():
    """
    Cerrar sesión
    ---
    tags:
      - Autenticación
    summary: "Revocar token y limpiar cookies de sesión"
    description: |
        Inserta el JTI del access token en la blocklist (revocación inmediata)
        y elimina las cookies JWT del navegador. Tras esta llamada el token
        usado deja de ser válido aunque su firma no haya expirado.
    responses:
      200:
        description: Sesión cerrada
      401:
        description: Token faltante o inválido
    """
    payload = get_jwt()
    jti = payload.get("jti")
    exp = payload.get("exp")
    sub = payload.get("sub")

    if jti and exp:
        # exp viene como timestamp epoch (UTC)
        expira_en = datetime.fromtimestamp(int(exp), tz=timezone.utc)
        try:
            usuario_id = int(sub) if sub is not None else None
        except (TypeError, ValueError):
            usuario_id = None
        db.session.add(TokenBlocklist(jti=jti, usuario_id=usuario_id, expira_en=expira_en))

        # A09 — Auditar cierre de sesión
        log_accion(
            accion="LOGOUT",
            tabla_afectada="auth.token_blocklist",
            registro_id=usuario_id,
            usuario_id=usuario_id,
        )
        db.session.commit()

    response = jsonify({"message": "Sesión cerrada exitosamente"})
    unset_jwt_cookies(response)
    return response, 200


# ─────────────────────────────────────────────────────────────
# GET /api/auth/me
# ─────────────────────────────────────────────────────────────

@auth_bp.get("/me")
@jwt_required()
def me():
    """
    Obtener Usuario Actual
    ---
    tags:
      - Autenticación
    summary: "Información del usuario autenticado"
    description: "Retorna los datos principales del usuario autenticado mediante el JWT provisto."
    security:
      - Bearer: []
    responses:
      200:
        description: Detalles del usuario actual
        content:
          application/json:
            schema:
              type: object
              properties:
                user:
                  $ref: '#/components/schemas/Usuario'
      401:
        description: No autenticado, token faltante o inválido
      404:
        description: Usuario no encontrado
    """
    identity = get_jwt_identity()
    usuario = db.session.get(Usuario, int(identity))
    if not usuario:
        return jsonify({"error": "Usuario no encontrado"}), 404
    return jsonify({"user": usuario.to_dict()}), 200
