"""
Ubicación aproximada por IP — para "Mi perfil" → Seguridad → sesiones
activas (ver listar_sesiones() en routes.py). Antes `ubicacion` iba siempre
`null` porque no existía este lookup; ahora sí se resuelve, con el mismo
criterio que ya usa gis/denue.py para un servicio externo opcional: un fallo
o timeout no debe tumbar la pantalla de sesiones, solo dejar la ubicación
vacía para esa fila.

ip-api.com — API pública, gratis, sin llave (límite: 45 peticiones/min, de
sobra para esto). Una IP privada/local (127.0.0.1, red de oficina, etc. — el
caso normal en desarrollo) no tiene ubicación real que dar; se detecta y se
evita la llamada externa.
"""
import os
import ipaddress
import logging

import requests

logger = logging.getLogger(__name__)

# Del entorno (config.py::GEOIP_API_URL): un servicio de terceros es
# configuración, no una constante — se cambia de proveedor sin tocar código.
IP_API_URL = os.getenv("GEOIP_API_URL", "http://ip-api.com/json") + "/{ip}"


def _es_ip_privada(ip: str) -> bool:
    try:
        return ipaddress.ip_address(ip).is_private
    except ValueError:
        return True  # IP con forma rara (proxy raro, IPv6 mapeada...): no arriesgar la llamada


def ubicacion_de_ip(ip: str | None) -> str | None:
    """
    "Ciudad, Estado" a partir de una IP pública — `None` si no se pudo
    resolver (IP privada, sin red, la API no respondió). Cacheado 24h por
    IP: el mismo dispositivo pide su ubicación en cada `GET /sessions`,
    no tiene sentido re-consultar la API externa cada vez.
    """
    if not ip or _es_ip_privada(ip):
        return None

    from app import cache
    clave = f"geoip:{ip}"
    cacheado = cache.get(clave)
    if cacheado is not None:
        return cacheado or None  # cache.set guarda "" para "consultado, sin resultado"

    try:
        res = requests.get(
            IP_API_URL.format(ip=ip),
            params={"fields": "status,city,regionName", "lang": "es"},
            timeout=3,
        )
        res.raise_for_status()
        datos = res.json()
    except (requests.exceptions.RequestException, ValueError) as exc:
        logger.warning("geoip no respondió para %s: %s", ip, exc)
        return None  # SIN cache.set — un fallo transitorio no debe quedar guardado

    if datos.get("status") != "success":
        cache.set(clave, "", timeout=86_400)
        return None

    ciudad = (datos.get("city") or "").strip()
    estado = (datos.get("regionName") or "").strip()
    ubicacion = ", ".join(p for p in (ciudad, estado) if p) or None
    cache.set(clave, ubicacion or "", timeout=86_400)
    return ubicacion
