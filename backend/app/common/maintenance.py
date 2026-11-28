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
# Timeouts cortos: log_accion -> alertas y los frenos llaman a este cliente dentro de una petición; si Redis se
# congela no deben colgarla. Solo se usan GET/SET/INCR/EXPIRE/DEL (nada bloqueante como BLPOP).
redis_client = redis.from_url(REDIS_URL, decode_responses=True, socket_timeout=0.5, socket_connect_timeout=0.5)

MAINTENANCE_KEY = "simdes:status:maintenance"
# Quien abre el mantenimiento puede dejar su propio texto (scripts/deploy.sh lo pone con
# redis-cli al cambiar de versión); sin él, el de la climatología de siempre.
MENSAJE_KEY = "simdes:status:maintenance:mensaje"

# El mensaje, UNA sola vez. Lo dicen dos sitios —el 503 del decorador y el
# endpoint de estado que consulta el frontend al arrancar— y si se
# separaran, la app enseñaría un texto distinto según por dónde se enterara
# de lo mismo.
MENSAJE_MANTENIMIENTO = (
    "El sistema se encuentra realizando una actualización climática "
    "mensual. Por favor, intente de nuevo en unos minutos "
    "(tiempo estimado: 10 min)."
)

def set_maintenance_mode(active: bool):
    """Activa o desactiva el modo mantenimiento en Redis."""
    redis_client.set(MAINTENANCE_KEY, "true" if active else "false")
    redis_client.delete(MENSAJE_KEY)


def mensaje_mantenimiento() -> str:
    return redis_client.get(MENSAJE_KEY) or MENSAJE_MANTENIMIENTO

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
                "message": mensaje_mantenimiento(),
                "code": 503
            }), 503
        return f(*args, **kwargs)
    return decorated_function


def estado_mantenimiento() -> dict:
    """El estado, para que el frontend pueda PREGUNTARLO en vez de chocarse.

    ── Por qué hace falta un endpoint aparte ───────────────────────────

    Hasta aquí, la única forma de que la aplicación supiera que hay
    mantenimiento era pedir una ruta protegida y recibir un 503. Eso llega
    DESPUÉS del primer pintado: la app se dibujaba entera y, cuando volvía
    la respuesta, la tapaba la pantalla de mantenimiento. Con red lenta esa
    ventana no es un parpadeo — da tiempo de sobra a empezar algo que va a
    fallar.

    Se contesta desde Redis y nada más: sin base de datos, sin sesión y sin
    permisos, para que la app pueda esperarlo antes de pintar sin pagar una
    consulta de verdad.
    """
    activo = is_maintenance_mode()
    return {
        "mantenimiento": activo,
        "mensaje": mensaje_mantenimiento() if activo else None,
    }
