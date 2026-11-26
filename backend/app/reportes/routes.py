"""
Reportes (documento de propuesta) — SIMDES.

Tres rutas: pedir la generación, listar lo generado y descargar un archivo.

La generación NO ocurre dentro de la petición. Construir el PDF son unos
segundos —doce meses de datos, tres tablas de catálogo, dos gráficas— y
hacerlo en el hilo de Gunicorn ocuparía uno de los 8 (4 workers × 2 hilos)
mientras dure, con el navegador esperando. Se encola en Celery, la petición
vuelve al instante con el id, y cuando el archivo está el hub avisa por
WebSocket al usuario que lo pidió. Ese aviso es justo el caso que el hub
existe para cubrir: trabajo largo que termina cuando ya nadie está mirando.
"""
from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path

from flask import Blueprint, current_app, jsonify, request, send_file
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required
from sqlalchemy import or_, text

from app import db, limiter
from app.calculos.models import ProyectoDimensionamiento
from app.common.audit import log_accion
from app.common.decorators import NIVEL_INVESTIGADOR
from app.common.paginacion import paginar
from app.common.masivo import ErrorFila, ejecutar_masivo, ids_del_cuerpo
from app.reportes.models import Reporte

reportes_bp = Blueprint("reportes", __name__)

TIPOS = ("propuesta", "tecnico", "resumen")


def _es_investigador() -> bool:
    return get_jwt().get("nivel", 0) >= NIVEL_INVESTIGADOR


def _proyecto_visible(proyecto_id: int) -> ProyectoDimensionamiento | None:
    """El proyecto, si este usuario puede verlo.

    Mismo criterio que el resto de la plataforma: el dueño, o cualquiera de
    nivel investigador. Se comprueba aquí y no en el generador porque el
    generador corre en Celery, donde ya no hay petición ni JWT — un permiso
    verificado en el worker sería un permiso verificado demasiado tarde.
    """
    proyecto = ProyectoDimensionamiento.query.filter(
        ProyectoDimensionamiento.id == proyecto_id,
        ProyectoDimensionamiento.deleted_at.is_(None),
    ).first()
    if proyecto is None:
        return None
    if _es_investigador() or str(proyecto.usuario_id) == str(get_jwt_identity()):
        return proyecto
    return None


@reportes_bp.post("/proyectos/<int:proyecto_id>")
@jwt_required()
def solicitar(proyecto_id: int):
    """Encola la generación del documento. 202 + id de la tarea."""
    proyecto = _proyecto_visible(proyecto_id)
    if proyecto is None:
        # 404 y no 403 a propósito: distinguirlos le diría a un desconocido
        # qué ids de proyecto existen.
        return jsonify({"error": "Proyecto no encontrado"}), 404

    cuerpo = request.get_json(silent=True) or {}
    tipo = cuerpo.get("tipo", "propuesta")
    if tipo not in TIPOS:
        return jsonify({"error": f"Tipo inválido. Use uno de: {', '.join(TIPOS)}"}), 400
    # Qué supuestos lleva: los dos en un documento (por omisión) o solo uno
    # (pedido: "dar la opción de generar cuál escenario quiero").
    from app.calculos.modelos_parametro import ESCENARIOS
    escenario_doc = cuerpo.get("escenario") or "ambos"
    if escenario_doc != "ambos" and escenario_doc not in ESCENARIOS:
        return jsonify({"error": f"Escenario inválido. Use 'ambos' o uno de: {', '.join(ESCENARIOS)}"}), 400
    solo_escenario = None if escenario_doc == "ambos" else escenario_doc
    # La paleta de la app del usuario: el documento sale con sus colores.
    from app.reportes.generador import PALETAS_VALIDAS
    paleta = cuerpo.get("paleta") or "default"
    if paleta not in PALETAS_VALIDAS:
        return jsonify({"error": f"paleta debe ser una de {', '.join(PALETAS_VALIDAS)}"}), 400

    # ── Un documento no se emite de un cálculo que dejó de valer ───────
    #
    # Si la parcela cambió desde que se guardó este proyecto (se movió un
    # pozo, se redibujó la tubería, se anexó una zona, se repintaron los
    # cultivos), sus cifras ya no la describen — y la pantalla dejó de
    # enseñarlas por eso mismo (ver `firma_entradas` en
    # calculos/models.py). Un PDF es peor que la pantalla: sale de la app,
    # se imprime y se lleva a una ventanilla, así que esconder el número y
    # dejar imprimirlo sería el peor de los dos mundos.
    #
    # El botón del detalle ya está apagado en ese estado, pero el guardián
    # tiene que estar AQUÍ: la pantalla es una de las formas de pedirlo, no
    # la única (hay reintentos, y el móvil y el navegador son dos clientes).
    #
    # `forzar` sigue pasando por encima, que es para lo que existe
    # (soporte: rehacer un PDF que salió mal sin tocar el proyecto).
    if not bool(cuerpo.get("forzar")) and proyecto.entradas_cambiaron():
        return jsonify({
            "error": "Este dimensionamiento dejó de valer: la parcela cambió "
                     "después de calcularlo. Vuelve a calcular y guarda antes "
                     "de generar el documento.",
            "codigo": "entradas_cambiaron",
        }), 409

    # `zona`: el documento de UNA zona, además del combinado. `None` es el
    # combinado de siempre (todas las zonas en un documento).
    zona_numero = cuerpo.get("zona")
    fila_zona = None
    if zona_numero is not None:
        from app.calculos.models import ProyectoZona
        try:
            zona_numero = int(zona_numero)
        except (TypeError, ValueError):
            return jsonify({"error": "zona debe ser un número"}), 400
        fila_zona = ProyectoZona.query.filter_by(
            proyecto_id=proyecto_id, numero=zona_numero).first()
        if fila_zona is None:
            return jsonify({"error": f"El proyecto no tiene zona {zona_numero} calculada"}), 404

    # ── Si ya hay uno, no se genera otro ────────────────────────────
    #
    # Un documento es el retrato de UN dimensionamiento: mientras el
    # proyecto no cambie, volver a generarlo produce exactamente el mismo
    # PDF. Dejar pedirlo otra vez solo servía para llenar el disco de
    # copias y para que el usuario esperase por algo que ya tenía.
    #
    # El que sí lo invalida es RE-DIMENSIONAR, y eso ya se contempla en
    # `guardar_proyecto`, que borra el anterior al guardar el nuevo.
    #
    # `forzar` queda para soporte: si un PDF salió mal por una plantilla
    # rota, hay que poder rehacerlo sin tocar el proyecto.
    forzar = bool(cuerpo.get("forzar"))
    if not forzar:
        # Solo vale uno HECHO DESPUÉS del último guardado del proyecto, y del
        # MISMO alcance (combinado o esa zona). Desde que guardar dejó de
        # generar documento, el de antes de recalcular seguía vivo y se
        # devolvía como "ya lo tenías", con las cifras viejas.
        existente = (Reporte.query
                     .filter_by(proyecto_id=proyecto_id, tipo=tipo,
                                proyecto_zona_id=fila_zona.id if fila_zona else None)
                     # Del mismo escenario: uno de solo prudentes no es "el
                     # que ya tenías" si se piden los dos. Los de esta ruta
                     # anteriores a la opción (escenario vacío) traen los dos.
                     .filter(Reporte.escenario == solo_escenario if solo_escenario
                             else or_(Reporte.escenario.is_(None), Reporte.escenario == "ambos"))
                     # De la misma paleta (sin dato = la de siempre).
                     .filter(Reporte.paleta == paleta if paleta != "default"
                             else or_(Reporte.paleta.is_(None), Reporte.paleta == "default"))
                     .filter(Reporte.deleted_at.is_(None),
                             Reporte.estado.in_(("listo", "generando")),
                             Reporte.created_at >= proyecto.updated_at)
                     .order_by(Reporte.created_at.desc())
                     .first())
        if existente is not None:
            return jsonify({
                "mensaje": ("Ya está" if existente.estado == "listo"
                            else "Se está generando."),
                "reporte_id": existente.id,
                "proyecto_id": proyecto_id,
                "estado": existente.estado,
                "progreso": existente.progreso,
                "reutilizado": True,
            }), 200

    # Import perezoso: app.tasks importa el mundo (Celery, GeoPandas…) y
    # hacerlo al cargar el blueprint alargaría el arranque del API por algo
    # que solo hace falta en esta ruta.
    from app.tasks import generar_reporte_proyecto

    # La fila se crea AQUÍ, no al terminar. Así un documento en curso existe
    # para todo el mundo —se ve desde otro dispositivo, sobrevive a cerrar
    # la app— y uno que falla deja rastro en vez de silencio. Antes, entre
    # encolar y terminar no había nada, y si reventaba tampoco.
    reporte = Reporte(
        proyecto_id=proyecto_id,
        usuario_id=int(get_jwt_identity()),
        tipo=tipo,
        escenario=escenario_doc,
        paleta=paleta,
        proyecto_zona_id=fila_zona.id if fila_zona else None,
        titulo=(f"Propuesta: {proyecto.nombre_proyecto or proyecto_id}"
                + (f", zona {zona_numero}" if fila_zona else "")),
        estado="generando",
    )
    db.session.add(reporte)
    log_accion("REPORTE_SOLICITADO", "reportes.reporte", str(proyecto_id))
    # Commit ANTES de encolar: el worker busca la fila por id y podría
    # arrancar antes de que exista si se encolara primero.
    db.session.commit()

    tarea = generar_reporte_proyecto.delay(
        proyecto_id, str(get_jwt_identity()), tipo, reporte.id, "neutro",
        zona_numero if fila_zona else None, solo_escenario, paleta)
    return jsonify({
        "mensaje": "Generación en curso. Se avisará al terminar.",
        "tarea_id": tarea.id,
        "proyecto_id": proyecto_id,
        "reporte_id": reporte.id,
    }), 202


@reportes_bp.get("")
@jwt_required()
def listar():
    """Reportes visibles. `?proyecto_id=` acota a uno.

    El agricultor ve los suyos; investigador o superior ve todos —es quien
    da soporte, y no podría ayudar con un documento que no puede abrir.
    """
    # `?eliminados=1` invierte el filtro: es la vista de "Eliminados", la
    # misma consulta al revés, no una tabla aparte. Mismo patrón que el
    # resto de recursos.
    ver_eliminados = request.args.get("eliminados") == "1"
    consulta = Reporte.query.filter(
        Reporte.deleted_at.isnot(None) if ver_eliminados
        else Reporte.deleted_at.is_(None)
    )
    # `?mios=1`: solo los de quien pregunta, aunque sea investigador (la campana avisa de lo suyo, no de lo ajeno).
    if request.args.get("mios") == "1" or not _es_investigador():
        consulta = consulta.filter(Reporte.usuario_id == get_jwt_identity())
    # ── El invitado SÍ ve el suyo ───────────────────────────────────────
    #
    # Aquí había un filtro que se lo escondía todo, y era un error mío: la
    # promesa es que puede DESCARGAR su propuesta, y un documento que no
    # aparece en ninguna lista no se puede descargar. Peor todavía, tampoco
    # se veía la barra de "generando": el documento salía, pero desde la
    # pantalla parecía que el proceso se había muerto. Reportado tal cual.
    #
    # Lo que no tiene sigue sin tenerlo: un ARCHIVO al que volver mañana.
    # Su sesión caduca (`invitado_expira_en`) y con ella el acceso; lo que
    # ve aquí es el documento de ahora, no una biblioteca. Esa diferencia
    # la sostienen la caducidad y el 409 al guardar el proyecto, no
    # esconderle lo que acaba de generar.
    #
    # El filtro por dueño de arriba ya lo acota a lo suyo.
    proyecto_id = request.args.get("proyecto_id", type=int)
    if proyecto_id:
        consulta = consulta.filter(Reporte.proyecto_id == proyecto_id)

    # El `.limit(200)` de antes era un tope arbitrario, no una página: a
    # partir del documento 201 dejaban de existir para la interfaz, sin que
    # nada lo dijera. Ahora se pagina como el resto.
    filas, meta = paginar(consulta.order_by(Reporte.created_at.desc()))

    # ── Qué versión es cada documento ───────────────────────────────────
    #
    # Un proyecto puede tener varios documentos: cada vez que se vuelve a
    # generar sale uno nuevo. Sin un número, la lista enseña tres entradas
    # iguales —mismo título, misma parcela— y no hay forma de saber cuál es
    # la última ni de referirse a una en concreto.
    #
    # Se calcula con una ventana y no contando en Python: la lista está
    # PAGINADA, así que en la página dos no están los documentos anteriores
    # y cualquier cuenta local saldría mal.
    #
    # Por fecha ascendente: el primero que se generó es la v1. Y por ZONA:
    # el documento de la zona 2 no es "la versión siguiente" del combinado.
    versiones = {}
    ids = [r.id for r in filas]
    if ids:
        proyectos = {r.proyecto_id for r in filas if r.proyecto_id}
        if proyectos:
            orden = db.session.execute(text("""
                SELECT id, ROW_NUMBER() OVER (
                           PARTITION BY proyecto_id, COALESCE(proyecto_zona_id, 0)
                           ORDER BY created_at
                       ) AS version
                  FROM reportes.reporte
                 WHERE proyecto_id = ANY(:proyectos)
                   AND deleted_at IS NULL
            """), {"proyectos": list(proyectos)}).fetchall()
            versiones = {fila[0]: int(fila[1]) for fila in orden}

    # ── Lugar en la FILA de lo que aún no empieza ───────────────────────
    #
    # El worker de documentos es uno y los toma en orden: con varios
    # pedidos a la vez, el último esperaba sin que nada lo dijera (se veía
    # "generando" quieto, como si se hubiera trabado). Un documento que el
    # worker todavía no toma tiene `progreso` vacío o 0; su lugar es cuántos
    # de esos —de cualquier usuario— se pidieron antes, más él.
    #
    # Solo cuenta lo de las últimas 2 h: algo más viejo sin empezar ya es
    # trabajo de `rescatar_reportes_colgados`, no fila.
    lugares = {}
    esperando = [r for r in filas if r.estado == "generando" and not r.progreso]
    if esperando:
        antes = db.session.execute(text("""
            SELECT id, ROW_NUMBER() OVER (ORDER BY created_at, id) AS lugar
              FROM reportes.reporte
             WHERE estado = 'generando' AND COALESCE(progreso, 0) = 0
               AND deleted_at IS NULL
               AND created_at > now() - interval '2 hours'
        """)).fetchall()
        lugares = {fila[0]: int(fila[1]) for fila in antes}
    # Si nadie late, lo que espera NO va a salir: se dice en vez de dejarlo «en fila»
    # para siempre (pasó: el worker llevaba días apagado y el PDF esperaba en silencio).
    from app.tasks import worker_vivo
    apagado = bool(esperando) and worker_vivo() is False

    salida = []
    for r in filas:
        d = r.to_dict()
        d["version"] = versiones.get(r.id)
        d["lugar_en_fila"] = lugares.get(r.id)
        d["sin_worker"] = apagado and r in esperando
        # `archivo_url` es una ruta del sistema de archivos del contenedor:
        # se quita de la respuesta y se sustituye por el endpoint. Devolverla
        # tal cual filtraría la estructura interna del servidor sin darle
        # nada útil al cliente.
        d.pop("archivo_url", None)
        d["descarga"] = f"/api/reportes/{r.id}/archivo"
        d["proyecto"] = r.proyecto.nombre_proyecto if r.proyecto else None
        # ¿Se puede volver a generar? Solo si su proyecto sigue vivo: al
        # recalcular una parcela el proyecto viejo se borra, y el documento
        # viejo ofrecía "Volver a generar" para acabar en un 404
        # ("Proyecto no encontrado", reportado).
        d["proyecto_vigente"] = bool(r.proyecto and r.proyecto.deleted_at is None)
        salida.append(d)
    return jsonify({"reportes": salida, "meta": meta}), 200


@reportes_bp.get("/sin-leer")
@jwt_required()
def sin_leer():
    """Cuántos documentos propios están sin ver. Es lo que pinta la campana.

    Endpoint aparte y no un campo del listado porque se pide MUCHO más a
    menudo: la campana está en todas las pantallas y el listado solo en una.
    Devolver aquí un conteo de una línea evita traer y paginar reportes enteros
    para pintar un número.
    """
    n = (Reporte.query
         .filter(Reporte.usuario_id == int(get_jwt_identity()),
                 Reporte.leido_en.is_(None),
                 Reporte.deleted_at.is_(None))
         .count())
    return jsonify({"sin_leer": n}), 200


@reportes_bp.post("/leidos")
@jwt_required()
def marcar_leidos():
    """Marca como vistos los documentos propios que no lo estaban.

    En bloque y no de uno en uno porque el gesto que lo dispara es abrir el
    panel de avisos: ahí se ven todos a la vez, así que todos quedan vistos.
    Pedir un toque por aviso para apagarlo convertiría "ya lo vi" en una tarea.

    Solo toca los PROPIOS: `usuario_id` sale del token, nunca del cuerpo de la
    petición, así que nadie puede marcar los de otra persona.
    """
    ahora = datetime.now(timezone.utc)
    n = (Reporte.query
         .filter(Reporte.usuario_id == int(get_jwt_identity()),
                 Reporte.leido_en.is_(None),
                 Reporte.deleted_at.is_(None))
         .update({Reporte.leido_en: ahora}, synchronize_session=False))
    db.session.commit()
    return jsonify({"marcados": n}), 200


@reportes_bp.get("/<int:reporte_id>/archivo")
@jwt_required()
def descargar(reporte_id: int):
    reporte = Reporte.query.get(reporte_id)
    # Un documento dado de baja no se descarga: si se pudiera, "eliminado"
    # no significaría nada para quien tenga el enlace guardado.
    if reporte is None or reporte.deleted_at is not None:
        return jsonify({"error": "Reporte no encontrado"}), 404
    if not _es_investigador() and str(reporte.usuario_id) != str(get_jwt_identity()):
        return jsonify({"error": "Reporte no encontrado"}), 404

    ruta = Path(reporte.archivo_url)
    if not ruta.is_file():
        # La fila existe y el archivo no: pasa si se restauró la base sin el
        # volumen. Se dice explícitamente en vez de devolver un 500 opaco.
        return jsonify({
            "error": "El archivo ya no está disponible en el servidor",
            "detalle": "Vuelva a generar el documento.",
        }), 410

    log_accion("REPORTE_DESCARGADO", "reportes.reporte", str(reporte_id))
    db.session.commit()
    return send_file(
        ruta,
        mimetype="application/pdf",
        as_attachment=True,
        download_name=os.path.basename(ruta),
    )


# ═══════════════════════════════════════════════════════════════════════════
# Ciclo de baja — igual que el resto del sistema
# ═══════════════════════════════════════════════════════════════════════════

def _reporte_propio(reporte_id: int):
    """El reporte, si esta sesión puede tocarlo. 404 y no 403 cuando no:
    distinguirlos le diría a un desconocido qué ids existen."""
    reporte = Reporte.query.get(reporte_id)
    if reporte is None:
        return None
    if _es_investigador() or str(reporte.usuario_id) == str(get_jwt_identity()):
        return reporte
    return None


def _dar_de_baja_reporte(reporte_id: int) -> None:
    """Baja reversible. El ARCHIVO no se toca: si se restaura, tiene que
    seguir descargándose. Aparte del endpoint por-id para que el borrado
    MASIVO (ver `eliminar_varios`) corra esta misma regla fila por fila."""
    reporte = _reporte_propio(reporte_id)
    if reporte is None:
        raise ErrorFila("Reporte no encontrado", 404)
    if reporte.deleted_at is not None:
        raise ErrorFila("El reporte ya estaba eliminado", 400)

    reporte.deleted_at = datetime.now(timezone.utc)
    log_accion("REPORTE_BAJA", "reportes.reporte", str(reporte_id),
               datos_antes=reporte.to_dict())


@reportes_bp.delete("/<int:reporte_id>")
@jwt_required()
def eliminar(reporte_id: int):
    """Baja reversible. El ARCHIVO no se toca: si se restaura, tiene que
    seguir descargándose."""
    try:
        _dar_de_baja_reporte(reporte_id)
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    return jsonify({"message": "Reporte eliminado. Se puede restaurar."}), 200


@reportes_bp.post("/eliminar-varios")
@jwt_required()
def eliminar_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    resultado = ejecutar_masivo(ids, _dar_de_baja_reporte)
    return jsonify(resultado), 200


def _restaurar_reporte(reporte_id: int) -> str | None:
    """Devuelve el texto de aviso si el archivo ya no está en el servidor,
    o `None` si restauró limpio. Aparte del endpoint por-id para que el
    restaurado MASIVO (ver `restaurar_varios`) reutilice esta misma regla
    fila por fila."""
    reporte = _reporte_propio(reporte_id)
    if reporte is None:
        raise ErrorFila("Reporte no encontrado", 404)
    if reporte.deleted_at is None:
        raise ErrorFila("El reporte no estaba eliminado", 400)

    if not Path(reporte.archivo_url).is_file():
        # Se restaura igual —la fila es historial de que ese documento
        # existió— pero se avisa, porque descargarlo va a dar 410 y sin
        # este mensaje parecería que la restauración no funcionó.
        reporte.deleted_at = None
        return "El registro se restauró, pero el archivo ya no está en el servidor. Vuelva a generarlo."

    reporte.deleted_at = None
    log_accion("REPORTE_RESTAURAR", "reportes.reporte", str(reporte_id),
               datos_despues=reporte.to_dict())
    return None


@reportes_bp.post("/<int:reporte_id>/restaurar")
@jwt_required()
def restaurar(reporte_id: int):
    try:
        aviso = _restaurar_reporte(reporte_id)
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    reporte = db.session.get(Reporte, reporte_id)
    payload = {"reporte": reporte.to_dict()}
    if aviso:
        payload["aviso"] = aviso
    return jsonify(payload), 200


@reportes_bp.post("/restaurar-varios")
@jwt_required()
def restaurar_varios():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    resultado = ejecutar_masivo(ids, _restaurar_reporte)
    return jsonify(resultado), 200


def _purgar_reporte(reporte_id: int, rutas_a_borrar: list) -> None:
    """Marca la fila para borrar y apunta su archivo en `rutas_a_borrar` —
    el archivo de verdad se borra en el endpoint, DESPUÉS del `commit()`
    (ver el porqué más abajo). Aparte del endpoint por-id por el mismo
    motivo que `_dar_de_baja_reporte`: el borrado MASIVO reutiliza esta
    función fila por fila, y junta todas las rutas para borrarlas todas
    juntas cuando el lote entero ya quedó confirmado en la base."""
    reporte = _reporte_propio(reporte_id)
    if reporte is None:
        raise ErrorFila("Reporte no encontrado", 404)
    if reporte.deleted_at is None:
        raise ErrorFila(
            "Primero hay que eliminar el reporte; después se puede borrar para siempre.", 400,
        )

    log_accion("REPORTE_BAJA_PERMANENTE", "reportes.reporte", str(reporte_id),
               datos_antes=reporte.to_dict())
    rutas_a_borrar.append(reporte.archivo_url)
    db.session.delete(reporte)


def _borrar_archivos(rutas: list) -> None:
    """El archivo se borra DESPUÉS del commit: si se borrara antes y la
    transacción fallara, quedaría una fila apuntando a un archivo que ya no
    existe. Al revés, lo peor que pasa es un archivo huérfano, que no rompe
    nada."""
    for archivo_url in rutas:
        # `archivo_url` es NULO en un reporte que falló o que se quedó
        # generando: la fila se crea al encolar y el archivo solo existe si
        # la generación llegó al final. `Path(None)` lanza `TypeError`, y
        # lanzaba FUERA del try y DESPUÉS del commit — así que las filas se
        # borraban de verdad y la petición contestaba 500. El usuario veía
        # un error en una operación que había salido bien, y al recargar los
        # reportes ya no estaban.
        if not archivo_url:
            continue
        try:
            Path(archivo_url).unlink(missing_ok=True)
        except (OSError, TypeError, ValueError) as exc:
            # Una ruta ilegible tampoco puede tumbar el borrado: la fila ya
            # no está y lo peor que queda es un archivo huérfano, que no
            # rompe nada (ver la nota de arriba).
            current_app.logger.warning(
                "No se pudo borrar el archivo %r: %s", archivo_url, exc)


@reportes_bp.delete("/<int:reporte_id>/permanente")
@jwt_required()
def eliminar_permanente(reporte_id: int):
    """Borra la fila Y el archivo. Exige baja previa.

    Aquí sí se borra del disco: dejar el PDF huérfano en el volumen sería
    guardar para siempre un documento que alguien pidió eliminar, ocupando
    espacio que nada referencia.
    """
    rutas: list = []
    try:
        _purgar_reporte(reporte_id, rutas)
    except ErrorFila as exc:
        # `bloqueado_por` viaja también en el endpoint por-id: la pantalla
        # ofrece el mismo botón de "Ver" tanto si se borró una fila como si
        # se borraron veinte. Ver common/masivo.py::ErrorFila.
        cuerpo = {"error": str(exc)}
        if getattr(exc, "bloqueado_por", None):
            cuerpo["bloqueado_por"] = exc.bloqueado_por
        return jsonify(cuerpo), exc.status
    db.session.commit()
    _borrar_archivos(rutas)
    return jsonify({"message": "Reporte borrado para siempre"}), 200


@reportes_bp.post("/eliminar-varios/permanente")
@jwt_required()
def eliminar_varios_permanente():
    ids = ids_del_cuerpo()
    if ids is None:
        return jsonify({"error": "Falta la lista de ids"}), 400
    rutas: list = []
    resultado = ejecutar_masivo(ids, lambda i: _purgar_reporte(i, rutas))
    _borrar_archivos(rutas)
    return jsonify(resultado), 200


# ═══════════════════════════════════════════════════════════════════════════
# Ilustraciones del documento, para la app (SVG)
# ═══════════════════════════════════════════════════════════════════════════
#
# Los dibujos del PDF («Cómo se conecta», el plano de aspersores, las horas
# del día…) con los números de una zona, o los genéricos con un ejemplo. La
# app los pinta como imagen; ver `ilustraciones.py`.

def _solo_svg(vista):
    """CSP propia para el SVG: ni scripts ni nada de fuera, solo sus estilos
    en línea. Talisman lee `talisman_view_options` de la vista registrada."""
    vista.talisman_view_options = {"content_security_policy": {
        "default-src": "'none'", "style-src": "'unsafe-inline'"}}
    return vista


def _respuesta_svg(contenido: bytes, segundos: int):
    import gzip

    from flask import Response
    # Flask-Compress no comprime image/svg+xml (y un dibujo pesa ~300 KB, con
    # sus texturas); comprimido baja a la décima parte.
    comprimir = "gzip" in request.headers.get("Accept-Encoding", "")
    resp = Response(gzip.compress(contenido, 6) if comprimir else contenido,
                    content_type="image/svg+xml; charset=utf-8")
    if comprimir:
        resp.headers["Content-Encoding"] = "gzip"
    resp.headers["Vary"] = "Accept-Encoding"
    resp.headers["Cache-Control"] = f"private, max-age={segundos}"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


def _paleta_pedida():
    from app.reportes.generador import PALETAS_VALIDAS
    paleta = request.args.get("paleta") or "default"
    return paleta if paleta in PALETAS_VALIDAS else None


def _ilustracion_de_calculo(calculo, nombre, parcela):
    """Valida lo pedido y dibuja. `calculo` con la forma de
    `por_zona.calculo_de_proyecto` (o del precálculo, que es la misma)."""
    from app.calculos.modelos_parametro import ESCENARIOS
    from app.reportes import ilustraciones

    if nombre not in ilustraciones.DE_ZONA:
        return jsonify({"error": "Ilustración desconocida",
                        "validas": list(ilustraciones.DE_ZONA)}), 404
    paleta = _paleta_pedida()
    if paleta is None:
        return jsonify({"error": "Paleta inválida"}), 400
    numero = request.args.get("zona", 1, type=int)
    escenario = request.args.get("escenario") or "neutro"
    if escenario not in ESCENARIOS:
        return jsonify({"error": f"Escenario inválido. Use uno de: {', '.join(ESCENARIOS)}"}), 400
    zona = next((z for z in calculo.get("zonas") or [] if z["numero"] == numero), None)
    resultados = (zona or {}).get("resultados") or {}
    # Guardado con un solo escenario: el que hay (igual que el detalle de la zona).
    res = resultados.get(escenario) or next(iter(resultados.values()), None)
    if res is None:
        return jsonify({"error": f"La zona {numero} no tiene cálculo"}), 404
    svg = ilustraciones.de_zona(nombre, res, parcela, numero, paleta)
    if svg is None:
        return jsonify({"error": "Esta zona no lleva esa ilustración"}), 404
    return _respuesta_svg(svg, 600)


@reportes_bp.get("/proyectos/<int:proyecto_id>/ilustraciones/<nombre>")
@_solo_svg
@limiter.limit("60 per minute")
@jwt_required()
def ilustracion_de_proyecto(proyecto_id: int, nombre: str):
    """Una ilustración del documento con los números de una zona guardada.
    ?zona=N&escenario=neutro|estudio&paleta=default|selva|deep"""
    from app.calculos.por_zona import calculo_de_proyecto
    proyecto = _proyecto_visible(proyecto_id)
    if proyecto is None:
        # 404 y no 403, como el resto de este archivo: no decir qué ids existen.
        return jsonify({"error": "Proyecto no encontrado"}), 404
    return _ilustracion_de_calculo(calculo_de_proyecto(proyecto), nombre, proyecto.parcela)


@reportes_bp.get("/parcelas/<int:parcela_id>/ilustraciones/<nombre>")
@_solo_svg
@limiter.limit("60 per minute")
@jwt_required()
def ilustracion_de_precalculo(parcela_id: int, nombre: str):
    """Lo mismo, de una parcela: su precálculo vigente (calculada sin guardar;
    el invitado no puede guardar y su detalle se lee de ahí) o, sin él, su
    última propuesta guardada (el «Probar con» de los técnicos)."""
    from app.calculos import por_zona
    from app.parcelas.models import Parcela
    parcela = db.session.get(Parcela, parcela_id)
    if (parcela is None or parcela.deleted_at is not None
            or not (_es_investigador() or str(parcela.usuario_id) == str(get_jwt_identity()))):
        return jsonify({"error": "Parcela no encontrada"}), 404
    calculo = por_zona.leer_precalculo(parcela)
    if calculo is None:
        proyecto = (ProyectoDimensionamiento.query
                    .filter(ProyectoDimensionamiento.parcela_id == parcela.id,
                            ProyectoDimensionamiento.deleted_at.is_(None))
                    .order_by(ProyectoDimensionamiento.updated_at.desc()).first())
        if proyecto is None:
            return jsonify({"error": "La parcela no tiene un cálculo vigente. Vuelve a calcular.",
                            "codigo": "sin_calculo"}), 404
        calculo = por_zona.calculo_de_proyecto(proyecto)
    return _ilustracion_de_calculo(calculo, nombre, parcela)


@reportes_bp.get("/ilustraciones/<nombre>")
@_solo_svg
@limiter.limit("60 per minute")
@jwt_required()
def ilustracion_generica(nombre: str):
    """Una ilustración con un ejemplo fijo (la bienvenida, el asistente, la
    guía de los técnicos). ?paleta=default|selva|deep&forma=ancha|angosta"""
    from app.reportes import ilustraciones
    if nombre not in ilustraciones.GENERICAS:
        return jsonify({"error": "Ilustración desconocida",
                        "validas": list(ilustraciones.GENERICAS)}), 404
    paleta = _paleta_pedida()
    if paleta is None:
        return jsonify({"error": "Paleta inválida"}), 400
    forma = request.args.get("forma") or "ancha"
    if forma not in ilustraciones.FORMAS:
        return jsonify({"error": f"forma debe ser una de: {', '.join(ilustraciones.FORMAS)}"}), 400
    return _respuesta_svg(ilustraciones.generica(nombre, paleta, forma), 86400)
