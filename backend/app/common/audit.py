"""
Helper de auditoría — SIGRIEGO.

Conforme a:
  • OWASP A09 — Logging y Monitoreo insuficiente (DOC4 CIB-2402)
    Registra eventos de seguridad: login, registro, modificaciones críticas.
  • FCAPS-A — Contabilidad (DOC2 SCA-1002)
    Logs de acceso por usuario y endpoint, retenidos ≥ 90 días en BD.

Uso:
    from app.common.audit import log_accion
    log_accion("LOGIN_OK", "auth.usuario", usuario_id=usuario.id)
    db.session.commit()          # el caller hace el commit (puede agrupar)
"""
from __future__ import annotations

from flask import has_request_context, request

from app import db
from app.audit.models import Auditoria


def log_accion(
    accion: str,
    tabla_afectada: str,
    registro_id: str | int | None = None,
    usuario_id: int | None = None,
    datos_antes: dict | None = None,
    datos_despues: dict | None = None,
) -> None:
    """
    Añade un registro de auditoría a la sesión SQLAlchemy.

    El commit lo debe hacer el caller para poder agrupar con otras
    operaciones en la misma transacción (evita commits parciales).

    Args:
        accion           : verbo descriptivo (LOGIN_OK, LOGIN_FAIL, CREATE, UPDATE, DELETE)
        tabla_afectada   : nombre de tabla / recurso (ej. "auth.usuario")
        registro_id      : PK del registro afectado, si aplica
        usuario_id       : id del usuario que ejecuta la acción
        datos_antes      : estado previo en formato dict (para UPDATE/DELETE)
        datos_despues    : estado nuevo en formato dict (para CREATE/UPDATE)
    """
    ip = request.remote_addr if has_request_context() else None

    entrada = Auditoria(
        usuario_id=usuario_id,
        accion=accion,
        tabla_afectada=tabla_afectada,
        registro_id=str(registro_id) if registro_id is not None else None,
        datos_antes=datos_antes,
        datos_despues=datos_despues,
        ip_origen=ip,
    )
    db.session.add(entrada)
