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
from pathlib import Path

from flask import Blueprint, jsonify, request, send_file
from flask_jwt_extended import get_jwt, get_jwt_identity, jwt_required

from app import db
from app.calculos.models import ProyectoDimensionamiento
from app.common.audit import log_accion
from app.common.decorators import NIVEL_INVESTIGADOR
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

    tipo = (request.get_json(silent=True) or {}).get("tipo", "propuesta")
    if tipo not in TIPOS:
        return jsonify({"error": f"Tipo inválido. Use uno de: {', '.join(TIPOS)}"}), 400

    # Import perezoso: app.tasks importa el mundo (Celery, GeoPandas…) y
    # hacerlo al cargar el blueprint alargaría el arranque del API por algo
    # que solo hace falta en esta ruta.
    from app.tasks import generar_reporte_proyecto

    tarea = generar_reporte_proyecto.delay(proyecto_id, str(get_jwt_identity()), tipo)
    log_accion("REPORTE_SOLICITADO", "reportes.reporte", str(proyecto_id))
    db.session.commit()
    return jsonify({
        "mensaje": "Generación en curso. Se avisará al terminar.",
        "tarea_id": tarea.id,
        "proyecto_id": proyecto_id,
    }), 202


@reportes_bp.get("")
@jwt_required()
def listar():
    """Reportes visibles. `?proyecto_id=` acota a uno.

    El agricultor ve los suyos; investigador o superior ve todos —es quien
    da soporte, y no podría ayudar con un documento que no puede abrir.
    """
    consulta = Reporte.query
    if not _es_investigador():
        consulta = consulta.filter(Reporte.usuario_id == get_jwt_identity())
    proyecto_id = request.args.get("proyecto_id", type=int)
    if proyecto_id:
        consulta = consulta.filter(Reporte.proyecto_id == proyecto_id)

    filas = consulta.order_by(Reporte.created_at.desc()).limit(200).all()
    salida = []
    for r in filas:
        d = r.to_dict()
        # `archivo_url` es una ruta del sistema de archivos del contenedor:
        # se quita de la respuesta y se sustituye por el endpoint. Devolverla
        # tal cual filtraría la estructura interna del servidor sin darle
        # nada útil al cliente.
        d.pop("archivo_url", None)
        d["descarga"] = f"/api/reportes/{r.id}/archivo"
        d["proyecto"] = r.proyecto.nombre_proyecto if r.proyecto else None
        salida.append(d)
    return jsonify({"reportes": salida, "total": len(salida)}), 200


@reportes_bp.get("/<int:reporte_id>/archivo")
@jwt_required()
def descargar(reporte_id: int):
    reporte = Reporte.query.get(reporte_id)
    if reporte is None:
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
