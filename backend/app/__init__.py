import importlib
import os

import numpy as np
import re
import sys

from flask import Flask, jsonify
from flask_compress import Compress
from flask_caching import Cache
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from flask_mail import Mail
from flask_migrate import Migrate
from flask_sqlalchemy import SQLAlchemy
from flask_talisman import Talisman
from prometheus_flask_exporter import PrometheusMetrics
from flasgger import Swagger

from config import config

db = SQLAlchemy()
jwt = JWTManager()
migrate = Migrate()
cache = Cache()
# Compresión de respuestas. En producción Nginx ya comprime y este se hace a
# un lado (no recomprime lo ya comprimido); existe para que en DESARROLLO
# —que sirve directo desde Flask, sin Nginx delante— la API viaje igual de
# ligera. Medido en la consulta de negocios de Mérida: 180 KB -> 23 KB.
compress = Compress()
limiter = Limiter(key_func=get_remote_address)
mail = Mail()
metrics = PrometheusMetrics.for_app_factory()


# ─────────────────────────────────────────────────────────────
# Validación de entorno — FAIL FAST
# ─────────────────────────────────────────────────────────────

# Lo que el proceso necesita para arrancar, por entorno. La lista se declara
# aquí, en un solo sitio y por su nombre, para que se pueda leer de un vistazo
# qué hace falta desplegar — antes había que deducirlo leyendo config.py entero.
#
# Mismo patrón que usan los servicios de RSBO (el `requiredEnv` de cada
# `config/index.js`) y que el `utils/entorno.js` del frontend: si falta algo, el
# proceso NO ARRANCA. Un contenedor que se cae al segundo con un mensaje claro
# es infinitamente más barato que uno que levanta y falla a la tercera petición
# de un usuario, o —peor— que arranca con `SECRET_KEY = "change-me"` y firma
# sesiones con un secreto que está publicado en el repositorio.
_REQUERIDAS = {
    # En desarrollo casi todo tiene un valor por defecto razonable en
    # config.py, así que la lista está vacía a propósito: obligar a rellenar un
    # .env para levantar el proyecto en local es fricción sin beneficio.
    "development": [],
    "default": [],
    "testing": [],
    # En producción no hay valor por defecto que valga.
    "production": [
        "SECRET_KEY",
        "JWT_SECRET_KEY",
        "DATABASE_URL",
        "CORS_ORIGINS",
    ],
}

# Valores que existen pero NO cuentan como configurados: son los marcadores de
# posición de config.py. Sin esto, `SECRET_KEY=change-me` pasaba la comprobación
# de "está definida" y el fallo se descubría el día que alguien firmara un token
# con ella.
_MARCADORES = {"change-me", "jwt-change-me", "PRUEBA", "", "changeme", "todo"}


def _validar_entorno(app: Flask, env: str) -> None:
    """Aborta el arranque si falta configuración obligatoria.

    Se comprueba la VARIABLE DE ENTORNO, no el valor ya resuelto en la
    configuración: `app.config` puede traer un valor por defecto de config.py y
    entonces la comprobación no comprobaría nada.
    """
    faltantes = []
    for nombre in _REQUERIDAS.get(env, []):
        valor = (os.getenv(nombre) or "").strip()
        if not valor or valor.lower() in _MARCADORES:
            faltantes.append(nombre)

    if faltantes:
        detalle = "\n".join(f"  · {n}" for n in faltantes)
        raise RuntimeError(
            "\n"
            "═══════════════════════════════════════════════════════════════\n"
            f" CONFIGURACIÓN INCOMPLETA. El entorno '{env}' no puede arrancar\n"
            "═══════════════════════════════════════════════════════════════\n"
            f"Faltan estas variables (o tienen un valor de marcador):\n{detalle}\n\n"
            "Defínelas en el entorno del contenedor (docker-compose.yml → env_file\n"
            "o environment) o en backend/.env. Hay una plantilla en\n"
            "backend/.env.example con todas las que existen y para qué son.\n"
        )


def _enseñar_numpy_a_psycopg2() -> None:
    """Que psycopg2 sepa guardar los números de NumPy.

    ── Qué pasaba sin esto ─────────────────────────────────────────────

    El motor de cálculo trabaja con NumPy (interpolación GIS y balance
    mensual), así que buena parte de sus resultados son `numpy.float64`,
    no `float`. psycopg2 no conoce ese tipo y, en vez de fallar con algo
    legible, escribe su `repr` DENTRO del SQL: `np.float64(53.23)`.
    Postgres lo lee como el esquema "np" y contesta

        InvalidSchemaName: schema "np" does not exist

    …que no menciona ni NumPy, ni la columna, ni el valor. Guardar un
    proyecto reventaba con un 500 y ese mensaje.

    ── Por qué aquí y no convirtiendo en cada sitio ────────────────────

    Convertir columna por columna deja el agujero abierto: cualquier
    cifra nueva que salga del motor vuelve a caer en lo mismo, y el
    síntoma no señala la causa. Registrando el adaptador UNA vez, todo
    número de NumPy —el de hoy y el que se agregue mañana— viaja como el
    número que es.
    """
    from psycopg2.extensions import AsIs, register_adapter

    register_adapter(np.floating, lambda v: AsIs(repr(float(v))))
    register_adapter(np.integer, lambda v: AsIs(repr(int(v))))
    register_adapter(np.bool_, lambda v: AsIs("true" if v else "false"))


def create_app(env: str | None = None) -> Flask:
    if env is None:
        env = os.getenv("FLASK_ENV", "default")

    _enseñar_numpy_a_psycopg2()

    app = Flask(__name__)
    app.config.from_object(config[env])

    _validar_entorno(app, env)

    # ── La IP del CLIENTE, no la de nginx ────────────────────────────────────
    # La API vive detrás de UN proxy (nginx: el `edge` en producción, el de
    # :5443 en desarrollo). Sin esto `request.remote_addr` era la IP interna
    # de nginx para TODOS: la auditoría guardaba 172.18.x.x (comprobado: ni
    # una IP de cliente en `audit.auditoria`) y el limitador de login contaba
    # a todo el mundo como una sola IP — un abusador agotaba el cupo de los
    # demás y no había freno por IP para él.
    #
    # `x_for=1`: se confía en UN salto, el último valor de X-Forwarded-For,
    # que es el que añade nuestro nginx (`$proxy_add_x_forwarded_for`). Lo
    # que el cliente ponga a la izquierda en esa cabecera se ignora, así que
    # no puede inventarse la IP. Si algún día hay otro proxy delante
    # (Cloudflare, un balanceador), sube `PROXY_SALTOS`.
    from werkzeug.middleware.proxy_fix import ProxyFix
    saltos = int(os.getenv("PROXY_SALTOS", "1"))
    if saltos > 0:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=saltos, x_proto=saltos)

    # ── Flask-Talisman — Headers de seguridad HTTP (OWASP / NIST CSF) ────────
    #
    # Cabeceras inyectadas en CADA respuesta:
    #   • Strict-Transport-Security (HSTS) — obliga HTTPS en el navegador
    #   • X-Frame-Options: DENY         — previene clickjacking (OWASP A05)
    #   • X-Content-Type-Options: nosniff — previene MIME sniffing (OWASP A05)
    #   • Referrer-Policy               — limita info en cabecera Referer
    #   • Content-Security-Policy       — restringe orígenes de recursos
    #
    # ¿Cómo se maneja la seguridad de sesión y CSRF? (OWASP A01/A07)
    #   Esta API utiliza cookies HttpOnly para almacenar los tokens JWT.
    #   Para mitigar ataques CSRF (Cross-Site Request Forgery):
    #     1. Las cookies se configuran con SameSite=Lax (dev) o None (prod).
    #     2. Se utiliza el patrón "Double Submit Cookie": el backend envía un
    #        token CSRF en una cookie no-HttpOnly y el cliente lo reenvía en
    #        la cabecera X-CSRF-TOKEN en cada petición que muta estado.
    #     3. En producción, se activa el atributo 'Partitioned' (CHIPS) para
    #        compatibilidad con las nuevas políticas de cookies de Chrome.
    #
    # force_https=False en desarrollo (HTTP local); en producción Nginx maneja
    # la redirección 80→443 antes de que la petición llegue a Flask.
    Talisman(
        app,
        force_https=app.config.get("FORCE_HTTPS", False),
        strict_transport_security=True,
        strict_transport_security_max_age=31_536_000,   # 1 año
        strict_transport_security_include_subdomains=True,
        frame_options="DENY",
        x_content_type_options=True,
        referrer_policy="strict-origin-when-cross-origin",
        content_security_policy={
            # API REST: no sirve HTML; CSP es defensiva sobre los pocos
            # endpoints que devuelven contenido (health, errores JSON).
            "default-src": "'none'",
            "frame-ancestors": "'none'",
            # Swagger UI necesita 'unsafe-inline' y fuentes externas
            "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            "script-src": ["'self'", "'unsafe-inline'"],
            "img-src": ["'self'", "data:"],
            "font-src": ["'self'", "https://fonts.gstatic.com"],
            "connect-src": ["'self'"],
        },
        # Eliminamos nonces porque entran en conflicto con 'unsafe-inline' de Swagger
        content_security_policy_nonce_in=None,
    )

    # ── Prometheus — FCAPS-P Desempeño (DOC2 SCA-1002 §3) ───────────────────
    # Expone /metrics en formato Prometheus:
    #   • flask_http_request_duration_seconds — latencia por endpoint y método
    #   • flask_http_request_total            — conteo de requests por status
    #   • flask_http_request_exceptions_total — excepciones no capturadas
    # Scrapeable por Prometheus/Grafana para dashboards de QoS.
    # IMPORTANTE: proteger /metrics con firewall en producción (no es público).
    metrics.init_app(app)

    # Extensions
    db.init_app(app)

    # Avisos en vivo al hub de WebSockets. Se engancha a la sesión de
    # SQLAlchemy y no a cada ruta: ver app/common/eventos.py. Aquí, después
    # de init_app, porque necesita db.session ya configurada.
    from app.common.eventos import registrar_eventos_orm
    registrar_eventos_orm(db)
    jwt.init_app(app)
    cache.init_app(app)
    compress.init_app(app)
    limiter.init_app(app)
    mail.init_app(app)

    # ── Evitar rate-limiting en preflight de CORS ─────────────────────────────
    @limiter.request_filter
    def exempt_options():
        from flask import request
        return request.method == "OPTIONS"
    from app.common.audit import registrar_bloqueo
    app.after_request(registrar_bloqueo)  # 429 de /api/auth/* y 423 a la auditoría

    @app.after_request
    def handle_cookies_security(response):
        """
        Asegura que las cookies de JWT cumplan con CHIPS (Partitioned) en producción.
        Esto previene que Chrome las rechace en contextos cross-site (como GitHub Pages).
        """
        # Red de seguridad: en producción (JWT_COOKIE_SECURE) NINGUNA cookie
        # sale sin Secure, ni sin HttpOnly salvo las de CSRF de doble envío,
        # que el JS del cliente tiene que leer.
        if app.config.get("JWT_COOKIE_SECURE"):
            cookies = response.headers.getlist("Set-Cookie")
            if cookies:
                response.headers.remove("Set-Cookie")
                for c in cookies:
                    bajo = c.lower()
                    if "; secure" not in bajo:
                        c += "; Secure"
                    if "; httponly" not in bajo and not c.startswith("csrf_"):
                        c += "; HttpOnly"
                    response.headers.add("Set-Cookie", c)
        if app.config.get("JWT_COOKIE_SAMESITE") == "None" and app.config.get("JWT_COOKIE_PARTITIONED"):
            # Recorremos los headers de Set-Cookie y añadimos Partitioned si falta
            cookies = response.headers.getlist("Set-Cookie")
            if cookies:
                response.headers.remove("Set-Cookie")
                for cookie in cookies:
                    # Solo aplicamos a cookies de acceso o CSRF para no afectar otras
                    if any(x in cookie for x in ["token", "csrf"]):
                        if "Partitioned" not in cookie:
                            # Aseguramos que termine en punto y coma si no lo tiene
                            if not cookie.strip().endswith(";"):
                                cookie += ";"
                            cookie += " Partitioned"
                    response.headers.add("Set-Cookie", cookie)
        return response

    # ── ETag y 304 en las LECTURAS de la API ──────────────────────────────────
    #
    # Ninguna respuesta de la API llevaba validador de caché: cada visita a
    # Mis Parcelas o al resumen volvía a bajar las listas enteras (medido:
    # ~480 KB de `/api/gis/parcelas` y otros ~470 KB de `/api/calculos/
    # proyectos` por carga, sin haber cambiado nada). Con un ETag del cuerpo,
    # el navegador pregunta "¿sigue siendo esto?" y, si sí, recibe un 304
    # vacío y reutiliza lo que ya tiene.
    #
    # `private, no-cache`: se guarda solo en el navegador de esa persona y se
    # REVALIDA siempre — nunca se sirve algo viejo sin preguntar (los datos
    # cambian con el cálculo, el hub y el panel). Y la huella es del cuerpo,
    # así que otro usuario en el mismo navegador recibe su propia respuesta.
    #
    # Flask-Compress (registrado antes, corre DESPUÉS) añade `:gzip` al ETag;
    # el navegador lo devuelve así en If-None-Match, y aquí se quita.
    @app.after_request
    def etag_en_lecturas(response):
        import hashlib
        import re
        from flask import request
        if (request.method != "GET" or response.status_code != 200
                or not request.path.startswith("/api/")
                or request.path.startswith("/api/relieve/")
                or response.direct_passthrough
                or response.mimetype != "application/json"):
            return response
        etag = 'W/"%s"' % hashlib.blake2b(response.get_data(), digest_size=12).hexdigest()
        response.headers["ETag"] = etag
        response.headers.setdefault("Cache-Control", "private, no-cache")
        pedidos = {re.sub(r':(gzip|br|deflate|zstd)"$', '"', e.strip())
                   for e in request.headers.get("If-None-Match", "").split(",")}
        if etag in pedidos:
            response.status_code = 304
            response.set_data(b"")
        return response

    # ── JWT Blocklist — OWASP A07 ─────────────────────────────────────────────
    # Permite revocar access tokens al instante (logout, cambio de password).
    # El callback se consulta en cada request protegido por @jwt_required.
    #
    # DOS motivos para rechazar un token, no uno:
    #
    #   1. su `jti` está en la blocklist — es el logout de ESTE dispositivo;
    #   2. su sesión (`sid`) está revocada — la cerraron desde OTRO.
    #
    # El segundo faltaba, y sin él "cerrar sesión" en un dispositivo no
    # cerraba nada en el otro: `DELETE /api/auth/sessions/<id>` marcaba
    # `Sesion.revocada = True` y ahí se quedaba la marca, sin que ningún
    # sitio la leyera. Comprobado antes de arreglarlo: tras cerrarla desde
    # otro dispositivo, el cerrado seguía leyendo (200), CREANDO parcelas
    # (201) y —lo peor— renovando sus tokens (200), o sea que tampoco se
    # caía solo al expirar el access token. La sesión no se cerraba nunca.
    #
    # Va aquí y no en cada ruta porque este callback lo consulta
    # flask-jwt-extended en TODO token verificado, el de acceso y el de
    # refresco: un solo sitio que no se puede olvidar de cubrir uno.
    @jwt.token_in_blocklist_loader
    def _check_blocklist(jwt_header, jwt_payload):
        from app.auth.models import Sesion, TokenBlocklist
        jti = jwt_payload["jti"]
        revocado = db.session.query(TokenBlocklist.created_at).filter_by(jti=jti).first()
        if revocado is not None:
            # Un REFRESH ya rotado que vuelve: reintento (dentro de 2 min) o
            # robo (después). El robo cierra la sesión en su propia
            # transacción, para que este 401 no lo deshaga: auth/reuso.py.
            if jwt_payload.get("type") == "refresh":
                from app.auth.reuso import refresh_reusado
                return refresh_reusado(jwt_payload, revocado.created_at)
            return True

        # Búsqueda por clave primaria: es un índice, no un recorrido. Los
        # tokens viejos sin `sid` (emitidos antes de que existiera la tabla
        # de sesiones) siguen valiendo hasta que expiren — no hay sesión que
        # consultar, y tumbarlos aquí sería echar a todo el mundo en el
        # despliegue.
        sid = jwt_payload.get("sid")
        if sid is None:
            return False
        return db.session.query(Sesion.id).filter(
            Sesion.id == sid, Sesion.revocada.is_(True),
        ).first() is not None

    # Un 401 no dice lo mismo que otro. "No has entrado" y "te sacaron de
    # aquí" son dos cosas distintas para quien está delante, y la app las
    # trata distinto: la segunda cierra la sesión y avisa en vez de dejar a
    # la persona pulsando botones que ya no funcionan.
    @jwt.revoked_token_loader
    def _token_revocado(jwt_header, jwt_payload):
        # Un refresh robado y reusado (auth/reuso.py): se dice qué pasó, no
        # un "se cerró" a secas — quien lo lea puede ser el dueño, y tiene
        # que saber que alguien tenía una copia de su acceso.
        from flask import request as _peticion

        from app.auth.reuso import MARCA_COMPROMETIDA
        if _peticion.environ.get(MARCA_COMPROMETIDA):
            return jsonify({
                "error": ("Cerramos tu sesión por seguridad: alguien usó una copia de tu acceso. "
                          "Vuelve a entrar y, si no reconoces esto, cambia tu contraseña."),
                "codigo": "sesion_comprometida",
            }), 401
        return jsonify({
            "error": "Tu sesión se cerró. Vuelve a entrar para continuar.",
            "codigo": "sesion_revocada",
        }), 401
    # Swagger (OpenAPI 3.0) — sólo si está habilitado (Dev=True, Prod=opt-in)
    if app.config.get("ENABLE_SWAGGER", app.config.get("DEBUG", False)):
        from .swagger_spec import swagger_template, swagger_config
        Swagger(app, config=swagger_config, template=swagger_template)
    # include_schemas=True → Alembic detecta tablas en esquemas no-public (gis, parcelas, etc.)
    migrate.init_app(app, db, configure_args={"include_schemas": True})
    # CORS — en desarrollo permite file://, localhost y el frontend React.
    # "null" cubre Origin: null que envían archivos abiertos desde file://
    #
    # El PUERTO de Vite no es fijo: si 5173 ya está ocupado (otro proyecto,
    # otra instancia), Vite sube solo a 5174, 5175... — pasó de verdad en
    # pruebas. Enumerar puertos exactos es perseguir la cola: cada vez que
    # tocara otro puerto libre, esto volvía a bloquear todo con CORS sin
    # avisar por qué (el error queda en la consola del navegador, no en
    # ningún log del backend). Con el regex, cualquier puerto de
    # localhost/127.0.0.1 pasa, así que deja de importar cuál elija Vite.
    #
    # Y además de localhost, las IP PRIVADAS de la red local: es lo que hace
    # falta para abrir la app desde un teléfono en la misma wifi, que es el
    # escenario real de esta app (se prueba en campo, en un móvil). Desde el
    # teléfono el navegador manda `Origin: http://192.168.x.x:5173`, que con
    # solo localhost quedaba bloqueado sin más pista que un error en la consola
    # del móvil.
    #
    # Los tres rangos son los privados de la RFC 1918, los únicos que puede
    # tener un aparato en una red doméstica:
    #     10.0.0.0/8      →  10.x.x.x
    #     172.16.0.0/12   →  172.16.x.x  a  172.31.x.x
    #     192.168.0.0/16  →  192.168.x.x
    # Ninguno es enrutable en internet, así que esto NO abre el backend al
    # exterior: sigue haciendo falta estar en la misma red.
    _LOCALHOST_CUALQUIER_PUERTO = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$")
    _RED_LOCAL_PRIVADA = re.compile(
        r"^https?://("
        r"10\.\d{1,3}\.\d{1,3}\.\d{1,3}"
        r"|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}"
        r"|192\.168\.\d{1,3}\.\d{1,3}"
        r")(:\d+)?$"
    )
    # Esta lista es SOLO el valor por defecto: en cuanto `CORS_ORIGINS` está
    # configurado (lo define ProductionConfig a partir de la variable de
    # entorno) manda esa y nada de lo de aquí aplica. O sea que abrir la red
    # local no toca producción, donde se sigue exigiendo la lista explícita de
    # dominios y `create_app` aborta si está vacía.
    _cors_origins = app.config.get("CORS_ORIGINS", [
        "null",                    # file:// (tools HTML en dev)
        _LOCALHOST_CUALQUIER_PUERTO,
        _RED_LOCAL_PRIVADA,
    ])
    CORS(app, resources={r"/api/*": {
        "origins": _cors_origins,
        "supports_credentials": True
    }})

    # Registrar todos los modelos en metadata de SQLAlchemy (necesario para Flask-Migrate)
    # Usamos importlib para no re-bindear el nombre local `app` (que apuntaría al módulo)
    with app.app_context():
        for _mod in [
            "app.auth.models",
            "app.gis.models",
            "app.parcelas.models",
            "app.catalogo.models",
            "app.calculos.models",
            "app.reportes.models",
            "app.audit.models",
        ]:
            importlib.import_module(_mod)

        # El guion largo NO llega a la base, venga de donde venga (§3.1 del
        # sistema de diseño). Va aquí, sobre el ORM, y no en los esquemas de
        # marshmallow: así cubre también el panel interno, los scripts, el seed
        # y las tareas de Celery, que escriben por el ORM sin pasar por una
        # ruta validada. Se registró una migración para limpiar el histórico y
        # aun así volvieron a entrar seis filas nuevas — una migración arregla
        # el pasado, no el próximo INSERT. Ver app/common/texto.py.
        from app.common.texto import registrar_normalizacion_texto

        registrar_normalizacion_texto()

    # Blueprints
    from app.auth.routes import auth_bp
    from app.gis.routes import gis_bp
    from app.calculos.routes import calculos_bp
    from app.relieve.routes import relieve_bp
    from app.parcelas.routes import parcelas_bp
    from app.catalogo.routes import catalogo_bp
    from app.panel.routes import panel_bp
    from app.reportes.routes import reportes_bp
    from app.diagnostico.routes import diagnostico_bp

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(gis_bp, url_prefix="/api/gis")
    app.register_blueprint(calculos_bp, url_prefix="/api/calculos")
    app.register_blueprint(relieve_bp, url_prefix="/api/relieve")
    app.register_blueprint(parcelas_bp, url_prefix="/api/parcelas")
    app.register_blueprint(catalogo_bp, url_prefix="/api/catalogo")
    app.register_blueprint(panel_bp, url_prefix="/api/panel")
    app.register_blueprint(reportes_bp, url_prefix="/api/reportes")
    app.register_blueprint(diagnostico_bp, url_prefix="/api/diagnostico")

    # Panel admin interno de respaldo (/admin) — ver app/admin_panel.py.
    # No expuesto públicamente por defecto: en prod, Nginx debe restringir
    # esta ruta (o dejarla solo accesible dentro de la red interna).
    if app.config.get("ENABLE_ADMIN_PANEL", app.config.get("DEBUG", False)):
        from app.admin_panel import init_admin_panel
        init_admin_panel(app)

    # ── Rate limits específicos por endpoint ──────────────────────────────────
    # El límite global (config.RATELIMIT_DEFAULT) aplica a todos los endpoints.
    # Los límites adicionales aquí son más estrictos, pero SOLO para los dos
    # endpoints que de verdad lo necesitan — nunca para el blueprint entero.
    #
    # ── Bug real: bloqueaba usuarios legítimos en producción ─────────────────
    # Antes era `limiter.limit("10 per minute")(auth_bp)`: el comentario decía
    # "10 intentos/minuto en /login", pero el límite se aplicaba a auth_bp —
    # el BLUEPRINT completo, sus 20 rutas compartiendo un solo cupo de 10 por
    # minuto y por IP. Eso incluye `/api/auth/me` (se pregunta al abrir la app,
    # AuthContext.jsx) y `/api/auth/refresh` (renovación automática en cada
    # 401, apiCliente.js) — las dos rutas MÁS frecuentes de toda la API, y
    # también las rutas de administración masiva (`eliminar-varios`,
    # `restaurar-varios`).
    #
    # Un administrador haciendo trabajo normal (unas cuantas altas de usuario,
    # o revisando sesiones) agotaba el cupo compartido y entonces SU PROPIO
    # `/refresh` empezaba a fallar con 429 — la sesión se caía en medio del
    # trabajo, sin que hubiera pasado nada indebido. Varios usuarios detrás de
    # la misma IP (oficina, NAT de un operador móvil) se topaban entre sí con
    # el mismo cupo. Eso es lo que se reportó como "bloqueamos usuarios por
    # error".
    #
    # /api/auth/login    — 10 intentos/minuto (brute-force mitigation, OWASP A07)
    # /api/auth/register — 5 registros/minuto (spam/abuse mitigation)
    #
    # El resto de auth_bp (me, refresh, sessions, admin/*) cae en el límite
    # GLOBAL de config.RATELIMIT_DEFAULT — el mismo que ya protege cualquier
    # otro endpoint de la API — en vez de compartir el cupo estricto pensado
    # solo para mitigar fuerza bruta contra login/register.
    #
    # ── Y hace falta REASIGNAR, no solo llamar ────────────────────────────────
    # `limiter.limit(...)` es un decorador: recibe la view function y devuelve
    # una ENVOLTURA nueva que es la que de verdad comprueba el límite en cada
    # petición. Si esa envoltura no sustituye a la original en
    # `app.view_functions`, Flask sigue llamando a la función de siempre —la
    # envoltura no se ejecuta NUNCA— y el límite decorado queda registrado
    # "de nombre" pero no se aplica.
    #
    # Y no es un fallo teórico: comprobado en vivo. `limiter.limit(...)
    # (app.view_functions["auth.register"])` sin reasignar —que es como
    # estaba también ANTES de este cambio, el mismo patrón del que copié— deja
    # /login y /register con CERO límite real: ni cabecera `X-RateLimit-*`, ni
    # 429 después de una ráfaga. Los otros endpoints de auth_bp no se notaban
    # porque además caían bajo el límite del blueprint entero (el que se
    # acaba de quitar arriba); login y register se quedaban sin ninguno de
    # los dos. Es decir: la mitigación de fuerza bruta contra login que pide
    # OWASP A07 llevaba tiempo sin funcionar de verdad.
    if "auth.login" in app.view_functions:
        app.view_functions["auth.login"] = limiter.limit("10 per minute")(
            app.view_functions["auth.login"])
    if "auth.register" in app.view_functions:
        app.view_functions["auth.register"] = limiter.limit("5 per minute")(
            app.view_functions["auth.register"])
    # Informes de fallos del cliente (app/diagnostico): pública, así que con
    # tope propio por IP — un bucle de fallos no llena el log.
    if "diagnostico.fallo_del_cliente" in app.view_functions:
        app.view_functions["diagnostico.fallo_del_cliente"] = limiter.limit("30 per hour")(
            app.view_functions["diagnostico.fallo_del_cliente"])

    # Sesión de invitado: pública y CREA un usuario en la base por cada llamada. Con solo el
    # límite global (3000/h en producción) quien conociera la ruta podía llenar la tabla de
    # usuarios con invitados falsos. Un tope por IP holgado para un aparato compartido en el
    # ejido (varias personas probando), corto para un script. Reanudar no crea filas: más holgado.
    if "auth.sesion_invitado" in app.view_functions:
        app.view_functions["auth.sesion_invitado"] = limiter.limit("20 per hour;60 per day")(
            app.view_functions["auth.sesion_invitado"])
    if "auth.resumir_invitado" in app.view_functions:
        app.view_functions["auth.resumir_invitado"] = limiter.limit("60 per hour")(
            app.view_functions["auth.resumir_invitado"])

    # /api/relieve/ — exento del límite global (igual criterio que /api/health
    # abajo): son archivos estáticos de solo lectura (DEM/dosel), sin nada que
    # abusar, y un solo render de mapa con terreno pide cientos de tiles por
    # sesión — el límite global (pensado para endpoints de negocio) se
    # agotaba en minutos y tumbaba el mapa con 429. En producción esto ni
    # aplica: Nginx sirve /api/relieve/ directo desde disco, sin pasar por
    # este Flask (ver backend/nginx/nginx.conf) — este exempt solo importa
    # para dev local sin Docker.
    limiter.exempt(relieve_bp)
    # Pausar/reanudar el bot lleva su PROPIO límite, en la fila de la búsqueda
    # (app/catalogo/busquedas.py: 5 s / 10 s por insistir, compartido entre
    # aparatos y a prueba de reinicios) y nginx sigue delante con limit_req.
    # El global de aquí pisaba el Retry-After con el fin de SU ventana (3600 s
    # en vez de los 5 que de verdad hay que esperar).
    if "catalogo.pausar_busqueda" in app.view_functions:
        app.view_functions["catalogo.pausar_busqueda"] = limiter.exempt(
            app.view_functions["catalogo.pausar_busqueda"])

    # Error handlers
    from app.common.error_handlers import register_error_handlers
    register_error_handlers(app)

    # CLI commands
    sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
    from seed import register_commands
    register_commands(app)

    # ── Endpoint de salud — FCAPS-P Desempeño (DOC2 SCA-1002 §3) ─────────────
    # Usado por Uptime Kuma / Prometheus para monitoreo de disponibilidad.
    # Retorna 200 OK + métricas básicas cuando todos los servicios están activos.
    @app.get("/api/health")
    @limiter.exempt   # excluido del rate limit (lo consulta el balanceador/uptime)
    def health():
        """
        Check API health status
        ---
        tags:
          - System
        responses:
          200:
            description: API and Database are healthy
          503:
            description: Database connection error
        """
        from flask import jsonify
        from sqlalchemy import text
        status = {"api": "ok", "db": "ok"}
        http_code = 200
        try:
            db.session.execute(text("SELECT 1"))
        except Exception:
            status["db"] = "error"
            http_code = 503
        return jsonify(status), http_code

    # ── Estado de mantenimiento ─────────────────────────────────────────
    #
    # La aplicación lo pregunta ANTES de pintar nada (ver App.jsx). Sin
    # esto, la única forma de enterarse era chocarse con el 503 de una ruta
    # protegida, que llega después del primer pintado: se veía la app
    # entera y luego la tapaba la pantalla de mantenimiento. Con red lenta
    # esa ventana da tiempo a empezar algo que va a fallar.
    #
    # Contesta 200 SIEMPRE, también cuando hay mantenimiento. El 503 aquí
    # sería indistinguible de "el API está caído", y son cosas distintas
    # que la app tiene que poder separar: una se espera, la otra no.
    #
    # Público y sin base de datos: es la pregunta, no una ruta protegida.
    @app.get("/api/estado/mantenimiento")
    @limiter.exempt
    def estado_de_mantenimiento():
        """
        Maintenance status
        ---
        tags:
          - System
        responses:
          200:
            description: Estado actual del modo mantenimiento
        """
        from flask import jsonify
        from app.common.maintenance import estado_mantenimiento
        return jsonify(estado_mantenimiento()), 200

    # El hash de relleno (auth/utils.py) cuesta un scrypt: se paga aquí, al
    # arrancar, y no en la primera petición de login o de invitado.
    from app.auth.utils import hash_relleno
    hash_relleno()

    return app
