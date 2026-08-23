"""
DENUE (INEGI) — negocios reales como referencia en el mapa.

Directorio Estadístico Nacional de Unidades Económicas: el censo oficial de
negocios de México, gratis, sin llave real requerida para la consulta por
radio (ver DENUE_TOKEN en config.py). Se agregó para complementar los íconos
de POI que ya vienen de OpenStreetMap (MapView.jsx, capas 'ciudad3d-poi-*'):
verificado en vivo que OSM casi no tiene nada mapeado en pueblos chicos de
Yucatán — Telchac Pueblo trae 9 POI de OSM (2 útiles: iglesia y palacio
municipal) contra 345 negocios reales en DENUE a 1.5km del centro, cifra
confirmada también contra Overpass (consulta directa a OSM, para descartar
que fuera solo un tile de OpenFreeMap desactualizado). No es un problema de
procesamiento de este lado — es que la fuente OSM está genuinamente
incompleta ahí, y DENUE la complementa con datos reales del gobierno.
"""
import logging

import requests

logger = logging.getLogger(__name__)

DENUE_URL_BUSCAR = "https://www.inegi.org.mx/app/api/denue/v1/consulta/buscar/todos/{lat},{lng}/{radio}/{token}"

# Clase de ícono (MISMOS 6 grupos que utils/poiIconos.js en el frontend —
# tienda/salud/educacion/servicios/comida/transporte — para que un negocio de
# DENUE use el mismo glifo que uno de OSM, sin que el usuario final note de
# qué fuente vino cada insignia) ← lista de palabras clave a buscar dentro de
# `Clase_actividad` (texto SCIAN de INEGI, no un enum limpio como el `class`
# de OpenMapTiles — de ahí que esto sea por coincidencia de texto, no un
# mapeo exacto). Orden importa: la primera categoría que matchea gana, así
# que las más específicas van primero (p. ej. "farmacia" antes que el
# genérico "comercio al por menor").
_PALABRAS_POR_GRUPO = [
    ("salud", ["farmacia", "consultorio", "médic", "medic", "dental", "hospital",
               "clínic", "clinic", "laboratorio clínico", "óptica", "optica"]),
    ("educacion", ["escuela", "educación", "educacion", "preescolar", "kínder", "kinder",
                   "primaria", "secundaria", "preparatoria", "universi", "capacitación"]),
    ("comida", ["restaurant", "cafeter", "lonchería", "loncheria", "antojit", "pizza",
                "taco", "alimentos para consumo", "bares", "cantina", "paletería",
                "paleteria", "panader", "panifica", "pasteler", "tortiller", "tortilla",
                "helado", "frappe", "esquite"]),
    ("transporte", ["transporte", "autobús", "autobus", "taxi", "mensajería",
                     "mensajeria", "paquetería", "paqueteria"]),
    ("tienda", ["comercio al por menor", "comercio al por mayor", "abarrote",
                "ferreter", "papeler", "ropa", "calzado", "minisúper", "minisuper"]),
]


def _grupo_icono(clase_actividad):
    # Subcadena simple ("in"), no expresión regular — MÁS RÁPIDO probarlo así
    # que armar un patrón por palabra, y funciona bien siempre que las
    # palabras clave no sean tan cortas como para colar dentro de otra
    # palabra sin relación. Ya pasó una vez de verdad: "bar" (para cantinas)
    # hacía match dentro de "aBARrotes", clasificando una tienda de abarrotes
    # como "comida" — se corrigió cambiando la palabra clave a "bares" (el
    # plural real que usa INEGI en "Bares, cantinas y similares"), no
    # complicando el matching en general. Si aparece otra colisión así, el
    # arreglo es el mismo: una palabra clave más específica, no una regla
    # nueva para toda la lista.
    texto = (clase_actividad or "").lower()
    for grupo, palabras in _PALABRAS_POR_GRUPO:
        if any(p in texto for p in palabras):
            return grupo
    return "servicios"  # respaldo: gobierno, culto, salones, gimnasios... lo genérico


def negocios_denue(lat, lng, radio_m=1500):
    """
    Negocios reales de DENUE en un radio (metros) alrededor de un punto.
    Devuelve [{nombre, categoria, lat, lng}] — mismo shape simplificado que
    espera el frontend, con `categoria` ya resuelta a uno de los 6 grupos de
    ícono (ver `_grupo_icono`). Lista vacía si INEGI no responde o el radio
    no trae nada — nunca lanza, para que un fallo de este servicio externo
    no tumbe el resto del mapa.

    ── Por qué el caché vive AQUÍ y no en el decorador de la ruta ──────────
    Antes era `@cache.cached()` sobre la ruta, sin distinguir "de verdad no
    hay negocios aquí" de "INEGI no contestó a tiempo" — un timeout real
    (confirmado en vivo: `Read timed out` contra la API de INEGI) se
    guardaba en caché como si fuera un [] genuino, y esa zona se quedaba
    "sin negocios" durante toda la hora del caché aunque INEGI sí hubiera
    respondido bien un segundo después. Cacheando manualmente aquí, un
    fallo simplemente NO se guarda — el próximo `moveend` sobre la misma
    zona lo vuelve a intentar en vez de repetir el vacío guardado.
    """
    from flask import current_app
    from app import cache

    # Redondeado a ~11m (4 decimales) — moverse un par de metros no debe
    # fallar el caché por una coordenada distinta de pura casualidad.
    clave = f"denue:{round(lat, 4)},{round(lng, 4)}:{int(radio_m)}"
    cacheado = cache.get(clave)
    if cacheado is not None:
        return cacheado

    token = current_app.config["DENUE_TOKEN"]
    url = DENUE_URL_BUSCAR.format(lat=lat, lng=lng, radio=int(radio_m), token=token)
    try:
        res = requests.get(url, timeout=15)
        res.raise_for_status()
        crudo = res.json()
    except (requests.exceptions.RequestException, ValueError) as exc:
        logger.warning("DENUE no respondió para (%s, %s): %s", lat, lng, exc)
        return []  # SIN cache.set — un fallo transitorio no debe quedar guardado

    if not isinstance(crudo, list):
        return []

    negocios = []
    for e in crudo:
        try:
            nlat = float(e["Latitud"])
            nlng = float(e["Longitud"])
        except (KeyError, TypeError, ValueError):
            continue
        nombre = (e.get("Nombre") or "").strip()
        if not nombre:
            continue
        negocios.append({
            "nombre": nombre,
            "categoria": _grupo_icono(e.get("Clase_actividad")),
            "lat": nlat,
            "lng": nlng,
        })
    # SÍ se cachea aquí — la petición a INEGI de verdad tuvo éxito, así que
    # esta lista (aunque esté vacía: un rancho perdido sin ningún negocio
    # registrado es un resultado real, no un fallo) es dato legítimo.
    cache.set(clave, negocios, timeout=3600)
    return negocios
