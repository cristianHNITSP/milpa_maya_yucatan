import importlib
import os
import sys

from flask import Flask
from flask_caching import Cache
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_sqlalchemy import SQLAlchemy
from flask_migrate import Migrate

from config import config

db = SQLAlchemy()
jwt = JWTManager()
migrate = Migrate()
cache = Cache()


def create_app(env: str | None = None) -> Flask:
    if env is None:
        env = os.getenv("FLASK_ENV", "default")

    app = Flask(__name__)
    app.config.from_object(config[env])

    # Extensions
    db.init_app(app)
    jwt.init_app(app)
    cache.init_app(app)
    # include_schemas=True → Alembic detecta tablas en esquemas no-public (gis, parcelas, etc.)
    migrate.init_app(app, db, configure_args={"include_schemas": True})
    # CORS — en desarrollo permite file://, localhost y el frontend React
    # "null" cubre Origin: null que envían archivos abiertos desde file://
    _cors_origins = app.config.get("CORS_ORIGINS", [
        "null",                    # file:// (tools HTML en dev)
        "http://localhost:8080",   # servidor tools (python -m http.server)
        "http://127.0.0.1:8080",
        "http://localhost:3000",   # Vite / React dev
        "http://127.0.0.1:3000",
        "http://localhost:5173",   # Vite default port
    ])
    CORS(app, resources={r"/api/*": {"origins": _cors_origins}})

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

    # Blueprints
    from app.auth.routes import auth_bp
    from app.gis.routes import gis_bp
    from app.calculos.routes import calculos_bp

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(gis_bp, url_prefix="/api/gis")
    app.register_blueprint(calculos_bp, url_prefix="/api/calculos")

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
    def health():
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

    return app
