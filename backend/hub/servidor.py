#!/usr/bin/env python3
"""
Hub de WebSockets — SIMDES.

Proceso APARTE del API, igual que el gateway de RSBOApp está aparte de sus
servicios. No es una preferencia de estilo, es lo que evita reescribir el
backend: Gunicorn corre 4 workers SÍNCRONOS, y un WebSocket es una
conexión que vive horas. Meterlo dentro del API obligaría a cambiar el
tipo de worker a gevent y a parchear psycopg2 con psycogreen —tocando el
camino por el que pasa cada petición de la plataforma— para ganar algo
que un proceso de 200 líneas resuelve sin tocar nada.

Además, 4 workers son 4 procesos: un evento generado en el worker 3 no
llegaría a los sockets del worker 1. Haría falta un pub/sub de todos
modos. Ya que hace falta, el que escucha es un solo proceso.

    API (Gunicorn ×4) ─┐
                       ├─► Redis pub/sub ──► HUB ──► navegadores
    Celery (worker)   ─┘                      │
                                              └─ verifica JWT y reparte por rol

Lo que el hub NO hace, a propósito:
  · No toca Postgres. No tiene modelos, no tiene sesión, no puede escribir.
    Si un día se compromete, lo que se filtra son avisos sin contenido.
  · No inventa datos. Reparte lo que le llega por Redis, tal cual.
  · No guarda historial. Un cliente que se reconecta revalida por HTTP; no
    hay "mensajes perdidos" que reenviar porque los mensajes no eran datos.

Se ejecuta con la MISMA imagen del backend (tiene el código y las
dependencias), cambiando el comando. Ver docker-compose.yml.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import signal
import time
from http import HTTPStatus
from http.cookies import SimpleCookie
from urllib.parse import urlparse

import jwt
import redis.asyncio as aioredis
import websockets
from websockets.server import WebSocketServerProtocol

logging.basicConfig(
    level=os.getenv("HUB_LOG_LEVEL", "INFO"),
    format="%(asctime)s [hub] %(levelname)s %(message)s",
)
log = logging.getLogger("hub")

PUERTO = int(os.getenv("HUB_PUERTO", "8765"))
REDIS_URL = os.getenv("CELERY_BROKER_URL", "redis://simdes-redis:6379/0")
CANAL_REDIS = "simdes:eventos"

# El mismo secreto con el que el API firma. Sin valor por defecto: un hub
# que arranca con un secreto inventado aceptaría tokens que el API jamás
# emitió, o —peor— rechazaría los buenos y nadie sabría por qué. Mismo
# criterio fail-fast que ProductionConfig.
JWT_SECRET = os.getenv("JWT_SECRET_KEY") or ""
JWT_ALGO = os.getenv("JWT_ALGORITHM", "HS256")

# Nombre por defecto de flask-jwt-extended (config.py no lo cambia). El
# navegador manda la cookie sola en el handshake por ser mismo origen: no
# hace falta que el frontend adjunte nada.
COOKIE_ACCESO = os.getenv("JWT_ACCESS_COOKIE_NAME", "access_token_cookie")

# Anti-CSWSH. El handshake de un WebSocket NO está sujeto a la política del
# mismo origen: cualquier página puede abrir un socket a este servidor y,
# como el navegador adjunta las cookies, entraría con la sesión de quien la
# visite. Comprobar `Origin` es la defensa, y es la misma lista que usa el
# CORS del API.
ORIGENES = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]

NIVEL_INVESTIGADOR = 50

# La versión que está desplegada (la pone scripts/deploy.sh: el commit). Va en la BIENVENIDA de
# cada conexión: cada despliegue recrea el hub, así que todo cliente abierto se reconecta y se
# entera de la versión nueva por este evento, sin preguntar nada ni depender de un aviso previo.
APP_VERSION = os.getenv("APP_VERSION", "")

DESTINO_PANEL = "panel"
DESTINO_TODOS = "todos"

# Cada cuánto se comprueba si algún socket tiene el token ya vencido. Un
# JWT caducado no deja de recibir por sí solo: la conexión ya está abierta
# y nadie vuelve a mirar el token. Sin este barrido, una sesión expirada
# seguiría recibiendo eventos hasta que el usuario cerrara la pestaña.
SEGUNDOS_BARRIDO_CADUCADOS = 60

# Ping del propio protocolo (no un mensaje nuestro): mantiene viva la
# conexión a través de Nginx, que corta lo inactivo, y detecta los sockets
# medio muertos que no cierran limpiamente.
PING_SEGUNDOS = 30
PING_ESPERA = 10


class Cliente:
    __slots__ = ("ws", "usuario_id", "nivel", "exp", "sid")

    def __init__(self, ws: WebSocketServerProtocol, usuario_id: str, nivel: int,
                 exp: int, sid: int | None = None):
        self.ws = ws
        self.usuario_id = usuario_id
        self.nivel = nivel
        self.exp = exp
        # La sesión a la que pertenece este socket. Cerrarla desde otro
        # dispositivo tiene que cerrar TAMBIÉN esto: si no, el aparato del
        # que te acaban de echar sigue recibiendo avisos en vivo hasta que
        # su token venza, que puede ser una hora.
        self.sid = sid

    def recibe(self, mensaje: dict) -> bool:
        """¿Este cliente debe recibir este evento?

        El orden importa: un evento dirigido a un usuario concreto se
        entrega SOLO a ese usuario aunque su destino sea 'todos'. Si se
        comprobara el destino primero, "tu reporte está listo" acabaría
        anunciándose a media plataforma.
        """
        objetivo = mensaje.get("usuario_id")
        if objetivo is not None:
            return str(objetivo) == self.usuario_id
        destino = mensaje.get("destino", DESTINO_PANEL)
        if destino == DESTINO_TODOS:
            return True
        if destino == DESTINO_PANEL:
            return self.nivel >= NIVEL_INVESTIGADOR
        return False


clientes: set[Cliente] = set()


def _origen_permitido(origen: str | None) -> bool:
    """Sin lista configurada no se acepta ningún origen.

    Al revés —lista vacía significa "todos"— sería un fallo abierto: un
    despliegue al que se le olvidó CORS_ORIGINS quedaría aceptando sockets
    de cualquier sitio, y funcionando, que es la peor forma de estar mal.
    """
    if not origen or not ORIGENES:
        return False
    if origen in ORIGENES:
        return True
    # Comparación por host: CORS_ORIGINS suele traer el esquema y a veces
    # el puerto; el header Origin siempre trae ambos. Comparar las cadenas
    # tal cual rechazaría "https://sitio.mx" frente a "https://sitio.mx/".
    host = urlparse(origen).netloc
    return any(urlparse(o).netloc == host for o in ORIGENES)


def _identidad(cabeceras) -> tuple[str, int, int, int | None] | None:
    """(usuario_id, nivel, exp, sid) leídos de la cookie, o None."""
    crudo = cabeceras.get("Cookie", "")
    if not crudo:
        return None
    try:
        galletas = SimpleCookie()
        galletas.load(crudo)
        token = galletas[COOKIE_ACCESO].value
    except Exception:
        return None
    try:
        # `verify_exp` activo: un token vencido no entra. El barrido
        # posterior se ocupa de los que caducan ya conectados.
        datos = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
    except Exception as exc:
        log.debug("Token rechazado en el handshake: %s", exc)
        return None
    sujeto = datos.get("sub")
    if sujeto is None:
        return None
    sid = datos.get("sid")
    return (str(sujeto), int(datos.get("nivel", 0)), int(datos.get("exp", 0)),
            int(sid) if sid is not None else None)


async def _validar(ruta: str, cabeceras):
    """Gancho de handshake. Devolver algo != None RECHAZA la conexión.

    Se rechaza aquí y no dentro del manejador para que el socket nunca
    llegue a abrirse: un cliente no autorizado recibe un 401 HTTP normal
    y no consume una conexión abierta.
    """
    if ruta.split("?")[0] not in ("/ws", "/"):
        return HTTPStatus.NOT_FOUND, [], b"no\n"
    if not _origen_permitido(cabeceras.get("Origin")):
        log.warning("WS rechazado por origen: %r", cabeceras.get("Origin"))
        return HTTPStatus.FORBIDDEN, [], b"origen no permitido\n"
    if _identidad(cabeceras) is None:
        return HTTPStatus.UNAUTHORIZED, [], b"sesion requerida\n"
    return None


async def manejar(ws: WebSocketServerProtocol):
    """Un socket de navegador. Se vuelve a leer la identidad porque el
    gancho de handshake no puede pasar datos al manejador."""
    identidad = _identidad(ws.request_headers)
    if identidad is None:  # pragma: no cover - _validar ya lo filtró
        await ws.close(1008, "sesion requerida")
        return
    usuario_id, nivel, exp, sid = identidad
    cliente = Cliente(ws, usuario_id, nivel, exp, sid)
    clientes.add(cliente)
    log.info("Conectado usuario=%s nivel=%s (total=%d)", usuario_id, nivel, len(clientes))
    try:
        await ws.send(json.dumps({"tipo": "BIENVENIDA", "payload": {"nivel": nivel, "version": APP_VERSION}}))
        # El hub no espera nada de vuelta: los clientes no mandan órdenes
        # por aquí. Este bucle sólo mantiene la conexión abierta y descarta
        # lo que llegue — aceptar comandos convertiría un canal de avisos
        # en una API sin autorización por operación.
        async for _ in ws:
            pass
    except websockets.ConnectionClosed:
        pass
    finally:
        clientes.discard(cliente)
        log.info("Desconectado usuario=%s (total=%d)", usuario_id, len(clientes))


# Aviso interno: no es un evento para el navegador, es una orden para el
# hub. Lo publica la API al revocar una sesión (app/auth/routes.py).
TIPO_SESION_REVOCADA = "SESION_REVOCADA"


async def _cerrar_sesiones(sids: list[int]) -> int:
    """Echa los sockets de esas sesiones. Devuelve cuántos cerró."""
    objetivo = {int(s) for s in sids if s is not None}
    if not objetivo:
        return 0
    afectados = [c for c in clientes if c.sid in objetivo]
    for c in afectados:
        clientes.discard(c)
        try:
            # 1008 = violación de política, el mismo código que usa el
            # barrido de vencidos. El cliente no reintenta con estos.
            await c.ws.close(1008, "sesion cerrada")
        except Exception:
            pass
    if afectados:
        log.info("Sesiones cerradas desde otro dispositivo: %d socket(s)", len(afectados))
    return len(afectados)


async def _repartir(mensaje: dict) -> None:
    if mensaje.get("tipo") == TIPO_SESION_REVOCADA:
        await _cerrar_sesiones(mensaje.get("payload", {}).get("sesiones") or [])
        return

    destinatarios = [c for c in clientes if c.recibe(mensaje)]
    if not destinatarios:
        return
    crudo = json.dumps(
        {"tipo": mensaje.get("tipo"), "payload": mensaje.get("payload") or {}},
        ensure_ascii=False,
    )
    # return_exceptions: un socket que muere a mitad del reparto no puede
    # impedir que los demás reciban el aviso.
    resultados = await asyncio.gather(
        *(c.ws.send(crudo) for c in destinatarios), return_exceptions=True
    )
    fallidos = sum(1 for r in resultados if isinstance(r, Exception))
    log.info("%s → %d/%d clientes%s", mensaje.get("tipo"),
             len(destinatarios) - fallidos, len(clientes),
             f" ({fallidos} caídos)" if fallidos else "")


async def escuchar_redis() -> None:
    """Suscripción con reintento perpetuo.

    Si esta corrutina se rinde, el hub queda aceptando conexiones y sin
    entregar nada — vivo por fuera y sordo por dentro, que es el fallo más
    difícil de notar. Por eso el bucle exterior nunca termina.
    """
    espera = 1
    while True:
        try:
            r = aioredis.from_url(REDIS_URL, decode_responses=True)
            pubsub = r.pubsub(ignore_subscribe_messages=True)
            await pubsub.subscribe(CANAL_REDIS)
            log.info("Suscrito a %s", CANAL_REDIS)
            espera = 1
            async for msg in pubsub.listen():
                if msg.get("type") != "message":
                    continue
                try:
                    await _repartir(json.loads(msg["data"]))
                except Exception as exc:
                    # Un mensaje mal formado no puede tumbar la suscripción.
                    log.warning("Evento descartado: %s", exc)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("Redis caído (%s); reintento en %ss", exc, espera)
            await asyncio.sleep(espera)
            espera = min(espera * 2, 30)  # techo: no dejar de intentar nunca


async def cerrar_caducados() -> None:
    """Echa a los sockets cuyo JWT ya venció. Ver SEGUNDOS_BARRIDO_CADUCADOS."""
    while True:
        await asyncio.sleep(SEGUNDOS_BARRIDO_CADUCADOS)
        ahora = time.time()
        for c in [c for c in clientes if c.exp and c.exp < ahora]:
            log.info("Sesión vencida, cerrando usuario=%s", c.usuario_id)
            clientes.discard(c)
            try:
                await c.ws.close(1008, "sesion vencida")
            except Exception:
                pass


async def principal() -> None:
    if not JWT_SECRET:
        raise RuntimeError(
            "Falta JWT_SECRET_KEY: el hub no puede verificar sesiones. "
            "Debe ser el MISMO valor que usa el API."
        )
    if not ORIGENES:
        raise RuntimeError(
            "Falta CORS_ORIGINS: sin lista de orígenes el hub rechazaría "
            "todas las conexiones (ver _origen_permitido)."
        )

    parar = asyncio.Event()
    bucle = asyncio.get_running_loop()
    for s in (signal.SIGTERM, signal.SIGINT):
        bucle.add_signal_handler(s, parar.set)

    tareas = [asyncio.create_task(escuchar_redis()),
              asyncio.create_task(cerrar_caducados())]
    async with websockets.serve(
        manejar, "0.0.0.0", PUERTO,
        process_request=_validar,
        ping_interval=PING_SEGUNDOS,
        ping_timeout=PING_ESPERA,
        max_size=4096,  # nadie debe mandarnos nada grande; ver manejar()
    ):
        log.info("Hub escuchando en :%d — orígenes: %s", PUERTO, ", ".join(ORIGENES))
        await parar.wait()

    log.info("Cerrando…")
    for t in tareas:
        t.cancel()
    await asyncio.gather(*tareas, return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(principal())
