import os
from datetime import timedelta


class BaseConfig:
    SECRET_KEY = os.getenv("SECRET_KEY", "change-me")
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "jwt-change-me")
    # ── Duración de sesión — pensada para trabajo de campo ────────────────────
    # Uso real: técnicos en parcelas, a veces con señal intermitente y a veces
    # sin señal del todo por horas. Un access token de 1h (valor anterior)
    # expiraba a media jornada y, como el frontend no tenía renovación
    # automática (ver apiCliente.js), cualquier guardado (parcela, proyecto)
    # después de esa hora fallaba en silencio hasta recargar la app.
    #
    # 24h cubre una jornada completa sin que el token expire a medio trabajo.
    # No debilita la revocación: la blocklist (jwt.token_in_blocklist_loader
    # en app/__init__.py) se consulta en CADA request sin importar la
    # duración del token, así que logout/bloqueo de cuenta siguen surtiendo
    # efecto al instante igual que con un token corto.
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(hours=24)
    # 90 días — margen amplio para temporadas de campo con conectividad
    # esporádica. Se combina con la rotación deslizante en /api/auth/refresh
    # (ver auth/routes.py): mientras haya AUNQUE SEA UN MOMENTO de señal
    # dentro de esta ventana, la sesión se extiende sola y este plazo nunca
    # se alcanza de verdad. Solo expira si el aparato pasa 90 días seguidos
    # sin ninguna conexión exitosa al backend.
    JWT_REFRESH_TOKEN_EXPIRES = timedelta(days=90)
    
    # ── JWT Cookies & CSRF (Seguridad Owasp A01/A07) ─────────────────────────
    JWT_TOKEN_LOCATION = ["cookies"]
    JWT_COOKIE_CSRF_PROTECT = True
    JWT_CSRF_IN_COOKIES = True
    # Por defecto para dev local (HTTP)
    JWT_COOKIE_SECURE = False
    JWT_COOKIE_SAMESITE = "Lax"
    JWT_COOKIE_PARTITIONED = False  # Requiere Secure=True

    # ── Pool de conexiones PostgreSQL ─────────────────────────────────────────
    # pool_pre_ping: descarta conexiones muertas antes de usarlas
    # pool_recycle: renueva conexiones cada 5 min (evita timeouts del servidor)
    SQLALCHEMY_ENGINE_OPTIONS = {
        "pool_size": 5,
        "max_overflow": 10,
        "pool_pre_ping": True,
        "pool_recycle": 300,
    }

    # ── Caché de respuestas (rasters, análisis pesados) ───────────────────────
    CACHE_TYPE = "SimpleCache"       # in-memory, sin dependencias extra
    CACHE_DEFAULT_TIMEOUT = 3600     # 1 hora

    # ── DENUE (INEGI) — negocios reales como referencia en el mapa ──────────
    # Directorio Estadístico Nacional de Unidades Económicas: el censo oficial
    # de negocios de México, gratis. Se agregó porque OpenStreetMap (la fuente
    # de los íconos de POI del mapa, ver 'ciudad3d-poi-*' en MapView.jsx) casi
    # no tiene nada mapeado en pueblos chicos — verificado en vivo: Telchac
    # Pueblo trae 9 POI de OSM (2 útiles) contra 345 negocios reales en DENUE
    # a 1.5km del centro, confirmado también contra Overpass (consulta directa
    # a OSM, para descartar que fuera un tile de OpenFreeMap desactualizado).
    #
    # El token es GRATIS pero hay que registrarlo aparte (formulario de INEGI,
    # sin costo): https://www.inegi.org.mx/servicios/api_denue.html — "PRUEBA"
    # de abajo es un valor de repuesto que funcionó en las pruebas de este
    # cambio (la consulta por radio no parece exigir un token válido de
    # verdad), pero no hay garantía de que INEGI no lo bloquee más adelante;
    # producción debería tener uno registrado de verdad en la variable de
    # entorno.
    DENUE_TOKEN = os.getenv("DENUE_TOKEN", "PRUEBA")

    # ── Servicios externos ────────────────────────────────────────────────────
    # Estaban escritos a mano dentro de los módulos que los usan. Aquí se pueden
    # apuntar a otro proveedor, a un espejo o a un doble de pruebas sin tocar
    # código — que es la razón de que una URL de servicio sea configuración y no
    # una constante.
    DENUE_API_URL = os.getenv(
        "DENUE_API_URL",
        "https://www.inegi.org.mx/app/api/denue/v1/consulta/buscar/todos",
    )
    # Solo el HOST. Las rutas de los endpoints y la lista de parámetros son
    # constantes de `app/services/weather.py`: forman parte de la fórmula,
    # no del despliegue. Un `.env` con la lista vieja hacía que un
    # parámetro nuevo no llegara nunca y se leyera como 0.0 en silencio.
    NASA_POWER_HOST = os.getenv("NASA_POWER_HOST", "https://power.larc.nasa.gov")
    # Geolocalización por IP para el registro de sesiones. Servicio gratuito y
    # sin clave; se puede desactivar dejándolo vacío.
    GEOIP_API_URL = os.getenv("GEOIP_API_URL", "http://ip-api.com/json")

    # ── Relieve (DEM) ──────────────────────────────────────────────────────
    # En prod, Nginx sirve /api/relieve/ directo desde este mismo directorio
    # (ver backend/nginx/nginx.conf) — Flask solo lo necesita para dev local
    # sin el stack de Docker completo. Ver backend/scripts/inegi_cem.py.
    RELIEVE_DATA_DIR = os.getenv(
        "RELIEVE_DATA_DIR",
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "scripts", "data", "relieve"),
    )

    # ── Rate Limiting — OWASP A07 (Fallos de Autenticación) ──────────────────
    # Flask-Limiter almacena contadores en memoria (dev) o Redis (prod).
    # Ver LIMITER_STORAGE_URI en ProductionConfig para Redis.
    RATELIMIT_DEFAULT = "200 per day;50 per hour"
    RATELIMIT_STORAGE_URI = os.getenv("LIMITER_STORAGE_URI", "memory://")
    RATELIMIT_HEADERS_ENABLED = True          # expone X-RateLimit-* en respuesta
    RATELIMIT_STRATEGY = "fixed-window"

    # ── Seguridad de transporte — OWASP A02 / NIST CSF PR.DS-2 ───────────────
    # FORCE_HTTPS=False en dev (HTTP local).
    # En producción Nginx ya redirige 80→443; Talisman solo agrega el header HSTS.
    FORCE_HTTPS = os.getenv("FORCE_HTTPS", "false").lower() == "true"

    # ── Correo (SMTP) — aviso de registro ─────────────────────────────────────
    # Sin MAIL_USERNAME configurado, la tarea de envío (app/tasks.py::
    # enviar_correo_registro) se omite en silencio (solo log) — así el entorno
    # de desarrollo no se rompe antes de que se carguen credenciales reales.
    MAIL_SERVER = os.getenv("MAIL_SERVER", "smtp.gmail.com")
    MAIL_PORT = int(os.getenv("MAIL_PORT", "587"))
    MAIL_USE_TLS = os.getenv("MAIL_USE_TLS", "true").lower() == "true"
    MAIL_USERNAME = os.getenv("MAIL_USERNAME")
    MAIL_PASSWORD = os.getenv("MAIL_PASSWORD")
    MAIL_DEFAULT_SENDER = os.getenv("MAIL_DEFAULT_SENDER", MAIL_USERNAME)


class DevelopmentConfig(BaseConfig):
    DEBUG = True
    ENABLE_SWAGGER = True
    ENABLE_ADMIN_PANEL = True
    # Aumentamos límites en dev para ráfagas del simulador (12 meses x click)
    RATELIMIT_DEFAULT = "2000 per day;500 per hour"
    SQLALCHEMY_DATABASE_URI = os.getenv(
        "DATABASE_URL",
        "postgresql://postgres:postgres@localhost:5432/milpa_dev",
    )


class ProductionConfig(BaseConfig):
    DEBUG = False
    # ── Más margen que en dev, y no menos ────────────────────────────────────
    # Estaba en "5000 per day;1000 per hour" — MENOS del doble del límite de
    # dev (2000/500), pensado para un solo desarrollador haciendo pruebas.
    # Producción no es un desarrollador: es campo, con técnicos trabajando
    # detrás de la MISMA IP pública — el operador móvil rural en México casi
    # siempre hace CGNAT (varios clientes comparten una sola IP saliente), y
    # `key_func=get_remote_address` (arriba, `Limiter(...)`) cuenta por esa IP,
    # no por usuario. Un puñado de técnicos trabajando a la vez desde la misma
    # torre agota el cupo entre todos sin que ninguno individualmente haya
    # abusado de nada — y entonces empiezan los 429 al azar, que es
    # exactamente lo que se reportó ("es posible que bloqueemos usuarios por
    # error").
    #
    # Sigue siendo un límite, no una barra libre: existe para frenar un abuso
    # de verdad (un script martillando la API), no el uso normal de varias
    # personas compartiendo salida a internet. Los endpoints que sí necesitan
    # quedarse estrictos —login, register— tienen su propio límite aparte más
    # abajo en create_app() y no se tocan aquí.
    RATELIMIT_DEFAULT = "20000 per day;3000 per hour"
    # Secretos: en prod NO hay default. Se validarán en create_app al arrancar.
    SECRET_KEY = os.getenv("SECRET_KEY")
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
    SQLALCHEMY_DATABASE_URI = os.getenv("DATABASE_URL")
    # En producción CORS solo permite el dominio del frontend
    # La validación de que no esté vacío se hace en create_app()
    CORS_ORIGINS = [o for o in os.getenv("CORS_ORIGINS", "").split(",") if o]

    # En producción (Cross-Origin), las cookies deben ser Secure y SameSite=None
    JWT_COOKIE_SECURE = True
    JWT_COOKIE_SAMESITE = "None"
    JWT_COOKIE_PARTITIONED = True   # OWASP: CHIPS (Cookies Having Independent Partitioned State)
    # Swagger desactivado salvo opt-in explícito
    ENABLE_SWAGGER = os.getenv("ENABLE_SWAGGER", "false").lower() == "true"
    # Panel admin (/admin) desactivado salvo opt-in explícito — si se
    # habilita en prod, restringir la ruta a nivel de Nginx/red interna.
    ENABLE_ADMIN_PANEL = os.getenv("ENABLE_ADMIN_PANEL", "false").lower() == "true"
    # Rate limiting con Redis en producción (persistente entre reinicios del contenedor)
    # LIMITER_STORAGE_URI = "redis://redis:6379/0"  # habilitar si se agrega Redis
    # CACHE_TYPE = "RedisCache"
    # CACHE_REDIS_URL = os.getenv("REDIS_URL")


config = {
    "development": DevelopmentConfig,
    "dev": DevelopmentConfig,
    "production": ProductionConfig,
    "default": DevelopmentConfig,
}
