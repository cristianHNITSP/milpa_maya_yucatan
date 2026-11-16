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
import uuid as _uuid
from datetime import datetime, timedelta, timezone

# OWASP A07 — Política de lockout por fuerza bruta.
MAX_INTENTOS_FALLIDOS = 5
DURACION_BLOQUEO = timedelta(minutes=15)

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import (
    get_jwt,
    get_jwt_identity,
    jwt_required,
    set_access_cookies,
    set_refresh_cookies,
    unset_jwt_cookies
)

from app import db
from app.auth.models import Rol, Sesion, Usuario, UsuarioRol
from app.auth.schemas import AdminAltaUsuarioSchema, AdminEditarUsuarioSchema, CambiarPasswordSchema, LoginSchema, PerfilUpdateSchema, RegisterSchema
from app.auth.utils import generate_tokens, hash_password, revocar_jti, verificar_sin_usuario, verify_password
from app.common.audit import log_accion
from app.common.eventos import DESTINO_TODOS, publicar
from app.auth.geoip import ubicacion_de_ip
from app.common.paginacion import paginar
from app.common.decorators import admin_required, investigador_required, NIVEL_ADMIN
from app.common.masivo import ErrorFila, ejecutar_masivo, ids_del_cuerpo

auth_bp = Blueprint("auth", __name__)

_register_schema = RegisterSchema()
_login_schema = LoginSchema()
_perfil_update_schema = PerfilUpdateSchema()
_cambiar_password_schema = CambiarPasswordSchema()
_admin_alta_schema = AdminAltaUsuarioSchema()
_admin_editar_schema = AdminEditarUsuarioSchema()

# Versión del aviso de datos que se acepta al registrarse. Se guarda junto a la
# fecha en `Usuario.consentimiento_version`.
#
# SUBIRLA cada vez que cambie el texto del aviso: sin eso, el registro solo
# prueba que la persona aceptó "algo", y no se puede saber si aceptó lo que hoy
# dice el aviso o una redacción anterior. Es también lo que permite pedir de
# nuevo el consentimiento a quien aceptó una versión vieja.
AVISO_DATOS_VERSION = "1.0" 


def _hash_token(token: str) -> str:
    """Hash de un JWT para guardarlo en `Sesion.refresh_token_hash` — SHA-256
    (no bcrypt: un JWT ya es de alta entropía, no una contraseña de baja
    entropía que haga falta encarecer contra fuerza bruta)."""
    import hashlib
    return hashlib.sha256(token.encode()).hexdigest()


def _confirmar_contrasena(usuario, password, *, mensaje="Contraseña incorrecta"):
    """`None` si `password` es la de la cuenta; si no, la respuesta de error.

    Las pantallas que piden la contraseña para confirmar (cambiarla, cambiar
    correo o usuario) la comprobaban SIN contar fallos: con una sesión robada
    se podía probar contraseñas sin freno y, acertada, quedarse con la
    cuenta. Ahora cada fallo cuenta con el MISMO bloqueo que el login
    (`MAX_INTENTOS_FALLIDOS` → `DURACION_BLOQUEO`) y, bloqueada, el hash se
    calcula igual para que el tiempo no lo delate.
    """
    ahora = datetime.now(timezone.utc)
    if usuario.bloqueado_hasta and usuario.bloqueado_hasta > ahora:
        verify_password(password or "", usuario.password_hash)
        return jsonify({"error": "Cuenta bloqueada temporalmente",
                        "bloqueado_hasta": usuario.bloqueado_hasta.isoformat()}), 423
    if password and verify_password(password, usuario.password_hash):
        return None
    usuario.intentos_fallidos = (usuario.intentos_fallidos or 0) + 1
    bloqueo = usuario.intentos_fallidos >= MAX_INTENTOS_FALLIDOS
    if bloqueo:
        usuario.bloqueado_hasta = ahora + DURACION_BLOQUEO
        usuario.intentos_fallidos = 0
    log_accion(accion="CONFIRMAR_LOCK" if bloqueo else "CONFIRMAR_FAIL",
               tabla_afectada="auth.usuario", registro_id=usuario.id, usuario_id=usuario.id)
    db.session.commit()
    if bloqueo:
        return jsonify({"error": "Cuenta bloqueada temporalmente",
                        "bloqueado_hasta": usuario.bloqueado_hasta.isoformat()}), 423
    # 403 y NO 401: la sesión es válida, lo que falla es la confirmación. Con
    # 401 el cliente lo tomaba por sesión vencida, renovaba y REPETÍA la
    # petición (frontend/src/utils/apiCliente.js::conRefresco): cada error
    # contaba doble y la cuenta se bloqueaba al tercer intento, no al quinto.
    return jsonify({"error": mensaje}), 403


def _username_desde_correo(email: str) -> str:
    """Genera un username a partir de la parte local del correo — el
    formulario de registro (RegistroPage.jsx) no pide username, solo
    nombre/correo/contraseña. Sanitiza a solo alfanumérico+guion_bajo
    (mismo patrón que ya exige `RegisterSchema.username_alfanumerico`) y
    añade un sufijo numérico si ya existe, en vez de fallar el registro por
    una colisión que al usuario no le importa."""
    import re
    base = re.sub(r"[^a-zA-Z0-9_]", "", email.split("@")[0]).lower() or "usuario"
    base = base[:140]  # deja margen para el sufijo dentro del límite de 150
    candidato = base
    sufijo = 1
    while Usuario.query.filter_by(username=candidato).first():
        sufijo += 1
        candidato = f"{base}{sufijo}"
    return candidato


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

    # Freno a los registros masivos (app/auth/antiabuso.py). Los campos de control salen del cuerpo antes de validar.
    from app.auth import antiabuso
    trampa, prueba = data.pop("sitio_web", None), data.pop("prueba", None)
    prueba = prueba if isinstance(prueba, dict) else {}
    if current_app.config.get("REGISTRO_ANTIABUSO", not current_app.config.get("TESTING")):
        if trampa:  # un campo que una persona no ve y un bot sí llena
            return jsonify({"error": "Datos inválidos"}), 400
        if not antiabuso.verificar_prueba(prueba.get("reto"), prueba.get("nonce")):
            return jsonify({"error": "No se pudo verificar que eres una persona. Recarga la página e inténtalo de nuevo.",
                            "codigo": "prueba_invalida"}), 400
        if antiabuso.tope_global_alcanzado():
            return jsonify({"error": "Hay muchos registros en este momento. Inténtalo en una hora."}), 429

    # A03 — Validación de entrada (marshmallow)
    errors = _register_schema.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    email = data["email"].strip().lower()
    if current_app.config.get("REGISTRO_ANTIABUSO", not current_app.config.get("TESTING")):
        problema = antiabuso.revisar_correo(email)
        if problema:
            return jsonify({"error": "Datos inválidos", "detalle": {"email": [problema]}}), 400
    nombre = data["nombre"].strip()
    apellido_paterno = (data.get("apellido_paterno") or "").strip() or None
    apellido_materno = (data.get("apellido_materno") or "").strip() or None
    password = data["password"]
    username = data.get("username", "").strip() or _username_desde_correo(email)

    # El hash ANTES de mirar si la cuenta existe: calculado después, "ya
    # registrado" salía al instante y "cuenta nueva" tras ~100 ms, y el
    # cronómetro enumeraba correos (ataque de tiempo, OWASP A07). Hace falta
    # igual para crearla, así que no cuesta nada de más.
    hash_nuevo = hash_password(password)
    if Usuario.query.filter(
        (Usuario.email == email) | (Usuario.username == username)
    ).first():
        return jsonify({"error": "El email o username ya está registrado"}), 409

    # ── ¿Venía dimensionando sin cuenta? ────────────────────────────────
    #
    # Si la petición trae la sesión de invitado, esta MISMA fila se
    # convierte en la cuenta en vez de crearse una nueva. No se copia nada:
    # la parcela que trazó, su proyecto, sus reportes y su auditoría ya
    # cuelgan de este `usuario_id` y se quedan donde están.
    #
    # Copiar habría sido lo fácil de escribir y lo peor de mantener: habría
    # que mover parcelas, celdas, proyectos, reportes y registros de
    # auditoría, y lo que se quedara atrás —hoy o el día que se añada una
    # tabla nueva— sería trabajo del agricultor perdido en silencio.
    invitado = _invitado_de_la_peticion()

    if invitado is not None:
        usuario = invitado
        usuario.email = email
        usuario.username = username
        usuario.nombre = nombre
        usuario.apellido_paterno = apellido_paterno
        usuario.apellido_materno = apellido_materno
        usuario.password_hash = hash_nuevo
        usuario.consentimiento_en = datetime.now(timezone.utc)
        usuario.consentimiento_version = AVISO_DATOS_VERSION
        # Deja de ser temporal: ya no caduca y ya no se barre.
        usuario.es_invitado = False
        usuario.invitado_expira_en = None
        usuario.adjudicado_en = datetime.now(timezone.utc)
        # Y deja de tener el rol de invitado: si se quedara, seguiría sin
        # poder guardar el proyecto que acaba de crear la cuenta para
        # guardar. El de agricultor se le da unas líneas más abajo, igual
        # que a cualquiera que se registre.
        rol_invitado = Rol.query.filter_by(clave="invitado").first()
        if rol_invitado is not None:
            UsuarioRol.query.filter_by(
                usuario_id=usuario.id, rol_id=rol_invitado.id).delete()
    else:
        usuario = Usuario(
            email=email,
            username=username,
            nombre=nombre,
            apellido_paterno=apellido_paterno,
            apellido_materno=apellido_materno,
            password_hash=hash_nuevo,
            # Constancia del consentimiento: cuándo y a qué versión del
            # aviso. El esquema ya exigió que llegara en `true`
            # (RegisterSchema), así que llegar aquí significa que se aceptó.
            consentimiento_en=datetime.now(timezone.utc),
            consentimiento_version=AVISO_DATOS_VERSION,
        )
        db.session.add(usuario)
    db.session.flush()  # obtiene usuario.id antes del commit

    # Rol por defecto: 'agricultor' — quien se registra solo (sin que un
    # admin lo dé de alta) es la audiencia principal de la app, la persona
    # que traza sus propias parcelas. Antes de esto register() no asignaba
    # NINGÚN rol — el usuario quedaba con "sin_rol"/nivel 0 (ver
    # Usuario.to_dict()), lo cual rompía cualquier pantalla que dependiera
    # del rol (Mi Perfil, el filtro de rol en PreferenciasMenu.jsx).
    rol_agricultor = Rol.query.filter_by(clave="agricultor").first()
    if rol_agricultor:
        db.session.add(UsuarioRol(usuario_id=usuario.id, rol_id=rol_agricultor.id))

    # A09 — Auditoría de registro
    log_accion(
        accion="REGISTER",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=usuario.id,
        datos_despues={
            "username": username,
            "email": email,
            "consentimiento_version": AVISO_DATOS_VERSION,
        },
    )
    db.session.commit()

    # Aviso de registro — asíncrono, no bloquea la respuesta del registro
    # (ver app/tasks.py::enviar_correo_registro; sin MAIL_USERNAME configurado
    # se omite en silencio, no falla el registro).
    from app.tasks import enviar_correo_registro
    enviar_correo_registro.delay(usuario.id)

    tokens = generate_tokens(usuario.id)
    response = jsonify({"user": usuario.to_dict(), "message": "Registro exitoso"})
    set_access_cookies(response, tokens["access_token"])
    set_refresh_cookies(response, tokens["refresh_token"])
    if invitado is not None:
        # Ya es cuenta: la cookie con la que se resumía el invitado no debe
        # sobrevivir (aparato compartido).
        response.delete_cookie(NOMBRE_COOKIE_RESUME, path="/api/auth")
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
    description: "Inicia sesión con correo o username y password. Retorna tokens de acceso y actualización, así como la información del usuario."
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

    identificador = data["identificador"].strip()
    password = data["password"]
    # .validate() solo revisa forma, no aplica load_default (eso es de .load())
    # — así que el default del schema no rellena nada aquí; se replica a mano.
    recordar = data.get("recordar", True)

    # Correo o username, sin que el usuario tenga que decir cuál de los dos
    # está escribiendo — ambos son únicos en la tabla, así que no hay
    # ambigüedad real. `func.lower()` en los dos lados porque el username no
    # se fuerza a minúsculas al registrarse (a diferencia del autogenerado,
    # ver _username_desde_correo) — sin esto, "JuanPerez" no podía entrar
    # escribiendo "juanperez".
    usuario = Usuario.query.filter(
        (db.func.lower(Usuario.email) == identificador.lower())
        | (db.func.lower(Usuario.username) == identificador.lower())
    ).first()

    # A07 — Respuesta genérica para no filtrar si el email existe. Y en el
    # MISMO tiempo: sin cuenta se verifica contra un hash de relleno, o el
    # cronómetro delataba qué correos existen (ver `verificar_sin_usuario`).
    if not usuario or not usuario.activo:
        verificar_sin_usuario(password)
        return jsonify({"error": "Credenciales inválidas"}), 401

    # A07 — Verificar bloqueo temporal (brute-force mitigation). Con el hash
    # calculado igual (y descartado): sin él, "bloqueada" salía más rápido
    # que "contraseña mala".
    if usuario.bloqueado_hasta and usuario.bloqueado_hasta > datetime.now(timezone.utc):
        verify_password(password, usuario.password_hash)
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

    # Contraseña correcta. Con doble factor activo todavía NO hay sesión: se devuelve un desafío firmado (5 min) y
    # el segundo factor (código de la app o código de recuperación) se comprueba en POST /login/2fa. Hasta entonces
    # los contadores de fallos NO se limpian: así adivinar el segundo factor cuenta para el mismo bloqueo.
    from app.auth.doble_factor import crear_desafio
    if _doble_factor_activo(usuario.id):
        return jsonify({"requiere_2fa": True, "desafio": crear_desafio(usuario.id, recordar),
                        "metodos": ["totp", "recuperacion"]}), 200
    return _iniciar_sesion(usuario, recordar)


def _doble_factor_activo(usuario_id: int) -> bool:
    from app.auth.models import Usuario2FA
    f = db.session.get(Usuario2FA, usuario_id)
    return bool(f and f.activo)


def _iniciar_sesion(usuario, recordar):
    """Crea la sesión y fija las cookies. Es lo que sigue a una autenticación COMPLETA (contraseña y, si la hay,
    segundo factor)."""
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

    # "Mantener sesión iniciada": sin marcarla, el refresh dura poco (1 día)
    # Y la cookie se manda SIN `max_age` (cookie de sesión de navegador —
    # desaparece al cerrarlo). Marcada, es el de siempre: 90 días
    # (JWT_REFRESH_TOKEN_EXPIRES) con cookie persistente. El acceso normal
    # (24h, JWT_ACCESS_TOKEN_EXPIRES) no cambia en ningún caso — lo único
    # que varía es cuánto puede el navegador renovarlo solo sin volver a
    # pedir contraseña.
    duracion_refresh = (
        current_app.config["JWT_REFRESH_TOKEN_EXPIRES"] if recordar else timedelta(days=1)
    )

    # ── Sesión activa (para "Mi perfil" → sesiones) ─────────────────────────
    # `Sesion` se crea ANTES de firmar los tokens para poder meter su propio
    # `id` como claim `sid` en los dos (ver generate_tokens) — así una
    # petición normal, autenticada solo con el access token, puede saber a
    # qué sesión pertenece sin tocar el refresh token (que nunca viaja en
    # esas peticiones). `refresh_token_hash` se completa después de generar
    # el token porque hace falta el token para hashearlo.
    # Placeholder, no una contraseña: se rellena 8 líneas más abajo con
    # `_hash_token(...)` una vez que el token existe.
    sesion = Sesion(
        usuario_id=usuario.id,
        refresh_token_hash="",  # nosec B106
        ip_origen=request.remote_addr,
        user_agent=request.headers.get("User-Agent"),
        expira_en=datetime.now(timezone.utc) + duracion_refresh,
        recordar=recordar,
    )
    db.session.add(sesion)
    db.session.flush()

    from flask_jwt_extended import decode_token
    tokens = generate_tokens(
        usuario.id,
        additional_claims={"sid": sesion.id},
        refresh_expires_delta=duracion_refresh,
    )
    access_csrf = decode_token(tokens["access_token"]).get("csrf")
    refresh_csrf = decode_token(tokens["refresh_token"]).get("csrf")

    sesion.refresh_token_hash = _hash_token(tokens["refresh_token"])
    db.session.commit()

    response = jsonify({
        "user": usuario.to_dict(),
        "message": "Login exitoso",
        "csrf_access_token": access_csrf,
        "csrf_refresh_token": refresh_csrf
    })
    set_access_cookies(response, tokens["access_token"])
    set_refresh_cookies(
        response, tokens["refresh_token"],
        max_age=int(duracion_refresh.total_seconds()) if recordar else None,
    )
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

    # Misma `Sesion` (mismo `sid`) que el refresh saliente — NO se crea una
    # fila nueva en cada refresh, solo se actualiza (ver login(), donde nace
    # la fila y el claim `sid`, y el comentario grande de generate_tokens).
    sid_previo = get_jwt().get("sid")
    sesion = db.session.get(Sesion, sid_previo) if sid_previo else None

    # El invitado NO hereda los 90 días: su ventana es de 5 h y se desliza
    # con cada refresco igual que la de una cuenta, pero corta. Sin esto, el
    # primer `/refresh` de un invitado lo dejaría 90 días dentro (recordar
    # arranca en True cuando no hay `Sesion`, y el invitado no tiene fila).
    es_invitado = get_jwt().get("rol") == "invitado" or usuario.es_invitado
    if es_invitado:
        recordar = False
        duracion_refresh = timedelta(hours=HORAS_SESION_INVITADO)
        duracion_access = timedelta(hours=HORAS_SESION_INVITADO)
    else:
        # Misma duración que el login original guardó (`Sesion.recordar`) — sin
        # esto, la PRIMERA renovación ya perdía el "no mantener sesión iniciada"
        # y volvía a los 90 días de siempre (ver el comentario grande de
        # `Sesion.recordar`, auth/models.py).
        recordar = sesion.recordar if sesion else True
        duracion_refresh = (
            current_app.config["JWT_REFRESH_TOKEN_EXPIRES"] if recordar else timedelta(days=1)
        )
        duracion_access = None

    # Re-emite access token con claims de rol actualizados
    from flask_jwt_extended import decode_token
    tokens = generate_tokens(
        usuario.id,
        additional_claims={"sid": sid_previo} if sid_previo else None,
        refresh_expires_delta=duracion_refresh,
        access_expires_delta=duracion_access,
    )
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
        # Idempotente: dos renovaciones simultáneas con el mismo refresh (dos
        # 401 a la vez) son del mismo usuario; la segunda no debe reventar
        # ni echarlo. Ver `revocar_jti`.
        revocar_jti(jti_previo, usuario.id, datetime.fromtimestamp(int(exp_previo), tz=timezone.utc))

    if sesion and not sesion.revocada:
        sesion.refresh_token_hash = _hash_token(tokens["refresh_token"])
        sesion.expira_en = datetime.now(timezone.utc) + duracion_refresh
        # Renovar es la ÚNICA prueba de que esa sesión sigue existiendo: quien
        # borró sus cookies o desinstaló el navegador no vuelve a pasar por
        # aquí. Es lo que permite que la lista distinga un dispositivo en uso
        # de uno abandonado.
        sesion.ultimo_uso = datetime.now(timezone.utc)

    db.session.commit()

    response = jsonify({
        "message": "Token renovado exitosamente",
        "csrf_access_token": access_csrf
    })
    set_access_cookies(response, tokens["access_token"])
    set_refresh_cookies(
        response, tokens["refresh_token"],
        max_age=int(duracion_refresh.total_seconds()) if recordar else None,
    )
    if es_invitado:
        _emitir_cookie_resume(response, usuario.id)  # ventana de resumen deslizante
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
        # Idempotente: cerrar sesión dos veces a la vez no es un error.
        revocar_jti(jti, usuario_id, expira_en)

        sid = payload.get("sid")
        if sid:
            sesion = db.session.get(Sesion, sid)
            if sesion:
                sesion.revocada = True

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
    # Salir de verdad: que no quede la cookie con la que se resumiría el
    # invitado — importa en un aparato compartido.
    response.delete_cookie(NOMBRE_COOKIE_RESUME, path="/api/auth")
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


# ─────────────────────────────────────────────────────────────
# PATCH /api/auth/me
# ─────────────────────────────────────────────────────────────

@auth_bp.patch("/me")
@jwt_required()
def actualizar_perfil():
    """
    Actualiza los datos del usuario actual (Mi Perfil → Datos personales).
    ---
    patch:
      summary: Actualiza el perfil propio
      tags: [Autenticación]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: OK
        '400':
          description: Datos inválidos
        '403':
          description: Contraseña incorrecta (requerida para cambiar el correo); la sesión sigue válida
        '423':
          description: Bloqueada por demasiados intentos (como el login)
        '409':
          description: Correo ya en uso
    """
    identity = int(get_jwt_identity())
    usuario = db.session.get(Usuario, identity)
    if not usuario:
        return jsonify({"error": "Usuario no encontrado"}), 404

    data = request.get_json(silent=True) or {}
    errors = _perfil_update_schema.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    # Username/email cambian identidad de acceso — piden confirmar la
    # contraseña actual antes de aplicarse (no basta con tener la sesión
    # abierta). Nombre y apellidos, en cambio, son de SOLO LECTURA aquí a
    # propósito — no llegan en `PerfilUpdateSchema`, así que si alguien los
    # manda, marshmallow ya los rechazó arriba como campos desconocidos.
    if "username" in data:
        nuevo = data["username"].strip()
        # Solo se pide contraseña si de verdad va a cambiar — reenviar el
        # mismo username (el formulario manda solo lo que cambió, pero la
        # API no debe asumirlo) no es un cambio de identidad.
        if nuevo != usuario.username:
            fallo = _confirmar_contrasena(usuario, data.get("password") or "")
            if fallo:
                return fallo
        if Usuario.query.filter(Usuario.username == nuevo, Usuario.id != usuario.id).first():
            return jsonify({"error": "Ese nombre de usuario ya está en uso"}), 409
        usuario.username = nuevo
    if "email" in data:
        nuevo = data["email"].strip().lower()
        if Usuario.query.filter(Usuario.email == nuevo, Usuario.id != usuario.id).first():
            return jsonify({"error": "Ese correo ya está en uso"}), 409
        if nuevo != usuario.email:
            # El correo es la otra identidad sensible (además del username,
            # que ya no se puede tocar) — se pide la contraseña igual que se
            # le pedía al username. La reverificación real (mandar un enlace
            # o código al correo nuevo) todavía no existe como sistema; por
            # ahora solo se deja constancia en el log de que este es el
            # punto donde debería dispararse, y se marca `email_verificado`
            # en falso (tampoco había reverificación antes de este cambio —
            # ver seed.py, se marca True a mano — así que no se pierde nada
            # que ya funcionara).
            fallo = _confirmar_contrasena(usuario, data.get("password") or "")
            if fallo:
                return fallo
            current_app.logger.info(
                "TODO: enviar correo de verificación a %s (usuario_id=%s) — "
                "sistema de reverificación de correo aún no implementado",
                nuevo, usuario.id,
            )
            usuario.email_verificado = False
        usuario.email = nuevo
    if "telefono" in data:
        usuario.telefono = (data["telefono"] or "").strip() or None
    if "organizacion" in data:
        usuario.organizacion = (data["organizacion"] or "").strip() or None
    # ── La ubicación real ────────────────────────────────────────────────
    # Se guarda el punto y, de él, el municipio, en UNA petición: antes el
    # cliente pedía el municipio a /gis/municipio-en y luego lo mandaba por
    # nombre, y el punto no se guardaba en ningún sitio.
    if data.get("ubicacion"):
        from app.gis.routes import municipio_de_wkt

        lat = float(data["ubicacion"]["lat"])
        lng = float(data["ubicacion"]["lng"])
        wkt = f"POINT({lng} {lat})"
        usuario.ubicacion = f"SRID=4326;{wkt}"
        usuario.ubicacion_decision = "aceptada"
        usuario.ubicacion_actualizada_en = datetime.now(timezone.utc)
        municipio = municipio_de_wkt(wkt)
        if municipio is not None and "municipio" not in data:
            usuario.municipio_id = municipio.id
    elif data.get("ubicacion_decision"):
        usuario.ubicacion_decision = data["ubicacion_decision"]

    if "municipio" in data:
        nombre_municipio = (data["municipio"] or "").strip()
        if nombre_municipio:
            from app.gis.models import Municipio
            municipio = Municipio.query.filter(
                db.func.lower(Municipio.nomgeo) == nombre_municipio.lower(),
            ).first()
            usuario.municipio_id = municipio.id if municipio else usuario.municipio_id
        else:
            usuario.municipio_id = None
    if "incluir_detalle_calculo" in data:
        usuario.incluir_detalle_calculo = bool(data["incluir_detalle_calculo"])

    db.session.commit()
    return jsonify({"user": usuario.to_dict()}), 200


# ─────────────────────────────────────────────────────────────
# POST /api/auth/password
# ─────────────────────────────────────────────────────────────

@auth_bp.post("/password")
@jwt_required()
def cambiar_password():
    """
    Cambia la contraseña del usuario actual (Mi Perfil → Seguridad).
    Pide la contraseña ACTUAL (no basta con tener la sesión abierta — mismo
    criterio que cambiar el username) y compara la nueva contra el hash ya
    guardado para rechazarla si es igual a la que ya tenía.
    ---
    post:
      summary: Cambia la contraseña propia
      tags: [Autenticación]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: OK
        '400':
          description: Datos inválidos, o la nueva contraseña es igual a la actual
        '403':
          description: Contraseña actual incorrecta; la sesión sigue válida
        '423':
          description: Bloqueada por demasiados intentos (como el login)
    """
    identity = int(get_jwt_identity())
    usuario = db.session.get(Usuario, identity)
    if not usuario:
        return jsonify({"error": "Usuario no encontrado"}), 404

    data = request.get_json(silent=True) or {}
    errors = _cambiar_password_schema.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    actual = data["actual"]
    nueva = data["nueva"]

    # A07 — hay que demostrar que se sabe la contraseña de verdad, no solo
    # tener el access token a mano (pudo quedarse abierto en un aparato
    # compartido). `verify_password` es timing-safe (scrypt vía Werkzeug,
    # ver auth/utils.py).
    fallo = _confirmar_contrasena(usuario, actual, mensaje="Contraseña actual incorrecta")
    if fallo:
        return fallo

    # Se trae el hash YA guardado (usuario.password_hash, cargado con el
    # resto de la fila — no hace falta una consulta aparte) y se compara la
    # nueva contra él con el mismo verificador que usa login(): si "coincide
    # con la actual" se rechaza el cambio en vez de guardar un hash nuevo
    # que produce la misma contraseña de siempre.
    if verify_password(nueva, usuario.password_hash):
        return jsonify({"error": "La nueva contraseña debe ser diferente de la actual"}), 400

    usuario.password_hash = hash_password(nueva)

    # Cambiar la contraseña cierra las DEMÁS sesiones activas (lo que ya
    # anunciaba el modal del frontend, sin cumplirlo todavía) — se marcan
    # `revocada` para que ninguna pueda renovar su access token (ver
    # refresh(): `if sesion and not sesion.revocada`); el access token que
    # ya tuvieran en mano sigue vivo hasta que expira solo (24h, no hay jti
    # guardado por sesión para tumbarlo al instante), pero no consigue uno
    # nuevo. La sesión ACTUAL (`sid` del propio access token de esta
    # petición) se deja intacta — cambiar tu contraseña no debe cerrarte tu
    # propia sesión de encima.
    sid_actual = get_jwt().get("sid")
    Sesion.query.filter(
        Sesion.usuario_id == usuario.id,
        Sesion.revocada.is_(False),
        Sesion.id != sid_actual,
    ).update({"revocada": True}, synchronize_session=False)

    log_accion(
        accion="CAMBIO_PASSWORD",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=usuario.id,
    )
    db.session.commit()
    return jsonify({"message": "Contraseña actualizada"}), 200


# ─────────────────────────────────────────────────────────────
# GET /api/auth/me/resumen
# ─────────────────────────────────────────────────────────────

@auth_bp.get("/me/resumen")
@jwt_required()
def me_resumen():
    """
    Resumen de la cuenta (parcelas / propuestas / borradores) — lo que pinta
    la tarjeta de "Mi perfil" (antes RESUMEN_CUENTA, mock).
    ---
    get:
      summary: Resumen de la cuenta del usuario actual
      tags: [Autenticación]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: OK
    """
    from app.parcelas.models import Parcela
    from app.calculos.models import ProyectoDimensionamiento

    identity = int(get_jwt_identity())

    parcelas = Parcela.query.filter_by(usuario_id=identity).filter(
        Parcela.estado_parcela != "borrador",
    ).count()
    borradores = Parcela.query.filter_by(usuario_id=identity, estado_parcela="borrador").count()
    propuestas = ProyectoDimensionamiento.query.filter_by(usuario_id=identity).count()

    return jsonify({
        "resumen": [
            {"clave": "parcelas", "label": "Parcelas", "valor": parcelas},
            {"clave": "propuestas", "label": "Propuestas", "valor": propuestas},
            {"clave": "borradores", "label": "Borradores", "valor": borradores},
        ],
    }), 200


# ─────────────────────────────────────────────────────────────
# GET /api/auth/sessions · DELETE /api/auth/sessions/<id>
# ─────────────────────────────────────────────────────────────

# Días sin renovar tras los que una sesión deja de contar como activa. Ver el
# comentario largo en `listar_sesiones`.
DIAS_SESION_INACTIVA = 7


def _dispositivo_de(user_agent: str | None) -> str:
    """Parseo simple de user-agent → 'Navegador · SO', sin librería nueva.
    Basta para lo que pide "Mi perfil" (no es detección forense)."""
    if not user_agent:
        return "Dispositivo desconocido"
    ua = user_agent
    if "Android" in ua:
        so = "Android"
    elif "iPhone" in ua or "iPad" in ua:
        so = "iOS"
    elif "Windows" in ua:
        so = "Windows"
    elif "Macintosh" in ua or "Mac OS" in ua:
        so = "macOS"
    elif "Linux" in ua:
        so = "Linux"
    else:
        so = "Desconocido"

    if "Edg/" in ua:
        nav = "Edge"
    elif "Chrome/" in ua:
        nav = "Chrome"
    elif "Firefox/" in ua:
        nav = "Firefox"
    elif "Safari/" in ua:
        nav = "Safari"
    else:
        nav = "Navegador"

    return f"{nav} · {so}"


@auth_bp.get("/sessions")
@jwt_required()
def listar_sesiones():
    """
    Sesiones activas del usuario actual (para "Mi perfil" → seguridad).
    `ubicacion` es aproximada, resuelta por IP (ver auth/geoip.py) — `null`
    si la IP es privada/local o el servicio externo no respondió.
    ---
    get:
      summary: Lista sesiones activas
      tags: [Autenticación]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: OK
    """
    identity = int(get_jwt_identity())
    sid_actual = get_jwt().get("sid")

    # ── Qué cuenta como sesión ACTIVA ───────────────────────────────────────
    # No basta con "no revocada y sin expirar": el refresh token dura 90 días,
    # así que un aparato al que le borraron las cookies seguía apareciendo
    # tres meses. El servidor no puede enterarse de que borraste tus cookies
    # —no hay forma, y quien te diga lo contrario se lo inventa—, pero sí puede
    # ver que esa sesión LLEVA SIN APARECER.
    #
    # Con el access token de 24h, cualquier sesión de verdad renueva al menos
    # una vez al día. Un margen de 7 días es holgado para quien no abre la app
    # en toda una semana, y hace que una sesión abandonada desaparezca sola en
    # días en vez de en meses.
    limite_inactividad = datetime.now(timezone.utc) - timedelta(days=DIAS_SESION_INACTIVA)
    consulta = Sesion.query.filter_by(usuario_id=identity, revocada=False).filter(
        Sesion.expira_en > datetime.now(timezone.utc),
        # `ultimo_uso` puede ser NULL en filas anteriores a la columna: se cae
        # a `created_at`, que es lo que se mostraba antes.
        db.func.coalesce(Sesion.ultimo_uso, Sesion.created_at) > limite_inactividad,
    ).order_by(db.func.coalesce(Sesion.ultimo_uso, Sesion.created_at).desc())

    sesiones, meta = paginar(consulta, lambda s: {
        "id": s.id,
        "dispositivo": _dispositivo_de(s.user_agent),
        "ubicacion": ubicacion_de_ip(s.ip_origen),
        # El dato real, no la fecha de creación. La etiqueta decía "último
        # acceso" y mandaba `created_at`: una sesión de tres meses recién
        # abierta y nunca vuelta a usar se anunciaba como reciente para siempre.
        "ultimo_acceso": (s.ultimo_uso or s.created_at).isoformat(),
        "creada_en": s.created_at.isoformat(),
        "actual": s.id == sid_actual,
    })

    return jsonify({"sesiones": sesiones, "meta": meta}), 200


def _echar_del_hub(sesiones: list[int]) -> None:
    """Cierra los sockets de avisos de esas sesiones.

    Revocar la sesión ya impide cualquier petición HTTP (el
    `token_in_blocklist_loader` de app/__init__.py la rechaza), pero el
    socket del hub se autenticó UNA vez, en el handshake, y se quedaría
    abierto recibiendo avisos en vivo hasta que su token venciera —hasta
    una hora en el aparato del que acaban de echar a alguien.

    Se manda por el mismo bus de Redis que el resto de eventos, pero el hub
    no lo reparte: lo trata como una orden y cierra esos sockets (ver
    hub/servidor.py::_cerrar_sesiones).
    """
    if not sesiones:
        return
    publicar("SESION_REVOCADA", {"sesiones": [int(s) for s in sesiones]},
             destino=DESTINO_TODOS)


@auth_bp.delete("/sessions/<int:sesion_id>")
@jwt_required()
def cerrar_sesion(sesion_id: int):
    """
    Revoca una sesión propia (cerrarla desde otro dispositivo).
    ---
    delete:
      summary: Cierra una sesión
      tags: [Autenticación]
      security:
        - BearerAuth: []
      parameters:
        - in: path
          name: sesion_id
          schema:
            type: integer
          required: true
      responses:
        '200':
          description: OK
        '404':
          description: Sesión no encontrada (o de otra cuenta)
    """
    identity = int(get_jwt_identity())
    sesion = db.session.get(Sesion, sesion_id)
    # Ajena o inexistente, la MISMA respuesta: con 403 para la ajena y 404
    # para la que no existe, probando ids se sabía cuáles eran sesiones
    # vivas de otras cuentas.
    if not sesion or sesion.usuario_id != identity:
        return jsonify({"error": "Sesión no encontrada"}), 404

    sesion.revocada = True
    db.session.commit()
    _echar_del_hub([sesion.id])
    return jsonify({"message": "Sesión cerrada"}), 200


@auth_bp.delete("/sessions")
@jwt_required()
def cerrar_otras_sesiones():
    """
    Revoca TODAS las sesiones propias salvo la actual (botón "Cerrar todas
    las demás sesiones" en Mi Perfil). Mismo mecanismo que ya usa
    cambiar_password() al cambiar la contraseña — se reutiliza aquí en vez
    de duplicarlo: marca `revocada` para que ninguna pueda renovar su
    access token (ver refresh(): `if sesion and not sesion.revocada`); el
    access token que ya tuvieran en mano sigue vivo hasta que expira solo,
    pero no consigue uno nuevo.
    ---
    delete:
      summary: Cierra todas las sesiones salvo la actual
      tags: [Autenticación]
      security:
        - BearerAuth: []
      responses:
        '200':
          description: OK, incluye cuántas se cerraron
    """
    identity = int(get_jwt_identity())
    sid_actual = get_jwt().get("sid")

    # Los ids se leen ANTES del UPDATE: después ya no hay forma de saber
    # cuáles se acaban de cerrar, y el hub necesita saberlo para echar sus
    # sockets.
    ids_cerradas = [
        f.id for f in Sesion.query.with_entities(Sesion.id).filter(
            Sesion.usuario_id == identity,
            Sesion.revocada.is_(False),
            Sesion.id != sid_actual,
        ).all()
    ]
    cerradas = Sesion.query.filter(
        Sesion.usuario_id == identity,
        Sesion.revocada.is_(False),
        Sesion.id != sid_actual,
    ).update({"revocada": True}, synchronize_session=False)

    log_accion(
        accion="CERRAR_OTRAS_SESIONES",
        tabla_afectada="auth.sesion",
        registro_id=identity,
        usuario_id=identity,
        datos_despues={"cerradas": cerradas},
    )
    db.session.commit()
    _echar_del_hub(ids_cerradas)
    return jsonify({"message": "Sesiones cerradas", "cerradas": cerradas}), 200


# ─────────────────────────────────────────────────────────────
# Administración de usuarios (admin y técnico) — el registro público
# (POST /register, arriba) SOLO asigna 'agricultor'; un rol como técnico o
# admin únicamente se crea desde aquí.
#
# Técnico y admin comparten esta pantalla (el panel /admin de Flask-Admin
# es aparte y SÍ es exclusivo de admin — ver app/admin_panel.py), pero no
# tienen el mismo permiso dentro de ella: un técnico puede dar de alta
# técnicos/agricultores pero NUNCA otro admin — ver el check
# de `rol_clave == "admin"` en crear_usuario_admin(). Solo un admin puede
# crear otro admin.
# ─────────────────────────────────────────────────────────────

@auth_bp.get("/admin/usuarios")
@jwt_required()
@investigador_required
def listar_usuarios_admin():
    """
    Padrón de usuarios, con su rol vigente — para el panel de administración.
    ---
    get:
      summary: Lista usuarios (admin)
      tags: [Autenticación]
      security:
        - BearerAuth: []
      parameters:
        - in: query
          name: rol
          schema:
            type: string
          required: false
        - in: query
          name: tipo
          schema:
            type: string
            enum: [registrados, invitados, todos]
            default: registrados
          required: false
      responses:
        '200':
          description: OK
        '403':
          description: Sin permisos de administrador
    """
    # ?eliminados=1 invierte el filtro — es la vista de "Eliminados" del
    # panel de usuarios, la misma consulta con deleted_at IS NOT NULL en
    # vez de IS NULL (mismo criterio que catalogo/routes.py).
    if request.args.get("eliminados") == "1":
        query = Usuario.query.filter(Usuario.deleted_at.isnot(None))
    else:
        query = Usuario.query.filter(Usuario.deleted_at.is_(None))

    # `?tipo=` decide entre cuentas registradas e invitados — DEFAULT
    # 'registrados'. Antes este endpoint no distinguía y el padrón de
    # usuarios se llenaba de sesiones de invitado (medido: 31 de 50 filas,
    # el 62 % de la lista): alguien que dimensionó sin cuenta y cuya sesión
    # no ha caducado todavía (`DIAS_INVITADO`, ver sesion_invitado() más
    # abajo) se veía mezclado con las cuentas de verdad, ahogándolas.
    #
    # Mismo criterio que los KPIs del panel (`app/panel/routes.py`), que ya
    # excluyen `es_invitado` de "usuarios" por la misma razón — este
    # endpoint es el que faltaba alinear. 'invitados' y 'todos' quedan
    # disponibles para quien de verdad necesite verlos (dar seguimiento a
    # una sesión, o auditar cuántas hay).
    tipo = request.args.get("tipo", "registrados").strip().lower()
    if tipo == "invitados":
        query = query.filter(Usuario.es_invitado.is_(True))
    elif tipo != "todos":
        query = query.filter(Usuario.es_invitado.is_(False))

    rol_filtro = request.args.get("rol", "").strip().lower()

    # Los dos filtros de abajo entran en la CONSULTA, no en la lista ya
    # traída. Filtrar después de paginar daría páginas cortas —se quitan
    # filas de las diez que llegaron— y un total que cuenta lo que el
    # usuario no puede ver. Es la misma trampa de contar la ventana en vez
    # de la tabla.
    #
    # Un técnico NO ve las cuentas de administrador.
    #
    # El permiso para tocarlas ya estaba bien puesto —togglear_activo_admin()
    # devuelve 403 si un técnico intenta activar o desactivar un admin— pero el
    # listado no filtraba nada, así que se las enseñaba igual. El resultado era
    # una pantalla con filas sobre las que el propio servidor ya sabía que no se
    # iba a poder actuar: se veía un interruptor apagado sin explicación y se
    # reportó como "me salen usuarios de tipo admin y no debería ser así".
    #
    # Un listado no debe enseñar lo que su acción va a rechazar. Y además es
    # información de más: quién administra el sistema no le hace falta a un
    # técnico para su trabajo.
    if get_jwt().get("nivel", 0) < NIVEL_ADMIN:
        query = query.filter(~Usuario.roles.any(UsuarioRol.rol.has(Rol.clave == "admin")))

    if rol_filtro:
        query = query.filter(Usuario.roles.any(UsuarioRol.rol.has(Rol.clave == rol_filtro)))

    # Activos e inactivos de TODA la consulta, no de la página. Las píldoras
    # de la pantalla decían "6 activos" contando el arreglo que acababa de
    # llegar; con la lista paginada de diez en diez eso pasa a ser "cuántos
    # activos hay en esta página", que no es lo que la píldora promete.
    #
    # Van aquí y no del endpoint de estadísticas porque este SÍ tiene los
    # mismos filtros que la lista (un técnico no ve cuentas de admin), y una
    # cifra que no cuadra con la lista que hay debajo es peor que no ponerla.
    conteo_total = query.order_by(None).count()
    conteo_activos = query.order_by(None).filter(Usuario.activo.is_(True)).count()

    usuarios, meta = paginar(query.order_by(Usuario.created_at.desc()),
                             serializar=lambda u: u.to_dict())
    return jsonify({
        "usuarios": usuarios,
        "meta": meta,
        "conteos": {
            "total": conteo_total,
            "activos": conteo_activos,
            "inactivos": conteo_total - conteo_activos,
        },
    }), 200


@auth_bp.post("/admin/usuarios")
@jwt_required()
@investigador_required
def crear_usuario_admin():
    """
    Alta de usuario con rol explícito (técnico, admin, agricultor, ...).
    Un técnico puede dar de alta técnicos/agricultores, pero
    NUNCA otro admin — solo un admin puede crear otro admin.
    ---
    post:
      summary: Crea un usuario con rol (admin o técnico)
      tags: [Autenticación]
      security:
        - BearerAuth: []
      responses:
        '201':
          description: Creado
        '400':
          description: Datos inválidos o rol inexistente
        '403':
          description: Sin permisos suficientes (o técnico intentando crear un admin)
        '409':
          description: Email o username ya en uso
    """
    data = request.get_json(silent=True) or {}

    errors = _admin_alta_schema.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    email = data["email"].strip().lower()
    nombre = data["nombre"].strip()
    apellido_paterno = (data.get("apellido_paterno") or "").strip() or None
    apellido_materno = (data.get("apellido_materno") or "").strip() or None
    password = data["password"]
    rol_clave = data["rol"].strip().lower()
    username = data.get("username", "").strip() or _username_desde_correo(email)

    rol = Rol.query.filter_by(clave=rol_clave).first()
    if not rol:
        return jsonify({"error": "Datos inválidos", "detalle": {"rol": [f"El rol '{rol_clave}' no existe"]}}), 400

    # `nivel` del JWT ya refleja el rol vigente del actor (generate_tokens).
    # Un admin tiene nivel 100 (>= NIVEL_ADMIN=80); un técnico nivel 50 —
    # entra a este endpoint (investigador_required) pero no puede asignar
    # el rol 'admin' a nadie, ni siquiera a sí mismo.
    if rol_clave == "admin" and get_jwt().get("nivel", 0) < NIVEL_ADMIN:
        return jsonify({"error": "Solo un administrador puede crear otro administrador"}), 403

    if Usuario.query.filter(
        (Usuario.email == email) | (Usuario.username == username)
    ).first():
        return jsonify({"error": "El email o username ya está registrado"}), 409

    usuario = Usuario(
        email=email,
        username=username,
        nombre=nombre,
        apellido_paterno=apellido_paterno,
        apellido_materno=apellido_materno,
        password_hash=hash_password(password),
        # ── Consentimiento en un alta hecha por otra persona ─────────────────
        # Se registra igual que en el registro público, y no queda en NULL.
        #
        # El caso real es un técnico dando de alta a un agricultor que está
        # DELANTE de él, en campo: el consentimiento se dio de viva voz y quien
        # captura lo está recogiendo. Dejar la casilla vacía describiría mal esa
        # situación, y además dejaría a esas cuentas en un estado —"no consta"—
        # que no se puede resolver después sin volver a buscar a la persona.
        #
        # Lo que hace que esto NO sea inventar evidencia es que quién lo capturó
        # queda escrito: la entrada ADMIN_ALTA_USUARIO de auditoría lleva el id
        # del técnico o admin que hizo el alta (`usuario_id=admin_id`, más
        # abajo). Así, para cualquier cuenta se puede responder no solo "aceptó"
        # sino "aceptó ante quién". Un `true` suelto sin esa segunda mitad sí
        # sería un dato sin valor.
        consentimiento_en=datetime.now(timezone.utc),
        consentimiento_version=AVISO_DATOS_VERSION,
    )
    db.session.add(usuario)
    db.session.flush()

    admin_id = int(get_jwt_identity())
    db.session.add(UsuarioRol(usuario_id=usuario.id, rol_id=rol.id, asignado_por=admin_id))

    log_accion(
        accion="ADMIN_ALTA_USUARIO",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=admin_id,
        datos_despues={
            "username": username,
            "email": email,
            "rol": rol_clave,
            # Queda claro en la auditoría que el consentimiento se recogió en un
            # alta presencial y ante quién (el `usuario_id` de arriba).
            "consentimiento_version": AVISO_DATOS_VERSION,
            "consentimiento_origen": "alta-presencial",
        },
    )
    db.session.commit()

    return jsonify({"usuario": usuario.to_dict()}), 201


@auth_bp.patch("/admin/usuarios/<int:usuario_id>")
@jwt_required()
@investigador_required
def editar_usuario_admin(usuario_id: int):
    """
    Edita los datos y el rol de OTRO usuario, desde el panel de administración.

    Las mismas tres reglas que ya gobiernan el resto del panel, aquí también —
    no son nuevas, es que este endpoint no existía y por eso la pantalla no
    tenía forma de editar a nadie:

      1. Nadie se edita a sí mismo desde aquí (tu cuenta se cambia en Mi Perfil).
      2. Un técnico no toca cuentas de admin.
      3. Un técnico no puede ASCENDER a nadie a admin — ni a otro ni a sí mismo
         por interpósita cuenta. Sin esta tercera, las otras dos no valen nada:
         bastaría con hacer admin a un agricultor cualquiera y entrar con él.
    ---
    patch:
      summary: Edita un usuario y su rol (admin o técnico)
      tags: [Autenticación]
      security:
        - BearerAuth: []
      parameters:
        - in: path
          name: usuario_id
          schema:
            type: integer
          required: true
      responses:
        '200':
          description: OK
        '400':
          description: Datos inválidos, rol inexistente, o es tu propia cuenta
        '403':
          description: Sin permisos (técnico sobre cuenta admin, o asignando admin)
        '404':
          description: Usuario no encontrado
        '409':
          description: Correo ya en uso
    """
    data = request.get_json(silent=True) or {}
    errors = _admin_editar_schema.validate(data)
    if errors:
        return jsonify({"error": "Datos inválidos", "detalle": errors}), 400

    usuario = db.session.get(Usuario, usuario_id)
    if not usuario or usuario.deleted_at is not None:
        return jsonify({"error": "Usuario no encontrado"}), 404

    actor_id = int(get_jwt_identity())
    nivel_actor = get_jwt().get("nivel", 0)

    if usuario.id == actor_id:
        return jsonify({"error": "No puedes editar tu propia cuenta desde aquí"}), 400

    if nivel_actor < NIVEL_ADMIN and usuario.to_dict().get("rol") == "admin":
        return jsonify({"error": "Solo un administrador puede modificar una cuenta de administrador"}), 403

    # Un invitado no es una cuenta: no tiene nombre, correo ni rol que
    # editar (se le da el rol `invitado` y caduca solo). Lo único que cabe
    # con él es eliminarlo. Sin esta guarda el panel lo dejaba "editar" y
    # ponerle un rol de verdad, con lo que una sesión anónima se convertía
    # en una cuenta con permisos.
    if usuario.es_invitado:
        return jsonify({"error": "Un invitado no se edita; solo se puede eliminar"}), 403

    # Se guarda el ANTES completo para la auditoría. Un registro que solo diga
    # "se editó" no sirve para reconstruir qué pasó; lo que hace falta es de
    # qué a qué.
    antes = {
        "nombre": usuario.nombre,
        "apellido_paterno": usuario.apellido_paterno,
        "apellido_materno": usuario.apellido_materno,
        "email": usuario.email,
        "telefono": usuario.telefono,
        "organizacion": usuario.organizacion,
        "rol": usuario.to_dict().get("rol"),
    }

    if "email" in data:
        nuevo_email = data["email"].strip().lower()
        if Usuario.query.filter(Usuario.email == nuevo_email, Usuario.id != usuario.id).first():
            return jsonify({"error": "Ese correo ya está en uso"}), 409
        usuario.email = nuevo_email

    for campo in ("nombre", "apellido_paterno", "apellido_materno", "telefono", "organizacion"):
        if campo in data:
            valor = data[campo]
            # Cadena vacía = "borrar este dato", no "guardar un vacío". Solo
            # para los opcionales: `nombre` no se puede dejar en blanco y el
            # esquema ya lo impide con min=1.
            setattr(usuario, campo, (valor.strip() or None) if isinstance(valor, str) else valor)

    if "rol" in data:
        rol_clave = data["rol"].strip().lower()
        rol = Rol.query.filter_by(clave=rol_clave).first()
        if not rol:
            return jsonify({"error": "Datos inválidos", "detalle": {"rol": [f"El rol '{rol_clave}' no existe"]}}), 400
        if rol_clave == "admin" and nivel_actor < NIVEL_ADMIN:
            return jsonify({"error": "Solo un administrador puede asignar el rol de administrador"}), 403

        # El rol vigente se reemplaza, no se acumula: `Usuario.to_dict()` lee el
        # de mayor nivel, así que dejar el anterior puesto haría que quitarle
        # permisos a alguien no le quitara nada.
        UsuarioRol.query.filter_by(usuario_id=usuario.id).delete()
        db.session.add(UsuarioRol(usuario_id=usuario.id, rol_id=rol.id))
        db.session.flush()

    despues = usuario.to_dict()
    log_accion(
        accion="ADMIN_EDITAR_USUARIO",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=actor_id,
        datos_antes=antes,
        datos_despues={k: despues.get(k) for k in antes},
    )
    db.session.commit()

    return jsonify({"usuario": usuario.to_dict()}), 200


def _dar_de_baja_usuario(usuario_id: int, *, actor_id: int, actor_nivel: int) -> None:
    """El soft delete de una cuenta — mismas protecciones que
    togglear_activo_admin: nadie se elimina a sí mismo, un técnico no toca
    cuentas de admin. Vive aparte del endpoint por-id para que el borrado
    MASIVO (ver `eliminar_usuarios_varios`) corra exactamente esta misma
    regla fila por fila, en vez de reescribirla."""
    usuario = db.session.get(Usuario, usuario_id)
    if not usuario or usuario.deleted_at is not None:
        raise ErrorFila("Usuario no encontrado", 404)
    if usuario.id == actor_id:
        raise ErrorFila("No puedes eliminar tu propia cuenta", 400)
    if actor_nivel < NIVEL_ADMIN and usuario.to_dict().get("rol") == "admin":
        raise ErrorFila("Solo un administrador puede eliminar una cuenta de administrador", 403)

    usuario.deleted_at = datetime.now(timezone.utc)
    log_accion(
        accion="ADMIN_USUARIO_BAJA", tabla_afectada="auth.usuario",
        registro_id=usuario.id, usuario_id=actor_id,
    )


@auth_bp.delete("/admin/usuarios/<int:usuario_id>")
@jwt_required()
@investigador_required
def eliminar_usuario_admin(usuario_id: int):
    try:
        _dar_de_baja_usuario(
            usuario_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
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
    return jsonify({"message": "Usuario eliminado"}), 200


@auth_bp.post("/admin/usuarios/eliminar-varios")
@jwt_required()
@investigador_required
def eliminar_usuarios_varios():
    """Soft delete de varias cuentas de una vez. Cada id corre
    `_dar_de_baja_usuario` en su propio SAVEPOINT (ver
    `common/masivo.py`): el que ya no exista o sea la propia cuenta no
    tumba a los demás, solo se cuenta aparte."""
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    resultado = ejecutar_masivo(
        ids, lambda uid: _dar_de_baja_usuario(uid, actor_id=actor_id, actor_nivel=actor_nivel),
    )
    return jsonify(resultado), 200


def _restaurar_usuario(usuario_id: int, *, actor_id: int, actor_nivel: int) -> None:
    """Aparte del endpoint por-id para que el restaurado MASIVO (ver
    `restaurar_usuarios_varios`) reutilice esta misma regla fila por fila."""
    usuario = db.session.get(Usuario, usuario_id)
    if not usuario:
        raise ErrorFila("Usuario no encontrado", 404)
    if usuario.deleted_at is None:
        raise ErrorFila("Este usuario no está eliminado", 400)
    if actor_nivel < NIVEL_ADMIN and usuario.to_dict().get("rol") == "admin":
        raise ErrorFila("Solo un administrador puede restaurar una cuenta de administrador", 403)

    usuario.deleted_at = None
    log_accion(
        accion="ADMIN_USUARIO_RESTAURAR", tabla_afectada="auth.usuario",
        registro_id=usuario.id, usuario_id=actor_id,
    )


@auth_bp.post("/admin/usuarios/<int:usuario_id>/restaurar")
@jwt_required()
@investigador_required
def restaurar_usuario_admin(usuario_id: int):
    try:
        _restaurar_usuario(
            usuario_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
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
    usuario = db.session.get(Usuario, usuario_id)
    return jsonify({"usuario": usuario.to_dict()}), 200


@auth_bp.post("/admin/usuarios/restaurar-varios")
@jwt_required()
@investigador_required
def restaurar_usuarios_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    resultado = ejecutar_masivo(
        ids, lambda uid: _restaurar_usuario(uid, actor_id=actor_id, actor_nivel=actor_nivel),
    )
    return jsonify(resultado), 200


def _purgar_usuario(usuario_id: int, *, actor_id: int, actor_nivel: int) -> None:
    """Hard delete real — exige que ya esté soft-eliminado. A diferencia
    del catálogo, aquí SÍ hay tablas con `ondelete` en modo NO ACTION
    (parcela, proyecto_dimensionamiento, reporte — verificado en vivo
    contra la BD real, no asumido): si el usuario tiene algo ahí, Postgres
    rechazaría el DELETE con un IntegrityError crudo — se anticipa con un
    409 claro en vez de dejarlo reventar como 500.

    Aparte del endpoint por-id por el mismo motivo que `_dar_de_baja_usuario`:
    el borrado MASIVO reutiliza esta función letra por letra."""
    usuario = db.session.get(Usuario, usuario_id)
    if not usuario:
        raise ErrorFila("Usuario no encontrado", 404)
    if usuario.deleted_at is None:
        raise ErrorFila("Primero hay que eliminar la cuenta (soft delete) antes de purgarla", 400)
    if actor_nivel < NIVEL_ADMIN and usuario.to_dict().get("rol") == "admin":
        raise ErrorFila("Solo un administrador puede purgar una cuenta de administrador", 403)

    from app.parcelas.models import Parcela
    from app.calculos.models import ProyectoDimensionamiento
    from app.reportes.models import Reporte
    bloqueos = []
    if Parcela.query.filter_by(usuario_id=usuario.id).first():
        bloqueos.append("tiene parcelas registradas")
    if ProyectoDimensionamiento.query.filter_by(usuario_id=usuario.id).first():
        bloqueos.append("tiene proyectos de dimensionamiento guardados")
    if Reporte.query.filter_by(usuario_id=usuario.id).first():
        bloqueos.append("tiene reportes generados")
    if bloqueos:
        raise ErrorFila(
            "No se puede purgar: " + "; ".join(bloqueos)
            + ". Elimina primero esos registros o deja la cuenta solo con baja (soft delete).",
            409,
        )

    log_accion(
        accion="ADMIN_USUARIO_BAJA_PERMANENTE", tabla_afectada="auth.usuario",
        registro_id=usuario.id, usuario_id=actor_id,
        datos_antes=usuario.to_dict(),
    )
    # Borrado en bloque de usuario_rol/sesion ANTES del delete del usuario
    # — probado en vivo, hace falta: aunque la BD tiene ON DELETE CASCADE
    # real en esas dos FK, el ORM de SQLAlchemy gestiona la relación
    # `Usuario.roles`/`Usuario.sesiones` a su manera por defecto (intenta
    # poner usuario_id=NULL en las filas relacionadas ANTES de dejar que
    # la BD cascadee) y esas columnas son NOT NULL — reventaba con
    # IntegrityError. Un delete en bloque, fuera de la relación ORM, evita
    # ese paso intermedio y deja que sea un borrado limpio.
    UsuarioRol.query.filter_by(usuario_id=usuario.id).delete()
    Sesion.query.filter_by(usuario_id=usuario.id).delete()
    db.session.delete(usuario)


@auth_bp.delete("/admin/usuarios/<int:usuario_id>/permanente")
@jwt_required()
@investigador_required
def eliminar_usuario_permanente(usuario_id: int):
    try:
        _purgar_usuario(
            usuario_id, actor_id=int(get_jwt_identity()), actor_nivel=get_jwt().get("nivel", 0),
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
    return jsonify({"message": "Usuario eliminado permanentemente"}), 200


@auth_bp.post("/admin/usuarios/eliminar-varios/permanente")
@jwt_required()
@investigador_required
def eliminar_usuarios_permanente_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    actor_id = int(get_jwt_identity())
    actor_nivel = get_jwt().get("nivel", 0)
    resultado = ejecutar_masivo(
        ids, lambda uid: _purgar_usuario(uid, actor_id=actor_id, actor_nivel=actor_nivel),
    )
    return jsonify(resultado), 200


@auth_bp.patch("/admin/usuarios/<int:usuario_id>/activo")
@jwt_required()
@investigador_required
def togglear_activo_admin(usuario_id: int):
    """
    Activa o desactiva una cuenta. Nadie puede editarse/desactivarse a sí
    mismo desde aquí (evita que el único admin se bloquee solo, y evita
    que cualquiera se "autoadministre"). Un técnico, además, no puede
    tocar cuentas de admin — solo otro admin puede.
    ---
    patch:
      summary: Activa/desactiva un usuario (admin o técnico)
      tags: [Autenticación]
      security:
        - BearerAuth: []
      parameters:
        - in: path
          name: usuario_id
          schema:
            type: integer
          required: true
      responses:
        '200':
          description: OK
        '400':
          description: No puedes editar tu propia cuenta desde aquí
        '403':
          description: Sin permisos suficientes (o técnico intentando tocar una cuenta admin)
        '404':
          description: Usuario no encontrado
    """
    data = request.get_json(silent=True) or {}
    if "activo" not in data or not isinstance(data["activo"], bool):
        return jsonify({"error": "Datos inválidos", "detalle": {"activo": ["Requerido, booleano"]}}), 400

    usuario = db.session.get(Usuario, usuario_id)
    if not usuario:
        return jsonify({"error": "Usuario no encontrado"}), 404

    # Nadie se edita a sí mismo desde el panel de administración de
    # usuarios (ni admin ni técnico) — el cambio de tu propia cuenta pasa
    # por Mi Perfil, no por aquí. Antes solo se bloqueaba desactivarse;
    # ahora se bloquea cualquier cambio sobre la propia cuenta.
    if usuario.id == int(get_jwt_identity()):
        return jsonify({"error": "No puedes editar tu propia cuenta desde aquí"}), 400

    if usuario.es_invitado:
        return jsonify({"error": "Un invitado no se da de alta ni de baja; solo se puede eliminar"}), 403

    # Un técnico no puede tocar cuentas de admin — solo dar de baja/alta
    # a técnicos o agricultores.
    if get_jwt().get("nivel", 0) < NIVEL_ADMIN and usuario.to_dict().get("rol") == "admin":
        return jsonify({"error": "Solo un administrador puede modificar una cuenta de administrador"}), 403

    admin_id = int(get_jwt_identity())

    usuario.activo = data["activo"]

    log_accion(
        accion="ADMIN_TOGGLE_ACTIVO",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=admin_id,
        datos_despues={"activo": usuario.activo},
    )
    db.session.commit()

    return jsonify({"usuario": usuario.to_dict()}), 200


# ─────────────────────────────────────────────────────────────
# POST /api/auth/invitado — dimensionar sin cuenta
# ─────────────────────────────────────────────────────────────

# Cuánto vive el TRABAJO de alguien que no se registró — la fila y sus
# parcelas. Suficiente para cerrar el trámite con calma (traza la parcela,
# la enseña en casa, vuelve al día siguiente a descargar la propuesta) y no
# tanto como para que la tabla se llene de gente que probó una vez. Al
# registrarse deja de contar: la fila se convierte en la cuenta y
# `invitado_expira_en` se apaga.
DIAS_INVITADO = 30

# ── Dos relojes para el invitado, no uno ────────────────────────────────
#
# `DIAS_INVITADO` (arriba) es RETENCIÓN: cuántos días se conserva lo que
# dimensionó para que pueda volver y adjudicárselo al registrarse.
#
# `HORAS_SESION_INVITADO` es la SESIÓN abierta: cuántas horas puede el
# navegador actuar como ese invitado sin volver a establecerse. Corta (5 h)
# a propósito — un aparato de campo compartido no debe quedar dentro de la
# sesión de un desconocido durante días. Pasadas las 5 h de inactividad,
# los tokens de acceso/refresco mueren y hay que RESUMIR (ver
# `/invitado/resume`): eso reengancha LA MISMA fila —no crea un invitado
# nuevo ni pierde el trazo— mientras la cookie de resumen siga viva y la
# fila no se haya adjudicado ni caducado.
HORAS_SESION_INVITADO = 5

# Cookie HttpOnly de larga vida (misma ventana que la retención) que guarda
# un token firmado con el que `/invitado/resume` vuelve a abrir la sesión
# de ESTE invitado. Es lo único que sobrevive a que expiren los tokens de
# 5 h. Se borra al salir del modo invitado y al registrarse.
NOMBRE_COOKIE_RESUME = "invitado_resume"


def _emitir_cookie_resume(response, usuario_id: int) -> None:
    """Pone (o renueva) la cookie de resumen del invitado en `response`."""
    from flask_jwt_extended import create_access_token

    token = create_access_token(
        identity=str(usuario_id),
        additional_claims={"proposito": "invitado_resume"},
        expires_delta=timedelta(days=DIAS_INVITADO),
    )
    response.set_cookie(
        NOMBRE_COOKIE_RESUME,
        token,
        max_age=int(timedelta(days=DIAS_INVITADO).total_seconds()),
        httponly=True,
        secure=current_app.config.get("JWT_COOKIE_SECURE", False),
        samesite=current_app.config.get("JWT_COOKIE_SAMESITE", "Lax"),
        path="/api/auth",
    )


def _resume_con_motivo():
    """(usuario, motivo) de la cookie de resumen. `usuario` solo si sigue
    siendo resumible; si no, `motivo` dice POR QUÉ, para que la app no le
    diga a todo el mundo "caducó a los 30 días" (reportado: salía a quien
    llevaba días, no semanas):

      · sin_cookie  — el navegador no la trae (borrada, otro navegador u
                      otra dirección, bloqueo de cookies);
      · no_existe   — la fila ya no está: `purgar_invitados_vacios` borra al
                      día siguiente a los invitados que no guardaron nada;
      · adjudicada  — ese invitado ya se convirtió en una cuenta;
      · caducada    — pasaron sus 30 días (o se desactivó).
    Nunca levanta."""
    from flask_jwt_extended import decode_token

    crudo = request.cookies.get(NOMBRE_COOKIE_RESUME)
    if not crudo:
        return None, "sin_cookie"
    try:
        claims = decode_token(crudo)
    except Exception:  # noqa: BLE001 — la firma de 30 días venció o es ilegible
        return None, "caducada"
    if claims.get("proposito") != "invitado_resume":
        return None, "sin_cookie"
    usuario = db.session.get(Usuario, int(claims.get("sub", 0)))
    if usuario is None:
        return None, "no_existe"
    if usuario.adjudicado_en is not None or not usuario.es_invitado:
        return None, "adjudicada"
    ahora = datetime.now(timezone.utc)
    if not usuario.activo or usuario.invitado_expira_en is None or usuario.invitado_expira_en <= ahora:
        return None, "caducada"
    return usuario, None


def _usuario_de_cookie_resume():
    """El invitado que la cookie de resumen identifica, si sigue siendo
    resumible; `None` en cualquier otro caso (ver `_resume_con_motivo`)."""
    return _resume_con_motivo()[0]


def _tokens_invitado(usuario_id: int) -> dict:
    """Access + refresh de invitado, ambos acotados a `HORAS_SESION_INVITADO`."""
    ventana = timedelta(hours=HORAS_SESION_INVITADO)
    return generate_tokens(
        usuario_id,
        refresh_expires_delta=ventana,
        access_expires_delta=ventana,
    )


@auth_bp.post("/invitado")
def sesion_invitado():
    """Abre una sesión sin cuenta, para poder dimensionar.

    ── Por qué un usuario de verdad y no una sesión anónima ────────────

    Porque todo lo de abajo —parcelas, proyectos, reportes, auditoría,
    estadísticas— cuelga de `usuario_id`, y ninguna de esas partes debería
    tener que aprender que existe un segundo tipo de dueño. Con una fila
    normal marcada `es_invitado`, el invitado se cuenta solo en las
    estadísticas ("dimensionó sin cuenta" es una consulta, no un contador
    aparte) y la auditoría lo registra igual que a cualquiera.

    Lo que un invitado NO puede hacer se decide por el NIVEL de su rol
    (10, entre solo-lectura y agricultor), como todo lo demás del sistema.

    ── Qué se guarda de quien no se registró ───────────────────────────

    Lo mínimo para que exista la fila. El `username` y el `email` son
    sintéticos —la tabla los pide únicos y no nulos— y llevan el uuid, que
    no dice nada de nadie. NO se pide ni se inventa nombre, teléfono ni
    correo real: no ha aceptado ningún aviso de datos, así que no hay
    consentimiento para guardar nada suyo (`consentimiento_en` queda en
    NULL, que significa "no consta", ver las columnas del modelo).

    La contraseña es aleatoria y se tira: nadie va a entrar con ella. Se
    pone porque `password_hash` es NOT NULL, y dejarla vacía o fija haría
    de estas filas una puerta abierta.
    """
    import secrets

    usuario = Usuario(
        username=f"invitado-{_uuid.uuid4().hex[:16]}",
        email=f"invitado-{_uuid.uuid4().hex[:16]}@invitado.local",
        es_invitado=True,
        invitado_expira_en=datetime.now(timezone.utc) + timedelta(days=DIAS_INVITADO),
        # Sin nombre, sin teléfono, sin consentimiento: no ha aceptado nada.
        activo=True,
    )
    usuario.password = secrets.token_urlsafe(32)
    db.session.add(usuario)
    db.session.flush()

    rol = Rol.query.filter_by(clave="invitado").first()
    if rol is None:
        # Sin el rol no hay nivel, y sin nivel el JWT saldría con permisos
        # por omisión. Antes eso que arriesgarse: lo siembra la migración
        # 8ffeedf79f10, y que falte significa que la base no está al día.
        db.session.rollback()
        current_app.logger.error("Falta el rol 'invitado': ¿migraciones al día?")
        return jsonify({
            "error": "El servicio no está disponible por el momento",
        }), 503
    db.session.add(UsuarioRol(usuario_id=usuario.id, rol_id=rol.id))

    log_accion(
        accion="SESION_INVITADO",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=usuario.id,
        datos_despues={"expira_en": usuario.invitado_expira_en.isoformat()},
    )
    db.session.commit()

    # Sesión de 5 h (ver HORAS_SESION_INVITADO). Sin `Sesion` en la tabla: un
    # invitado es efímero y se pueden crear en ráfaga (AuthContext.jsx lo
    # documenta), llenar `sesion` de filas de un solo uso no aporta nada. La
    # cookie de resumen es lo que deja volver a la MISMA fila tras las 5 h.
    tokens = _tokens_invitado(usuario.id)
    response = jsonify({
        "user": usuario.to_dict(),
        "invitado": True,
        "expira_en": usuario.invitado_expira_en.isoformat(),
        "message": "Puedes dimensionar tu parcela. Para guardarla necesitas una cuenta.",
    })
    set_access_cookies(response, tokens["access_token"])
    set_refresh_cookies(response, tokens["refresh_token"])
    _emitir_cookie_resume(response, usuario.id)
    return response, 201


@auth_bp.post("/invitado/resume")
def resumir_invitado():
    """Reabre la sesión de 5 h de un invitado que ya existe, a partir de la
    cookie de resumen (ver NOMBRE_COOKIE_RESUME). Reengancha LA MISMA fila:
    no crea un invitado nuevo y no toca su trazo. 401 si la cookie no vale o
    la fila ya no es resumible (adjudicada, caducada, desactivada) — ahí el
    cliente pide un invitado nuevo (`POST /invitado`)."""
    usuario, motivo = _resume_con_motivo()
    if usuario is None:
        return jsonify({"error": "No hay sesión de invitado que reanudar", "motivo": motivo}), 401

    log_accion(
        accion="SESION_INVITADO_RESUME",
        tabla_afectada="auth.usuario",
        registro_id=usuario.id,
        usuario_id=usuario.id,
        datos_despues={"expira_en": usuario.invitado_expira_en.isoformat()},
    )
    db.session.commit()

    tokens = _tokens_invitado(usuario.id)
    response = jsonify({
        "user": usuario.to_dict(),
        "invitado": True,
        "expira_en": usuario.invitado_expira_en.isoformat(),
        "message": "Sesión de invitado reanudada.",
    })
    set_access_cookies(response, tokens["access_token"])
    set_refresh_cookies(response, tokens["refresh_token"])
    _emitir_cookie_resume(response, usuario.id)  # ventana deslizante
    return response, 200


def _invitado_de_la_peticion():
    """El usuario invitado que manda esta petición, si lo hay.

    `register()` es público —no lleva `@jwt_required`— porque quien se
    registra normalmente no trae ningún token. Pero quien viene de
    dimensionar sin cuenta SÍ trae el suyo, y de eso depende que su trabajo
    se conserve. Así que el token se mira de forma OPCIONAL: si está y es
    de un invitado vivo, se devuelve su fila; en cualquier otro caso,
    `None` y el registro sigue su camino de siempre.

    Nunca levanta: un token vencido, ilegible o de una cuenta normal no
    puede impedir que alguien se registre.
    """
    from flask_jwt_extended import get_jwt, verify_jwt_in_request

    try:
        verify_jwt_in_request(optional=True)
        claims = get_jwt()
    except Exception:  # noqa: BLE001 — un token roto no bloquea un registro
        claims = None

    if claims and claims.get("rol") == "invitado":
        usuario = db.session.get(Usuario, int(claims.get("sub")))
        # `es_invitado` y no solo el claim: el token pudo emitirse antes de
        # que la fila se adjudicara, y adjudicar dos veces pisaría una
        # cuenta real.
        if usuario is not None and usuario.es_invitado:
            return usuario

    # Sin token de invitado vivo (p. ej. se registra >5 h después, ya
    # vencido) todavía puede venir la cookie de resumen: es la MISMA fila,
    # y perderla aquí sería perder el trazo justo al crear la cuenta.
    return _usuario_de_cookie_resume()


# Doble factor y recuperación: se registran sobre este mismo blueprint (import al final: usan `auth_bp` de aquí).
from app.auth import routes_2fa  # noqa: E402,F401


@auth_bp.get("/reto")
def reto_de_registro():
    """El reto de la prueba de trabajo del registro (público, un reto nuevo por llamada)."""
    from app.auth import antiabuso
    return jsonify(antiabuso.crear_reto()), 200
