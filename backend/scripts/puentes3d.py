"""Puentes de Yucatán en 3D: de la línea de OSM a la estructura que la sostiene.

OSM solo dice "este tramo es puente" (`bridge=yes|viaduct|boardwalk`, `layer`).
No trae altura, pilas, trabes ni rampas. Aquí se deducen con el mismo criterio
con el que se proyecta un puente en la región:

  · QUÉ cruza (vías debajo, agua) decide el tipo y el gálibo: 5.5 m sobre
    carretera (gálibo vertical de la SICT), 2 m sobre agua de laguna o
    ciénaga, 1.2 m sobre un dren o arroyo que OSM no trae.
  · El peralte de la trabe AASHTO sale del claro (≈ L/18, el orden de las
    trabes presforzadas tipo III/IV) y el claro del tipo de puente.
  · Las pilas nunca caen dentro de la vía de abajo: se apartan a su borde,
    con el ángulo real del cruce (una vía cruzada en diagonal ocupa más
    tramo del puente).
  · El alineamiento vertical es el de una carretera: tangentes a la pendiente
    máxima y curvas verticales parabólicas
        Y = Y_PCV + i1·x + (i2 − i1)/(2L)·x²
    con la longitud L que pide la distancia de visibilidad de parada
        Db = 0.278·V·t_r + V² / (254·(f ± A)).
    Las rampas (terraplén) siguen la vía real con la que empalma el puente
    en OSM y, si esa se acaba antes, su prolongación recta.

Salida: un LineString por estructura (el eje completo, rampas incluidas) con
propiedades que el frontend (utils/puentesGeometria.js) convierte en malla:
`eje` = "lng,lat,h,e;..." con h la cota de la rasante en metros sobre el
suelo y e = 0 rampa sobre una vía vecina (la calle ya existe en el mapa),
1 estructura, 2 estructura con pila en ese punto, 3 terraplén o tramo a nivel
DENTRO del puente de OSM (el mapa no lo dibuja como calle porque OSM lo marca
como puente: lo tiene que dibujar el 3D aunque vaya a ras de suelo).
El eje viaja entero en una propiedad porque la tesela vectorial RECORTA la
geometría en su borde y el perfil vertical necesita la línea completa.
"""
import math

from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon, mapping, shape
from shapely.ops import transform
from shapely.strtree import STRtree

_A_UTM = Transformer.from_crs(4326, 32616, always_xy=True)  # UTM 16N, la zona de Yucatán
_A_WGS = Transformer.from_crs(32616, 4326, always_xy=True)

PEATONALES = {"footway", "path", "cycleway", "steps", "pedestrian", "bridleway"}
# Las clases que el mapa DIBUJA como calle (la consulta "calles" de
# osm_calles.py). Una rampa solo puede ir sobre una de estas: por una vía de
# servicio, un camino de terracería o un carril de autobús, que Ciudad 3D no
# pinta, el terraplén quedaba como una tira que no lleva a ningún lado.
CLASES_CALLE = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
                "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
ENLACES = {"motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}

GALIBO_VIAL_M = 5.5
GALIBO_AGUA_M = 2.0
# Sobre mar abierto (el muelle de Progreso, la carretera al puerto): lanchas
# y oleaje de norte.
GALIBO_MAR_M = 4.0
GALIBO_BAJO_M = 1.2
PENDIENTE_MAXIMA = 0.10
LOSA_M = 0.25
T_REACCION_S = 2.5
# Altura a la que un andador de madera va sobre el manglar o la ciénaga.
ALTURA_ANDADOR_M = 0.9
# Piso del paso peatonal: gálibo + la cuerda inferior de la armadura.
PISO_PEATONAL_M = GALIBO_VIAL_M + 0.6
# Viaducto del Tren Maya: gálibo + trabe cajón de 2.2 m + balasto.
RASANTE_TREN_M = GALIBO_VIAL_M + 2.5

CLARO_M = {"paso": 30.0, "viaducto": 32.0, "agua": 20.0, "bajo": 12.0,
           "peatonal": 45.0, "ferroviario": 32.0, "andador": 3.0}

# Coeficiente de fricción longitudinal por velocidad (pavimento mojado),
# interpolado — el mismo orden que las tablas de la SICT/AASHTO.
_FRICCION = [(30, 0.40), (50, 0.35), (70, 0.31), (90, 0.30), (110, 0.29)]
_VELOCIDAD_POR_VIA = {"motorway": 110, "trunk": 90, "primary": 70, "secondary": 60, "tertiary": 50}


def _interp(tabla, x):
    if x <= tabla[0][0]:
        return tabla[0][1]
    for (x0, y0), (x1, y1) in zip(tabla, tabla[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return tabla[-1][1]


def distancia_parada(v_kmh: float, pendiente: float = 0.0) -> float:
    """Db = 0.278·V·t_r + V² / (254·(f + A)), en metros. `pendiente` decimal,
    positiva de subida."""
    f = _interp(_FRICCION, v_kmh)
    return 0.278 * v_kmh * T_REACCION_S + v_kmh ** 2 / (254 * max(0.05, f + pendiente))


def longitud_cresta(a_pct: float, db: float) -> float:
    """Curva vertical en cresta que deja ver un obstáculo a `db` (AASHTO, ojo
    a 1.08 m y objeto a 0.60 m → 658)."""
    if a_pct <= 0:
        return 0.0
    l = a_pct * db ** 2 / 658
    return l if l >= db else max(0.0, 2 * db - 658 / a_pct)


def longitud_columpio(a_pct: float, db: float) -> float:
    """Curva en columpio por alcance de los faros (AASHTO)."""
    if a_pct <= 0:
        return 0.0
    l = a_pct * db ** 2 / (120 + 3.5 * db)
    return l if l >= db else max(0.0, 2 * db - (120 + 3.5 * db) / a_pct)


def cota_curva_vertical(y_pcv: float, i1: float, i2: float, l: float, x: float) -> float:
    """Y = Y_PCV + i1·x + (i2 − i1)/(2L)·x²."""
    return y_pcv + i1 * x + (i2 - i1) / (2 * l) * x * x


def peralte_trabe(claro: float) -> float:
    return min(1.8, max(0.9, claro / 18))


def perfil(pvis, medias):
    """Rasante por PIV con curvas parabólicas. `pvis` [(x, y)] ordenados,
    `medias[k]` la media longitud de la curva en el PIV k (0 en los extremos).
    Devuelve y(x)."""
    pend = [(y1 - y0) / (x1 - x0) if x1 > x0 else 0.0
            for (x0, y0), (x1, y1) in zip(pvis, pvis[1:])]

    def y(x):
        for k in range(1, len(pvis) - 1):
            xk, yk = pvis[k]
            l = medias[k]
            if l > 0 and xk - l <= x <= xk + l:
                i1, i2 = pend[k - 1], pend[k]
                return cota_curva_vertical(yk - i1 * l, i1, i2, 2 * l, x - (xk - l))
        if x <= pvis[0][0]:
            return pvis[0][1]
        for k in range(len(pvis) - 1):
            if x <= pvis[k + 1][0]:
                return pvis[k][1] + pend[k] * (x - pvis[k][0])
        return pvis[-1][1]
    return y


def _numero(v):
    try:
        return float(str(v).split()[0].replace(",", "."))
    except (ValueError, IndexError):
        return None


def ancho_via(tags: dict, tipo: str) -> float:
    w = _numero(tags.get("width"))
    if w and 1 <= w <= 40:
        return w
    if tipo == "peatonal":
        return 3.0
    if tipo == "andador":
        return 2.0
    if tipo == "ferroviario":
        return 6.0
    carriles = _numero(tags.get("lanes"))
    if carriles:
        return carriles * 3.5 + 1.4  # parapetos y acotamiento
    return {"motorway": 11.5, "trunk": 11.5, "primary": 10.0, "secondary": 8.5,
            "tertiary": 8.0}.get(tags.get("highway"), 6.5 if tags.get("highway") in ENLACES else 7.0)


def ancho_calzada(tags: dict) -> float:
    """Ancho de rodamiento de la vía que pasa DEBAJO (sin los parapetos que
    `ancho_via` suma a un tablero)."""
    carriles = _numero(tags.get("lanes"))
    if carriles:
        return carriles * 3.5
    w = _numero(tags.get("width"))
    if w and 1 <= w <= 40:
        return w
    return ancho_via({"highway": tags.get("highway")}, "paso")


def velocidad(tags: dict) -> float:
    v = _numero(tags.get("maxspeed"))
    if v and 10 <= v <= 130:
        return v
    return _VELOCIDAD_POR_VIA.get(tags.get("highway"), 40)


# ── Encadenado: un puente partido en varios ways de OSM es UNA estructura ──

def _familia(tags):
    # `railway=abandoned` sobre una calle (la vía vieja que hoy es asfalto,
    # "Calle 24" en Mérida) es una calle, no un viaducto.
    if tags.get("railway") in ("rail", "light_rail") and "highway" not in tags:
        return "tren"
    return "peaton" if tags.get("highway") in PEATONALES else "vial"


HUECO_MAXIMO_M = 150.0


def huecos_entre_puentes(puentes: list, elementos: list) -> list:
    """Tramos cortos que OSM no marca como puente pero unen dos puentes de la
    misma vía siguiendo derecho (la carretera al puerto de Progreso viene en
    tres puentes separados sobre la glorieta). Sin esto cada pedazo bajaba a
    tierra por su lado y la rampa cruzaba la glorieta a media altura. Se
    devuelven como puentes con las etiquetas del vecino."""
    extremos = {}
    for w in puentes:
        if _familia(w["tags"]) != "vial":
            continue
        for n in (w["nodes"][0], w["nodes"][-1]):
            extremos.setdefault(n, []).append(w)
    out = []
    for w in elementos:
        t = w.get("tags", {})
        if "highway" not in t or t.get("bridge") not in (None, "no") or t.get("highway") in PEATONALES:
            continue
        a, b = w["nodes"][0], w["nodes"][-1]
        if a not in extremos or b not in extremos:
            continue
        g = _utm([(p["lon"], p["lat"]) for p in w["geometry"]])
        if len(g) < 2 or _largo(g) > HUECO_MAXIMO_M:
            continue
        # Sigue derecho respecto a los dos puentes que une.
        pa, pb = extremos[a][0], extremos[b][0]
        if pa is pb:
            continue

        def direccion_puente(p, nodo):
            gp = _utm([(q["lon"], q["lat"]) for q in p["geometry"]])
            return (gp[-1][0] - gp[-2][0], gp[-1][1] - gp[-2][1]) if p["nodes"][-1] == nodo else (gp[0][0] - gp[1][0], gp[0][1] - gp[1][1])
        sale_a = (g[1][0] - g[0][0], g[1][1] - g[0][1])
        entra_b = (g[-1][0] - g[-2][0], g[-1][1] - g[-2][1])
        dir_b = direccion_puente(pb, b)
        if _angulo(direccion_puente(pa, a), sale_a) > math.radians(35) or _angulo(entra_b, (-dir_b[0], -dir_b[1])) > math.radians(35):
            continue
        out.append({**w, "tags": {**pa["tags"], **{k: v for k, v in t.items() if k in ("highway", "name", "lanes", "width")}, "bridge": "yes"}})
    return out


def encadenar(puentes: list) -> list:
    """Une ways de puente consecutivos (comparten extremo, misma familia y
    capa, sin bifurcación) en una lista de cadenas [(way, invertido)]."""
    por_extremo = {}
    for w in puentes:
        for n in (w["nodes"][0], w["nodes"][-1]):
            por_extremo.setdefault(n, []).append(w)
    usados = set()
    cadenas = []

    def rumbo(w, nodo, saliendo):
        g = w["geometry"]
        a, b = (g[0], g[1]) if w["nodes"][0] == nodo else (g[-1], g[-2])
        if not saliendo:
            a, b = b, a
        k = math.cos(math.radians(a["lat"]))
        return ((b["lon"] - a["lon"]) * k, b["lat"] - a["lat"])

    def siguiente(w, nodo):
        cand = [o for o in por_extremo.get(nodo, []) if o is not w and o["id"] not in usados]
        if len(por_extremo.get(nodo, [])) != 2 or len(cand) != 1 or _familia(cand[0]["tags"]) != _familia(w["tags"]):
            return None
        # De otra capa solo si sigue derecho: el tramo central de la carretera
        # al puerto de Progreso va en `layer=2` (salta el otro puente de la
        # glorieta) y es el MISMO viaducto; un enlace que se abre de lado no.
        if cand[0]["tags"].get("layer", "1") != w["tags"].get("layer", "1") \
                and _angulo(rumbo(w, nodo, False), rumbo(cand[0], nodo, True)) > math.radians(35):
            return None
        return cand[0]

    for w in puentes:
        if w["id"] in usados:
            continue
        usados.add(w["id"])
        cadena = [(w, False)]
        # hacia adelante
        actual, nodo = w, w["nodes"][-1]
        while (o := siguiente(actual, nodo)) is not None:
            usados.add(o["id"])
            inv = o["nodes"][-1] == nodo
            cadena.append((o, inv))
            actual, nodo = o, (o["nodes"][0] if inv else o["nodes"][-1])
        # hacia atrás
        actual, nodo = w, w["nodes"][0]
        while (o := siguiente(actual, nodo)) is not None:
            usados.add(o["id"])
            inv = o["nodes"][0] == nodo
            cadena.insert(0, (o, inv))
            actual, nodo = o, (o["nodes"][-1] if inv else o["nodes"][0])
        cadenas.append(cadena)
    return cadenas


def _capa(tags):
    try:
        return max(1, int(str(tags.get("layer", "1")).split(";")[0]))
    except ValueError:
        return 1


def _coords_cadena(cadena):
    """Coordenadas y nodos de la cadena, y dónde empieza cada way (índice de
    vértice) con su capa."""
    pts, nodos, tramos = [], [], []
    for w, inv in cadena:
        tramos.append((max(0, len(pts) - 1), _capa(w["tags"])))
        g = [(p["lon"], p["lat"]) for p in w["geometry"]]
        ns = list(w["nodes"])
        if inv:
            g.reverse()
            ns.reverse()
        if pts:
            g, ns = g[1:], ns[1:]
        pts += g
        nodos += ns
    return pts, nodos, tramos


# ── Geometría en metros ─────────────────────────────────────────────────────

def _utm(pts):
    return [_A_UTM.transform(x, y) for x, y in pts]


def _largo(pts):
    return sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))


def _punto_en(pts, s):
    """Punto a distancia `s` sobre la polilínea (fuera de rango, la
    prolongación recta del tramo extremo)."""
    if s <= 0:
        (x0, y0), (x1, y1) = pts[0], pts[1]
        d = math.dist(pts[0], pts[1]) or 1
        return (x0 + (x0 - x1) / d * -s, y0 + (y0 - y1) / d * -s)
    acum = 0.0
    for a, b in zip(pts, pts[1:]):
        d = math.dist(a, b)
        if acum + d >= s and d > 0:
            t = (s - acum) / d
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        acum += d
    (x0, y0), (x1, y1) = pts[-2], pts[-1]
    d = math.dist(pts[-2], pts[-1]) or 1
    extra = s - acum
    return (x1 + (x1 - x0) / d * extra, y1 + (y1 - y0) / d * extra)


def _angulo(u, v):
    nu, nv = math.hypot(*u), math.hypot(*v)
    if nu == 0 or nv == 0:
        return math.pi
    c = max(-1.0, min(1.0, (u[0] * v[0] + u[1] * v[1]) / (nu * nv)))
    return math.acos(c)


def rampa(extremo_nodo, extremo_pt, direccion, largo, vias_por_nodo, geom_utm, nodos_con_via=None, cruces_a_pasar=0):
    """Polilínea (UTM) que sale del extremo del puente siguiendo la vía con
    la que empalma, hasta `largo` metros o hasta donde esa vía deje de seguir
    (gira más de 75°, se acaba). NUNCA sigue recta por donde no hay vía: eso
    dejaba terraplenes cruzando glorietas y "puentes que no llevan a ningún
    lugar" (reportado con capturas de la salida de Progreso). Solo un extremo
    sin ninguna vía en OSM (dato cortado) se prolonga recto.

    Y se DETIENE en la primera intersección: una rampa es un terraplén, y un
    cruce a nivel no puede quedar a media altura. Pasaba en el viaducto nuevo
    de la Calle 80 de Progreso: su rampa de 148 m pasaba por encima del cruce
    con la Calle 21 a ~0.6 m, un escalón en medio de la calle (reportado con
    captura: "hay un error con el puente y ese cruzamiento"). Si lo que queda
    no alcanza, quien llama la empina (hasta PENDIENTE_MAXIMA), y si ni así,
    la vuelve a pedir pasando un cruce más (`cruces_a_pasar`): el terraplén
    cierra esa calle y sigue hasta el siguiente, que es lo que hace un acceso
    real cuando no cabe (y lo que evita un muro de varios metros en medio del
    cruce). Solo se pasan los cruces imprescindibles."""
    pts = [extremo_pt]
    nodo, dir_actual, recorrido = extremo_nodo, direccion, 0.0
    por_pasar = cruces_a_pasar
    vistos = set()
    for _ in range(6):
        mejor = None
        for w in vias_por_nodo.get(nodo, []):
            if w["id"] in vistos:
                continue
            ns, g = w["nodes"], geom_utm[w["id"]]
            i = ns.index(nodo)
            for seq, nseq in ((g[i:], ns[i:]), (g[:i + 1][::-1], ns[:i + 1][::-1])):
                if len(seq) < 2:
                    continue
                ang = _angulo(dir_actual, (seq[1][0] - seq[0][0], seq[1][1] - seq[0][1]))
                if ang < math.radians(75) and (mejor is None or ang < mejor[0]):
                    mejor = (ang, w, seq, nseq)
        if mejor is None:
            break
        _, w, seq, nseq = mejor
        vistos.add(w["id"])
        for k, (a, b) in enumerate(zip(seq, seq[1:])):
            d = math.dist(a, b)
            if recorrido + d >= largo:
                t = (largo - recorrido) / d if d else 0
                pts.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
                return pts
            pts.append(b)
            recorrido += d
            # ¿Cruce? Otra calle en un nodo intermedio de esta vía, o dos o
            # más donde esta se acaba (si es UNA, es la misma calle partida en
            # dos tramos de OSM y la rampa sigue por ella).
            otras = [v for v in vias_por_nodo.get(nseq[k + 1], []) if v["id"] != w["id"]]
            if len(otras) >= 2 or (otras and k + 1 < len(nseq) - 1):
                if por_pasar == 0:
                    return pts
                por_pasar -= 1
        dir_actual = (seq[-1][0] - seq[-2][0], seq[-1][1] - seq[-2][1])
        nodo = nseq[-1]
    con_via = extremo_nodo in nodos_con_via if nodos_con_via is not None else bool(vias_por_nodo.get(extremo_nodo))
    if recorrido < largo and not con_via:
        d = math.hypot(*dir_actual) or 1
        x, y = pts[-1]
        falta = largo - recorrido
        pts.append((x + dir_actual[0] / d * falta, y + dir_actual[1] / d * falta))
    return pts if len(pts) >= 2 else []


# ── Cruces y pilas ──────────────────────────────────────────────────────────

def cruces(linea: LineString, vias, arbol, nodos_propios) -> list:
    """[(s, semiocupado)] donde el puente pasa sobre otra vía: `s` a lo largo
    del puente y `semiocupado` la mitad del tramo de puente que ocupa esa vía
    (su ancho entre el seno del ángulo de cruce, más 1.5 m de resguardo)."""
    out = []
    for i in arbol.query(linea):
        w, g = vias[i]
        if nodos_propios & set(w["nodes"]):
            continue
        x = linea.intersection(g)
        if x.is_empty:
            continue
        puntos = [x] if x.geom_type == "Point" else [p for p in getattr(x, "geoms", []) if p.geom_type == "Point"]
        ancho = 5.0 if "railway" in w["tags"] else ancho_calzada(w["tags"])
        for p in puntos:
            s = linea.project(p)
            a, b = linea.interpolate(max(0, s - 1)), linea.interpolate(min(linea.length, s + 1))
            gp = g.project(p)
            c, d = g.interpolate(max(0, gp - 1)), g.interpolate(min(g.length, gp + 1))
            ang = _angulo((b.x - a.x, b.y - a.y), (d.x - c.x, d.y - c.y))
            seno = max(0.35, abs(math.sin(ang)))
            out.append((s, (ancho / 2 + 1.5) / seno))
    return sorted(out)


def colocar_pilas(largo: float, claro: float, ocupados: list, resguardo_extremo: float = 4.0) -> list:
    """Posiciones de pila a lo largo del puente: repartidas al claro de
    diseño, fuera de cualquier vía de abajo (se corren al borde más cercano)
    y con una pila a cada lado de cada vía cruzada."""
    if largo <= 2 * resguardo_extremo:
        return []
    n = max(1, round(largo / claro))
    cand = [largo * k / n for k in range(1, n)]
    for s, semi in ocupados:
        cand += [s - semi, s + semi]

    def libre(p):
        return all(abs(p - s) >= semi for s, semi in ocupados)

    ajustadas = []
    for p in cand:
        if not libre(p):
            s, semi = min(ocupados, key=lambda o: abs(p - o[0]))
            p = s - semi if p < s else s + semi
            if not libre(p - 0.01) and not libre(p + 0.01):
                continue
        if resguardo_extremo <= p <= largo - resguardo_extremo:
            ajustadas.append(p)
    ajustadas.sort()
    out = []
    for p in ajustadas:
        if not out or p - out[-1] >= 6.0:
            out.append(p)
    return out


# ── Tipo y rasante ──────────────────────────────────────────────────────────

def clasificar(tags: dict, largo: float, n_cruces: int, sobre_agua: bool) -> str:
    fam = _familia(tags)
    if fam == "tren":
        return "ferroviario"
    if fam == "peaton":
        return "peatonal" if n_cruces and largo <= 150 else "andador"
    if n_cruces:
        return "paso"
    if tags.get("bridge") == "viaduct":
        return "viaducto"
    return "agua" if sobre_agua else "bajo"


def rasante_tipo(tipo: str, claro: float, sobre_mar: bool = False) -> float:
    trabe = peralte_trabe(claro)
    return {
        "paso": GALIBO_VIAL_M + trabe + LOSA_M,
        "viaducto": GALIBO_VIAL_M + trabe + LOSA_M,
        "agua": (GALIBO_MAR_M if sobre_mar else GALIBO_AGUA_M) + trabe + LOSA_M,
        "bajo": GALIBO_BAJO_M + trabe + LOSA_M,
        "peatonal": PISO_PEATONAL_M,
        "ferroviario": RASANTE_TREN_M,
        "andador": ALTURA_ANDADOR_M,
    }[tipo]


def alineamiento(mesetas, pendiente, v_kmh):
    """PIV y medias curvas de la rasante que sostiene cada meseta
    [(a, b, altura)] y baja a tierra a la pendiente de diseño.

    La tangente es la ENVOLVENTE de las mesetas: y(x) = máx(0, h − i·d), con d
    la distancia a cada meseta. Así dos mesetas a distinta altura (un tramo en
    `layer=2` saltando otro puente) se unen con la misma pendiente, y lo que no
    alcanza a subir de una a otra se queda arriba. En cada quiebre va una curva
    vertical parabólica, cresta o columpio según el cambio de pendiente, con la
    longitud que pide la distancia de parada y sin pisar las tangentes vecinas.
    """
    candidatos = set()
    for a, b, h in mesetas:
        candidatos.update((a, b, a - h / pendiente, b + h / pendiente))
    for a1, b1, h1 in mesetas:
        for a2, b2, h2 in mesetas:
            if b1 < a2:  # dos conos que se cruzan entre las mesetas
                candidatos.add((h1 - h2 + pendiente * (b1 + a2)) / (2 * pendiente))

    def envolvente(x):
        return max(0.0, max(h - pendiente * max(0.0, a - x, x - b) for a, b, h in mesetas))

    xs = sorted(candidatos)
    pvis = [(xs[0] - 1.0, 0.0)] + [(x, envolvente(x)) for x in xs] + [(xs[-1] + 1.0, 0.0)]
    # Sin vértices alineados: solo los quiebres de verdad.
    limpios = [pvis[0]]
    for k in range(1, len(pvis) - 1):
        (x0, y0), (x1, y1), (x2, y2) = limpios[-1], pvis[k], pvis[k + 1]
        if x1 - x0 < 1e-6:
            continue
        if abs((y1 - y0) / (x1 - x0) - (y2 - y1) / max(1e-6, x2 - x1)) > 1e-6:
            limpios.append(pvis[k])
    limpios.append(pvis[-1])
    db = distancia_parada(v_kmh)
    medias = [0.0] * len(limpios)
    for k in range(1, len(limpios) - 1):
        (x0, y0), (x1, y1), (x2, y2) = limpios[k - 1], limpios[k], limpios[k + 1]
        i1, i2 = (y1 - y0) / (x1 - x0), (y2 - y1) / (x2 - x1)
        a_pct = abs(i2 - i1) * 100
        largo_curva = longitud_cresta(a_pct, db) if i2 < i1 else longitud_columpio(a_pct, db)
        medias[k] = min(largo_curva / 2, 0.45 * (x1 - x0), 0.45 * (x2 - x1))
    return limpios, medias


# ── Correcciones a OSM, por id de vía ───────────────────────────────────
# Lo que OSM no trae y se midió aparte. El Andador Turístico de Progreso (el
# paso de madera que cruza bajo el muelle de altura) no tiene `width` y salía
# con los 2 m de un andador; sobre la foto de satélite (Esri z18) mide 7-9 m
# (reportado: "sigo sin ver bien ese paso de madera").
CORRECCIONES_OSM = {
    1331678692: {"width": "8"},
}


def construir(osm_json: dict, agua_geojson: dict | None = None, oceano_geojson: dict | None = None) -> dict:
    elementos = [e for e in osm_json.get("elements", []) if e.get("type") == "way" and "geometry" in e]
    for e in elementos:
        if e["id"] in CORRECCIONES_OSM:
            e["tags"] = {**e.get("tags", {}), **CORRECCIONES_OSM[e["id"]]}

    def es_puente(t):
        return t.get("bridge") not in (None, "no") and ("highway" in t or "railway" in t)

    puentes = [w for w in elementos if es_puente(w.get("tags", {}))]
    puentes += huecos_entre_puentes(puentes, elementos)
    vias = [w for w in elementos if not es_puente(w.get("tags", {}))
            and ("highway" in w.get("tags", {}) or w.get("tags", {}).get("railway") in ("rail", "light_rail"))]

    geom_utm = {w["id"]: _utm([(p["lon"], p["lat"]) for p in w["geometry"]]) for w in vias}
    # Cualquier vía, se dibuje o no: un extremo que empalma con una vía de
    # servicio NO está "cortado" y no se prolonga recto.
    nodos_con_via = {n for w in vias for n in w["nodes"]}
    vias_por_nodo = {}
    for w in vias:
        hw = w["tags"].get("highway")
        if hw is not None and hw not in CLASES_CALLE:
            continue
        for n in w["nodes"]:
            vias_por_nodo.setdefault(n, []).append(w)
    debajo = [(w, LineString(geom_utm[w["id"]])) for w in vias
              if w["tags"].get("highway") not in PEATONALES
              and str(w["tags"].get("layer", "0")).lstrip("-").isdigit()
              and int(w["tags"].get("layer", "0")) <= 0 and len(geom_utm[w["id"]]) >= 2]
    arbol_vias = STRtree([g for _, g in debajo])

    aguas, es_mar = [], []
    for gj, mar in ((agua_geojson, False), (oceano_geojson, True)):
        for f in (gj or {}).get("features", []):
            g = transform(_A_UTM.transform, shape(f["geometry"]))
            aguas.append(g if g.geom_type == "LineString" else g.buffer(0))
            es_mar.append(mar)
    arbol_agua = STRtree(aguas) if aguas else None

    def en_mar(pt):
        # Solo el mar: la ciénaga y las lagunas (agua.geojson) cubren tierra
        # firme alrededor de Progreso, y con ellas los accesos a los puentes
        # se quedaban sin rampa, cortados a 7 m de altura.
        if arbol_agua is None:
            return False
        p = Point(pt)
        return any(es_mar[i] and aguas[i].contains(p) for i in arbol_agua.query(p))

    # Un extremo que cae SOBRE otra estructura (el enlace del Libramiento
    # Progreso–Chicxulub nace a media losa del puente principal) no baja a
    # tierra: arranca a la cota de esa estructura. Antes, como ese nodo no toca
    # ninguna vía, la rampa se prolongaba recta desde el suelo — un tablero
    # que no llevaba a nada, directo al manglar (reportado con capturas; 28
    # extremos así en la península). Dos pasadas: la primera da la cota de
    # cada estructura en sus nodos, la segunda rehace las que empalman.
    # ponytail: una estructura que empalma con otra que a su vez empalma toma
    # la cota de primera pasada de su vecina; iterar si aparecen cadenas así.
    cadenas = encadenar(puentes)
    nodos_de = [_coords_cadena(c)[1] for c in cadenas]
    cadenas_por_nodo = {}
    for ic, ns in enumerate(nodos_de):
        for n in ns:
            cadenas_por_nodo.setdefault(n, set()).add(ic)
    empalmes = {ic for ic, ns in enumerate(nodos_de)
                if len(ns) >= 2 and (cadenas_por_nodo[ns[0]] - {ic} or cadenas_por_nodo[ns[-1]] - {ic})}
    cota_en_nodo = {}  # (cadena, nodo) -> altura de la rasante

    def estructura(ic, cadena, pasada):
        lonlat, nodos, tramos_capa = _coords_cadena(cadena)
        tags = cadena[0][0]["tags"]
        pts = _utm(lonlat)
        largo = _largo(pts)
        if len(pts) < 2 or largo < 3:
            return None
        linea = LineString(pts)
        cr = cruces(linea, debajo, arbol_vias, set(nodos))
        tramos_agua = []
        sobre_mar = False
        if arbol_agua is not None:
            for i in arbol_agua.query(linea):
                x = linea.intersection(aguas[i]) if aguas[i].geom_type != "LineString" else None
                if x is not None and not x.is_empty:
                    for parte in getattr(x, "geoms", [x]):
                        if parte.length > 0:
                            s = sorted(linea.project(Point(c)) for c in parte.coords)
                            tramos_agua.append((s[0], s[-1]))
                            sobre_mar = sobre_mar or es_mar[i]
                elif aguas[i].geom_type == "LineString" and linea.intersects(aguas[i]):
                    s = linea.project(linea.intersection(aguas[i]).representative_point())
                    tramos_agua.append((s - 3, s + 3))
        tipo = clasificar(tags, largo, len(cr), bool(tramos_agua))
        claro = CLARO_M[tipo]
        h = rasante_tipo(tipo, claro, sobre_mar)
        ancho = ancho_via(tags, tipo)

        # Pilas de la estructura (andador: postes regulares en el frontend).
        if tipo == "peatonal":
            # La armadura salva el cruce entero; pila central solo si hay
            # camellón (dos calzadas con hueco entre ellas).
            libres = []
            for (s0, m0), (s1, m1) in zip(cr, cr[1:]):
                if (s1 - m1) - (s0 + m0) >= 1.0:
                    libres.append(((s0 + m0) + (s1 - m1)) / 2)
            pilas = [min(libres, key=lambda p: abs(p - largo / 2))] if libres and largo > 30 else []
        elif tipo == "andador":
            pilas = []
        else:
            pilas = colocar_pilas(largo, claro, cr)

        # Cota de las estructuras vecinas en cada extremo (segunda pasada).
        def cota_vecina(nodo):
            hs = [cota_en_nodo[(o, nodo)] for o in cadenas_por_nodo.get(nodo, ()) if o != ic and (o, nodo) in cota_en_nodo]
            return max(hs) if pasada == 1 and hs else 0.0
        union0, union1 = cota_vecina(nodos[0]), cota_vecina(nodos[-1])

        # Rasante.
        rampas = ([], [])
        if tipo in ("paso", "viaducto", "agua", "bajo", "ferroviario"):
            if tipo == "paso" or (tipo == "ferroviario" and cr):
                margen = 5.0
                meseta = (max(0.0, cr[0][0] - cr[0][1] - margen), min(largo, cr[-1][0] + cr[-1][1] + margen))
            elif tipo == "agua":
                meseta = (max(0.0, min(t[0] for t in tramos_agua) - 3), min(largo, max(t[1] for t in tramos_agua) + 3))
            else:
                meseta = (0.0, largo)
            mesetas = [(meseta[0], meseta[1], h)]
            # Cada capa por encima de la más baja de la cadena salta otra
            # estructura: un gálibo completo más de altura en ese tramo.
            acum_v = [0.0]
            for a_, b_ in zip(pts, pts[1:]):
                acum_v.append(acum_v[-1] + math.dist(a_, b_))
            capa_min = min(c for _, c in tramos_capa)
            for k, (i0, capa_k) in enumerate(tramos_capa):
                if capa_k > capa_min:
                    i1 = tramos_capa[k + 1][0] if k + 1 < len(tramos_capa) else len(pts) - 1
                    alto_k = h + (capa_k - capa_min) * (GALIBO_VIAL_M + peralte_trabe(claro) + LOSA_M)
                    mesetas.append((acum_v[i0], acum_v[i1], alto_k))
            for x_union, h_union in ((0.0, union0), (largo, union1)):
                if h_union > 0:
                    mesetas.append((x_union, x_union, h_union))
            pendiente = 0.02 if tipo == "ferroviario" else (0.06 if tags.get("highway") in ENLACES else 0.05)
            dir0 = (pts[0][0] - pts[1][0], pts[0][1] - pts[1][1])
            dir1 = (pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1])
            # Un extremo en el MAR (la punta del muelle de Progreso) no baja a
            # ningún lado: la estructura termina ahí, a su rasante.
            # Lo mismo un extremo que empalma con otra estructura en alto.
            mar0, mar1 = en_mar(pts[0]) or union0 > 0, en_mar(pts[-1]) or union1 > 0
            pendiente_diseno = pendiente
            pasar = [0, 0]  # cruces que la rampa de cada punta tiene que pasar
            for _ in range(12):
                pvis, medias = alineamiento(mesetas, pendiente, velocidad(tags))
                antes = 0.0 if mar0 else max(0.0, -pvis[0][0])
                despues = 0.0 if mar1 else max(0.0, pvis[-1][0] - largo)
                r0 = rampa(nodos[0], pts[0], dir0, antes, vias_por_nodo, geom_utm, nodos_con_via, pasar[0]) if antes > 0 else []
                r1 = rampa(nodos[-1], pts[-1], dir1, despues, vias_por_nodo, geom_utm, nodos_con_via, pasar[1]) if despues > 0 else []
                cortas = [i for i, (n, r) in enumerate(((antes, r0), (despues, r1))) if n > 0 and _largo(r) < n * 0.98]
                if not cortas:
                    break
                if pendiente < PENDIENTE_MAXIMA:
                    # La vía con la que empalma no da para la rampa de diseño:
                    # se empina (hasta el 10 %, lo de un enlace urbano).
                    disponible = min(_largo((r0, r1)[i]) for i in cortas)
                    pendiente = min(PENDIENTE_MAXIMA, max(pendiente, max(m[2] for m in mesetas) / max(1.0, disponible * 0.8)))
                    continue
                # Ni al 10 %: si lo que la corta es un cruce, el terraplén lo
                # cierra y sigue hasta el siguiente, de vuelta a la pendiente de
                # diseño (antes que un muro a media calle). Si ya no hay más
                # vía (la rampa no creció al pasar un cruce más), acaba en muro
                # y el frontend lo cierra.
                sigue = False
                for i in cortas:
                    otra = rampa((nodos[0], nodos[-1])[i], (pts[0], pts[-1])[i], (dir0, dir1)[i], (antes, despues)[i],
                                 vias_por_nodo, geom_utm, nodos_con_via, pasar[i] + 1)
                    if _largo(otra) > _largo((r0, r1)[i]) + 0.5:
                        pasar[i] += 1
                        sigue = True
                if not sigue:
                    break
                pendiente = pendiente_diseno
            cota = perfil(pvis, medias)
            rampas = (r0, r1)
        else:
            cota = lambda x, _h=h: _h  # noqa: E731

        # Muestreo del eje: rampa 0 (invertida), estructura, rampa 1. Cada
        # 4 m, más los vértices reales y las pilas; luego se simplifica.
        muestras = []  # (x, (ux, uy), e)
        r0, r1 = rampas
        if r0:
            largo_r0 = _largo(r0)
            for s in _paso_muestreo(largo_r0):
                muestras.append((-s, _punto_en(r0, s), 0))
            muestras.reverse()
        acum = [0.0]
        for a, b in zip(pts, pts[1:]):
            acum.append(acum[-1] + math.dist(a, b))
        xs = sorted(set(acum) | set(_paso_muestreo(largo)) | set(pilas))
        # Por debajo de la trabe + losa + 1 m de pila ya no hay puente que
        # ver: es el terraplén de la rampa aunque OSM lo marque como puente.
        estructura_min = 0.0 if tipo in ("andador", "peatonal") else peralte_trabe(claro) + LOSA_M + 1.0
        for x in xs:
            e = 2 if any(abs(x - p) < 1e-6 for p in pilas) else 1
            if cota(x) < estructura_min:
                # Sigue siendo el way de OSM marcado como puente (la gaza de la
                # salida de Progreso baja a tierra dentro de su propio way): la
                # capa de calles no lo pinta, así que no es una rampa cualquiera.
                e = 3
            muestras.append((x, _punto_en(pts, x), e))
        if r1:
            for s in _paso_muestreo(_largo(r1))[1:]:
                muestras.append((largo + s, _punto_en(r1, s), 0))

        for x, n in zip(acum, nodos):
            cota_en_nodo[(ic, n)] = max(0.0, cota(x))
        eje = _simplificar([(x, p, max(0.0, cota(x)), e) for x, p, e in muestras])
        coords = []
        partes = []
        for _, (ux, uy), hh, e in eje:
            lon, lat = _A_WGS.transform(ux, uy)
            coords.append([round(lon, 7), round(lat, 7)])
            partes.append(f"{lon:.7f},{lat:.7f},{hh:.2f},{e}")
        return {
            "type": "Feature",
            "properties": {
                "id": cadena[0][0]["id"],
                "tipo": tipo,
                "name": tags.get("name", ""),
                "highway": tags.get("highway") or tags.get("railway") or "",
                "ancho": round(ancho, 1),
                "claro": claro,
                "trabe": round(peralte_trabe(claro), 2),
                "rasante": round(h, 2),
                "material": "madera" if tags.get("surface") == "wood" or tags.get("bridge") == "boardwalk" else "concreto",
                "eje": ";".join(partes),
            },
            "geometry": {"type": "LineString", "coordinates": coords},
        }

    por_cadena = {}
    for pasada in (0, 1):
        for ic, cadena in enumerate(cadenas):
            if pasada == 1 and ic not in empalmes:
                continue
            f = estructura(ic, cadena, pasada)
            if f is not None:
                por_cadena[ic] = f
    return {"type": "FeatureCollection",
            "features": [por_cadena[k] for k in sorted(por_cadena)] + muelles(elementos) + peatonales(elementos)}


# ── Muelles (man_made=pier) ─────────────────────────────────────────────
#
# Se pedían a Overpass y se TIRABAN: `construir` solo hace estructura con lo
# que tiene `bridge=*`. En Ciudad 3D no salía el muelle largo al oeste del
# puerto de Progreso (en OSM es un POLÍGONO, ~300 m mar adentro) ni los
# dedos de la marina de Yucalpetén (reportado con capturas: "no se ve en su
# forma ni en tamaño real a escala").
#
# Cada muelle sale como un POLÍGONO a escala —el contorno de OSM si es área,
# la línea con su ancho si no— con la cota de su tablero. El mapa lo levanta
# con `fill-extrusion` (MapView.jsx, 'ciudad3d-muelles'); la capa de puentes
# en Three.js lo ignora porque no trae `eje`.
TABLERO_MUELLE_M = 0.35   # espesor de la losa o del entablado


def ancho_muelle(tags: dict, largo: float) -> float:
    """El `width` de OSM, o uno por tamaño: los dedos de una marina son
    angostos (1.5 m), un muelle de playa ~2.5 m, uno largo 3.5 m."""
    w = _numero(tags.get("width"))
    if w and 0.8 <= w <= 30:
        return w
    if largo < 20:
        return 1.5
    return 2.5 if largo < 80 else 3.5


def cota_muelle(largo: float) -> float:
    """Altura del tablero sobre el agua: más alto el que se mete lejos al
    mar, por el oleaje."""
    return 1.2 if largo < 80 else 2.0


def muelles(elementos: list) -> list:
    out = []
    for w in elementos:
        t = w.get("tags", {})
        if t.get("man_made") != "pier":
            continue
        pts = _utm([(p["lon"], p["lat"]) for p in w["geometry"]])
        if len(pts) < 2:
            continue
        cerrado = len(pts) >= 4 and pts[0] == pts[-1]
        if cerrado and t.get("area") != "no":
            poly = Polygon(pts).buffer(0)
            # El largo de un área: el lado mayor de su rectángulo mínimo.
            r = poly.minimum_rotated_rectangle
            lados = list(r.exterior.coords) if r.geom_type == "Polygon" else []
            largo = max((math.dist(a, b) for a, b in zip(lados, lados[1:])), default=0.0)
        else:
            linea = LineString(pts)
            largo = linea.length
            poly = linea.buffer(ancho_muelle(t, largo) / 2, cap_style=2, join_style=2)
        if poly.is_empty or poly.area < 2:
            continue
        cota = cota_muelle(largo)
        geom = transform(lambda x, y, z=None: _A_WGS.transform(x, y), poly)
        out.append({
            "type": "Feature",
            "properties": {
                "id": w["id"],
                "tipo": "muelle",
                "name": t.get("name", ""),
                "material": "madera" if t.get("surface") == "wood" or t.get("material") == "wood" else "concreto",
                "cota_m": round(cota, 2),
                "base_m": round(cota - TABLERO_MUELLE_M, 2),
            },
            "geometry": mapping(geom),
        })
    return out


# ── Lo peatonal a ras de suelo: malecones, andadores, plazas ───────────
#
# Ciudad 3D solo traía calles de coches: el Malecón de Progreso, el brazo del
# Andador Turístico junto al puerto y las plataformas peatonales no salían,
# cuando el topográfico sí los enseña (reportado con capturas). Las vías con
# su ancho (o 4 m) y las áreas (`area=yes`) con su contorno. Los puentes
# peatonales siguen siendo estructura (arriba).
ANCHO_PEATONAL_M = 4.0


def peatonales(elementos: list) -> list:
    out = []
    for w in elementos:
        t = w.get("tags", {})
        if t.get("highway") != "pedestrian" or t.get("bridge") not in (None, "no"):
            continue
        pts = _utm([(p["lon"], p["lat"]) for p in w["geometry"]])
        if len(pts) < 2:
            continue
        props = {"id": w["id"], "name": t.get("name", ""), "superficie": t.get("surface", "")}
        if len(pts) >= 4 and pts[0] == pts[-1] and t.get("area") == "yes":
            poly = Polygon(pts).buffer(0)
            if poly.is_empty or poly.area < 4:
                continue
            geom = transform(lambda x, y, z=None: _A_WGS.transform(x, y), poly)
            out.append({"type": "Feature", "properties": {**props, "tipo": "plaza"}, "geometry": mapping(geom)})
        else:
            w_m = _numero(t.get("width"))
            out.append({"type": "Feature",
                        "properties": {**props, "tipo": "peatonal",
                                       "ancho": round(w_m if w_m and 1 <= w_m <= 40 else ANCHO_PEATONAL_M, 1)},
                        "geometry": {"type": "LineString",
                                     "coordinates": [[round(p["lon"], 7), round(p["lat"], 7)] for p in w["geometry"]]}})
    return out


def _paso_muestreo(largo, paso=4.0):
    n = max(1, math.ceil(largo / paso))
    return [largo * k / n for k in range(n + 1)]


def _simplificar(eje, tol_h=0.03, tol_plano=0.15):
    """Quita vértices alineados en planta y en cota, sin tocar pilas ni
    cambios de estructura a terraplén."""
    if len(eje) <= 2:
        return eje
    out = [eje[0]]
    for k in range(1, len(eje) - 1):
        x0, p0, h0, e0 = out[-1]
        x1, p1, h1, e1 = eje[k]
        x2, p2, h2, e2 = eje[k + 1]
        if e1 == 2 or e1 != e0 or e1 != e2:
            out.append(eje[k])
            continue
        t = (x1 - x0) / (x2 - x0) if x2 != x0 else 0
        h_lineal = h0 + (h2 - h0) * t
        px = (p0[0] + (p2[0] - p0[0]) * t, p0[1] + (p2[1] - p0[1]) * t)
        if abs(h1 - h_lineal) > tol_h or math.dist(px, p1) > tol_plano:
            out.append(eje[k])
    out.append(eje[-1])
    return out
