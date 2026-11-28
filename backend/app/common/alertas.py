"""Alertas ante patrones anómalos en la bitácora (Informe de Residencia, Cap. IV 9.4.1).

`log_accion` llama a `evaluar` después de anotar. Cada regla cuenta, por clave
(actor, IP o cuenta objetivo), cuántas veces ocurrió en su ventana (INCR + EXPIRE
en Redis). Al llegar al umbral se anota UNA `ALERTA_PATRON_ANOMALO` por regla,
clave y ventana, y se avisa al panel. Si Redis falla no pasa nada: la acción
original ya se registró y nunca se rompe.
"""
from __future__ import annotations

import logging

log = logging.getLogger(__name__)

PREFIJO = "simdes:alerta"
ACCION_ALERTA = "ALERTA_PATRON_ANOMALO"

# (regla, coincide(accion), umbral, ventana_s, quién se cuenta: actor | ip | objetivo)
REGLAS = (
    ("bajas_permanentes_en_cascada", lambda a: a.endswith("_BAJA_PERMANENTE"), 5, 600, "actor"),
    ("bajas_de_cuentas", lambda a: a == "ADMIN_USUARIO_BAJA", 3, 600, "actor"),
    ("bloqueos_repetidos_por_ip", lambda a: a in ("BLOQUEO_429", "BLOQUEO_423"), 10, 3600, "ip"),
    ("sesion_robada", lambda a: a == "SESION_ROBADA", 1, 3600, "objetivo"),
    ("fallos_de_acceso_a_una_cuenta", lambda a: a in ("LOGIN_FAIL", "CONFIRMAR_FAIL"), 10, 3600, "objetivo"),
)


def evaluar(accion: str, usuario_id: int | None, registro_id=None, ip: str | None = None) -> None:
    """Nunca lanza. Ver el docstring del módulo."""
    if accion == ACCION_ALERTA:
        return
    try:
        for regla, coincide, umbral, ventana, quien in REGLAS:
            if not coincide(accion):
                continue
            sujeto = {"actor": usuario_id, "ip": ip, "objetivo": registro_id if registro_id is not None else usuario_id}[quien]
            if sujeto is None:
                continue
            _contar(regla, umbral, ventana, quien, str(sujeto))
    except Exception:  # noqa: BLE001 — la bitácora no puede tumbar la acción
        log.warning("No se pudo evaluar la alerta de %s", accion, exc_info=True)


def _contar(regla: str, umbral: int, ventana: int, quien: str, sujeto: str) -> None:
    from app.common.maintenance import redis_client
    clave = f"{PREFIJO}:{regla}:{sujeto}"
    n = redis_client.incr(clave)
    if n == 1:
        redis_client.expire(clave, ventana)
    if n < umbral or not redis_client.set(f"{clave}:avisada", "1", nx=True, ex=ventana):
        return
    from app.common.audit import log_accion
    from app.common.eventos import DESTINO_PANEL, publicar
    datos = {"regla": regla, "sujeto": quien, "sujeto_id": sujeto, "conteo": n, "ventana_s": ventana}
    log_accion(ACCION_ALERTA, "audit.auditoria", datos_despues=datos)
    publicar("ALERTA_SEGURIDAD", datos, destino=DESTINO_PANEL)
    log.warning("[seguridad] alerta %s: %s %s, %s en %ss", regla, quien, sujeto, n, ventana)
