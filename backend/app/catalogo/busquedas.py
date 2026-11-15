"""Las búsquedas del bot de tiendas en la base: estado, pausa y avisos.

Una fila por búsqueda (`catalogo.busqueda_tiendas`). Aquí viven las reglas,
para que la ruta, el worker y cualquier aparato las apliquen igual:

* **Una viva por clave.** El índice único parcial lo garantiza aunque dos
  clics caigan en dos workers de gunicorn a la vez.
* **Pausa real y cooperativa.** Pausar pone `pausando`; el worker lo ve antes
  de abrir la página siguiente, deja guardado por dónde iba y pasa a
  `pausada` (no se queda esperando: Celery lo mataría por tiempo). Reanudar
  pone `reanudando` y encola el trozo otra vez; el worker lo pasa a
  `corriendo`. La pantalla enseña esos estados intermedios hasta que el
  worker confirma: es el estado real, no el del botón.
* **Idempotente.** Pedir el estado en el que ya está no cambia nada ni
  castiga: contesta lo que hay.
* **Castigo por insistir.** Cambios seguidos dentro de `VENTANA_S`: el 2.º
  bloquea `BLOQUEO_S[0]` s y del 3.º en adelante `BLOQUEO_S[1]` s. Vive en la
  fila (con `SELECT … FOR UPDATE`), así que vale igual desde otro teléfono,
  otra pestaña o tras reiniciar el API o el worker.
* **Nada se queda colgado.** El worker late (`actualizada_en`) mientras
  trabaja; una viva sin latido en `SIN_LATIDO_S` es un worker que murió y se
  cierra con su motivo. Una que estaba `pausando` pasa a `pausada`: el cursor
  de la categoría solo avanza al terminar la consulta, así que reanudarla
  repite la consulta en curso y no pierde nada.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

import sqlalchemy as sa

from app import db
from app.catalogo.models import BusquedaTiendas
from app.common.eventos import publicar

log = logging.getLogger(__name__)

VENTANA_S = 30
BLOQUEO_S = (5, 10)
SIN_LATIDO_S = 8 * 60
LATIDO_CADA_S = 10
TERMINALES = ("terminada", "error")

ahora = lambda: datetime.now(timezone.utc)  # noqa: E731


class BloqueoPausa(Exception):
    """Cambió hace nada: hay que esperar `segundos`."""
    def __init__(self, fila: BusquedaTiendas, segundos: int):
        super().__init__("bloqueada")
        self.fila, self.segundos = fila, segundos


def anunciar(fila: BusquedaTiendas) -> None:
    """A todas las sesiones de quien la lanzó: así otro aparato ve el cambio al momento."""
    publicar("BUSQUEDA_TIENDAS_ESTADO", {"clave": fila.clave, "busqueda": fila.to_dict(),
                                         "ahora": ahora().isoformat()},
             usuario_id=fila.usuario_id)


def viva(clave: str, *, bloquear: bool = False) -> BusquedaTiendas | None:
    q = BusquedaTiendas.query.filter(BusquedaTiendas.clave == clave,
                                     BusquedaTiendas.estado.in_(BusquedaTiendas.VIVOS))
    return (q.with_for_update() if bloquear else q).first()


def rescatar_colgadas() -> int:
    """Cierra las vivas sin latido (worker muerto o caído). Devuelve cuántas tocó."""
    limite = ahora() - timedelta(seconds=SIN_LATIDO_S)
    filas = (BusquedaTiendas.query
             .filter(BusquedaTiendas.estado.in_(("cola", "corriendo", "reanudando", "pausando")),
                     BusquedaTiendas.actualizada_en < limite)
             .with_for_update(skip_locked=True).all())
    for f in filas:
        if f.estado == "pausando":
            f.estado, f.pausada_en = "pausada", ahora()
        else:
            f.estado, f.terminada_en, f.vista_en = "error", ahora(), None
            f.error = ("Dejó de dar señales (el asistente se reinició o se cayó). Lo que alcanzó "
                       "a encontrar ya está en Candidatos; puedes volver a lanzarla.")
    if filas:
        db.session.commit()
        for f in filas:
            anunciar(f)
    return len(filas)


def abrir(clave: str, usuario_id: int, titulo: str | None = None) -> BusquedaTiendas | None:
    """La fila de una búsqueda que se acaba de encolar. `None` = ya hay una viva."""
    rescatar_colgadas()
    fila = BusquedaTiendas(clave=clave, usuario_id=usuario_id, titulo=titulo, estado="cola")
    db.session.add(fila)
    try:
        db.session.commit()
    except sa.exc.IntegrityError:
        db.session.rollback()
        return None
    anunciar(fila)
    return fila


def latir(busqueda_id: int | None) -> None:
    """El worker sigue vivo (lo llama el avisador; como mucho cada `LATIDO_CADA_S`)."""
    if not busqueda_id:
        return
    try:
        db.session.execute(sa.update(BusquedaTiendas)
                           .where(BusquedaTiendas.id == busqueda_id,
                                  BusquedaTiendas.estado.in_(BusquedaTiendas.VIVOS))
                           .values(actualizada_en=ahora()))
        db.session.commit()
    except Exception:  # noqa: BLE001 — el latido nunca tumba la búsqueda
        db.session.rollback()
        log.debug("No se pudo latir la búsqueda %s", busqueda_id, exc_info=True)


def estado_de(busqueda_id: int | None) -> str | None:
    """Lo que dice la base AHORA (READ COMMITTED: cada consulta ve lo último)."""
    if not busqueda_id:
        return None
    try:
        r = db.session.execute(sa.select(BusquedaTiendas.estado)
                               .where(BusquedaTiendas.id == busqueda_id)).scalar()
        db.session.commit()
        return r
    except Exception:  # noqa: BLE001
        db.session.rollback()
        return None


def _mover(busqueda_id: int, desde: tuple[str, ...], **valores) -> BusquedaTiendas | None:
    """Transición condicional del worker: solo si sigue en `desde` (si la persona
    cambió de opinión entre tanto, gana la persona)."""
    r = db.session.execute(sa.update(BusquedaTiendas)
                           .where(BusquedaTiendas.id == busqueda_id, BusquedaTiendas.estado.in_(desde))
                           .values(actualizada_en=ahora(), **valores))
    db.session.commit()
    if not r.rowcount:
        return None
    fila = db.session.get(BusquedaTiendas, busqueda_id)
    db.session.refresh(fila)
    anunciar(fila)
    return fila


def arrancar(busqueda_id: int | None) -> str:
    """Al empezar un trozo: 'sigue' (a trabajar), 'pausar' (la pausaron en la cola)
    o 'nada' (ya terminó o no existe)."""
    if not busqueda_id:
        return "sigue"
    if _mover(busqueda_id, ("cola", "reanudando"), estado="corriendo"):
        return "sigue"
    e = estado_de(busqueda_id)
    if e == "corriendo":
        return "sigue"
    if e == "pausando":
        return "pausar"
    return "nada"


def confirmar_pausa(busqueda_id: int) -> bool:
    """El worker se detuvo. False = la reanudaron antes de que se detuviera."""
    return _mover(busqueda_id, ("pausando",), estado="pausada", pausada_en=ahora()) is not None


def terminar(clave: str, usuario_id: int, extra: dict) -> BusquedaTiendas:
    """El final (bien o mal). Sin fila viva —una búsqueda de antes de esta
    tabla—, se crea ya terminada: el aviso no se pierde."""
    fila = viva(clave, bloquear=True)
    if fila is None:
        fila = BusquedaTiendas(clave=clave, usuario_id=usuario_id)
        db.session.add(fila)
    nuevos = next((extra[k] for k in ("nuevos", "candidatos_nuevos", "fuentes_agregadas")
                   if isinstance(extra.get(k), int)), None)
    fila.estado = "error" if extra.get("error") else "terminada"
    fila.error = (str(extra["error"])[:400] if extra.get("error") else None)
    fila.nuevos, fila.terminada_en, fila.actualizada_en, fila.vista_en = nuevos, ahora(), ahora(), None
    for k in ("consulta", "consultas", "quedan"):
        if isinstance(extra.get(k), int):
            setattr(fila, k, extra[k])
    db.session.commit()
    return fila


def pedir_pausa(fila: BusquedaTiendas, pausar: bool, *, encolar_reanudar) -> tuple[BusquedaTiendas, bool]:
    """Aplica lo que pide la persona sobre una fila YA bloqueada (FOR UPDATE).
    Devuelve (fila, cambió). Lanza BloqueoPausa si insiste dentro del castigo.
    `encolar_reanudar(fila)` encola el trozo que retoma la búsqueda."""
    e = fila.estado
    if pausar:
        destino = None if e in ("pausando", "pausada") else "pausando"
    else:
        destino = None if e in ("cola", "corriendo", "reanudando") else ("corriendo" if e == "pausando" else "reanudando")
    if destino is None:
        return fila, False  # idempotente: ya está como se pidió
    t = ahora()
    if fila.pausa_bloqueada_hasta and t < fila.pausa_bloqueada_hasta:
        raise BloqueoPausa(fila, max(1, int((fila.pausa_bloqueada_hasta - t).total_seconds() + 0.999)))
    seguidas = (fila.pausa_cambios or 0) + 1 if (
        fila.pausa_cambiada_en and (t - fila.pausa_cambiada_en).total_seconds() < VENTANA_S) else 1
    fila.pausa_cambios, fila.pausa_cambiada_en = seguidas, t
    fila.pausa_bloqueada_hasta = (t + timedelta(seconds=BLOQUEO_S[0 if seguidas == 2 else 1])) if seguidas >= 2 else None
    fila.estado, fila.actualizada_en = destino, t
    if destino == "reanudando":
        fila.pausada_en = None
    db.session.commit()
    if destino == "reanudando":
        encolar_reanudar(fila)
    anunciar(fila)
    return fila, True
