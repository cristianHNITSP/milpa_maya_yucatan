"""
Utilidades de autenticación — SIMDES.

Conforme a:
  • DOC4 CIB-2402 §4 — Flujo JWT + TLS 1.3
    Access token: firmado HS256, claims {sub, rol, nivel}
  • DOC4 DID-2401 OWASP A02 — Fallos Criptográficos
    scrypt vía Werkzeug (método por omisión desde Werkzeug 3: N=32768, r=8, p=1)
  • DOC4 DID-2401 OWASP A07 — Fallos de Autenticación
    Refresh token separado, revocable por Sesion.revocada
"""
from __future__ import annotations

from werkzeug.security import check_password_hash, generate_password_hash
from flask_jwt_extended import create_access_token, create_refresh_token
from sqlalchemy import or_


def hash_password(plain: str) -> str:
    """Hashea la contraseña con scrypt (método por omisión de Werkzeug). Función pura."""
    return generate_password_hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    """Verifica contraseña contra hash almacenado. Función pura."""
    return check_password_hash(hashed, plain)


# Hash de RELLENO para cuando no hay cuenta que comprobar, o para una fila
# que nunca se va a autenticar con contraseña (el invitado de sesion_invitado
# en routes.py). Se genera una vez, con los mismos parámetros que los reales
# (`hash_password`), de una clave aleatoria que nadie conoce.
_hash_relleno: str | None = None


def hash_relleno() -> str:
    """El hash de relleno (lazy, una sola vez por proceso). Ver `_hash_relleno`."""
    global _hash_relleno
    if _hash_relleno is None:
        import secrets
        _hash_relleno = hash_password(secrets.token_urlsafe(32))
    return _hash_relleno


def verificar_sin_usuario(plain: str) -> bool:
    """Gasta lo mismo que `verify_password` y devuelve siempre False.

    Ataque de tiempo (OWASP A07, enumeración de cuentas): el login contestaba
    "Credenciales inválidas" AL INSTANTE si el correo no existía, y tras
    calcular el hash (decenas de ms) si existía. Con el mismo mensaje, el
    cronómetro decía qué correos tienen cuenta. Pasando siempre por un hash
    del mismo coste, las dos respuestas tardan lo mismo.
    """
    check_password_hash(hash_relleno(), plain)
    return False


def get_claims_usuario(usuario_id: int) -> dict:
    """
    Consulta el rol de mayor nivel vigente del usuario y lo convierte
    en claims JWT: {rol: str, nivel: int}.

    Conforme a DOC4 §3 Capa 3 — RBAC con tres niveles:
      admin (80), investigador (50), consulta (10).

    Imports locales para evitar circular import (utils ← app ← routes ← utils).
    """
    from datetime import datetime, timezone
    # Import local: app.auth.models solo se resuelve en runtime (app context)
    from app.auth.models import UsuarioRol

    now = datetime.now(timezone.utc)

    asignaciones = (
        UsuarioRol.query
        .filter(
            UsuarioRol.usuario_id == usuario_id,
            UsuarioRol.valido_desde <= now,
            or_(
                UsuarioRol.valido_hasta.is_(None),
                UsuarioRol.valido_hasta >= now,
            ),
        )
        .join(UsuarioRol.rol)
        .all()
    )

    if not asignaciones:
        return {"rol": "sin_rol", "nivel": 0}

    mejor = max(asignaciones, key=lambda a: a.rol.nivel)
    return {"rol": mejor.rol.clave, "nivel": mejor.rol.nivel}


def generate_tokens(
    usuario_id: int,
    additional_claims: dict | None = None,
    refresh_claims: dict | None = None,
    refresh_expires_delta=None,
    access_expires_delta=None,
) -> dict:
    """
    Genera access token (con claims de rol) + refresh token.

    El access token lleva {sub, rol, nivel} en su payload,
    lo que permite verificar permisos sin consultar BD en cada request.

    `refresh_claims` (p. ej. `{'sid': <Sesion.id>}`) va TAMBIÉN en el
    refresh token — así una petición autenticada con el access token puede
    saber a qué fila de `Sesion` pertenece sin depender del jti del refresh
    (que el access token nunca ve). Si no se pasa, se reutiliza
    `additional_claims` — normal si el llamador quiere el mismo `sid` en
    los dos tokens, que es el caso de uso real (ver auth/routes.py).

    `refresh_expires_delta` — cuánto dura el refresh token. `None` (default)
    usa `JWT_REFRESH_TOKEN_EXPIRES` de la config (90 días). Lo usa
    login() para "mantener sesión iniciada": sin marcarlo, se pide un
    refresh corto (ver routes.py) en vez del de 90 días de siempre.

    `access_expires_delta` — igual, para el access token. `None` usa
    `JWT_ACCESS_TOKEN_EXPIRES` (24 h). Lo usa la sesión de invitado, que
    dura 5 h en total y no tiene sentido que su access viva más que eso.
    """
    claims = get_claims_usuario(usuario_id)
    if additional_claims:
        claims.update(additional_claims)

    return {
        "access_token": create_access_token(
            identity=str(usuario_id),
            additional_claims=claims,
            expires_delta=access_expires_delta,
        ),
        "refresh_token": create_refresh_token(
            identity=str(usuario_id),
            additional_claims=refresh_claims if refresh_claims is not None else additional_claims,
            expires_delta=refresh_expires_delta,
        ),
    }


def revocar_jti(jti: str, usuario_id: int | None, expira_en) -> bool:
    """Mete un ``jti`` en la lista de revocación. Idempotente.

    Devuelve True si lo revocó ESTA llamada y False si ya estaba. Con un
    ``add`` + ``commit`` a secas, dos peticiones simultáneas con el mismo
    token —dos pestañas que cierran sesión a la vez, o dos 401 que piden
    renovar a la vez— pasaban las dos la comprobación de la lista y la
    segunda reventaba con un 500 (``UniqueViolation`` en
    ``token_blocklist_jti_key``, visto en los registros). Un token viejo
    reusado DESPUÉS no llega hasta aquí: lo rechaza antes el
    ``token_in_blocklist_loader``.
    """
    from sqlalchemy.dialects.postgresql import insert

    from app import db
    from app.auth.models import TokenBlocklist

    sentencia = (
        insert(TokenBlocklist)
        .values(jti=jti, usuario_id=usuario_id, expira_en=expira_en)
        .on_conflict_do_nothing(index_elements=["jti"])
        .returning(TokenBlocklist.id)
    )
    return db.session.execute(sentencia).first() is not None
