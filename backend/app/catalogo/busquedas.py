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


# ── Cuántas veces se puede pedir la misma búsqueda ───────────────────────
#
# Antes era una espera fija de UNA HORA por candidato, desde la primera
# búsqueda. Castigaba a quien revisa de verdad —corriges la marca y quieres
# volver a buscar con el nombre bueno— igual que a quien machaca el botón.
#
# Ahora el castigo CRECE con la insistencia, como el de pausar/reanudar de
# arriba: la primera es libre, la segunda espera un minuto, la tercera dos y
# de la cuarta en adelante cinco. Era 2 min / 15 min / 1 h, y quien corrige
# un dato mal leído y vuelve a buscar lo sentía como castigo (pedido el
# 28-nov). Aparte hay un tope por persona y hora, porque cada búsqueda abre
# páginas de verdad en tiendas ajenas y eso no se puede disparar sin fin; con
# 20 un técnico que revisa productos uno tras otro se topaba con él, así que
# ahora son 60 (una por minuto de media).
#
# La búsqueda por CATEGORÍA solo cuenta para el tope (`repetir=False`): ahí
# cada clic es la consulta SIGUIENTE de la categoría, no una repetición.
#
# Vive en Redis y no en una columna: es un contador que caduca solo, lo
# comparten los workers de gunicorn y no merece una migración. Redis caído
# deja pasar, igual que el candado: esto limita el abuso, no protege datos.
ESPERA_REPETIR_S = (60, 2 * 60, 5 * 60)
MEMORIA_REPETIR_S = 6 * 3600
LIMITE_POR_HORA = 60

_K_ESPERA = "simdes:busqueda:espera:{}"
_K_REPETIR = "simdes:busqueda:repetir:{}"
_K_HORA = "simdes:busqueda:hora:{}"


def _cliente():
    from app.common.eventos import _obtener_cliente
    return _obtener_cliente()


def espera_para_buscar(clave: str, usuario_id: int, *, repetir: bool = True) -> tuple[int, str] | None:
    """`None` = adelante. Si no, `(segundos que faltan, motivo)`, con motivo
    'repetida' (la misma búsqueda otra vez) o 'tope' (demasiadas en una hora).
    `repetir=False`: solo el tope por hora."""
    cliente = _cliente()
    if cliente is None:
        return None
    try:
        falta = cliente.ttl(_K_ESPERA.format(clave)) if repetir else None
        if falta and falta > 0:
            return falta, "repetida"
        hechas = int(cliente.get(_K_HORA.format(usuario_id)) or 0)
        if hechas >= LIMITE_POR_HORA:
            return max(cliente.ttl(_K_HORA.format(usuario_id)), 1), "tope"
    except Exception:  # noqa: BLE001
        log.debug("No se pudo consultar el cupo de búsquedas", exc_info=True)
    return None


def anotar_busqueda(clave: str, usuario_id: int, *, repetir: bool = True) -> int | None:
    """Cuenta una búsqueda que SÍ se lanzó y deja puesta la espera siguiente
    (sin espera con `repetir=False`). Devuelve cuántas le quedan esta hora a
    esa persona, para que la pantalla avise ANTES de toparse con el 429;
    `None` si no se pudo contar."""
    cliente = _cliente()
    if cliente is None:
        return None
    try:
        if repetir:
            veces = cliente.incr(_K_REPETIR.format(clave))
            if veces == 1:
                cliente.expire(_K_REPETIR.format(clave), MEMORIA_REPETIR_S)
            espera = ESPERA_REPETIR_S[min(veces, len(ESPERA_REPETIR_S)) - 1]
            cliente.set(_K_ESPERA.format(clave), "1", ex=espera)
        hechas = cliente.incr(_K_HORA.format(usuario_id))
        if hechas == 1:
            cliente.expire(_K_HORA.format(usuario_id), 3600)
        return max(LIMITE_POR_HORA - hechas, 0)
    except Exception:  # noqa: BLE001
        log.debug("No se pudo anotar la búsqueda", exc_info=True)
        return None


def decir_espera(segundos: int, motivo: str) -> str:
    """El aviso que lee quien revisa, en su idioma y sin segundos sueltos."""
    if segundos >= 90:
        cuanto = f"{round(segundos / 60)} min"
    else:
        cuanto = f"{max(segundos, 1)} s"
    if motivo == "tope":
        return (f"Llevas {LIMITE_POR_HORA} búsquedas esta hora; "
                f"puedes seguir en {cuanto}")
    return f"Esto ya se buscó hace poco; vuelve a intentarlo en {cuanto}"


# ── Volver a pedir la misma: engancharse, no castigar ────────────────────
#
# Reportado tal cual: «si me salgo [de la hoja] mientras busca, se pierde la
# acción; y si la vuelvo a abrir y le doy, dice que ya se había dado algo y
# que lo intente en 1 min. Me castiga por haberme salido». El bot seguía
# trabajando: lo que se perdía era la PANTALLA (recargar, que el teléfono
# suelte la pestaña), y al volver a pulsar la espera de arriba contestaba
# como si fuera insistencia.
#
# Ahora quien pide la misma búsqueda recibe CUÁL es: la viva (409, para
# engancharse a ella) o la que acaba de terminar (429 con su resultado y
# cuándo se puede repetir). La espera sigue: no se lanzan dos iguales.
#
# La bitácora (los pasos que publica el worker) se guarda en Redis por
# búsqueda: quien vuelve ve por dónde iba, no un «esperando turno» vacío.
PASOS_TOPE = 80
PASOS_VIDA_S = 3600
_K_PASOS = "simdes:busqueda:pasos:{}"


def anotar_paso(busqueda_id: int | None, pct: int, paso: str) -> None:
    if not busqueda_id:
        return
    cliente = _cliente()
    if cliente is None:
        return
    import json
    k = _K_PASOS.format(int(busqueda_id))
    try:
        cliente.rpush(k, json.dumps({"ts": ahora().isoformat(), "pct": int(pct), "paso": str(paso)[:300]}))
        cliente.ltrim(k, -PASOS_TOPE, -1)
        cliente.expire(k, PASOS_VIDA_S)
    except Exception:  # noqa: BLE001 — la bitácora nunca tumba la búsqueda
        log.debug("No se pudo guardar el paso de la búsqueda %s", busqueda_id, exc_info=True)


def pasos_de(busqueda_id: int) -> list[dict]:
    cliente = _cliente()
    if cliente is None:
        return []
    import json
    try:
        return [json.loads(p) for p in cliente.lrange(_K_PASOS.format(int(busqueda_id)), 0, -1)]
    except Exception:  # noqa: BLE001
        return []


def con_pasos(fila: BusquedaTiendas, usuario_id: int) -> dict:
    """La fila con su bitácora; los pasos solo para quien la lanzó (el hub
    tampoco le manda el avance a nadie más)."""
    d = fila.to_dict()
    d["pasos"] = pasos_de(fila.id) if fila.usuario_id == usuario_id else []
    return d


def freno_de_repeticion(clave: str, usuario_id: int):
    """`None` = adelante. Si no, `(cuerpo, código)` para contestar tal cual."""
    rescatar_colgadas()
    previa = viva(clave)
    if previa is not None:
        return {"error": "Ya se está buscando; te enseño por dónde va.",
                "busqueda": con_pasos(previa, usuario_id)}, 409
    frena = espera_para_buscar(clave, usuario_id)
    if not frena:
        return None
    segundos, motivo = frena
    cuerpo = {"error": decir_espera(segundos, motivo), "motivo": motivo, "reintentar_en": segundos}
    if motivo == "repetida":
        ultima = (BusquedaTiendas.query.filter_by(clave=clave)
                  .order_by(BusquedaTiendas.creada_en.desc()).first())
        if ultima is not None:
            cuerpo["busqueda"] = con_pasos(ultima, usuario_id)
    # Sin cabecera Retry-After: Flask-Limiter la pisa con el fin de SU ventana.
    return cuerpo, 429
