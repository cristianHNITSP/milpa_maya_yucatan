"""Fallos del cliente, a los logs del servidor.

Un fallo de render en el navegador lo atrapa `LimiteDeError`
(frontend/src/components/LimiteDeError.jsx) y solo quedaba en la consola de
ESE navegador: en producción no dejaba rastro. Reportado: "sucede en
milisegundos y no sé si queden logs en producción de ese error". Ahora el
cliente lo manda aquí y se escribe en el log de la API (docker logs).

Pública a propósito: falla también sin sesión (el acceso, un invitado). Por
eso solo se registra, nunca se guarda ni se devuelve nada; cada campo va
topado y serializado con `json.dumps` (sin saltos de línea que falseen
renglones del log), y la ruta lleva su propio límite por IP.
"""
import json

from flask import Blueprint, current_app, request

diagnostico_bp = Blueprint("diagnostico", __name__)

# Campo → tope de caracteres. Lo que no esté aquí no se registra.
CAMPOS = {"donde": 120, "mensaje": 500, "pila": 4000, "componentes": 2000,
          "ruta": 200, "version": 40}


@diagnostico_bp.route("/fallos", methods=["POST"])
def fallo_del_cliente():
    datos = request.get_json(silent=True, force=True)
    if not isinstance(datos, dict):
        return {"error": "cuerpo inválido"}, 400
    limpio = {c: str(datos[c])[:tope] for c, tope in CAMPOS.items()
              if datos.get(c) not in (None, "")}
    if not limpio.get("mensaje"):
        return {"error": "falta mensaje"}, 400
    limpio["navegador"] = (request.headers.get("User-Agent") or "")[:200]
    current_app.logger.warning("[fallo-cliente] %s", json.dumps(limpio, ensure_ascii=False))
    return "", 204
