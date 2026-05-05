from flask import jsonify, current_app
from flask_jwt_extended.exceptions import NoAuthorizationError, InvalidHeaderError
from jwt.exceptions import ExpiredSignatureError, DecodeError


def safe_500(context: str):
    """Loguea la excepción internamente y devuelve un JSON genérico 500.
    Evita filtrar stacktraces o mensajes internos al cliente (OWASP A05/A09).
    Debe llamarse desde un bloque ``except`` activo.
    """
    current_app.logger.exception("Error interno: %s", context)
    return jsonify({"error": "Error interno del servidor"}), 500


def register_error_handlers(app):

    @app.errorhandler(400)
    def bad_request(e):
        return jsonify({"error": "Solicitud incorrecta", "detail": str(e)}), 400

    @app.errorhandler(401)
    def unauthorized(e):
        return jsonify({"error": "No autorizado"}), 401

    @app.errorhandler(403)
    def forbidden(e):
        return jsonify({"error": "Acceso prohibido"}), 403

    @app.errorhandler(404)
    def not_found(e):
        return jsonify({"error": "Recurso no encontrado"}), 404

    @app.errorhandler(405)
    def method_not_allowed(e):
        return jsonify({"error": "Método no permitido"}), 405

    @app.errorhandler(422)
    def unprocessable(e):
        return jsonify({"error": "No se puede procesar la entidad"}), 422

    @app.errorhandler(500)
    def internal_error(e):
        return jsonify({"error": "Error interno del servidor"}), 500

    # JWT-specific
    @app.errorhandler(NoAuthorizationError)
    def missing_token(e):
        return jsonify({"error": "Token de acceso requerido"}), 401

    @app.errorhandler(InvalidHeaderError)
    def invalid_header(e):
        return jsonify({"error": "Header de autorización inválido"}), 422
