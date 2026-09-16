"""
DENUE (INEGI) — negocios reales como referencia en el mapa.

Directorio Estadístico Nacional de Unidades Económicas: el censo oficial de
negocios de México. Se agregó para complementar los íconos
de POI que ya vienen de OpenStreetMap (MapView.jsx, capas 'ciudad3d-poi-*'):
verificado en vivo que OSM casi no tiene nada mapeado en pueblos chicos de
Yucatán — Telchac Pueblo trae 9 POI de OSM (2 útiles: iglesia y palacio
municipal) contra 345 negocios reales en DENUE a 1.5km del centro, cifra
confirmada también contra Overpass (consulta directa a OSM, para descartar
que fuera solo un tile de OpenFreeMap desactualizado). No es un problema de
procesamiento de este lado — es que la fuente OSM está genuinamente
incompleta ahí, y DENUE la complementa con datos reales del gobierno.

Hoy el dato vive en nuestra base (scripts/denue_carga.py, tabla
gis.denue_negocio) y el mapa lo recibe como teselas vectoriales
(scripts/denue_pmtiles.py → <clave>_negocios.pmtiles). De este módulo solo
queda la clasificación de actividad → grupo de ícono que usa la carga.
"""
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
