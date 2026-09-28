"""No se traza ni se dimensiona una parcela sobre la ciudad.

Pedido: "en el modo marcar trazos todas esas reglas se rompen. Anexa una
validación backend y frontend: claramente no podemos dimensionar sobre
infraestructura y suelo básicamente de ciudad, que no pueda bypasearse".

Un sistema de riego sobre una calle, una casa o una manzana urbana no es una
parcela, y dimensionarlo es darle bomba y paneles a algo que no existe. Como
la regla de traslape (gis/traslape.py), la que cuenta vive aquí y se aplica al
CREAR, al REDIBUJAR, al RESTAURAR y antes de DIMENSIONAR; la pantalla solo la
adelanta (POST /api/gis/parcelas/validar-suelo, mientras se trazan esquinas).

Contra qué, con el MISMO dato que dibuja el mapa (los .pmtiles de la Ciudad 3D
en RELIEVE_DATA_DIR, leídos con gis/pmtiles_lector.py), así que lo que se
rechaza es lo que el usuario ve:

  · VÍAS: la calzada de cada calle que el mapa dibuja, con su ancho real
    (el de frontend/src/utils/anchoVias.js), y las vías férreas. Los túneles
    no: van por debajo.
  · EDIFICIOS, INFRAESTRUCTURA (tanques, torres…) y SITIOS HISTÓRICOS
    (zonas arqueológicas: además de no ser parcela, ahí no se puede cultivar).
  · SUELO CONSTRUIDO: la clase 50 de ESA WorldCover (31_usosuelo.pmtiles).
    Cubre la ciudad donde falten edificios en el dato. Se rechaza desde que
    la MITAD de la parcela es construida: un rancho con su casita al borde
    del camino tiene píxeles construidos y es una parcela de verdad.

Las tolerancias en m² absorben el ruido del dato (una huella de edificio
desplazada un metro), no un lote entero.
"""
import logging
import math
import os
import threading
from functools import lru_cache

from flask import current_app
import shapely
from shapely import STRtree, contains_xy
from shapely.geometry import LineString, MultiPolygon, Polygon, box, mapping
from functools import reduce

from app.gis.pmtiles_lector import PMTiles, rasgos_mvt

log = logging.getLogger(__name__)

CLAVE_ESTADO = "31"
# Las clases de vía que el mapa DIBUJA (osm_calles.py / puentes3d.py::CLASES_CALLE).
VIAS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
        "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
PRINCIPALES = {"motorway", "trunk", "primary"}
# Anchos en metros: los de frontend/src/utils/anchoVias.js (ANCHO_VIA_M).
ANCHO_VIA_M = {"principal": 9.0, "otra": 6.0}
ANCHO_VIA_FERREA_M = 5.0
FERREAS = {"rail", "light_rail"}

TOLERANCIA_VIA_M2 = 1.0
TOLERANCIA_EDIFICIO_M2 = 2.0
TOLERANCIA_OTRO_M2 = 1.0
CLASE_CONSTRUIDO = 50
FRACCION_URBANA_MAX = 0.5

_NOMBRE_INFRA = {"water_tower": "un tanque elevado", "tower": "una torre", "storage_tank": "un tanque",
                 "silo": "un silo", "power": "infraestructura eléctrica"}

_candado = threading.Lock()
_lectores = {}  # ruta -> (mtime, PMTiles)


def _lector(nombre):
    """El PMTiles `31_<nombre>`, reabierto si el archivo se regeneró. None si
    no está (se registra: sin el dato no se puede validar esa parte)."""
    ruta = os.path.join(current_app.config["RELIEVE_DATA_DIR"], f"{CLAVE_ESTADO}_{nombre}.pmtiles")
    try:
        mtime = os.stat(ruta).st_mtime
    except OSError:
        log.error("suelo_urbano: falta %s; esa parte de la validación no se aplica", ruta)
        return None
    with _candado:
        actual = _lectores.get(ruta)
        if actual and actual[0] == mtime:
            return actual[1]
        lector = PMTiles(ruta)
        # La fecha va en la clave de las cachés de abajo: un archivo
        # regenerado no sirve teselas viejas, y abrir OTRO no las vacía.
        lector.version = mtime
        _lectores[ruta] = (mtime, lector)
        return lector


def _tesela_de(lon, lat, z):
    n = 2 ** z
    x = int((lon + 180) / 360 * n)
    r = math.radians(max(-85.0, min(85.0, lat)))
    y = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)
    return max(0, min(n - 1, x)), max(0, min(n - 1, y))


def _teselas(geom, z, margen_grados):
    x0, y0, x1, y1 = geom.bounds
    ax, ay = _tesela_de(x0 - margen_grados, y1 + margen_grados, z)
    bx, by = _tesela_de(x1 + margen_grados, y0 - margen_grados, z)
    return [(z, x, y) for x in range(ax, bx + 1) for y in range(ay, by + 1)]


@lru_cache(maxsize=256)
def _indice_de(ruta, version, z, x, y):
    """Geometrías de la tesela en lon/lat, sus propiedades y un STRtree.

    Se valida en vivo mientras se trazan esquinas, así que las mismas teselas
    se piden seguido; y una tesela de ciudad trae miles de edificios —probarlos
    uno a uno costaba ~200 ms por consulta—. Con el índice, solo los que caen
    en la caja de la parcela."""
    lector = _lectores[ruta][1]
    datos = lector.tesela(z, x, y)
    geoms, props = [], []
    if datos:
        n = 2 ** z
        for r in rasgos_mvt(datos):
            ext = r["extent"]

            def a_lonlat(px, py, _ext=ext):
                return ((x + px / _ext) / n * 360 - 180,
                        math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / _ext) / n)))))
            partes = [[a_lonlat(px, py) for px, py in p] for p in r["partes"]]
            if r["tipo"] == 2:
                for p in partes:
                    if len(p) >= 2:
                        geoms.append(LineString(p))
                        props.append(r["props"])
            elif r["tipo"] == 3:
                for poli in _poligonos(partes):
                    if not poli.is_empty:
                        geoms.append(poli)
                        props.append(r["props"])
    return geoms, props, (STRtree(geoms) if geoms else None)


def _rasgos(nombre, geom, margen_grados=0.0002):
    """[(geometría lon/lat, props)] de la fuente `nombre` que caen cerca de
    `geom` (su caja más `margen_grados`, lo que alcanza una calzada)."""
    lector = _lector(nombre)
    if lector is None:
        return []
    caja = box(*geom.bounds).buffer(margen_grados)
    out = []
    for z, x, y in _teselas(geom, lector.zoom_max, margen_grados):
        geoms, props, arbol = _indice_de(lector.ruta, lector.version, z, x, y)
        if arbol is None:
            continue
        for k in arbol.query(caja):
            out.append((geoms[k], props[k]))
    return out


def _poligonos(partes):
    """Anillos MVT → polígonos: cada anillo de área positiva (en coordenadas
    de tesela, y hacia abajo) abre un polígono; los negativos son sus huecos.
    En lon/lat la y va hacia ARRIBA, así que el signo se invierte."""
    polis, exterior, huecos = [], None, []
    for anillo in partes:
        if len(anillo) < 4:
            continue
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(anillo, anillo[1:]))
        if area < 0:  # exterior (horario en tesela = antihorario en lon/lat)
            if exterior:
                polis.append(Polygon(exterior, huecos))
            exterior, huecos = anillo, []
        elif exterior:
            huecos.append(anillo)
    if exterior:
        polis.append(Polygon(exterior, huecos))
    return [p if p.is_valid else p.buffer(0) for p in polis]


def _local(geom):
    """Proyección local en metros alrededor del centro de `geom`, y su
    inversa (el área de una parcela, cientos de metros: el error de la
    equirectangular es nulo)."""
    c = geom.centroid
    k = (111_320 * math.cos(math.radians(c.y)), 110_574)
    return (lambda g: shapely.transform(g, lambda xy: (xy - (c.x, c.y)) * k),
            lambda g: shapely.transform(g, lambda xy: xy / k + (c.x, c.y)))


@lru_cache(maxsize=64)
def _clases_de(ruta, version, z, x, y):
    """Clase WorldCover por píxel de la tesela (matriz), o None."""
    import io

    import numpy as np
    from PIL import Image
    datos = _lectores[ruta][1].tesela(z, x, y)
    if not datos:
        return None
    img = np.asarray(Image.open(io.BytesIO(datos)).convert("RGB"), dtype=np.int64)
    return -65792 + img[..., 0] * 65536 + img[..., 1] * 256 + img[..., 2]


def _fraccion_construida(geom):
    """Fracción de la parcela en suelo construido (WorldCover clase 50): de
    los píxeles (~10 m) cuyo centro cae dentro, cuántos son construidos. Una
    parcela más chica que un píxel toma el de su centro."""
    import numpy as np
    lector = _lector("usosuelo")
    if lector is None:
        return 0.0
    z = lector.zoom_max
    n = 2 ** z
    x0g, y0g, x1g, y1g = geom.bounds

    def fila_col(lon, lat, alto, ancho, tx, ty):
        fx = ((lon + 180) / 360 * n - tx) * ancho
        r = math.radians(lat)
        fy = ((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n - ty) * alto
        return fy, fx

    dentro = construidos = 0
    for _, tx, ty in _teselas(geom, z, 0.0):
        clases = _clases_de(lector.ruta, lector.version, z, tx, ty)
        if clases is None:
            continue
        alto, ancho = clases.shape
        # Solo los píxeles de la caja de la parcela, no la tesela entera.
        fa, ca = fila_col(x0g, y1g, alto, ancho, tx, ty)
        fb, cb = fila_col(x1g, y0g, alto, ancho, tx, ty)
        f0, f1 = max(0, int(fa)), min(alto, int(fb) + 1)
        c0, c1 = max(0, int(ca)), min(ancho, int(cb) + 1)
        if f0 >= f1 or c0 >= c1:
            continue
        lon = (tx + (np.arange(c0, c1) + 0.5) / ancho) / n * 360 - 180
        lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (ty + (np.arange(f0, f1) + 0.5) / alto) / n))))
        lons, lats = np.meshgrid(lon, lat)
        mascara = contains_xy(geom, lons, lats)
        dentro += int(mascara.sum())
        construidos += int((clases[f0:f1, c0:c1][mascara] == CLASE_CONSTRUIDO).sum())
    if dentro:
        return construidos / dentro
    c = geom.centroid
    tx, ty = _tesela_de(c.x, c.y, z)
    clases = _clases_de(lector.ruta, lector.version, z, tx, ty)
    if clases is None:
        return 0.0
    alto, ancho = clases.shape
    f, col = fila_col(c.x, c.y, alto, ancho, tx, ty)
    return 1.0 if clases[min(alto - 1, int(f)), min(ancho - 1, int(col))] == CLASE_CONSTRUIDO else 0.0


def conflicto_suelo(geom):
    """Lo que impide poner una parcela en `geom` (shapely, lon/lat), o None.

    `{motivo, texto, m2?, fraccion?, zonas}`: `zonas` es un GeoJSON (lon/lat)
    de lo que estorba, para pintarlo en el mapa.
    """
    if geom.is_empty:
        return None
    if not geom.is_valid:
        geom = geom.buffer(0)
    a_local, a_lonlat = _local(geom)
    parcela = a_local(geom)

    # ── Vías y vías férreas ─────────────────────────────────────────────
    calzadas, nombres = [], []
    for linea, props in _rasgos("calles", geom):
        if linea.geom_type != "LineString":
            continue
        hw = props.get("highway")
        ferrea = props.get("railway") in FERREAS
        if (hw not in VIAS and not ferrea) or props.get("tunnel") not in (None, "no"):
            continue
        ancho = ANCHO_VIA_FERREA_M if ferrea and hw not in VIAS else \
            ANCHO_VIA_M["principal" if hw in PRINCIPALES else "otra"]
        calzada = a_local(linea).buffer(ancho / 2, cap_style="flat")
        if calzada.intersects(parcela):
            calzadas.append(calzada)
            nombres.append(props.get("name") or ("la vía del tren" if ferrea and hw not in VIAS else "una calle"))
    if calzadas:
        encima = _unir(calzadas).intersection(parcela)
        if encima.area > TOLERANCIA_VIA_M2:
            # Las que tienen nombre; "una calle" solo si ninguna lo tiene.
            unicos = list(dict.fromkeys(n for n in nombres if n != "una calle")) or ["una calle"]
            cuales = unicos[0] if len(unicos) == 1 else f"{', '.join(unicos[:-1][:3])} y {unicos[-1]}"
            return _conflicto("via", f"cruza {cuales}", encima, a_lonlat, m2=encima.area)

    # ── Edificios, infraestructura, sitios históricos ───────────────────
    for fuente, motivo, tolerancia in (("edificios", "edificio", TOLERANCIA_EDIFICIO_M2),
                                       ("infraestructura", "infraestructura", TOLERANCIA_OTRO_M2),
                                       ("historicos", "historico", TOLERANCIA_OTRO_M2)):
        piezas, etiquetas = [], []
        for poli, props in _rasgos(fuente, geom, margen_grados=0.0):
            if poli.geom_type not in ("Polygon", "MultiPolygon"):
                continue
            local = a_local(poli)
            if local.intersects(parcela):
                piezas.append(local)
                etiquetas.append(props)
        if not piezas:
            continue
        encima = _unir(piezas).intersection(parcela)
        if encima.area <= tolerancia:
            continue
        if motivo == "edificio":
            cuantos = sum(1 for p in piezas if p.intersection(parcela).area > 0.1)
            texto = "pisa un edificio" if cuantos <= 1 else f"pisa {cuantos} edificios"
        elif motivo == "infraestructura":
            clase = etiquetas[0].get("class")
            texto = f"pisa {etiquetas[0].get('name') or _NOMBRE_INFRA.get(clase, 'infraestructura')}"
        else:
            nombre = next((e.get("name") for e in etiquetas if e.get("name")), None)
            texto = f"entra en la zona histórica «{nombre}»" if nombre else "entra en una zona histórica"
        return _conflicto(motivo, texto, encima, a_lonlat, m2=encima.area)

    # ── Suelo construido (mancha urbana) ────────────────────────────────
    fraccion = _fraccion_construida(geom)
    if fraccion >= FRACCION_URBANA_MAX:
        return {"motivo": "urbano", "texto": f"el {fraccion:.0%} de su superficie es zona urbana construida",
                "fraccion": round(fraccion, 3), "zonas": mapping(geom)}
    return None


def _unir(geoms):
    """Unión por pares. No con la de shapely por lotes: en este entorno
    revienta ("ufunc 'create_collection' not supported", shapely 2.0.4 contra
    un numpy más nuevo; ver calculos/trazado.py). Una parcela toca decenas de
    piezas, no miles."""
    return reduce(lambda a, b: a.union(b), geoms)


def _conflicto(motivo, texto, encima_local, a_lonlat, m2):
    zonas = a_lonlat(encima_local)
    if not isinstance(zonas, (Polygon, MultiPolygon)):
        zonas = zonas.buffer(0)
    return {"motivo": motivo, "texto": texto, "m2": round(float(m2), 1),
            "zonas": mapping(zonas.simplify(0.000002))}


def conflicto_de_parcela(parcela):
    """Lo mismo, para una parcela guardada."""
    from geoalchemy2.shape import to_shape
    if parcela.geom is None:
        return None
    return conflicto_suelo(to_shape(parcela.geom))


def mensaje_suelo(c, accion="trazar"):
    """El cuerpo del 409."""
    return {
        "error": (f"No se puede {accion} aquí: {c['texto']}. Una parcela es terreno de cultivo; "
                  "no puede ir sobre calles, edificios, infraestructura ni zona urbana. "
                  "Mueve las esquinas para dejarlo fuera."),
        "codigo": "suelo_urbano",
        "motivo": c["motivo"],
        # Corto, para el aviso en vivo mientras se traza ("cruza Calle 21").
        "texto": c["texto"],
        "zonas": c["zonas"],
    }
