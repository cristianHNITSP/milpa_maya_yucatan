"""
Gestión del estado de mantenimiento del sistema y decoradores de protección.
Utiliza Redis para almacenar el flag global STATUS_MAINTENANCE.
"""

from functools import wraps
from flask import jsonify, current_app
import redis
import os

# Configuración de Redis
REDIS_URL = os.getenv("CELERY_BROKER_URL", "redis://simdes-redis:6379/0")
redis_client = redis.from_url(REDIS_URL, decode_responses=True)

MAINTENANCE_KEY = "simdes:status:maintenance"

def set_maintenance_mode(active: bool):
    """Activa o desactiva el modo mantenimiento en Redis."""
    redis_client.set(MAINTENANCE_KEY, "true" if active else "false")

def is_maintenance_mode() -> bool:
    """Consulta si el sistema está en mantenimiento."""
    val = redis_client.get(MAINTENANCE_KEY)
    return val == "true"

def check_maintenance(f):
    """
    Decorador para proteger rutas de Flask.
    Retorna 503 Service Unavailable si el sistema está en mantenimiento.
    """
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if is_maintenance_mode():
            return jsonify({
                "status": "maintenance",
                "message": "El sistema se encuentra realizando una actualización climática mensual. "
                           "Por favor, intente de nuevo en unos minutos (tiempo estimado: 10 min).",
                "code": 503
            }), 503
        return f(*args, **kwargs)
    return decorated_function
