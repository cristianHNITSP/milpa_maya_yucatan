import os
from datetime import timedelta


class BaseConfig:
    SECRET_KEY = os.getenv("SECRET_KEY", "change-me")
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "jwt-change-me")
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(hours=1)
    JWT_REFRESH_TOKEN_EXPIRES = timedelta(days=30)
    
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


class DevelopmentConfig(BaseConfig):
    DEBUG = True
    ENABLE_SWAGGER = True
    # Aumentamos límites en dev para ráfagas del simulador (12 meses x click)
    RATELIMIT_DEFAULT = "2000 per day;500 per hour"
    SQLALCHEMY_DATABASE_URI = os.getenv(
        "DATABASE_URL",
        "postgresql://postgres:postgres@localhost:5432/milpa_dev",
    )


class ProductionConfig(BaseConfig):
    DEBUG = False
    RATELIMIT_DEFAULT = "5000 per day;1000 per hour"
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
