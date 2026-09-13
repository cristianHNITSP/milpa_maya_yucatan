"""Viento MEDIDO, para poder juzgar el viento modelado.

NASA POWER y ERA5 discrepan un 52 % sobre Yucatán, y esa discrepancia
decide la ET0: cambiar solo el viento mueve la evapotranspiración anual un
8.5 %. Elegir entre las dos con un argumento —por bueno que sea— es elegir
sin medir.

NOAA GSOD (`Global Summary of the Day`) publica el viento medio diario de
las estaciones sinópticas, que son anemómetros reales a 10 m sobre terreno
abierto. Es la única fuente de INSTRUMENTO accesible para la península, y
convierte la decisión en una comprobación.

── Dos trampas del formato, las dos ya pisadas ─────────────────────────

1. El nombre de la estación lleva comas («... INT, MX»), así que partir la
   línea por comas desplaza todas las columnas siguientes y `WDSP` acaba
   leyendo `MXSPD`. Da 12 m/s constantes todo el año, que es lo bastante
   absurdo para notarse — pero solo si alguien mira. Se lee con
   `csv.DictReader`.
2. `WDSP` viene en NUDOS, no en m/s, y el valor de ausencia es 999.9.

── Lo que salió, sobre las 10 estaciones y 10 años ─────────────────────

                    sesgo   |error| medio
    TODAS   POWER  −11.6 %      27.1 %
            ERA5   +24.3 %      37.5 %

Leído así, POWER gana y el cambio a ERA5 de la versión 7 del método
estaría mal. Pero el promedio esconde dos poblaciones distintas:

    COSTERAS (5)      POWER   +5.0 %      11.4 %
                      ERA5   +15.9 %      17.6 %

    INTERIOR (5)      POWER  −28.2 %      42.8 %
                      ERA5   +32.6 %      57.4 %

Y dentro del interior hay dos estaciones que miden algo que no es el
viento de la región: Felipe Carrillo Puerto 1.03 m/s y Valladolid 1.69,
cuando Chichén Itzá —a 27 km de Valladolid— da 3.69 y Mérida 3.46. Son
aeródromos pequeños rodeados de selva, y lo que registran es el
resguardo de su propio claro. Justo el artefacto que este proyecto vino a
quitar: `WS2M` de NASA daba 0.01 m/s en Valladolid por la misma razón.

    INTERIOR sin las dos resguardadas (3)
                      POWER  −45.0 %      45.4 %
                      ERA5   −20.7 %      20.7 %

── La decisión, y por qué NO se corrige el sesgo ───────────────────────

Las parcelas de SIMDES son de interior agrícola. Entre las estaciones de
interior con exposición razonable, ERA5 acierta más del doble que POWER
(20.7 % contra 45.4 %), y el cambio de la versión 7 queda respaldado por
instrumento y no por argumento.

Pero ERA5 sigue leyendo un 20.7 % bajo, y ahí NO se aplica corrección.
Serían tres aeropuertos decidiendo un factor que subiría la ET0 otro 7-8 %
sobre los 106 municipios, y esas tres estaciones podrían tener su propio
sesgo de emplazamiento igual que las otras dos. Calibrar contra ellas
sería cambiar un supuesto por otro con más decimales.

Se deja medido y escrito. Cerrarlo pide un anemómetro en una parcela.
"""

import csv
import io
import logging
import statistics
from collections import defaultdict

import requests

logger = logging.getLogger(__name__)

URL_GSOD = "https://www.ncei.noaa.gov/data/global-summary-of-the-day/access"

NUDO_A_MS = 0.514444

# El valor de ausencia de GSOD para el viento.
AUSENTE = 999.9

# Estaciones activas de la península de Yucatán, del índice `isd-history`.
# (id, nombre, lat, lon)
ESTACIONES = (
    ("76593099999", "Progreso", 21.300, -89.650),
    ("76595099999", "Cancún", 21.037, -86.877),
    ("76644099999", "Mérida", 20.937, -89.658),
    ("76647099999", "Valladolid", 20.683, -88.200),
    ("76648099999", "Cozumel", 20.522, -86.926),
    ("76695099999", "Campeche", 19.817, -90.500),
    ("76698099999", "Felipe Carrillo Puerto", 19.567, -88.050),
    ("76749399999", "Ciudad del Carmen", 18.654, -91.799),
    ("76750099999", "Chetumal", 18.505, -88.327),
    ("76750199999", "Chichén Itzá", 20.641, -88.446),
)

# Con menos de esto la media mensual no describe un mes: describe unos
# cuantos días sueltos.
DIAS_MINIMOS = 400


def viento_diario_observado(
    estacion: str, anio_inicio: int, anio_fin: int, intentos: int = 3
) -> dict[int, list[float]]:
    """`{mes: [m/s de cada día]}` para una estación y un rango de años."""
    por_mes: dict[int, list[float]] = defaultdict(list)

    for anio in range(anio_inicio, anio_fin + 1):
        for intento in range(intentos):
            try:
                respuesta = requests.get(
                    f"{URL_GSOD}/{anio}/{estacion}.csv", timeout=90)
                if respuesta.status_code != 200:
                    break
                for fila in csv.DictReader(io.StringIO(respuesta.text)):
                    try:
                        nudos = float(fila["WDSP"])
                    except (TypeError, ValueError, KeyError):
                        continue
                    if nudos >= AUSENTE:
                        continue
                    por_mes[int(fila["DATE"][5:7])].append(nudos * NUDO_A_MS)
                break
            except Exception as exc:                       # noqa: BLE001
                if intento == intentos - 1:
                    logger.warning("GSOD %s/%s no se pudo leer: %s",
                                   estacion, anio, exc)
    return por_mes


def resumen_estacion(por_mes: dict[int, list[float]]) -> dict | None:
    """Media anual y por mes, o `None` si no hay días suficientes."""
    dias = sum(len(v) for v in por_mes.values())
    if dias < DIAS_MINIMOS:
        return None
    return {
        "dias": dias,
        "anual_ms": round(statistics.mean(
            [x for v in por_mes.values() for x in v]), 3),
        "por_mes_ms": {m: round(statistics.mean(v), 3)
                       for m, v in sorted(por_mes.items()) if v},
    }
