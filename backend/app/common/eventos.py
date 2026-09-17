"""
Publicación de eventos hacia el hub de WebSockets — SIMDES.

Lo que viaja por aquí son AVISOS, no datos. Un evento dice "el catálogo
cambió" o "tu reporte 42 está listo"; el cliente, al recibirlo, vuelve a
pedir por HTTP lo que necesite. Es el mismo reparto que ya usa RSBOApp
(`INV_RELOAD {sheetId}` → el frontend recarga esa hoja por HTTP), y se
mantiene a propósito por tres razones:

  · El endpoint HTTP ya existe, ya está paginado, ya está autorizado y ya
    filtra por rol. Duplicar esa lógica dentro del socket sería mantener
    dos caminos hacia el mismo dato, y el segundo sin las protecciones del
    primero.
  · Un aviso mide ~80 bytes. Mandar el agregado completo del panel por
    cada cambio serían decenas de KB a cada cliente conectado, la mayoría
    de las veces para una pantalla que nadie está mirando.
  · Si el socket se cae, no se pierde información: al reconectar se
    revalida y punto. Cuando el socket ES la fuente del dato, una
    desconexión deja al cliente con datos viejos sin saberlo.

El transporte interno es Redis pub/sub, que ya está en el stack como
broker de Celery. Así el API (4 workers de Gunicorn) y el worker de
Celery publican sin conocerse entre sí ni saber quién está conectado.

NADA de lo que ocurre aquí puede tumbar una petición: si Redis no está,
se registra y se sigue. Un evento perdido significa que una pantalla se
entera un poco más tarde; una excepción propagada significaría que la
operación que sí funcionó le devuelve un 500 al usuario.
"""
from __future__ import annotations

import json
import logging
import os

import redis

log = logging.getLogger(__name__)

REDIS_URL = os.getenv("CELERY_BROKER_URL", "redis://simdes-redis:6379/0")

# Canal único de Redis: el reparto por destinatario lo hace el hub, que es
# quien sabe qué rol tiene cada socket conectado. Decidirlo aquí obligaría
# a que el API conociera a los clientes, que es justo lo que el hub existe
# para evitar.
CANAL_REDIS = "simdes:eventos"

# Destinatarios posibles de un evento.
#   panel  → sólo sockets de nivel investigador o superior (admin/técnico).
#            Los agregados de la plataforma no son asunto del agricultor.
#   todos  → cualquier sesión autenticada.
#   La entrega a UN usuario concreto no usa destino: se pone `usuario_id`.
DESTINO_PANEL = "panel"
DESTINO_TODOS = "todos"

_cliente: redis.Redis | None = None


def _obtener_cliente() -> redis.Redis | None:
    """Cliente perezoso y compartido. Perezoso porque este módulo lo
    importan tanto el API como Celery, y abrir la conexión al importar
    haría que un Redis caído impidiera arrancar el proceso entero."""
    global _cliente
    if _cliente is None:
        try:
            _cliente = redis.from_url(REDIS_URL, decode_responses=True)
        except Exception as exc:  # pragma: no cover - depende del entorno
            log.warning("No se pudo crear el cliente de Redis para eventos: %s", exc)
            return None
    return _cliente


def publicar(tipo: str, payload: dict | None = None, *,
             destino: str = DESTINO_PANEL, usuario_id: int | None = None) -> bool:
    """Publica un aviso. Devuelve si salió, para poder afirmarlo en tests.

    `tipo` es la etiqueta que el cliente mira para decidir qué revalidar
    (PANEL_CAMBIO, REPORTE_LISTO…). `payload` debe llevar identificadores,
    no contenido: con el id basta para ir a buscarlo por HTTP.

    `usuario_id`, si se pasa, manda el evento SÓLO a las sesiones de ese
    usuario — es lo que hace que "tu reporte está listo" no se le anuncie
    a toda la plataforma.
    """
    cliente = _obtener_cliente()
    if cliente is None:
        return False
    mensaje = {
        "tipo": tipo,
        "payload": payload or {},
        "destino": destino,
        "usuario_id": usuario_id,
    }
    try:
        cliente.publish(CANAL_REDIS, json.dumps(mensaje, ensure_ascii=False))
        return True
    except Exception as exc:
        # Nunca se relanza: ver la cabecera del módulo.
        log.warning("Evento %s no publicado (%s)", tipo, exc)
        return False


# ═══════════════════════════════════════════════════════════════════════════
# Enganche al ORM
# ═══════════════════════════════════════════════════════════════════════════
#
# El aviso NO se pone a mano después de cada commit. Se intentó contar: son
# 43 sitios entre auth, gis, catálogo y cálculos, y bastaría olvidar uno para
# que esa pantalla se quedara desactualizada sin que nadie lo notara hasta
# mucho después (y nunca de forma reproducible: depende de por dónde entres).
#
# En vez de eso se escucha a la propia sesión de SQLAlchemy: si una
# transacción tocó una tabla que el panel agrega, se avisa. Un blueprint
# nuevo queda cubierto sin acordarse de nada.

# Tablas cuyo cambio altera algún número del panel. `auditoria` está incluida
# porque el panel lista los movimientos recientes.
_TABLAS_DEL_PANEL = {
    "usuario", "usuario_rol",
    "parcela",
    "proyecto_dimensionamiento", "resultado_calculo",
    "reporte",
    "bomba", "panel_solar", "controlador",
    "auditoria",
    # La cola de Candidatos: el badge de la pestaña en /admin cuenta los
    # pendientes, y sin esto no se enteraba de que el bot guardó uno
    # (había que salir y volver a entrar a la pestaña, reportado).
    "producto_candidato",
}

# Un solo aviso cada N segundos, como mucho. Sin esto, `auditoria` —que se
# escribe en CADA petición que muta algo, incluidos los inicios de sesión—
# haría que veinte personas entrando a la vez dispararan veinte recargas del
# panel en cada navegador conectado. El panel no necesita reaccionar en menos
# de esto, y el candado vive en Redis para que valga entre los 4 workers.
SEGUNDOS_ANTIRREBOTE = 3
_CLAVE_ANTIRREBOTE = "simdes:eventos:panel:antirrebote"


def _puede_avisar_del_panel() -> bool:
    cliente = _obtener_cliente()
    if cliente is None:
        return False
    try:
        # SET NX EX: atómico. Quien lo consigue avisa; el resto calla hasta
        # que expire. Hacerlo con GET + SET dejaría una ventana en la que dos
        # workers pasan a la vez.
        return bool(cliente.set(_CLAVE_ANTIRREBOTE, "1", nx=True,
                                ex=SEGUNDOS_ANTIRREBOTE))
    except Exception:
        # Redis caído: no se avisa, pero tampoco se rompe el commit.
        return False


def registrar_eventos_orm(db) -> None:
    """Engancha los avisos del panel a la sesión. Se llama una vez, desde
    create_app()."""
    from sqlalchemy import event

    def _tablas_tocadas(sesion) -> set[str]:
        objetos = list(sesion.new) + list(sesion.dirty) + list(sesion.deleted)
        nombres = set()
        for obj in objetos:
            tabla = getattr(obj, "__tablename__", None)
            if tabla:
                nombres.add(tabla)
        return nombres

    @event.listens_for(db.session, "before_commit")
    def _antes(sesion):
        # Hay que mirar ANTES: después del commit, `new`/`dirty`/`deleted`
        # ya están vacíos y no habría forma de saber qué se tocó.
        sesion.info["_simdes_tablas"] = _tablas_tocadas(sesion)

    @event.listens_for(db.session, "after_commit")
    def _despues(sesion):
        tocadas = sesion.info.pop("_simdes_tablas", set())
        if not (tocadas & _TABLAS_DEL_PANEL):
            return
        if not _puede_avisar_del_panel():
            return
        # Después del commit y no antes: si se avisara en `before_commit` y
        # la transacción acabara revirtiéndose, los clientes recargarían para
        # encontrarse exactamente lo mismo de antes.
        publicar("PANEL_CAMBIO", {"tablas": sorted(tocadas & _TABLAS_DEL_PANEL)})
