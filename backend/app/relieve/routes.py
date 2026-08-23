"""Sirve los .pmtiles de elevación (DEM) generados por backend/scripts/inegi_cem.py
y generar_relieve_offline.py.

En producción Nginx sirve /api/relieve/ directo desde el mismo directorio
(ver backend/nginx/nginx.conf) sin pasar por Flask — más rápido y sin
consumir workers de Gunicorn en cada tile. Este blueprint solo se usa en
dev local (cuando no se levanta el stack de Docker con Nginx) para poder
probar el mapa sin montar todo. `send_from_directory` (Werkzeug) maneja
Range requests automáticamente (conditional=True es el default), así que
el comportamiento es el mismo que el de Nginx en prod.
"""
from flask import Blueprint, current_app, send_from_directory
from werkzeug.exceptions import NotFound

relieve_bp = Blueprint("relieve", __name__)


@relieve_bp.after_request
def _cors_relieve(response):
    # Mismo criterio que el location /api/relieve/ de Nginx: público, solo
    # lectura, sin credenciales — no hay nada sensible en un DEM.
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Range"
    response.headers["Access-Control-Expose-Headers"] = "Content-Length, Content-Range, Accept-Ranges"
    return response


@relieve_bp.route("/<string:clave_edo>_15m.pmtiles")
def relieve_estado(clave_edo):
    if not clave_edo.isalnum():
        raise NotFound()
    return send_from_directory(current_app.config["RELIEVE_DATA_DIR"], f"{clave_edo}_15m.pmtiles")


@relieve_bp.route("/<string:clave_edo>_dosel.pmtiles")
def relieve_dosel(clave_edo):
    # Altura de dosel (Global Canopy Height Map, ETH Zurich 2020, 10m) — NO es
    # el DEM de terreno: aquí 0 = sin copa de árbol (terreno abierto, milpa,
    # agua) y el valor = metros de altura de vegetación. Ver
    # backend/scripts/dosel_canopy.py para de dónde sale y por qué.
    if not clave_edo.isalnum():
        raise NotFound()
    return send_from_directory(current_app.config["RELIEVE_DATA_DIR"], f"{clave_edo}_dosel.pmtiles")


@relieve_bp.route("/<string:clave_edo>_edificios.pmtiles")
def relieve_edificios(clave_edo):
    # Huellas de edificio (Overture Maps, altura real cuando existe) — ver
    # backend/scripts/overture_edificios.py. Complementa a los edificios de
    # OpenFreeMap/OSM que ya trae la base "Ciudad 3D" del mapa; NO es
    # relieve de terreno, pero vive en el mismo directorio/blueprint que el
    # DEM y el dosel porque Nginx y este blueprint ya lo sirven sin tocar
    # configuración (mismo `location ~ \.pmtiles$` de nginx.conf).
    if not clave_edo.isalnum():
        raise NotFound()
    return send_from_directory(current_app.config["RELIEVE_DATA_DIR"], f"{clave_edo}_edificios.pmtiles")


@relieve_bp.route("/municipios/manifest.json")
def relieve_manifest():
    return send_from_directory(current_app.config["RELIEVE_DATA_DIR"] + "/municipios", "manifest.json")


@relieve_bp.route("/municipios/<string:clave_mun>.pmtiles")
def relieve_municipio(clave_mun):
    if not clave_mun.isdigit():
        raise NotFound()
    return send_from_directory(current_app.config["RELIEVE_DATA_DIR"] + "/municipios", f"{clave_mun}.pmtiles")
