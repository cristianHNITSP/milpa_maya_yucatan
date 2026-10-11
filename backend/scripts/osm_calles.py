#!/usr/bin/env python3
"""Descarga y procesa calles/agua/rótulos de OpenStreetMap para Yucatán, como
basemap propio en PMTiles — reemplaza a OpenFreeMap (proveedor remoto de
terceros) en el estilo "Ciudad 3D" del mapa (ver MapView.jsx).

Por qué: medido en vivo (curl), una sola petición a OpenFreeMap
(style.json o una tile) tarda ~900-970ms — sin ningún control sobre esa
latencia, es el mayor contribuyente medido a los picos de 2-5s reportados
navegando el mapa. La app ya resuelve el mismo problema para edificios
(overture_edificios.py) y relieve (inegi_cem.py) sirviendo PMTiles
propios — este script sigue EXACTAMENTE el mismo patrón, sin herramientas
nuevas.

Pipeline:
    1. Consulta Overpass API (bbox de Yucatán, mismas constantes que
       backend/app/gis/_helpers.py::LON_MIN/MAX/LAT_MIN/MAX, duplicadas
       aquí porque este script vive fuera del paquete `app`, igual que
       sus hermanos overture_edificios.py/inegi_cem.py) por 3 capas
       mínimas — no un OpenMapTiles completo, solo lo que el estilo
       actual necesita: calles (`highway=*`), agua (`natural=water` +
       `waterway=*`), rótulos de lugar (`place=*`). Exporta cada una a
       GeoJSON.
    2. Tilea cada GeoJSON a MBTiles con `ogr2ogr` (GDAL) — MISMO comando
       que overture_edificios.py::a_mbtiles. NO se usa tippecanoe ni
       Planetiler: tippecanoe no publica binario prebuilt (compilarlo
       pide cmake+libsqlite3-dev+zlib1g-dev, sin sudo en este entorno) y
       Planetiler necesita Java 21+, no confirmado aquí — misma clase de
       problema, se prioriza reusar lo que ya funciona.
    3. Convierte cada MBTiles a PMTiles con el mismo binario vendorizado
       go-pmtiles (.vendor-bin/pmtiles) que ya usan inegi_cem.py y
       overture_edificios.py, y los fusiona en un solo PMTiles final (una
       fuente por capa, mismo archivo — go-pmtiles soporta múltiples
       capas vectoriales en un solo archivo igual que un MBTiles normal).

Salida final: tres archivos, uno por capa —
backend/scripts/data/relieve/<clave_edo>_calles.pmtiles,
<clave_edo>_agua.pmtiles, <clave_edo>_rotulos.pmtiles (mismo
directorio/convención que sus hermanos — Nginx y el blueprint Flask de
respaldo ya lo sirven sin tocar configuración, ver
backend/app/relieve/routes.py::relieve_calles/relieve_agua/relieve_rotulos).
Tres archivos y no uno solo con tres capas porque go-pmtiles no fusiona
archivos PMTiles existentes — MapLibre igual puede usar varias fuentes
`pmtiles://` sin problema (mismo patrón que ya usa
`ciudad3d-edificios-overture` junto al DEM).

Uso:
    python3 backend/scripts/osm_calles.py --clave 31

Es un script MANUAL/ocasional (igual que sus hermanos): no corre en
Celery beat. Overpass es un servicio público compartido y rate-limited —
no se pensó para correr seguido, solo para refrescar el dato de vez en
cuando.
"""
import argparse
import json
import math
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path
from xml.sax.saxutils import escape

DATA_DIR = Path(__file__).parent / "data"

# Mismo bbox que backend/app/gis/_helpers.py::LON_MIN/LON_MAX/LAT_MIN/LAT_MAX
# — duplicado a propósito (este script no importa el paquete `app`, igual
# que sus hermanos overture_edificios.py/inegi_cem.py/dosel_canopy.py).
LON_MIN, LON_MAX = -91.0, -87.4
LAT_MIN, LAT_MAX = 19.5, 21.7

# El OCÉANO se construye contra un recuadro MUCHO más grande que el de las
# demás capas, y por eso su costa se consulta aparte (QUERY_COSTA).
#
# Motivo, medido: la costa norte de Yucatán está en lat ~21.5-21.62 y el
# recuadro de arriba corta en 21.70 — cerrando el mar contra ÉL, el océano
# resultaba una franja de 10-20 km que se acababa en una línea recta a
# mitad de pantalla (reportado varias veces como "solo pinta una parte del
# agua"; el polígono medía exactamente lon[-91.000,-87.400]
# lat[19.500,21.700], o sea el recuadro entero).
#
# Este recuadro abarca todo el Golfo/Caribe que puede quedar a la vista y,
# sobre todo, la costa REAL de Campeche, Yucatán, Quintana Roo y Belice:
# como la línea de costa completa entra en la consulta, el lado del mar
# queda bien definido en todas direcciones — no hace falta adivinar ni
# extender el polígono a mano fuera del área con datos.
# Medido: con minZoom=7 (MapPage.jsx) la pantalla abarca ~7.7° de latitud,
# así que centrada en la costa de Yucatán llega hasta ~lat 25.5. Con el
# recuadro anterior (hasta 24) el mar se cortaba en una recta a media
# pantalla al alejar del todo — reportado. Este cubre lo que se puede ver
# con holgura.
OCEANO_LON_MIN, OCEANO_LON_MAX = -97.0, -82.0
OCEANO_LAT_MIN, OCEANO_LAT_MAX = 14.5, 27.0
OCEANO_BBOX = (OCEANO_LON_MIN, OCEANO_LON_MAX, OCEANO_LAT_MIN, OCEANO_LAT_MAX)
# Tope de zoom para la capa de océano — ver el comentario en main().
ZOOM_MAX_OCEANO = 10

# Superficie mínima de una isla para recortarla del mar, en km². El océano
# se tesela hasta z10 (ZOOM_MAX_OCEANO) y ahí un píxel son ~150 m: por
# debajo de esto el hueco no llega a un par de píxeles, y hay MILES de
# islotes en la costa de Yucatán. Las que importan —las barras costeras
# donde están los pueblos— miden entre 10 y 60 km².
AREA_MINIMA_ISLA_KM2 = 0.05

# Zoom MÍNIMO por capa, cuando no es el de la línea de comandos. El default
# general es 10 porque calles/POI/rótulos a menos zoom no se leen y solo
# engordan el archivo. Pero agua y océano son masas grandes que TIENEN que
# seguir ahí al alejar el mapa: regenerando `agua` con el default se
# quedaba en z10-15 y, al hacer zoom out, la ría y las ciénagas
# desaparecían — el mismo fallo que ya se corrigió una vez con el océano.
# Se fija aquí para que no dependa de que quien regenere se acuerde del
# flag.
ZOOM_MIN_POR_CAPA = {"agua": 6, "oceano": 6}

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
# Identificación real, no el default de urllib — Overpass responde 406 sin
# esto (confirmado en vivo). Política de uso de Overpass pide un
# User-Agent que identifique el proyecto, no un contacto personal.
USER_AGENT = "SIMDES-milpa-maya-yucatan/1.0 (+https://github.com/cristianHNITSP)"

# Una consulta por capa, no una sola gigante: Overpass limita tiempo/memoria
# por petición, y separarlas deja reintentar una sola si falla en vez de
# repetir las tres. `out geom` trae las coordenadas ya resueltas (sin nodos
# aparte), que es lo que necesita la conversión a GeoJSON de más abajo.
CAPAS = {
    # Filtrado a clases de vía "de basemap" — no cada vereda/sendero
    # (`footway`/`path`/`track`, la mayoría del volumen real de OSM en el
    # campo). Un `way["highway"]` sin filtrar sobre el estado completo dio
    # 504 Gateway Timeout contra Overpass (confirmado en vivo) — demasiado
    # para una sola petición al servicio público compartido. Estas son las
    # clases que de verdad se ven en un basemap a los zooms que usa
    # MapView.jsx (10-15), coherente con lo que trae un estilo tipo
    # OpenMapTiles/OpenFreeMap para carreteras y calles urbanas.
    # La lista de clases la repite puentes3d.py::CLASES_CALLE (por dónde puede
    # ir una rampa): si cambia aquí, cambia allá.
    "calles": f"""
        [out:json][timeout:180];
        way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
        out geom;
    """,
    # Puentes como ESTRUCTURA 3D (puentes3d.py): cada puente vial, peatonal,
    # ferroviario y andador, más lo que hace falta para deducir su forma —
    # las vías con las que empalma (rampas), las que pasan por debajo
    # (gálibo y dónde NO poner pilas) y los muelles largos. `out body geom`
    # y no `out geom`: el encadenado y las rampas necesitan los ids de nodo.
    "puentes3d": f"""
        [out:json][timeout:240];
        (
          way["highway"]["bridge"]["bridge"!="no"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          way["railway"~"^(rail|light_rail)$"]["bridge"]["bridge"!="no"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
        )->.p;
        .p out body geom;
        node(w.p)->.n;
        (way(bn.n)["highway"]; way(bn.n)["railway"~"^(rail|light_rail)$"];)->.v;
        (.v; - .p;)->.v2;
        .v2 out body geom;
        (way(around.p:40)["highway"]["bridge"!~"."]; way(around.p:40)["railway"~"^(rail|light_rail)$"]["bridge"!~"."];)->.d;
        (.d; - .v2;)->.d2;
        .d2 out body geom;
        way["man_made"="pier"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
        out body geom;
        way["highway"="pedestrian"]["bridge"!~"."]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
        out body geom;
    """,
    # `relation[...]` además de `way[...]`, y no es un detalle: en OSM los
    # humedales y lagunas GRANDES casi siempre se mapean como multipolígono
    # —el contorno se parte en varios ways y una relación los agrupa—, y
    # pidiendo solo ways esos no llegan NUNCA. Se reportó como "hay partes
    # de ciénaga que no se renderizan"; comprobado contra Overpass en la
    # zona de Progreso: 7 ways y 2 relaciones, una de ellas el manglar
    # entero. Justo la parte que faltaba.
    "agua": f"""
        [out:json][timeout:180];
        (
          way["natural"="water"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          way["waterway"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          way["natural"="wetland"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          relation["natural"="water"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          relation["natural"="wetland"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
        );
        out geom;
    """,
    "rotulos": f"""
        [out:json][timeout:180];
        node["place"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
        out;
    """,
    # Zonas arqueológicas, ruinas y monumentos — referencias de verdad para
    # ubicarse en Yucatán, y hoy NO estaban: `rotulos` de arriba solo pide
    # `place=*` (pueblos), y esas etiquetas de zonas arqueológicas les caían
    # encima por casualidad en el tilestats de vez en cuando, no por una
    # consulta propia. Comprobado en vivo contra Overpass (bbox completo):
    # 826 elementos con `historic=*`.
    #
    # `historic` se limita a 5 valores — se probó el tag sin filtrar y la
    # mayoría eran `memorial`/`wayside_cross`/`wayside_shrine`: placas y
    # cruces de vereda, sin valor como referencia de ubicación y que
    # habrían llenado el mapa de ruido. `["name"]` como filtro de Overpass
    # (no se resuelve después en Python): un sitio sin nombre no es una
    # referencia utilizable ("cerca de la zona arqueológica X"), es un
    # punto sin etiqueta.
    #
    # node + way + relation, los tres — pedido explícito: "el contorno REAL
    # de infraestructura como de zona arqueológica, un mapa detallado". Los
    # `way`/`relation` (257 con nombre en las 5 clases, comprobado en vivo)
    # SÍ traen el contorno de verdad — Uxmal, Edzná, Kabáh, Oxkintoc, Santa
    # Rosa Xtampak entre ellos —, y antes se descartaban enteros (el mismo
    # límite que 'rotulos'/'poi', solo nodos). Ahora se conservan: ver
    # `construir_historicos`, que arma Point para los nodos (bustos,
    # estatuas — ahí SÍ no hay huella real que pedir, un busto no tiene
    # contorno) y Polygon/MultiPolygon para way/relation.
    "historicos": f"""
        [out:json][timeout:180];
        (
          node["historic"~"^(archaeological_site|ruins|castle|city_gate|monument)$"]["name"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          way["historic"~"^(archaeological_site|ruins|castle|city_gate|monument)$"]["name"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          relation["historic"~"^(archaeological_site|ruins|castle|city_gate|monument)$"]["name"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
        );
        out geom;
    """,
    # Puntos de interés — mismas categorías que MapView.jsx::CLASES_POI /
    # utils/poiIconos.js::GRUPOS_POI (esquema OpenMapTiles). Se piden por
    # TAG real de OSM (regex sobre las llaves shop/amenity/healthcare) y se
    # renombran a la clase que espera el frontend en `_poi_a_clase` más
    # abajo — así la capa 'ciudad3d-poi-*' no necesita cambiar su filtro ni
    # su expresión de ícono, solo la fuente.
    "poi": f"""
        [out:json][timeout:180];
        (
          node["shop"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          node["amenity"~"^(pharmacy|hospital|clinic|doctors|school|kindergarten|college|university|place_of_worship|townhall|police|post_office|bank|fuel|restaurant|fast_food|cafe|bus_station)$"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
          node["highway"="bus_stop"]({LAT_MIN},{LON_MIN},{LAT_MAX},{LON_MAX});
        );
        out;
    """,
}

# `natural=coastline` (líneas, no polígonos) aparte de CAPAS: no es una capa
# del estilo, es la materia prima para construir el polígono de OCÉANO — ver
# _construir_oceano más abajo. El mar NUNCA viene como polígono
# `natural=water` en OSM (esa etiqueta es para agua interior: lagos,
# lagunas, cenotes) — se modela con líneas de costa que hay que cerrar a
# mano contra el recuadro de la consulta, que es justo lo que faltaba y
# dejaba el océano sin pintar (reportado: "ya no carga el oceano").
QUERY_COSTA = f"""
    [out:json][timeout:300];
    way["natural"="coastline"]({OCEANO_LAT_MIN},{OCEANO_LON_MIN},{OCEANO_LAT_MAX},{OCEANO_LON_MAX});
    out geom;
"""

# Puntos de control para decidir, de las dos formas posibles de cerrar una
# línea de costa contra el recuadro, cuál es el lado del MAR: el polígono
# bueno no contiene NINGUNA de estas ciudades y sí contiene mar abierto.
# Repartidos por todo OCEANO_BBOX a propósito — con un solo punto (antes,
# solo Mérida) una cadena lejana podía pasar la prueba por los dos lados.
PUNTOS_TIERRA = [
    (-89.62, 20.97),   # Mérida
    (-90.53, 19.85),   # Campeche
    (-88.20, 20.69),   # Valladolid
    (-86.85, 21.16),   # Cancún
    (-88.30, 18.50),   # Chetumal
    (-92.93, 17.99),   # Villahermosa
    (-89.60, 17.20),   # Petén (Guatemala)
]
PUNTOS_MAR = [
    (-92.00, 22.50),   # Golfo de México, mar adentro
    (-89.66, 22.30),   # Golfo, al norte de Progreso
    (-86.00, 19.50),   # Mar Caribe
]


def _mezclar_cadenas(ways: list[list[tuple]]) -> list[list[tuple]]:
    """Une ways de costa que comparten un extremo (mismo nodo) en cadenas más
    largas — Overpass entrega cada way por separado, pero varias suelen ser
    tramos consecutivos de la misma línea de costa real."""
    cadenas = [list(w) for w in ways if len(w) >= 2]
    cambiado = True
    while cambiado:
        cambiado = False
        for i, a in enumerate(cadenas):
            if a is None:
                continue
            for j, b in enumerate(cadenas):
                if j <= i or b is None:
                    continue
                if a[-1] == b[0]:
                    cadenas[i] = a + b[1:]
                elif a[-1] == b[-1]:
                    cadenas[i] = a + list(reversed(b))[1:]
                elif a[0] == b[-1]:
                    cadenas[i] = b + a[1:]
                elif a[0] == b[0]:
                    cadenas[i] = list(reversed(b)) + a[1:]
                else:
                    continue
                cadenas[j] = None
                cambiado = True
                a = cadenas[i]
    return [c for c in cadenas if c]


def _lado_del_recuadro(punto: tuple, bbox: tuple) -> float:
    """Parámetro de perímetro (0 a 4) yendo en sentido horario NO->NE->SE->SW->NO
    — para poder cerrar una línea de costa abierta caminando por el borde del
    recuadro entre sus dos extremos."""
    lon_min, lon_max, lat_min, lat_max = bbox
    lon, lat = punto
    d_norte, d_sur = abs(lat - lat_max), abs(lat - lat_min)
    d_oeste, d_este = abs(lon - lon_min), abs(lon - lon_max)
    minimo = min(d_norte, d_sur, d_oeste, d_este)
    if minimo == d_norte:
        return (lon - lon_min) / (lon_max - lon_min)
    if minimo == d_este:
        return 1 + (lat_max - lat) / (lat_max - lat_min)
    if minimo == d_sur:
        return 2 + (lon_max - lon) / (lon_max - lon_min)
    return 3 + (lat - lat_min) / (lat_max - lat_min)


def _esquinas(bbox: tuple) -> list[tuple]:
    lon_min, lon_max, lat_min, lat_max = bbox
    return [(0, (lon_min, lat_max)), (1, (lon_max, lat_max)), (2, (lon_max, lat_min)), (3, (lon_min, lat_min))]


def _cerrar_por_recuadro(desde_t: float, hasta_t: float, bbox: tuple) -> list[tuple]:
    """Puntos del borde del recuadro (incluidas las esquinas que haga falta)
    yendo en sentido horario desde `desde_t` hasta `hasta_t`."""
    # Se recorren en el ORDEN en que de verdad se cruzan (por su `t`
    # ajustado), no en el orden fijo de las esquinas — con una cadena que
    # necesita más de una esquina para cerrarse, devolverlas en el orden
    # equivocado dibuja un polígono que se autointersecta (visto en vivo:
    # cerraba NO->NE->SO en vez de SO->NO->NE, un "moño" en vez de un
    # rectángulo, y el parche de Buffer(0) para esa figura inválida colaba
    # un pedazo de tierra firme enorme).
    incluidas = []
    for esquina_t, esquina in _esquinas(bbox):
        t = esquina_t if esquina_t >= desde_t else esquina_t + 4
        if desde_t < t < (hasta_t if hasta_t > desde_t else hasta_t + 4):
            incluidas.append((t, esquina))
    incluidas.sort(key=lambda par: par[0])
    return [esquina for _, esquina in incluidas]


def _signo_shoelace(coords: list[tuple]) -> float:
    """>0 antihorario (CCW), <0 horario (CW) — fórmula del área con signo."""
    total = 0.0
    for (x1, y1), (x2, y2) in zip(coords, coords[1:]):
        total += x1 * y2 - x2 * y1
    return total


def _forzar_ccw(poligono: "ogr.Geometry") -> "ogr.Geometry":
    """RFC 7946 (GeoJSON) exige anillo exterior antihorario (regla de la mano
    derecha) y huecos horarios — MVT en cambio quiere lo contrario en su
    propio espacio de tesela (Y invertido). Da igual, mientras el GeoJSON
    intermedio sea CONSISTENTE con RFC 7946: es la convención que ogr2ogr
    espera al leerlo, y con un anillo de +20 mil vértices en el sentido
    equivocado se vio en vivo que el teselador de vectores lo cubre solo a
    medias — pinta bien una tesela y dejaba otras vacías, en vez de
    rechazarlo entero o corregirlo solo."""
    from osgeo import ogr
    nuevo = ogr.Geometry(ogr.wkbPolygon)
    for i in range(poligono.GetGeometryCount()):
        anillo_orig = poligono.GetGeometryRef(i)
        coords = [anillo_orig.GetPoint(j)[:2] for j in range(anillo_orig.GetPointCount())]
        es_ccw = _signo_shoelace(coords) > 0
        quiere_ccw = i == 0  # anillo 0 = exterior; el resto son huecos (CW)
        if es_ccw != quiere_ccw:
            coords = list(reversed(coords))
        anillo = ogr.Geometry(ogr.wkbLinearRing)
        for lon, lat in coords:
            anillo.AddPoint(lon, lat)
        nuevo.AddGeometry(anillo)
    return nuevo


def _anillo_valido(coords: list[tuple]) -> "ogr.Geometry | None":
    from osgeo import ogr
    anillo = ogr.Geometry(ogr.wkbLinearRing)
    for lon, lat in coords:
        anillo.AddPoint(lon, lat)
    if coords[0] != coords[-1]:
        anillo.AddPoint(*coords[0])
    poligono = ogr.Geometry(ogr.wkbPolygon)
    poligono.AddGeometry(anillo)
    if not poligono.IsValid():
        poligono = poligono.Buffer(0)  # autolimpia auto-intersecciones menores
    if poligono is None or poligono.Area() <= 0:
        return None
    poligono.FlattenTo2D()  # AddPoint(x, y) igual deja Z=0 de sobra en el WKB
    if poligono.GetGeometryName() == "POLYGON":
        poligono = _forzar_ccw(poligono)
    return poligono


def _recuadro_poligono(bbox: tuple) -> "ogr.Geometry":
    from osgeo import ogr
    lon_min, lon_max, lat_min, lat_max = bbox
    anillo = ogr.Geometry(ogr.wkbLinearRing)
    for lon, lat in [(lon_min, lat_min), (lon_max, lat_min), (lon_max, lat_max), (lon_min, lat_max), (lon_min, lat_min)]:
        anillo.AddPoint(lon, lat)
    poligono = ogr.Geometry(ogr.wkbPolygon)
    poligono.AddGeometry(anillo)
    return poligono


def _recortar_contra_recuadro(ways: list[list[tuple]], bbox: tuple) -> list[list[tuple]]:
    """Overpass NO recorta la geometría de un way contra el recuadro de la
    consulta — devuelve el way COMPLETO en cuanto una parte cae dentro,
    aunque el resto se salga kilómetros (confirmado: así se generaban
    triángulos raros en vez de una franja de mar pegada a toda la costa,
    porque el cierre contra el borde partía de un extremo que en realidad
    estaba muy lejos del recuadro). Se recorta aquí, a mano, contra el
    mismo rectángulo de la consulta antes de armar el océano."""
    from osgeo import ogr

    recuadro = _recuadro_poligono(bbox)
    recortados = []
    for way in ways:
        if len(way) < 2:
            continue
        linea = ogr.Geometry(ogr.wkbLineString)
        for lon, lat in way:
            linea.AddPoint(lon, lat)
        interseccion = linea.Intersection(recuadro)
        if interseccion is None or interseccion.IsEmpty():
            continue
        tipo = interseccion.GetGeometryType()
        piezas = [interseccion] if tipo in (ogr.wkbLineString, ogr.wkbLineString25D) else \
            [interseccion.GetGeometryRef(i) for i in range(interseccion.GetGeometryCount())]
        for pieza in piezas:
            if pieza is None or pieza.GetGeometryType() not in (ogr.wkbLineString, ogr.wkbLineString25D):
                continue
            coords = [pieza.GetPoint(i)[:2] for i in range(pieza.GetPointCount())]
            if len(coords) >= 2:
                recortados.append(coords)
    return recortados


def _simplificar_oceano(poligono: "ogr.Geometry") -> "ogr.Geometry":
    """La cadena de costa completa trae ~25 mil vértices (cada wiggle de
    manglar que digitalizó alguien en OSM) — se ve bien en un basemap a
    zoom 10-15, pero un polígono así de complejo resultó DEMASIADO para el
    recorte por tesela de ogr2ogr: confirmado en vivo con
    `ogr2ogr ... -oo ZOOM_LEVEL=12 -clipsrc <bbox de prueba>` — 0 features
    en zonas donde el polígono sí cubre esa área en el GeoJSON de origen,
    es decir el recorte fallaba en silencio para varias teselas en vez de
    tirar error (el patrón "se pinta una franja sí y el resto no" que se
    reportó). Simplificado (Douglas-Peucker, ~30m de tolerancia) baja a
    unos pocos miles de vértices — imperceptible a estos zooms, mucho más
    robusto de recortar."""
    from osgeo import ogr
    simplificado = poligono.Simplify(0.0003)
    if simplificado is None or simplificado.IsEmpty():
        return poligono
    if simplificado.GetGeometryName() == "MULTIPOLYGON":
        # Simplify puede partir el anillo en la pieza real + astillas de
        # área casi nula (residuo numérico) — se queda solo la más grande.
        # .Clone() es obligatorio: GetGeometryRef() solo da una VISTA
        # ligada a `simplificado` — sin clonar, en cuanto se reasigna esa
        # variable el multipolígono original queda sin referencias, Python
        # lo recolecta, y la vista pasa a apuntar a memoria liberada
        # (confirmado en vivo: segfault en el siguiente uso).
        mayor = max(
            (simplificado.GetGeometryRef(i) for i in range(simplificado.GetGeometryCount())),
            key=lambda p: p.Area(),
        )
        simplificado = mayor.Clone()
    simplificado.FlattenTo2D()
    return _forzar_ccw(simplificado)


def _construir_oceano(elementos_costa: list[dict], bbox: tuple = OCEANO_BBOX) -> list[dict]:
    """A partir de los `way` de `natural=coastline`, arma el/los polígono(s)
    de MAR: se recorta cada way contra `bbox` (ver
    _recortar_contra_recuadro), se funden en cadenas, y cada cadena abierta
    se cierra caminando por el borde del recuadro entre sus dos extremos, en
    las DOS direcciones posibles — se queda con la que cae del lado del agua
    según los puntos de control de abajo.

    `bbox` es OCEANO_BBOX (mucho mayor que el de las demás capas) a
    propósito: el mar tiene que seguir existiendo bastante más allá del
    borde del estado, o se corta en una recta a media pantalla."""
    from osgeo import ogr

    ways = []
    for el in elementos_costa:
        if el.get("type") == "way" and "geometry" in el:
            ways.append([(p["lon"], p["lat"]) for p in el["geometry"]])
    if not ways:
        print("  Sin natural=coastline en el recuadro — no hay océano que construir.", file=sys.stderr)
        return []
    ways = _recortar_contra_recuadro(ways, bbox)
    if not ways:
        print("  El recorte contra el recuadro dejó 0 tramos de costa.", file=sys.stderr)
        return []

    def _puntos(coords: list[tuple]) -> list["ogr.Geometry"]:
        geoms = []
        for lon, lat in coords:
            p = ogr.Geometry(ogr.wkbPoint)
            p.AddPoint(lon, lat)
            geoms.append(p)
        return geoms

    tierras, mares = _puntos(PUNTOS_TIERRA), _puntos(PUNTOS_MAR)

    # ── Las islas son HUECOS del mar, no basura ────────────────────────
    #
    # Un anillo de costa que cierra sobre sí mismo es tierra rodeada de
    # agua. Antes se DESCARTABA, y esa línea inundó cuatro pueblos: como
    # nada recortaba esa tierra, el polígono del mar —construido con la
    # cadena abierta del litoral— se los tragaba enteros.
    #
    # Medido sobre los datos reales: 4,550 anillos cerrados se estaban
    # tirando. Chelem y Chuburná Puerto caen dentro del mismo anillo de
    # 11.3 km² (comparten barra costera), Sisal dentro de uno de 10.8 y
    # Celestún dentro de uno de 61.2. Progreso se salvaba de casualidad:
    # su costa es parte de la cadena abierta del continente, no un anillo.
    grados2_a_km2 = (111.32) ** 2
    islas = []
    cadenas = _mezclar_cadenas(ways)
    for cadena in cadenas:
        if cadena[0] != cadena[-1]:
            continue
        isla = _anillo_valido(cadena)
        if isla is None or isla.Area() * grados2_a_km2 < AREA_MINIMA_ISLA_KM2:
            continue
        # Se simplifican con la misma tolerancia que el mar: el recorte por
        # tesela de ogr2ogr ya falló una vez con un polígono demasiado
        # detallado, y ahora el mar va a llevar además todos estos huecos.
        simple = isla.Simplify(0.0003)
        if simple is None or simple.IsEmpty():
            simple = isla
        elif simple.GetGeometryName() == "MULTIPOLYGON":
            # Simplify puede partir el anillo en la pieza real más astillas
            # de área casi nula — se queda la mayor. Mismo caso que en
            # _simplificar_oceano, incluido el .Clone() obligatorio: sin él
            # la vista apunta a memoria liberada en cuanto `simple` se
            # reasigna (allí costó un segfault).
            simple = max(
                (simple.GetGeometryRef(i) for i in range(simple.GetGeometryCount())),
                key=lambda g: g.Area(),
            ).Clone()
        if simple.GetGeometryName() != "POLYGON":
            # Un anillo tan fino que al simplificar deja de ser un área.
            # No es una isla que se pueda recortar.
            continue
        islas.append(simple)
    print(f"  {len(islas)} islas se recortarán del mar "
          f"(de {sum(1 for c in cadenas if c[0] == c[-1])} anillos cerrados)")

    def _valida(g: "ogr.Geometry") -> "ogr.Geometry":
        """Geometría apta para operar. Los anillos de OSM se auto-intersecan
        a menudo (un tramo digitalizado dos veces, un nodo repetido), y GEOS
        aborta con `TopologyException` en cuanto uno entra en un Difference.
        Pasó de verdad al restar las islas."""
        if g.IsValid():
            return g
        arreglada = g.MakeValid()
        if arreglada is not None and not arreglada.IsEmpty():
            return arreglada
        # MakeValid no siempre puede: `Buffer(0)` es el recurso clásico
        # para cerrar auto-intersecciones a costa de mover el contorno
        # micras.
        soplada = g.Buffer(0)
        return soplada if soplada is not None and not soplada.IsEmpty() else g

    def _sin_islas(mar: "ogr.Geometry") -> "ogr.Geometry":
        """Recorta del mar las islas que caen dentro.

        Se intenta de una sola vez, agrupadas en un multipolígono: hacerlo
        isla por isla sería una operación geométrica por cada una sobre un
        polígono de miles de vértices. Si esa resta en bloque falla por una
        sola isla mal formada, se cae a restarlas de una en una y se saltan
        las que dan problema — perder un hueco de una isla es mucho menos
        grave que quedarse sin recortar ninguna.
        """
        candidatas = [i for i in islas if mar.Intersects(i)]
        if not candidatas:
            return mar
        mar = _valida(mar)

        dentro = ogr.Geometry(ogr.wkbMultiPolygon)
        for isla in candidatas:
            dentro.AddGeometry(_valida(isla))
        try:
            recortado = mar.Difference(dentro)
            if recortado is not None and not recortado.IsEmpty():
                return recortado
        except RuntimeError as exc:
            print(f"    resta en bloque falló ({str(exc)[:60]}…), se va una por una",
                  file=sys.stderr)

        recortado = mar
        saltadas = 0
        for isla in candidatas:
            try:
                paso = recortado.Difference(_valida(isla))
                if paso is not None and not paso.IsEmpty():
                    recortado = paso
            except RuntimeError:
                saltadas += 1
        if saltadas:
            print(f"    {saltadas} isla(s) sin recortar por geometría inválida",
                  file=sys.stderr)
        return recortado

    features = []
    for cadena in cadenas:
        if cadena[0] == cadena[-1]:
            # Ya se procesó arriba como isla.
            continue
        # Las dos formas de cerrar la cadena contra el recuadro son las dos
        # mitades COMPLEMENTARIAS de su borde: la que pasa por las esquinas
        # entre (fin -> inicio) yendo hacia adelante, y la que pasa por las
        # esquinas del arco contrario (inicio -> fin), recorrida al revés
        # para que siga empezando en `fin`. Juntas cubren el borde completo
        # sin traslape — una da el lado del mar, la otra el de tierra.
        t_inicio = _lado_del_recuadro(cadena[0], bbox)
        t_fin = _lado_del_recuadro(cadena[-1], bbox)
        candidatos = [
            cadena + _cerrar_por_recuadro(t_fin, t_inicio, bbox) + [cadena[0]],
            cadena + list(reversed(_cerrar_por_recuadro(t_inicio, t_fin, bbox))) + [cadena[0]],
        ]
        # Se descarta todo candidato que contenga UNA SOLA ciudad de tierra
        # firme; entre los que quedan gana el que contenga más puntos de mar
        # conocidos (y a igualdad, el de menor área). Con el recuadro grande
        # el mar puede ser MÁS extenso que la tierra, así que "el más
        # chico" dejó de ser un criterio fiable por sí solo — de ahí los
        # puntos de control explícitos en vez de una heurística de tamaño.
        mejor = None
        for candidato in candidatos:
            poligono = _anillo_valido(candidato)
            if poligono is None or any(poligono.Contains(t) for t in tierras):
                continue
            marcador = (sum(poligono.Contains(m) for m in mares), -poligono.Area())
            if mejor is None or marcador > mejor[0]:
                mejor = (marcador, poligono)
        if mejor is None:
            # Los dos candidatos incluyen tierra (cadena rara/aislada,
            # p. ej. una laguna costera cortada por el recuadro) — se
            # descarta antes que pintar tierra firme de azul.
            continue
        elegido = mejor[1]
        elegido = _simplificar_oceano(elegido)
        # Los huecos SE RESTAN DESPUÉS de simplificar: al revés, la
        # simplificación podría volver a cerrarlos.
        elegido = _sin_islas(elegido)
        features.append({
            "type": "Feature",
            "properties": {"natural": "water", "water": "sea"},
            "geometry": json.loads(elegido.ExportToJson()),
        })
    return features


# OSM (llave, valor) -> clase que espera el frontend (MapView.jsx::CLASES_POI
# / utils/poiIconos.js::GRUPOS_POI, esquema OpenMapTiles). Solo hace falta
# donde el nombre difiere; `shop` con cualquier otro valor cae al genérico
# 'shop' vía el fallback de `_poi_a_clase`.
_POI_RENOMBRES = {
    ("amenity", "townhall"): "town_hall",
    ("amenity", "post_office"): "post",
    ("amenity", "bus_station"): "bus",
    ("highway", "bus_stop"): "bus",
}
_POI_SHOP_CONOCIDOS = {"supermarket", "marketplace", "convenience", "grocery", "bakery"}


def _poi_a_clase(tags: dict) -> str | None:
    for (llave, valor), clase in _POI_RENOMBRES.items():
        if tags.get(llave) == valor:
            return clase
    if "amenity" in tags:
        return tags["amenity"]
    if "shop" in tags:
        return tags["shop"] if tags["shop"] in _POI_SHOP_CONOCIDOS else "shop"
    return None


# ── Volumen sintético para 'historicos' ─────────────────────────────────────
#
# Mismo problema y misma solución que backend/scripts/infraestructura_
# overture.py: `historic=*` en OSM llega como NODO (un punto), y un punto no
# tiene volumen que extruir. Pedido explícito: "infraestructura 3D", no
# insignias planas — así que cada sitio se convierte en un octágono pequeño
# alrededor de su punto, con radio y altura de RESPALDO por clase (OSM no
# trae altura para ninguno de estos, a diferencia de Overture que sí traía
# unos pocos casos reales).
#
# Radios/alturas por CRITERIO, no por dato medido (no existe): una ruina o
# zona arqueológica es un montículo bajo y ancho; un monumento es angosto y
# más alto (una estatua, un busto); castillo/puerta de ciudad es la
# estructura más grande de las cuatro.
RADIO_M_POR_HISTORICO = {
    "archaeological_site": 6.0,
    "ruins": 5.0,
    "castle": 7.0,
    "city_gate": 4.0,
    "monument": 2.0,
}
ALTURA_M_POR_HISTORICO = {
    "archaeological_site": 3.0,
    "ruins": 3.0,
    "castle": 9.0,
    "city_gate": 6.0,
    "monument": 4.0,
}


def _octagono(lon: float, lat: float, radio_m: float) -> dict:
    """Mismo cálculo que infraestructura_overture.py::_octagono — duplicado
    a propósito, no importado: estos scripts viven fuera del paquete `app` y
    no se importan entre sí, mismo criterio que el resto de constantes
    duplicadas de este archivo (ver la nota del bbox, arriba)."""
    lat_rad = math.radians(lat)
    m_por_grado_lat = 111_320.0
    m_por_grado_lon = 111_320.0 * math.cos(lat_rad)
    anillo = []
    for i in range(8):
        ang = 2 * math.pi * i / 8
        dx_m = radio_m * math.cos(ang)
        dy_m = radio_m * math.sin(ang)
        anillo.append([lon + dx_m / m_por_grado_lon, lat + dy_m / m_por_grado_lat])
    anillo.append(anillo[0])
    return {"type": "Polygon", "coordinates": [anillo]}


def construir_historicos(osm_json: dict) -> dict:
    """`historic=*` de Overpass (node + way + relation, ver CAPAS['historicos'])
    -> FeatureCollection con la geometría que cada uno de verdad trae:

        node     -> Point (un busto, una estatua — no HAY huella real que
                    pedir; se vuelve octágono después, en
                    `normalizar_historicos_a_poligono`).
        way      -> Polygon, si el contorno cierra (`overpass_a_geojson` ya
                    exige esto para 'agua'; mismo criterio aquí).
        relation -> MultiPolygon vía `_anillos_de_relacion` — MISMA función
                    que ya arma los manglares de 'agua', reutilizada tal
                    cual: un multipolígono es un multipolígono, no importa
                    qué tag lo trajo.

    No se reutiliza `overpass_a_geojson` a secas porque esa función recibe
    UN `tipo_geom` para TODOS los elementos de la consulta — no puede decir
    "node así, way asá" en la misma pasada, que es justo lo que hace falta
    aquí (pedido explícito: contorno real cuando existe, sin descartar los
    puntos que no lo tienen)."""
    features = []
    for el in osm_json.get("elements", []):
        tags = el.get("tags", {})
        clase = tags.get("historic")
        nombre = tags.get("name", "")

        if el["type"] == "node":
            geometry = {"type": "Point", "coordinates": [el["lon"], el["lat"]]}
        elif el["type"] == "way" and "geometry" in el:
            coords = [[p["lon"], p["lat"]] for p in el["geometry"]]
            if not (len(coords) >= 4 and coords[0] == coords[-1]):
                continue  # contorno abierto: no es un área real, se descarta (no un punto inventado)
            geometry = {"type": "Polygon", "coordinates": [coords]}
        elif el["type"] == "relation":
            poligonos = _anillos_de_relacion(el)
            if not poligonos:
                continue
            geometry = {"type": "MultiPolygon", "coordinates": poligonos}
        else:
            continue

        features.append({"type": "Feature", "properties": {"class": clase, "name": nombre}, "geometry": geometry})
    return {"type": "FeatureCollection", "features": features}


def normalizar_historicos_a_poligono(geojson: dict) -> None:
    """Punto (los `node` sin huella real — ver `construir_historicos`) ->
    octágono, in place. Un `way`/`relation` ya llega como Polygon/
    MultiPolygon y esta función lo deja intacto: esos SÍ traen el contorno
    real, no hay nada que sintetizar."""
    for f in geojson["features"]:
        if f["geometry"]["type"] != "Point":
            continue
        clase = f["properties"].get("class")
        radio = RADIO_M_POR_HISTORICO.get(clase, 4.0)
        lon, lat = f["geometry"]["coordinates"]
        f["geometry"] = _octagono(lon, lat, radio)


def consultar_overpass(query: str, intentos: int = 4) -> dict:
    """Overpass es público y se satura: responde 429/504 aunque la consulta
    esté bien (visto con la de puentes, que a la segunda salió en 70 s).
    Se reintenta con espera creciente antes de rendirse."""
    import time
    import urllib.error
    import urllib.parse

    for intento in range(intentos):
        req = urllib.request.Request(
            OVERPASS_URL,
            # Codificada: la consulta de puentes lleva `+`, `&` en regex y
            # espacios que un `data=...` crudo no garantiza.
            data=urllib.parse.urlencode({"data": query}).encode(),
            headers={"User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded"},
        )
        try:
            with urllib.request.urlopen(req, timeout=300) as resp:
                return json.loads(resp.read().decode())
        except urllib.error.HTTPError as e:
            if e.code not in (429, 502, 503, 504) or intento == intentos - 1:
                raise
            espera = 30 * (intento + 1)
            print(f"  Overpass respondió {e.code}; reintento en {espera} s", file=sys.stderr)
            time.sleep(espera)


def _anillos_de_relacion(el: dict) -> list[list[list[list[float]]]] | None:
    """Un multipolígono de OSM, en coordenadas de GeoJSON MultiPolygon.

    Overpass devuelve la relación como una LISTA DE MIEMBROS, cada uno un
    trozo de contorno — no un polígono ya armado. Un contorno se parte en
    varios ways cuando lo editaron distintas personas o cuando comparte
    tramo con otra cosa (una carretera sobre el dique, por ejemplo), así
    que hay que volver a unirlos por sus extremos antes de cerrar nada. Es
    el mismo problema que ya resolvió `_mezclar_cadenas` para la línea de
    costa, y se reutiliza tal cual.

    Los roles NO se pueden aplanar en una sola lista de anillos. La
    relación "Manglares" de Progreso tiene 3 miembros `outer` y 18 `inner`:
    tratarlos como un único polígono —primer anillo el contorno, el resto
    agujeros, que es lo que dice GeoJSON de un `Polygon`— convertiría dos
    manglares enteros en huecos del tercero. Son manchas separadas con sus
    lagunas dentro, o sea un MultiPolygon.

    Cada agujero se cuelga del contorno que lo CONTIENE, comprobado con
    OGR. Asignarlos por orden de llegada sería recortar el manglar
    equivocado.
    """
    from osgeo import ogr

    tramos = {"outer": [], "inner": []}
    for m in el.get("members", []):
        if m.get("type") != "way" or "geometry" not in m:
            continue
        rol = "inner" if m.get("role") == "inner" else "outer"
        tramos[rol].append([(p["lon"], p["lat"]) for p in m["geometry"]])

    def _cerrados(cadenas):
        # Solo lo que de verdad cierra. Un contorno abierto —le falta un
        # tramo en los datos, o la relación se sale del recuadro
        # consultado— no es un polígono, y cerrarlo de golpe inventaría una
        # orilla recta que no existe.
        return [[[x, y] for x, y in c] for c in _mezclar_cadenas(cadenas)
                if len(c) >= 4 and c[0] == c[-1]]

    exteriores = _cerrados(tramos["outer"])
    if not exteriores:
        return None
    interiores = _cerrados(tramos["inner"])

    poligonos = [[ext] for ext in exteriores]
    cajas = [_anillo_valido([tuple(p) for p in ext]) for ext in exteriores]
    for hueco in interiores:
        punto = ogr.Geometry(ogr.wkbPoint)
        punto.AddPoint_2D(hueco[0][0], hueco[0][1])
        for i, caja in enumerate(cajas):
            if caja is not None and caja.Contains(punto):
                poligonos[i].append(hueco)
                break
        # Un `inner` que no cae dentro de ningún `outer` se descarta: o la
        # relación está mal en OSM o su contorno quedó fuera del recuadro.
        # Colgarlo del primero por descarte agujerearía algo que sí está
        # bien.
    return poligonos


def overpass_a_geojson(osm_json: dict, tipo_geom: str, capa: str) -> dict:
    """Convierte la respuesta JSON de Overpass a GeoJSON — sin dependencia
    nueva (no usa `osmtogeojson`, que es JS/npm): las consultas de este
    script son simples (ways con `geometry` resuelta por `out geom`, o
    nodes sueltos), así que alcanza con mapear a mano."""
    features = []
    for el in osm_json.get("elements", []):
        tags = el.get("tags", {})
        if el["type"] == "node" and tipo_geom == "Point":
            geometry = {"type": "Point", "coordinates": [el["lon"], el["lat"]]}
        elif el["type"] == "way" and "geometry" in el:
            coords = [[p["lon"], p["lat"]] for p in el["geometry"]]
            if tipo_geom == "Polygon" and coords and coords[0] == coords[-1] and len(coords) >= 4:
                geometry = {"type": "Polygon", "coordinates": [coords]}
            else:
                geometry = {"type": "LineString", "coordinates": coords}
        elif el["type"] == "relation" and tipo_geom == "Polygon":
            # Antes se caía por el `else: continue` de abajo, en silencio:
            # las relaciones llegaban (o habrían llegado) y se tiraban sin
            # una sola línea de aviso.
            poligonos = _anillos_de_relacion(el)
            if not poligonos:
                continue
            geometry = {"type": "MultiPolygon", "coordinates": poligonos}
        else:
            continue

        if capa == "poi":
            # `properties.class` es lo único que lee la capa 'ciudad3d-poi-*'
            # del frontend (filtro + expresión de ícono) — se renombra aquí
            # en vez de mandar los tags de OSM crudos, ver _poi_a_clase.
            clase = _poi_a_clase(tags)
            if clase is None:
                continue
            props = {"class": clase, "name": tags.get("name", "")}
        elif capa == "historicos":
            # Mismo criterio que 'poi': `class` limpio (el propio valor de
            # `historic`, ya viene acotado a 5 por la consulta de arriba) en
            # vez de los tags crudos — la capa 'ciudad3d-historicos' del
            # frontend hace `match` directo sobre esto para elegir ícono.
            props = {"class": tags.get("historic", ""), "name": tags.get("name", "")}
        else:
            props = tags

        features.append({"type": "Feature", "properties": props, "geometry": geometry})
    return {"type": "FeatureCollection", "features": features}


# Zoom desde el que entra cada grupo de rasgos, por capa. Sin esto cada tesela
# de z10-z11 llevaba TODAS las calles de su área (17 194 rasgos y 512 KB en la
# de Mérida, 75 % residenciales de medio píxel de ancho) y MapLibre las
# decodificaba al alejar la cámara. Mismo criterio que OpenMapTiles: las vías
# que unen poblados desde el primer zoom, las de manzana desde z12.
# [(filtro OGR SQL, zoom mínimo)] — lo que no casa con ninguno entra en zoom_min.
ZOOM_POR_GRUPO = {
    "calles": [("highway IN ('residential', 'living_street')", 12)],
    # Negocios del DENUE (scripts/denue_pmtiles.py): 146 mil puntos. De lejos
    # MapLibre solo alcanza a colocar unos pocos iconos sin encimarlos, así que
    # decodificar todos era trabajo tirado. `muestra` (0-15) sale de un hash del
    # id de INEGI: estable entre recargas del DENUE, así que un negocio visible
    # a z12 lo sigue siendo al acercarse y no "salta".
    "negocios": [("muestra = 0", 12), ("muestra BETWEEN 1 AND 3", 13), ("muestra >= 4", 14)],
}


def _vrt_por_grupos(geojson_path: Path, capa: str, zoom_min: int) -> tuple[Path, dict]:
    """VRT con una capa por grupo de zoom y su CONF de GDAL: todas acaban en
    la MISMA capa MVT (`target_name`), cada una desde su zoom."""
    grupos = ZOOM_POR_GRUPO[capa]
    capas, conf = [], {}
    resto = " AND ".join(f"NOT ({f})" for f, _ in grupos)
    for i, (filtro, z) in enumerate(grupos + [(resto, zoom_min)]):
        nombre = f"{capa}_{i}"
        capas.append(
            f'  <OGRVRTLayer name="{nombre}"><SrcDataSource relativeToVRT="1">{geojson_path.name}</SrcDataSource>'
            f'<SrcSQL dialect="OGRSQL">{escape(f"SELECT * FROM {geojson_path.stem} WHERE {filtro}")}</SrcSQL></OGRVRTLayer>'
        )
        conf[nombre] = {"target_name": capa, "minzoom": z}
    vrt = geojson_path.with_suffix(".vrt")
    vrt.write_text("<OGRVRTDataSource>\n" + "\n".join(capas) + "\n</OGRVRTDataSource>\n")
    return vrt, conf


def a_mbtiles(geojson_path: Path, capa: str, zoom_min: int, zoom_max: int) -> Path:
    salida = geojson_path.with_suffix(".mbtiles")
    salida.unlink(missing_ok=True)
    fuente, extra = str(geojson_path), []
    if capa in ZOOM_POR_GRUPO:
        vrt, conf = _vrt_por_grupos(geojson_path, capa, zoom_min)
        fuente, extra = str(vrt), ["-dsco", f"CONF={json.dumps(conf)}"]
    subprocess.run(
        [
            "ogr2ogr", "-f", "MBTILES", str(salida), fuente, *extra,
            "-dsco", f"MINZOOM={zoom_min}", "-dsco", f"MAXZOOM={zoom_max}",
            "-dsco", f"NAME={capa}", "-dsco", f"DESCRIPTION=Yucatan {capa}",
            *([] if extra else ["-nln", capa]),
            # Mismo motivo que overture_edificios.py::a_mbtiles: miles de
            # escrituras SQLite pequeñas de golpe, archivo derivado y
            # reproducible.
            "--config", "OGR_SQLITE_SYNCHRONOUS", "OFF",
        ],
        check=True,
    )
    return salida


def a_pmtiles(mbtiles_path: Path, pmtiles_bin: Path, salida: Path) -> Path:
    salida.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [str(pmtiles_bin), "convert", str(mbtiles_path), str(salida), "--force"],
        check=True,
    )
    return salida


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--clave", default="31", help="Clave de entidad (31 = Yucatán)")
    ap.add_argument("--zoom-min", type=int, default=10)
    ap.add_argument("--zoom-max", type=int, default=15)
    ap.add_argument("--pmtiles-bin", default=str(Path(__file__).parent / ".vendor-bin" / "pmtiles"))
    ap.add_argument("--skip-query", action="store_true", help="Reusa los GeoJSON ya descargados en data/calles_tmp/")
    ap.add_argument("--solo-capa", choices=list(CAPAS) + ["oceano"], default=None, help="Solo procesa una capa (para probar rápido)")
    args = ap.parse_args()

    tmp_dir = DATA_DIR / "calles_tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    # "puentes3d" no aparece aquí (como tampoco "oceano"): su GeoJSON no sale
    # de `overpass_a_geojson`, tiene su propio armado — ver
    # `puentes3d.construir` y la rama `elif nombre == "puentes3d"` de abajo.
    # "historicos" no aparece aquí (como tampoco "oceano"/"puentes3d"): su
    # GeoJSON tiene su propio armado — ver construir_historicos y la rama
    # `elif nombre == "historicos"` de abajo.
    tipo_geom = {
        "calles": "LineString", "agua": "Polygon",
        "rotulos": "Point", "poi": "Point",
    }

    # El océano se procesa como una capa más, pero con su propia consulta
    # (QUERY_COSTA, recuadro OCEANO_BBOX) y su propio armado geométrico.
    # Puentes al final: su clasificación lee el agua y el océano ya generados.
    todas = {**{k: v for k, v in CAPAS.items() if k != "puentes3d"}, "oceano": QUERY_COSTA, "puentes3d": CAPAS["puentes3d"]}
    capas = {args.solo_capa: todas[args.solo_capa]} if args.solo_capa else todas
    pmtiles_por_capa = []

    for nombre, query in capas.items():
        geojson_path = tmp_dir / f"{nombre}.geojson"
        crudo_puentes = tmp_dir / "puentes3d_osm.json"
        if args.skip_query and nombre == "puentes3d" and crudo_puentes.exists():
            # Los puentes se rearman desde la respuesta cruda guardada: su
            # armado (puentes3d.py) cambia más que el dato de OSM, y Overpass
            # tarda minutos o responde 504.
            from puentes3d import construir
            leer = lambda n: json.loads((tmp_dir / f"{n}.geojson").read_text()) if (tmp_dir / f"{n}.geojson").exists() else None  # noqa: E731
            geojson = construir(json.loads(crudo_puentes.read_text()), leer("agua"), leer("oceano"))
            geojson_path.write_text(json.dumps(geojson))
            print(f"  {len(geojson['features'])} puentes rearmados desde {crudo_puentes}")
        elif not args.skip_query:
            print(f"Consultando Overpass: {nombre}...")
            osm_json = consultar_overpass(query)
            if nombre == "oceano":
                # El mar NO viene como polígono en OSM (`natural=water` es
                # solo agua interior: lagos, lagunas, cenotes) — se arma
                # cerrando las líneas `natural=coastline` contra el recuadro
                # grande, ver _construir_oceano.
                oceano = _construir_oceano(osm_json.get("elements", []))
                geojson = {"type": "FeatureCollection", "features": oceano}
            elif nombre == "puentes3d":
                # Eje 3D con rasante, pilas y rampas — ver puentes3d.py. Usa
                # el agua y el océano ya descargados (por eso esta capa se
                # procesa al final) para saber qué puentes van sobre agua.
                crudo_puentes.write_text(json.dumps(osm_json))
                from puentes3d import construir
                leer = lambda n: json.loads((tmp_dir / f"{n}.geojson").read_text()) if (tmp_dir / f"{n}.geojson").exists() else None  # noqa: E731
                geojson = construir(osm_json, leer("agua"), leer("oceano"))
            elif nombre == "historicos":
                # node/way/relation, cada uno con su geometría real — ver
                # construir_historicos.
                geojson = construir_historicos(osm_json)
            else:
                geojson = overpass_a_geojson(osm_json, tipo_geom[nombre], nombre)
            if nombre == "historicos":
                # Solo los NODE (sin huella real) se vuelven octágono; los
                # way/relation ya traen Polygon/MultiPolygon real y quedan
                # intactos — ver normalizar_historicos_a_poligono.
                normalizar_historicos_a_poligono(geojson)
            geojson_path.write_text(json.dumps(geojson))
            print(f"  {len(geojson['features'])} features -> {geojson_path}")
        elif not geojson_path.exists():
            print(f"No existe {geojson_path}, quita --skip-query", file=sys.stderr)
            sys.exit(1)

        # El océano se tesela solo hasta ZOOM_MAX_OCEANO, no hasta el 15 de
        # las demás capas: es un relleno plano de un área gigante (todo el
        # Golfo y el Caribe a la vista), y a z15 eso son CIENTOS DE MILES de
        # teselas idénticas — medido: la teselación no terminaba ni en 5
        # minutos y el archivo se disparaba. MapLibre reescala solo la
        # tesela del maxzoom del origen al acercarse (overzoom), y para un
        # color liso el resultado es idéntico.
        zoom_max = min(args.zoom_max, ZOOM_MAX_OCEANO) if nombre == "oceano" else args.zoom_max
        # `min` y no una asignación directa: si alguien pide explícitamente
        # un zoom-min más bajo, se respeta; lo que no se permite es que el
        # default lo suba y deje la capa sin los zooms lejanos.
        zoom_min = min(args.zoom_min, ZOOM_MIN_POR_CAPA.get(nombre, args.zoom_min))
        if nombre == "puentes3d":
            # Al revés que agua/océano: cada puente lleva su eje 3D entero en
            # una propiedad, repetida en cada tesela que toca. El frontend lo
            # dibuja desde z14 (debajo, la calle plana de 'calles'), así que
            # z10-12 solo engordaban el archivo (1.5 MB → ver el log).
            zoom_min = max(zoom_min, 13)
        mbtiles_path = a_mbtiles(geojson_path, nombre, zoom_min, zoom_max)
        print(f"  MBTiles: {mbtiles_path} (z{zoom_min}-{zoom_max})")

        pmtiles_capa = a_pmtiles(mbtiles_path, Path(args.pmtiles_bin), tmp_dir / f"{nombre}.pmtiles")
        pmtiles_por_capa.append(pmtiles_capa)

    # go-pmtiles no fusiona archivos PMTiles distintos en uno solo con
    # varias capas — MapLibre sí puede usar varias FUENTES `pmtiles://`
    # apuntando a archivos separados sin problema (mismo patrón que ya usa
    # `ciudad3d-edificios-overture` junto al DEM), así que cada capa se deja
    # como su propio .pmtiles en vez de forzar una fusión artificial.
    salida_dir = DATA_DIR / "relieve"
    salida_dir.mkdir(parents=True, exist_ok=True)
    for pmtiles_capa in pmtiles_por_capa:
        nombre = pmtiles_capa.stem
        destino = salida_dir / f"{args.clave}_{nombre}.pmtiles"
        # Copia junto al destino y rename atómico: `write_bytes` truncaba el
        # archivo que el servidor está sirviendo, y una petición a media
        # escritura se llevaba medio PMTiles.
        temporal = destino.with_name(destino.name + ".tmp")
        shutil.copyfile(pmtiles_capa, temporal)
        temporal.replace(destino)
        print(f"PMTiles listo: {destino}")


if __name__ == "__main__":
    main()
