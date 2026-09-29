"""Buscador local de lugares: pueblos, comisarías, localidades y colonias.

Reportado: "ese menú a veces tarda demasiado en buscar algo". Todo lo que no
fuera un municipio lo resolvía Photon, un servicio público externo que tarda
3-8.5 s por consulta (medido: "Kanasín" 8.6 s). Los nombres que más se buscan
—una comisaría, un pueblo, una colonia— ya están en el mapa: son los rótulos
(`31_rotulos.pmtiles`, los nodos `place=*` de OSM de todo el estado). Este
módulo los indexa una vez en memoria (0.1 s, ~3 500 lugares) y responde en
milisegundos; Photon queda para lo que no es un lugar poblado (un comercio,
una calle).

El índice se rehace solo si el archivo de rótulos cambia (fecha de
modificación). El dato es público: nombres de lugares del estado.

── Y los negocios del DENUE ──────────────────────────────────────────────

Reportado: "estoy buscando el negocio carwash anita y no sale, pero en mis
íconos sí". El ícono sale de nuestra tabla `gis.denue_negocio` (146 mil
negocios del INEGI); el buscador solo tenía rótulos y Photon. Ahora busca
también ahí, ANTES que Photon: lo nuestro para ubicar, lo externo de
respaldo. Nombre sin acentos ni espacios ("carwash" encuentra "CAR WASH")
y cada palabra de la consulta tiene que estar en el nombre, en cualquier
orden. Entre muchos iguales ("oxxo"), primero el más cercano a lo que se
mira (`cerca`).

En memoria y no con ILIKE: medido, un LIKE sin índice sobre la tabla tarda
~210 ms por tecla; aquí 10-30 ms, y el índice se rehace cada 6 h.
"""
import math
import os
import threading
import time
import unicodedata
from functools import lru_cache

from flask import current_app
from sqlalchemy import text

from app import db

from app.gis.pmtiles_lector import PMTiles, rasgos_mvt

# Recuadro del estado y el nivel al que se leen los rótulos: a z12 están
# todos los nodos (medido: los mismos 3 525 que a z15, en 626 teselas).
BBOX = (-90.9, 19.2, -87.0, 22.1)
NIVEL = 12
# Qué tan "importante" es un lugar al desempatar: una ciudad antes que una
# casa aislada con el mismo nombre.
RANGO_CLASE = {"city": 0, "town": 1, "village": 2, "suburb": 3, "hamlet": 4, "locality": 5,
               "neighbourhood": 6, "quarter": 6, "farm": 7, "isolated_dwelling": 8, "isolated_building": 9}

_candado = threading.Lock()
_indice = {"mtime": None, "lugares": []}


def normalizar(texto):
    """Sin acentos, en minúsculas y con los espacios colapsados."""
    t = unicodedata.normalize("NFD", texto or "")
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return " ".join(t.lower().split())


def _levenshtein(a, b, tope):
    """Distancia de edición, o `tope + 1` en cuanto se sabe que la pasa: la
    fila entera por encima del tope ya no puede bajar. La mayoría de los
    3 500 nombres se descartan en las primeras letras (sin esto, 100-210 ms
    por consulta en Python puro)."""
    if abs(len(a) - len(b)) > tope:
        return tope + 1
    previa = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        actual = [i]
        for j, cb in enumerate(b, 1):
            actual.append(min(previa[j] + 1, actual[j - 1] + 1, previa[j - 1] + (ca != cb)))
        if min(actual) > tope:
            return tope + 1
        previa = actual
    return previa[-1]


def _tesela(lon, lat, z):
    n = 2 ** z
    r = math.radians(lat)
    return int((lon + 180) / 360 * n), int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)


def _construir(ruta):
    lector = PMTiles(ruta)
    x0, y0 = _tesela(BBOX[0], BBOX[3], NIVEL)
    x1, y1 = _tesela(BBOX[2], BBOX[1], NIVEL)
    n = 2 ** NIVEL
    vistos = {}
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            datos = lector.tesela(NIVEL, x, y)
            if not datos:
                continue
            for r in rasgos_mvt(datos):
                nombre = r["props"].get("name")
                if r["tipo"] != 1 or not nombre or not r["partes"]:
                    continue
                px, py = r["partes"][0][0]
                ext = r["extent"]
                lon = (x + px / ext) / n * 360 - 180
                lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / ext) / n))))
                # El mismo nodo aparece en las teselas vecinas (margen de tesela).
                clave = (nombre, round(lon, 4), round(lat, 4))
                if clave in vistos:
                    continue
                try:
                    poblacion = int(str(r["props"].get("population") or 0).replace(",", ""))
                except ValueError:
                    poblacion = 0
                clase = r["props"].get("place") or ""
                vistos[clave] = {
                    "nombre": nombre, "norm": normalizar(nombre), "clase": clase,
                    "municipio": r["props"].get("is_in:municipality") or None,
                    "lng": round(lon, 6), "lat": round(lat, 6),
                    "rango": RANGO_CLASE.get(clase, 10), "poblacion": poblacion,
                }
    return list(vistos.values())


def _lugares():
    ruta = os.path.join(current_app.config["RELIEVE_DATA_DIR"], "31_rotulos.pmtiles")
    try:
        mtime = os.stat(ruta).st_mtime
    except OSError:
        current_app.logger.error("lugares: falta %s; el buscador queda solo con municipios y Photon", ruta)
        return []
    with _candado:
        if _indice["mtime"] != mtime:
            _indice["lugares"] = _construir(ruta)
            _indice["mtime"] = mtime
        return _indice["lugares"]


def buscar(consulta, limite=10, cerca=None):
    """Lugares y negocios, mezclados por qué tan bien casan. Con caché por
    consulta: se escribe letra a letra y se repite."""
    q = normalizar(consulta)
    lugares = _lugares()
    puntuados = list(_buscar(q, limite, id(lugares)))
    puntuados += buscar_negocios(q, limite, cerca)
    # Estable: a igual puntuación, el lugar (ya ordenado por importancia)
    # antes que el negocio.
    puntuados.sort(key=lambda t: t[0])
    return [r for _, r in puntuados[:limite]]


@lru_cache(maxsize=512)
def _buscar(q, limite, _version):
    """Los lugares que mejor casan con `consulta`: exacto, empieza por, alguna
    palabra empieza por, contiene, y con erratas (hasta ~30 % del largo). A
    igual puntuación, primero el lugar más importante y el más poblado."""
    if len(q) < 2:
        return []
    tolerancia = max(1, round(len(q) * 0.3))
    letras_q = set(q)
    puntuados = []
    for lg in _indice["lugares"]:
        n = lg["norm"]
        if n == q:
            s = 0
        elif n.startswith(q):
            s = 0.5
        elif any(p.startswith(q) for p in n.split()):
            s = 0.8
        elif q in n:
            s = 1
        else:
            # La errata se mide contra el nombre entero y contra el tramo del
            # mismo largo que la consulta ("sierra papcal" → "sierra papacal").
            # Cota inferior barata y exacta: cada letra DISTINTA de la
            # consulta que falta en el nombre cuesta al menos una edición.
            if len(letras_q - set(n)) > tolerancia:
                continue
            d = min(_levenshtein(q, n, tolerancia), _levenshtein(q, n[:len(q) + 1], tolerancia))
            if d > tolerancia:
                continue
            s = 2 + d
        puntuados.append((s, lg["rango"], -lg["poblacion"], lg["nombre"], lg))
    puntuados.sort(key=lambda t: t[:4])
    return tuple((s, {k: lg[k] for k in ("nombre", "clase", "municipio", "lng", "lat")})
                 for s, *_, lg in puntuados[:limite])


# ── Negocios (gis.denue_negocio) ────────────────────────────────────────────

TTL_NEGOCIOS_S = 6 * 3600
_candado_negocios = threading.Lock()
_negocios_idx = {"cargado": None, "filas": []}


def _cargar_negocios():
    """(compacto, palabras, nombre, municipio, actividad, lng, lat) por negocio.
    ponytail: una copia por proceso de gunicorn (~20 MB); si la tabla crece
    mucho, índice trigram (pg_trgm) en la base en vez de esto."""
    filas = db.session.execute(text(
        "SELECT nombre, municipio, actividad, ST_X(punto), ST_Y(punto) FROM gis.denue_negocio"
    )).all()
    salida = []
    for nombre, municipio, actividad, lng, lat in filas:
        # El 95 % es ASCII puro: sin pasar por unicodedata (0.55 s → 0.1 s).
        n = " ".join(nombre.lower().split()) if nombre.isascii() else normalizar(nombre)
        salida.append((n.replace(" ", ""), tuple(n.split()), nombre, municipio, actividad,
                       round(lng, 6), round(lat, 6)))
    return salida


def _negocios():
    with _candado_negocios:
        cargado = _negocios_idx["cargado"]
        if cargado is None or time.monotonic() - cargado > TTL_NEGOCIOS_S:
            try:
                _negocios_idx["filas"] = _cargar_negocios()
            except Exception:  # noqa: BLE001 — sin la tabla, el buscador sigue con lugares y Photon
                current_app.logger.exception("lugares: no se pudo leer gis.denue_negocio")
                db.session.rollback()
            _negocios_idx["cargado"] = time.monotonic()
            _coincidencias.cache_clear()
        return _negocios_idx["filas"]


def calentar(app):
    """Arma los dos índices en segundo plano al arrancar cada proceso de
    gunicorn (ver run.py): si no, la primera búsqueda de cada uno tardaba
    2.5-3.3 s (medido) leyendo 146 mil negocios."""
    def _trabajo():
        with app.app_context():
            try:
                _lugares()
                _negocios()
            finally:
                db.session.remove()
    threading.Thread(target=_trabajo, name="calentar-buscador", daemon=True).start()


def _titulo(nombre):
    """El DENUE viene en MAYÚSCULAS; en la lista se lee mejor en tipo título."""
    return " ".join(p if len(p) <= 3 and "." in p else p.capitalize() for p in nombre.split())


@lru_cache(maxsize=256)
def _coincidencias(q):
    """(puntuación, fila) de los negocios cuyo nombre contiene TODAS las
    palabras de `q`. Puntuación en la misma escala que los lugares: exacto 0,
    empieza por 0.5, alguna palabra empieza por 0.8, contiene 1."""
    palabras = q.split()
    if len(q) < 3 or not palabras:
        return ()
    compacta = q.replace(" ", "")
    # La palabra más larga filtra primero: la más rara, menos candidatos.
    larga = max(palabras, key=len)
    candidatos = [f for f in _negocios_idx["filas"] if larga in f[0]]
    salida = []
    for f in candidatos:
        if not all(p in f[0] for p in palabras):
            continue
        if f[0] == compacta:
            s = 0
        elif f[0].startswith(compacta):
            s = 0.5
        elif any(w.startswith(palabras[0]) for w in f[1]):
            s = 0.8
        else:
            s = 1
        salida.append((s, f))
    return tuple(salida)


def buscar_negocios(q, limite=10, cerca=None):
    """[(puntuación, negocio)] para la consulta ya normalizada `q`."""
    _negocios()
    hallados = _coincidencias(q)
    if cerca:
        lng0, lat0 = cerca
        kx = math.cos(math.radians(lat0))
        clave = lambda t: (t[0], ((t[1][5] - lng0) * kx) ** 2 + (t[1][6] - lat0) ** 2)  # noqa: E731
    else:
        clave = lambda t: (t[0], t[1][2])  # noqa: E731
    return [(s, {"nombre": _titulo(f[2]), "clase": "negocio", "municipio": f[3],
                 "actividad": f[4], "lng": f[5], "lat": f[6]})
            for s, f in sorted(hallados, key=clave)[:limite]]
