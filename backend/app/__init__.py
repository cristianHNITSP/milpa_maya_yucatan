import os

from flask import Flask
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from flask_sqlalchemy import SQLAlchemy
from flask_migrate import Migrate

from config import config

db = SQLAlchemy()
jwt = JWTManager()
migrate = Migrate()


def create_app(env: str | None = None) -> Flask:
    if env is None:
        env = os.getenv("FLASK_ENV", "default")

    app = Flask(__name__)
    app.config.from_object(config[env])

    # Extensions
    db.init_app(app)
    jwt.init_app(app)
    migrate.init_app(app, db)
    CORS(app, resources={r"/api/*": {"origins": "*"}})

    # Blueprints
    from app.auth.routes import auth_bp
    from app.gis.routes import gis_bp

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(gis_bp, url_prefix="/api/gis")

    # Error handlers
    from app.common.error_handlers import register_error_handlers
    register_error_handlers(app)

    return app
