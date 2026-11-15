"""Lo que el sitio dice de una parcela o de un pozo, sin tocar el cálculo.

Pedido: "capas que sirvan para sugerir al usuario; no alteran el cálculo, pero
según la prioridad sirven para validar y estar robusto". Aquí viven las
SUGERENCIAS: se calculan con el mismo dato que dibuja el mapa (los .pmtiles de
RELIEVE_DATA_DIR, leídos como en gis/suelo_urbano.py) y nunca entran al motor
de dimensionamiento. Lo único que impide algo sigue siendo suelo_urbano.py
(409); de aquí solo bloquea el agua: una parcela que es mayormente agua o
humedal no es terreno de cultivo.

Cada aviso: `{clave, prioridad, titulo, texto}` con prioridad
  · "alta":  conviene resolver antes de dimensionar;
  · "media": conviene saberlo;
  · "info":  contexto.
Lo que no se puede saber con el dato que hay (el tipo de suelo, si hay roca)
NO se inventa: no sale ningún aviso de eso.
"""
import io
import math

import numpy as np
from shapely.geometry import Point

from app.gis import suelo as suelo_est
from app.gis import suelo_urbano as su

# Clases WorldCover (ver scripts/uso_suelo.py).
CLASES_AGUA = su.CLASES_AGUA  # agua permanente, humedal herbáceo, manglar
CLASE_DESNUDO = 60

FRACCION_AGUA_BLOQUEA = su.FRACCION_AGUA_MAX
FRACCION_AGUA_AVISA = 0.10
FRACCION_DESNUDO_AVISA = 0.30
# Cuánto de la franja de alrededor ocupan edificios y calles para llamarle
# "poco espacio" (y qué tan ancha es la franja).
MARGEN_ENTORNO_M = 30.0
FRACCION_ENTORNO_OCUPADO = 0.35
# Una construcción así de cerca del pozo o del borde estorba maniobras, paneles
# y la bomba.
DISTANCIA_CERCA_M = 15.0

# Suelo estimado (gis/suelo.py, ~250 m): desde qué valor se avisa.
ARCILLA_PESADA = 45  # % de arcilla
ARENA_LIGERA = 70    # % de arena
PH_ALCALINO = 8.0
PH_ACIDO = 5.5

# Pendiente (% de desnivel) desde la que se avisa de terreno inclinado.
PENDIENTE_AVISA = 5.0
# Un cuerpo de agua a esta distancia o menos (m) pide cuidar dónde va el equipo.
AGUA_CERCA_M = 100.0
AGUA_PEGADA_M = 30.0
# Profundidad del agua (m) desde la que la bomba pide más potencia, y a qué
# distancia (km) deja de valer la estimación por pozos medidos.
AGUA_PROFUNDA_M = 25.0
POZO_MEDIDO_LEJOS_KM = 15.0

_PRIORIDAD_ORDEN = {"alta": 0, "media": 1, "info": 2}


def _aviso(clave, prioridad, titulo, texto):
    return {"clave": clave, "prioridad": prioridad, "titulo": titulo, "texto": texto}


def _pct(f):
    return f"{round(f * 100)} %"


def _agua(clases):
    return sum(clases.get(c, 0.0) for c in CLASES_AGUA)


def fraccion_agua(geom):
    """Fracción de `geom` en agua, humedal o manglar (0 si no hay dato)."""
    return _agua(su.clases_del_sitio(geom))


def _construcciones(geom, radio_m):
    """Edificios y calzadas a menos de `radio_m` de `geom`, en metros locales:
    `(unión de lo que ocupa, distancia al edificio más cercano o None)`."""
    a_local, _ = su._local(geom)
    centro = a_local(geom)
    grados = radio_m / 111_000
    ocupado, dist_edificio = [], None
    zona = centro.buffer(radio_m)
    for poli, _p in su._rasgos("edificios", geom, margen_grados=grados):
        if poli.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        p = a_local(poli)
        if not p.intersects(zona):
            continue
        ocupado.append(p)
        d = p.distance(centro)
        if dist_edificio is None or d < dist_edificio:
            dist_edificio = d
    for linea, props in su._rasgos("calles", geom, margen_grados=grados):
        hw = props.get("highway")
        if linea.geom_type != "LineString" or hw not in su.VIAS or props.get("tunnel") not in (None, "no"):
            continue
        ancho = su.ANCHO_VIA_M["principal" if hw in su.PRINCIPALES else "otra"]
        calzada = a_local(linea).buffer(ancho / 2, cap_style="round")
        if calzada.intersects(zona):
            ocupado.append(calzada)
    return (su._unir(ocupado) if ocupado else None), dist_edificio


def pendiente_pct(geom):
    """Pendiente media (%) bajo `geom`, ajustando un plano a la elevación del
    relieve de ~18 m (`31_15m.pmtiles`, mapbox-rgb). Con una ventana de al
    menos 5 × 5 píxeles (~90 m): la elevación viene en metros enteros y con
    menos se leería ruido como ladera. `None` si no hay dato."""
    from PIL import Image
    lector = su._lector("15m")
    if lector is None:
        return None
    z = lector.zoom_max
    c = geom.centroid
    margen = max(0.0005, (geom.bounds[2] - geom.bounds[0]) / 2, (geom.bounds[3] - geom.bounds[1]) / 2)
    x0, y0, x1, y1 = c.x - margen, c.y - margen, c.x + margen, c.y + margen
    pedazos = []
    teselas = su._teselas(box_(x0, y0, x1, y1), z, 0.0)
    if len(teselas) > 4:
        return None
    n = 2 ** z
    filas = {}
    for _, tx, ty in teselas:
        datos = lector.tesela(z, tx, ty)
        if not datos:
            return None
        im = np.asarray(Image.open(io.BytesIO(datos)).convert("RGB"), dtype=np.int64)
        filas[(tx, ty)] = -10000 + (im[..., 0] * 65536 + im[..., 1] * 256 + im[..., 2]) * 0.1
    tam = next(iter(filas.values())).shape[0]
    txs = sorted({k[0] for k in filas})
    tys = sorted({k[1] for k in filas})
    if len(filas) != len(txs) * len(tys):
        return None
    malla = np.block([[filas[(tx, ty)] for tx in txs] for ty in tys])
    gx0, gy0 = txs[0] * tam, tys[0] * tam

    def a_px(lon, lat):
        fx = (lon + 180) / 360 * n * tam - gx0
        r = math.radians(lat)
        fy = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n * tam - gy0
        return fx, fy
    ax, ay = a_px(x0, y1)
    bx, by = a_px(x1, y0)
    cx, cy = (ax + bx) / 2, (ay + by) / 2
    medio = max(2.5, (bx - ax) / 2, (by - ay) / 2)
    c0, c1 = max(0, int(cx - medio)), min(malla.shape[1], int(cx + medio) + 1)
    f0, f1 = max(0, int(cy - medio)), min(malla.shape[0], int(cy + medio) + 1)
    ventana = malla[f0:f1, c0:c1]
    if ventana.shape[0] < 3 or ventana.shape[1] < 3:
        return None
    ff, cc = np.mgrid[0:ventana.shape[0], 0:ventana.shape[1]]
    A = np.column_stack([cc.ravel(), ff.ravel(), np.ones(ventana.size)])
    (dx, dy, _), *_ = np.linalg.lstsq(A, ventana.ravel(), rcond=None)
    metros_px = 156543.03392 * math.cos(math.radians(c.y)) / (n * tam / 256)
    return float(math.hypot(dx, dy) / metros_px * 100)


def box_(x0, y0, x1, y1):
    from shapely.geometry import box
    return box(x0, y0, x1, y1)


def agua_cercana_m(geom):
    """Distancia (m) al cuerpo de agua más cercano (capa `agua`) en 500 m a la
    redonda, o `None` si no hay ninguno cerca."""
    a_local, _ = su._local(geom)
    centro = a_local(geom)
    cerca = None
    for g, _p in su._rasgos("agua", geom, margen_grados=0.005):
        d = a_local(g).distance(centro)
        if cerca is None or d < cerca:
            cerca = d
    return cerca


def agua_esperada(lat, lon):
    """`(profundidad m, km al pozo medido más cercano)` por IDW de los pozos
    con nivel medido (gis/interpolacion.py), o `None`."""
    from sqlalchemy import text

    from app import db
    from app.gis.interpolacion import interpolar_nivel_freatico
    nivel = interpolar_nivel_freatico(lat, lon)
    if nivel is None:
        return None
    fila = db.session.execute(text("""
        SELECT MIN(ST_Distance(ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography,
                               p.ubicacion::geography)) AS d
        FROM gis.pozo p
        WHERE p.activo = true AND EXISTS (
            SELECT 1 FROM gis.pozo_medicion pm
            WHERE pm.pozo_id = p.id AND pm.nivel_estatico_m IS NOT NULL)
    """), {"lat": lat, "lon": lon}).first()
    km = (fila.d or 0) / 1000
    return float(nivel), km


def _avisos_de_agua_cerca(d):
    if d is None or d > AGUA_CERCA_M:
        return []
    if d <= AGUA_PEGADA_M:
        return [_aviso("agua_cerca", "alta", "Agua pegada",
                       f"Hay un cuerpo de agua a unos {d:.0f} m: deja el pozo y el equipo en suelo "
                       "firme y lejos de la orilla.")]
    return [_aviso("agua_cerca", "info", "Hay agua cerca",
                   f"Hay un cuerpo de agua a unos {d:.0f} m: cuida que el equipo quede en suelo firme.")]


def resumen_suelo(geom):
    """`{arcilla, arena, ph, textura, textura_nombre}` estimado, o None. La
    `textura` es la clave de `parcelas.textura_suelo` que más se le parece."""
    suelo = suelo_est.suelo_de(geom)
    if suelo is None:
        return None
    clave = suelo_est.textura_sugerida(suelo["arcilla"], suelo["arena"])
    from app.parcelas.models import TexturaSuelo
    fila = TexturaSuelo.query.filter_by(clave=clave, activo=True).first()
    return {**suelo, "textura": fila.clave if fila else None,
            "textura_nombre": fila.nombre if fila else None}


def _avisos_de_suelo(suelo):
    a = []
    partes = [f"arcilla {suelo['arcilla']} %", f"arena {suelo['arena']} %"]
    if suelo["ph"] is not None:
        partes.append(f"pH {str(suelo['ph']).replace('.', ',')}")
    parecida = f" Se parece a la tierra «{suelo['textura_nombre']}»." if suelo.get("textura_nombre") else ""
    a.append(_aviso(
        "suelo", "info", "Tu tierra, aproximada",
        f"{', '.join(partes).capitalize()}. Es un cálculo a unos 250 m, con varios puntos de "
        f"margen: confírmalo con tu propia tierra.{parecida}"))
    if suelo["arcilla"] >= ARCILLA_PESADA:
        a.append(_aviso(
            "suelo_pesado", "media", "Suelo pesado",
            "Con tanta arcilla el agua entra despacio y se encharca: conviene regar más "
            "despacio y con pausas."))
    elif suelo["arena"] >= ARENA_LIGERA:
        a.append(_aviso(
            "suelo_arenoso", "media", "Suelo arenoso",
            "El agua se va rápido hacia abajo: conviene regar más seguido y con menos agua cada vez."))
    if suelo["ph"] is not None and suelo["ph"] >= PH_ALCALINO:
        a.append(_aviso(
            "suelo_alcalino", "media", "Suelo alcalino",
            f"Con pH {str(suelo['ph']).replace('.', ',')} algunos cultivos rinden menos y, "
            "con goteo, la cal del agua puede ir tapando los goteros: revisa el agua."))
    elif suelo["ph"] is not None and suelo["ph"] <= PH_ACIDO:
        a.append(_aviso(
            "suelo_acido", "media", "Suelo ácido",
            f"Con pH {str(suelo['ph']).replace('.', ',')} algunos cultivos rinden menos: "
            "consulta con un técnico si hace falta corregirlo."))
    return a


def avisos_de_parcela(geom):
    """Sugerencias para un trazo (shapely, lon/lat), de más a menos urgente."""
    if geom.is_empty:
        return []
    if not geom.is_valid:
        geom = geom.buffer(0)
    avisos = []
    clases = su.clases_del_sitio(geom)
    agua = _agua(clases)
    if FRACCION_AGUA_AVISA <= agua < FRACCION_AGUA_BLOQUEA:
        avisos.append(_aviso(
            "agua", "alta", "Parte del terreno es agua o humedal",
            f"El {_pct(agua)} del trazo es agua, humedal o manglar: se inunda. "
            "Ahí no conviene el pozo, el equipo ni el cultivo; deja esa parte fuera."))
    desnudo = clases.get(CLASE_DESNUDO, 0.0)
    if desnudo >= FRACCION_DESNUDO_AVISA:
        avisos.append(_aviso(
            "poca_vegetacion", "media", "Poca vegetación",
            f"El {_pct(desnudo)} del trazo es suelo desnudo o con muy poca "
            "vegetación: sin cobertura el suelo se seca y se pierde más rápido."))

    suelo = resumen_suelo(geom)
    if suelo:
        avisos.extend(_avisos_de_suelo(suelo))
    pendiente = pendiente_pct(geom)
    if pendiente is not None and pendiente >= PENDIENTE_AVISA:
        avisos.append(_aviso(
            "pendiente", "media", "Terreno inclinado",
            f"La pendiente es de unos {pendiente:.0f} %: el agua corre hacia abajo y la presión cambia "
            "con el desnivel. Conviene tender la tubería a lo largo de las curvas de nivel."))
    avisos.extend(_avisos_de_agua_cerca(agua_cercana_m(geom)))

    a_local, _ = su._local(geom)
    centro = a_local(geom)
    ocupado, dist = _construcciones(geom, MARGEN_ENTORNO_M)
    franja = centro.buffer(MARGEN_ENTORNO_M).difference(centro)
    if ocupado is not None and franja.area > 0:
        f = ocupado.intersection(franja).area / franja.area
        if f >= FRACCION_ENTORNO_OCUPADO:
            avisos.append(_aviso(
                "poco_espacio", "media", "Poco espacio alrededor",
                f"El {_pct(f)} de los {MARGEN_ENTORNO_M:.0f} m alrededor son "
                "construcciones y calles: queda poco lugar para maniobrar, "
                "poner paneles o meter una perforadora."))
    if dist is not None and dist <= DISTANCIA_CERCA_M:
        avisos.append(_aviso(
            "edificio_cerca", "info", "Hay construcciones junto al terreno",
            "Hay una pegada al borde." if dist < 1
            else f"La más cercana está a {dist:.0f} m del borde."))
    return sorted(avisos, key=lambda a: _PRIORIDAD_ORDEN[a["prioridad"]])


def _clases_del_pozo(lon, lat):
    punto = Point(lon, lat)
    a_local, a_lonlat = su._local(punto)
    # Un píxel de 10 m no se puede leer con un punto sin área: se mira la
    # manzana de 10 m alrededor.
    return su.clases_del_sitio(a_lonlat(a_local(punto).buffer(5.0)))


def pozo_en_agua(lon, lat, clases=None):
    """¿El pozo cae en agua o humedal? Bloquea (gis/recinto_equipo.py)."""
    return _agua(clases if clases is not None else _clases_del_pozo(lon, lat)) >= 0.5


def avisos_de_pozo(lon, lat):
    """Sugerencias para un punto donde irá el pozo y la bomba."""
    punto = Point(lon, lat)
    clases = _clases_del_pozo(lon, lat)
    avisos = []
    if pozo_en_agua(lon, lat, clases):
        avisos.append(_aviso(
            "agua", "alta", "Aquí hay agua o humedal",
            "El punto cae en terreno que se inunda. Mueve el pozo a suelo firme."))
    if clases.get(CLASE_DESNUDO, 0.0) >= 0.5:
        avisos.append(_aviso(
            "poca_vegetacion", "media", "Suelo desnudo",
            "Aquí casi no hay vegetación: el suelo está expuesto."))
    avisos.extend(_avisos_de_agua_cerca(agua_cercana_m(punto)))
    esperada = agua_esperada(lat, lon)
    if esperada and esperada[1] <= POZO_MEDIDO_LEJOS_KM:
        nivel, km = esperada
        avisos.append(_aviso(
            "agua_profundidad", "media" if nivel >= AGUA_PROFUNDA_M else "info",
            "Profundidad del agua, aproximada",
            f"Con los pozos medidos cerca (el más cercano a {km:.0f} km), el agua estaría a unos "
            f"{nivel:.0f} m. Es una estimación: el pozo real puede variar."
            + (" Tan profunda, la bomba pide más potencia." if nivel >= AGUA_PROFUNDA_M else "")))
    _, dist = _construcciones(punto, DISTANCIA_CERCA_M * 2)
    if dist is not None and dist <= DISTANCIA_CERCA_M:
        avisos.append(_aviso(
            "edificio_cerca", "media", "Hay una construcción cerca",
            "Está pegada al punto: no hay lugar para la bomba ni los paneles." if dist < 1
            else f"A {dist:.0f} m: deja lugar para la bomba, los paneles y maniobrar."))
    return sorted(avisos, key=lambda a: _PRIORIDAD_ORDEN[a["prioridad"]])


def es_mayormente_agua(geom):
    """`(True, fracción)` si el trazo es mayormente agua o humedal."""
    f = fraccion_agua(geom if geom.is_valid else geom.buffer(0))
    return f >= FRACCION_AGUA_BLOQUEA, f
