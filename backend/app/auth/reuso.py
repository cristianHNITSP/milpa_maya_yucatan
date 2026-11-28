"""Reúso de un refresh token ya rotado: reintento o robo.

Cada `/auth/refresh` rota el refresh (el usado va a la lista de revocación y
sale uno nuevo, ver `auth/routes.py::refresh`). Si el viejo vuelve a llegar,
alguien tiene una copia. Hasta 2026-10-11 eso solo daba un 401: si un ladrón
renovaba PRIMERO, se quedaba la sesión (hasta 90 días) y al dueño le salía
"tu sesión terminó". Nadie se enteraba del robo.

── Reintento o robo: la ventana de gracia ───────────────────────────────

En campo una renovación puede llegar al servidor y perderse la respuesta
(mala señal): el teléfono se queda con el refresh viejo y lo vuelve a mandar.
Dos pestañas que renuevan a la vez hacen lo mismo. Ese reúso es legítimo y
llega enseguida, así que:

  · dentro de `GRACIA_REUSO_REFRESH_S` (2 min) desde que se rotó → se ACEPTA
    como reintento: la persona sigue dentro sin notar nada;
  · pasado ese margen → se trata como ROBO: se cierra la sesión entera (la
    del ladrón y la del dueño: no hay forma de saber quién es quién), se
    audita y quien lo usó recibe `codigo: sesion_comprometida`.

── Por qué el cierre va en una transacción PROPIA ───────────────────────

Esto corre dentro del `token_in_blocklist_loader`; justo después,
flask-jwt-extended responde 401 y la sesión de SQLAlchemy de la petición se
descarta sin `commit`. Si el cierre fuera en esa sesión, el 401 lo
deshacería y el ladrón seguiría renovando: es exactamente el fallo de otro
proyecto que motivó esta revisión. Por eso se escribe con
`db.engine.begin()`, que confirma al salir del bloque pase lo que pase
después.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from flask import current_app, has_request_context, request

log = logging.getLogger(__name__)

GRACIA_REUSO_REFRESH_S = 120
MARCA_COMPROMETIDA = "simdes.sesion_comprometida"


def _gracia_s() -> int:
    try:
        return int(current_app.config.get("GRACIA_REUSO_REFRESH_S", GRACIA_REUSO_REFRESH_S))
    except RuntimeError:
        return GRACIA_REUSO_REFRESH_S


def refresh_reusado(jwt_payload: dict, rotado_en: datetime | None) -> bool:
    """Decide un refresh cuyo `jti` ya está en la lista de revocación.

    Devuelve lo que espera el `token_in_blocklist_loader`: True = rechazar
    (401), False = dejar pasar (reintento dentro de la gracia).
    """
    from sqlalchemy import select

    from app import db
    from app.auth.models import Sesion

    sid = jwt_payload.get("sid")
    if sid is None:
        return True  # token sin sesión: el de siempre, solo se rechaza

    # Una sesión ya cerrada (logout, "cerrar sesión", robo anterior) no se
    # reabre por estar dentro del margen.
    revocada = db.session.execute(
        select(Sesion.revocada).where(Sesion.id == sid)).scalar_one_or_none()
    if revocada is None or revocada:
        return True

    ahora = datetime.now(timezone.utc)
    hace_s = (ahora - rotado_en).total_seconds() if rotado_en else None
    if hace_s is not None and hace_s <= _gracia_s():
        return False  # reintento: la respuesta anterior se perdió o dos pestañas a la vez

    _cerrar_por_robo(jwt_payload, sid, hace_s)
    return True


def _cerrar_por_robo(jwt_payload: dict, sid: int, hace_s: float | None) -> None:
    from sqlalchemy import update

    from app import db
    from app.audit.models import Auditoria
    from app.auth.models import Sesion

    usuario_id = int(jwt_payload["sub"]) if str(jwt_payload.get("sub", "")).isdigit() else None
    ip = request.remote_addr if has_request_context() else None
    agente = (request.headers.get("User-Agent") or "")[:300] if has_request_context() else None

    # Transacción PROPIA (ver el docstring del módulo): sobrevive al 401.
    with db.engine.begin() as conn:
        cerradas = conn.execute(
            update(Sesion.__table__)
            .where(Sesion.__table__.c.id == sid, Sesion.__table__.c.revocada.is_(False))
            .values(revocada=True)
        ).rowcount
        # Dos peticiones con la copia a la vez: solo la que la cerró audita.
        if cerradas:
            conn.execute(Auditoria.__table__.insert().values(
                usuario_id=usuario_id,
                accion="SESION_ROBADA",
                tabla_afectada="auth.sesion",
                registro_id=str(sid),
                datos_despues={
                    "jti_reusado": jwt_payload.get("jti"),
                    "rotado_hace_s": round(hace_s) if hace_s is not None else None,
                    "user_agent": agente,
                },
                ip_origen=ip,
                created_at=datetime.now(timezone.utc),
            ))
            from app.common.alertas import evaluar
            evaluar("SESION_ROBADA", usuario_id, sid, ip)
            try:
                db.session.commit()  # por si la alerta quedó en la sesión
            except Exception:  # noqa: BLE001
                db.session.rollback()

    if has_request_context():
        # En la PETICIÓN, no en `g`: `g` es del contexto de aplicación y,
        # si alguien lo comparte entre peticiones, el aviso se colaba en la
        # siguiente. Lo lee `revoked_token_loader` (app/__init__.py).
        request.environ[MARCA_COMPROMETIDA] = True
    if not cerradas:
        return
    log.warning("[seguridad] refresh reusado %ss después de rotarse: sesión %s del usuario %s "
                "cerrada (ip %s)", round(hace_s) if hace_s is not None else "?", sid, usuario_id, ip)
    # El socket de avisos se autenticó una vez en el handshake: sin esto
    # seguiría abierto en el aparato del ladrón (ver `_echar_del_hub`).
    try:
        from app.common.eventos import DESTINO_TODOS, publicar
        publicar("SESION_REVOCADA", {"sesiones": [int(sid)]}, destino=DESTINO_TODOS)
    except Exception:  # noqa: BLE001 — el cierre ya está guardado; el hub es un extra
        log.exception("No se pudo avisar al hub del cierre de la sesión %s", sid)
