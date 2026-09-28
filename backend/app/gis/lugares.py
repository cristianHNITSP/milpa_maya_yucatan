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
"""
import math
import os
import threading
import unicodedata
from functools import lru_cache

from flask import current_app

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


def buscar(consulta, limite=10):
    """Con caché por consulta: se escribe letra a letra y se repite."""
    lugares = _lugares()
    return _buscar(normalizar(consulta), limite, id(lugares))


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
    return [{k: lg[k] for k in ("nombre", "clase", "municipio", "lng", "lat")} for *_, lg in puntuados[:limite]]
