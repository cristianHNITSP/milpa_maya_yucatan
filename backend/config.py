import os
from datetime import timedelta


class BaseConfig:
    SECRET_KEY = os.getenv("SECRET_KEY", "change-me")
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY", "jwt-change-me")
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(hours=1)
    JWT_REFRESH_TOKEN_EXPIRES = timedelta(days=30)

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


class DevelopmentConfig(BaseConfig):
    DEBUG = True
    SQLALCHEMY_DATABASE_URI = os.getenv(
        "DATABASE_URL",
        "postgresql://postgres:postgres@localhost:5432/milpa_dev",
    )


class ProductionConfig(BaseConfig):
    DEBUG = False
    SQLALCHEMY_DATABASE_URI = os.getenv("DATABASE_URL")
    # En producción CORS solo permite el dominio del frontend
    CORS_ORIGINS = [o for o in os.getenv("CORS_ORIGINS", "").split(",") if o]
    # En producción usa Redis: CACHE_TYPE = "RedisCache", CACHE_REDIS_URL = os.getenv("REDIS_URL")


config = {
    "development": DevelopmentConfig,
    "production": ProductionConfig,
    "default": DevelopmentConfig,
}
