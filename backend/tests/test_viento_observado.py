"""El viento medido: que se lea bien, porque ya se leyó mal una vez.

NOAA GSOD es la única fuente de INSTRUMENTO accesible para juzgar si el
viento modelado que entra en Penman-Monteith se parece al real. Y su
formato tiene dos trampas que ya se pisaron.
"""

import csv
import io

import pytest

from app.services.viento_observado import (
    AUSENTE,
    DIAS_MINIMOS,
    ESTACIONES,
    NUDO_A_MS,
    resumen_estacion,
)

# Una línea real de GSOD, con el nombre de estación que lleva coma dentro.
CABECERA = ('"STATION","DATE","LATITUDE","LONGITUDE","ELEVATION","NAME",'
            '"TEMP","TEMP_ATTRIBUTES","DEWP","DEWP_ATTRIBUTES","SLP",'
            '"SLP_ATTRIBUTES","STP","STP_ATTRIBUTES","VISIB",'
            '"VISIB_ATTRIBUTES","WDSP","WDSP_ATTRIBUTES","MXSPD","GUST"')
FILA = ('"76644099999","2020-01-01","20.936981","-89.657672","11.58",'
        '"LICENCIADO MANUEL CRESCENCIO REJON INT, MX","  77.5","24",'
        '"  71.1","24","1015.5"," 9","999.9"," 0","  6.6","24","  6.5","24",'
        '" 12.0","999.9"')


def test_el_nombre_con_coma_no_puede_desplazar_las_columnas():
    """LA trampa del formato, y ya cazada una vez en vivo.

    «LICENCIADO MANUEL CRESCENCIO REJON INT, MX» lleva una coma dentro de
    las comillas. Partiendo la línea por comas, todas las columnas que van
    detrás se corren una posición y `WDSP` acaba leyendo `MXSPD`: en vez
    de 6.5 nudos sale 12.0, o sea 6.3 m/s en vez de 3.3.

    Lo que hizo visible el error fue que el resultado daba 12.2 m/s
    CONSTANTES los doce meses — un viento de temporal, todo el año, en
    Mérida. Si el sesgo hubiera sido pequeño habría pasado por bueno.
    """
    fila = next(csv.DictReader(io.StringIO(f"{CABECERA}\n{FILA}")))

    assert float(fila["WDSP"]) == 6.5      # el viento medio
    assert float(fila["MXSPD"]) == 12.0    # la ráfaga máxima, que NO es

    # Y partiendo por comas a mano, esto es lo que salía:
    crudo = FILA.split(",")
    assert crudo[16].strip().strip('"') != "6.5"


def test_los_nudos_se_convierten_a_metros_por_segundo():
    """GSOD publica el viento en NUDOS. Penman-Monteith lo quiere en m/s.

    El factor es la definición del nudo (una milla náutica por hora), no
    una constante nuestra: 1852 m / 3600 s.
    """
    assert NUDO_A_MS == pytest.approx(1852 / 3600, abs=1e-6)
    # Los 6.5 nudos de la fila de arriba son 3.34 m/s, que es un viento
    # plausible en Mérida — no los 12 que daba el error de columnas.
    assert 6.5 * NUDO_A_MS == pytest.approx(3.34, abs=0.01)


def test_el_valor_de_ausencia_no_entra_como_dato():
    """999.9 es «no se midió», y como viento serían 514 m/s."""
    assert AUSENTE == 999.9
    assert AUSENTE * NUDO_A_MS > 500


def test_no_se_resume_una_estacion_con_cuatro_dias():
    """Una media de unos días sueltos no describe un clima.

    Sin este corte, una estación que solo reportó un verano entraría al
    promedio con el mismo peso que una con diez años completos.
    """
    assert resumen_estacion({1: [3.0] * 10}) is None
    assert resumen_estacion({m: [3.0] * 40 for m in range(1, 13)}) is not None
    assert DIAS_MINIMOS >= 365


def test_las_estaciones_declaradas_estan_en_la_peninsula():
    """Y con las coordenadas donde de verdad están.

    El identificador de GSOD no dice dónde está la estación; si uno se
    copia mal, la comparación cruzaría el viento medido de un sitio con el
    modelado de otro y el resultado parecería un error del modelo.
    """
    assert len(ESTACIONES) == 10
    for sid, nombre, lat, lon in ESTACIONES:
        assert len(sid) == 11 and sid.isdigit(), nombre
        assert 17.5 <= lat <= 21.8, nombre
        assert -92.5 <= lon <= -86.5, nombre
