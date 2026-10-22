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
# Agua permanente, humedal herbáceo y manglar (WorldCover): el trazo que es
# mayormente eso se inunda y no es terreno de cultivo.
CLASES_AGUA = (80, 90, 95)
FRACCION_AGUA_MAX = 0.5
# Alto de una infraestructura sin `height` en el dato (un silo, un tanque).
ALTURA_INFRA_M = 6.0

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


def clases_del_sitio(geom):
    """Fracción de la parcela en cada clase WorldCover: `{clase: fracción}`.
    De los píxeles (~10 m) cuyo centro cae dentro, cuántos son de cada clase.
    Una parcela más chica que un píxel toma el de su centro. `{}` si no hay
    dato (sin el archivo, no se sabe: nada que decir)."""
    import numpy as np
    lector = _lector("usosuelo")
    if lector is None:
        return {}
    z = lector.zoom_max
    n = 2 ** z
    x0g, y0g, x1g, y1g = geom.bounds

    def fila_col(lon, lat, alto, ancho, tx, ty):
        fx = ((lon + 180) / 360 * n - tx) * ancho
        r = math.radians(lat)
        fy = ((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n - ty) * alto
        return fy, fx

    dentro = 0
    cuenta = {}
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
        valores, veces = np.unique(clases[f0:f1, c0:c1][mascara], return_counts=True)
        for v, k in zip(valores.tolist(), veces.tolist()):
            cuenta[v] = cuenta.get(v, 0) + k
    if dentro:
        return {c: k / dentro for c, k in cuenta.items()}
    c = geom.centroid
    tx, ty = _tesela_de(c.x, c.y, z)
    clases = _clases_de(lector.ruta, lector.version, z, tx, ty)
    if clases is None:
        return {}
    alto, ancho = clases.shape
    f, col = fila_col(c.x, c.y, alto, ancho, tx, ty)
    return {int(clases[min(alto - 1, int(f)), min(ancho - 1, int(col))]): 1.0}


def _fraccion_construida(geom):
    """Fracción de la parcela en suelo construido (WorldCover clase 50)."""
    return clases_del_sitio(geom).get(CLASE_CONSTRUIDO, 0.0)


def conflicto_suelo(geom):
    """Lo que impide poner una parcela en `geom` (shapely, lon/lat), o None.

    `{motivo, motivos, texto, m2, fraccion?, zonas}`. TODOS los motivos a la
    vez, no el primero: antes se paraba en la primera calle y los edificios o
    la infraestructura que también pisaba ni se buscaban ni se pintaban
    (reportado: "no detecta bien infraestructuras y sus geometrías").

    `zonas` es una FeatureCollection en lon/lat, una pieza por cosa que
    estorba, con `motivo` y `altura_m`:
      · vía, sitio histórico y mancha urbana: el trozo que queda DENTRO de la
        parcela, a ras de suelo (altura 0);
      · edificio e infraestructura: la huella ENTERA con su altura, para que
        el mapa los levante en rojo — en la Ciudad 3D su propio volumen
        tapaba el rojo pintado en el suelo debajo.
    """
    if geom.is_empty:
        return None
    if not geom.is_valid:
        geom = geom.buffer(0)
    a_local, a_lonlat = _local(geom)
    parcela = a_local(geom)
    motivos, textos, piezas = [], [], []
    m2_total = 0.0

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
        # Remate REDONDO: una calle llega partida en tramos (uno por tesela y
        # por vértice de corte), y con remate plano cada unión dejaba una
        # muesca — la calzada salía cortada a trozos (reportado: "las
        # carreteras no es continuo").
        calzada = a_local(linea).buffer(ancho / 2, cap_style="round")
        if calzada.intersects(parcela):
            calzadas.append(calzada)
            nombres.append(props.get("name") or ("la vía del tren" if ferrea and hw not in VIAS else "una calle"))
    if calzadas:
        encima = _unir(calzadas).intersection(parcela)
        if encima.area > TOLERANCIA_VIA_M2:
            # Las que tienen nombre; "una calle" solo si ninguna lo tiene.
            unicos = list(dict.fromkeys(n for n in nombres if n != "una calle")) or ["una calle"]
            motivos.append("via")
            textos.append(f"cruza {_enumerar(unicos[:4])}")
            piezas.append(("via", a_lonlat(encima), 0.0))
            m2_total += encima.area

    # ── Edificios, infraestructura, sitios históricos ───────────────────
    for fuente, motivo, tolerancia in (("edificios", "edificio", TOLERANCIA_EDIFICIO_M2),
                                       ("infraestructura", "infraestructura", TOLERANCIA_OTRO_M2),
                                       ("historicos", "historico", TOLERANCIA_OTRO_M2)):
        tocados = []  # (huella lon/lat, props, parte dentro en local)
        for poli, props in _rasgos(fuente, geom, margen_grados=0.0):
            if poli.geom_type not in ("Polygon", "MultiPolygon"):
                continue
            dentro = a_local(poli).intersection(parcela)
            if dentro.area > 0.1:
                tocados.append((poli, props, dentro))
        if not tocados:
            continue
        encima = _unir([d for _, _, d in tocados])
        if encima.area <= tolerancia:
            continue
        motivos.append(motivo)
        m2_total += encima.area
        if motivo == "edificio":
            textos.append("pisa un edificio" if len(tocados) == 1 else f"pisa {len(tocados)} edificios")
            for poli, props, _ in tocados:
                piezas.append(("edificio", _envolver(poli, a_local, a_lonlat), _altura_edificio(props)))
        elif motivo == "infraestructura":
            props = tocados[0][1]
            textos.append(f"pisa {props.get('name') or _NOMBRE_INFRA.get(props.get('class'), 'infraestructura')}")
            for poli, props, _ in tocados:
                piezas.append(("infraestructura", _envolver(poli, a_local, a_lonlat),
                               float(props.get("height") or ALTURA_INFRA_M)))
        else:
            nombre = next((p.get("name") for _, p, _ in tocados if p.get("name")), None)
            textos.append(f"entra en la zona histórica «{nombre}»" if nombre else "entra en una zona histórica")
            piezas.append(("historico", a_lonlat(encima), 0.0))

    # ── Suelo construido (mancha urbana) ────────────────────────────────
    clases = clases_del_sitio(geom)
    fraccion = clases.get(CLASE_CONSTRUIDO, 0.0)
    if fraccion >= FRACCION_URBANA_MAX:
        motivos.append("urbano")
        textos.append(f"el {fraccion:.0%} de su superficie es zona urbana construida")
        piezas.append(("urbano", geom, 0.0))

    # ── Agua: un trazo mayormente agua o humedal no es terreno de cultivo ──
    agua = sum(clases.get(c, 0.0) for c in CLASES_AGUA)
    if agua >= FRACCION_AGUA_MAX:
        motivos.append("agua")
        textos.append(f"el {agua:.0%} de su superficie es agua o humedal")
        piezas.append(("agua", geom, 0.0))

    if not motivos:
        return None
    salida = {"motivo": motivos[0], "motivos": motivos, "texto": _enumerar(textos),
              "m2": round(float(m2_total), 1), "zonas": _coleccion(piezas)}
    if "urbano" in motivos:
        salida["fraccion"] = round(fraccion, 3)
    if "agua" in motivos:
        salida["fraccion_agua"] = round(agua, 3)
    return salida


def _envolver(poli, a_local, a_lonlat):
    """La huella, 0.4 m más ancha: el volumen rojo que la marca en el mapa
    no puede compartir paredes con el edificio real o las dos caras pelean
    por el mismo píxel y parpadean."""
    return a_lonlat(a_local(poli).buffer(0.4, join_style="mitre"))


def _altura_edificio(props):
    """La MISMA altura con la que el mapa levanta el edificio (MapView.jsx,
    capa `ciudad3d-edificios`): `height`, o pisos × 3.2 m, o 4 m."""
    if props.get("height") is not None:
        return float(props["height"])
    if props.get("num_floors") is not None:
        return float(props["num_floors"]) * 3.2
    return 4.0


def _enumerar(cosas):
    """"a", "a y b", "a, b y c"."""
    cosas = list(cosas)
    return cosas[0] if len(cosas) == 1 else f"{', '.join(cosas[:-1])} y {cosas[-1]}"


def _coleccion(piezas):
    """FeatureCollection lon/lat de las piezas `(motivo, geometría, altura)`."""
    feats = []
    for motivo, g, altura in piezas:
        if not isinstance(g, (Polygon, MultiPolygon)):
            g = g.buffer(0)
        if g.is_empty:
            continue
        feats.append({"type": "Feature",
                      "properties": {"motivo": motivo, "altura_m": round(altura, 1)},
                      "geometry": mapping(g.simplify(0.000002))})
    return {"type": "FeatureCollection", "features": feats}


def _unir(geoms):
    """Unión por pares. No con la de shapely por lotes: en este entorno
    revienta ("ufunc 'create_collection' not supported", shapely 2.0.4 contra
    un numpy más nuevo; ver calculos/trazado.py). Una parcela toca decenas de
    piezas, no miles."""
    return reduce(lambda a, b: a.union(b), geoms)


def conflicto_de_parcela(parcela):
    """Lo mismo, para una parcela guardada."""
    from geoalchemy2.shape import to_shape
    if parcela.geom is None:
        return None
    return conflicto_suelo(to_shape(parcela.geom))


def mensaje_suelo(c, accion="trazar"):
    """El cuerpo del 409."""
    solo_agua = c["motivos"] == ["agua"]
    return {
        "error": (f"No se puede {accion} aquí: {c['texto']}. Una parcela es terreno firme de cultivo. "
                  "Mueve las esquinas para dejar el agua fuera."
                  if solo_agua else
                  f"No se puede {accion} aquí: {c['texto']}. Una parcela es terreno de cultivo; "
                  "no puede ir sobre calles, edificios, infraestructura ni zona urbana. "
                  "Mueve las esquinas para dejarlo fuera."),
        "codigo": "suelo_urbano",
        "motivo": c["motivo"],
        # Corto, para el aviso en vivo mientras se traza ("cruza Calle 21").
        "texto": c["texto"],
        "zonas": c["zonas"],
    }
