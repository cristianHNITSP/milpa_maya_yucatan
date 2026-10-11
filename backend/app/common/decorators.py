"""
Decoradores de autorización — SIMDES.

Implementa RBAC (Role-Based Access Control) conforme a:
  • DOC4 CIB-2402 §3 Capa 3 — Autenticación y Autorización
    Tres niveles de acceso: admin (80), investigador (50), consulta (10)
  • DOC4 DID-2401 OWASP A01 — Control de Acceso Roto
    Principio de mínimo privilegio: cada endpoint declara el nivel mínimo

El nivel se extrae del JWT claim `nivel` inyectado en generate_tokens().
Si el claim no existe (token antiguo) se asigna nivel 0 (sin acceso).
"""
from __future__ import annotations

from functools import wraps

from flask import jsonify
from flask_jwt_extended import get_jwt, verify_jwt_in_request

# ─────────────────────────────────────────────────────────────
# Niveles RBAC (DOC4 §3 — tres roles del sistema)
# ─────────────────────────────────────────────────────────────
NIVEL_CONSULTA: int = 10       # lectura de datos públicos del proyecto
NIVEL_INVESTIGADOR: int = 50   # creación/edición de parcelas y proyectos
NIVEL_ADMIN: int = 80          # gestión de usuarios, catálogos, auditoría


# ─────────────────────────────────────────────────────────────
# Decorador genérico — nivel mínimo configurable
# ─────────────────────────────────────────────────────────────

def role_required(nivel_minimo: int):
    """
    Fábrica de decoradores RBAC.

    Uso:
        @role_required(NIVEL_INVESTIGADOR)
        def mi_endpoint(): ...

    Verifica:
      1. JWT válido y no expirado
      2. claim `nivel` >= nivel_minimo
    Devuelve 401 si no hay token, 403 si el nivel es insuficiente.
    """
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            verify_jwt_in_request()
            nivel_usuario = get_jwt().get("nivel", 0)
            if nivel_usuario < nivel_minimo:
                return jsonify({"error": "Permisos insuficientes"}), 403
            return fn(*args, **kwargs)
        return wrapper
    return decorator


# ─────────────────────────────────────────────────────────────
# Alias semánticos — rutas los usan directamente
# ─────────────────────────────────────────────────────────────

def admin_required(fn):
    """Exige rol administrador (nivel ≥ 80)."""
    return role_required(NIVEL_ADMIN)(fn)


def investigador_required(fn):
    """Exige rol investigador o superior (nivel ≥ 50)."""
    return role_required(NIVEL_INVESTIGADOR)(fn)


def consulta_required(fn):
    """Exige token válido con cualquier rol activo (nivel ≥ 10)."""
    return role_required(NIVEL_CONSULTA)(fn)


def token_required(fn):
    """Solo verifica que el JWT sea válido, sin restricción de nivel."""
    @wraps(fn)
    def wrapper(*args, **kwargs):
        verify_jwt_in_request()
        return fn(*args, **kwargs)
    return wrapper


# ── Invitados ────────────────────────────────────────────────────────────
#
# Quien dimensiona sin cuenta (ver `POST /api/auth/invitado`). No se decide
# por nivel como los demás permisos porque no es una cuestión de jerarquía:
# un invitado puede hacer lo mismo que un agricultor salvo GUARDAR, y no
# menos. Los niveles ordenan de menos a más poder, y esto es una excepción
# puntual, no un escalón.

CLAVE_ROL_INVITADO = "invitado"


def es_invitado() -> bool:
    """¿La petición viene de alguien sin cuenta?

    Del claim del JWT y no de la base: es el mismo dato, y preguntarlo en
    cada petición sería una consulta más por una respuesta que ya viaja en
    el token.
    """
    from flask_jwt_extended import get_jwt

    return get_jwt().get("rol") == CLAVE_ROL_INVITADO


def rechazo_de_invitado(que: str, **extra):
    """La respuesta cuando un invitado toca algo que pide cuenta.

    409 y no 403: no es que no tenga permiso para siempre, es que le falta
    un paso que puede dar ahora mismo. El frontend lo distingue por
    `necesita_cuenta` y abre el registro en vez de enseñar "prohibido", que
    sería mentirle: su trabajo no se pierde, se conserva y pasa a la cuenta
    en cuanto se registre (ver `adjudicado_en` en el modelo).
    """
    from flask import jsonify

    return jsonify({
        "error": f"Para {que} necesitas una cuenta",
        "necesita_cuenta": True,
        "detalle": ("Tu trabajo no se pierde: al crear la cuenta se queda "
                    "todo lo que ya hiciste."),
        **extra,
    }), 409
