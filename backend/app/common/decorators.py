"""
Decoradores de autorización — SIGRIEGO.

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
