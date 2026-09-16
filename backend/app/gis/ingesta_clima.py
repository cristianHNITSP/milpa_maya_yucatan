"""De qué le pedimos el clima a NASA POWER y cómo se convierte en 12 filas.

Vive aparte de `app/tasks.py` porque es la parte que decide los NÚMEROS, y
eso tiene que poder probarse sin Celery, sin red y sin base de datos. La
tarea solo persiste lo que aquí se calcula.

── Por qué la vía diaria ───────────────────────────────────────────────

Se midieron las dos sobre Valladolid (10 años, 3 653 días, 0 descartados)
antes de tocar los 106 municipios:

    mes   climatology   daily     dif
      1      3.042      2.779    -8.7 %
      4      5.177      5.162    -0.3 %
      8      4.477      4.261    -4.8 %
    año   1463.6 mm   1429.2 mm  -2.4 %

O sea que la elección mueve poco el resultado —el argumento no es «da un
número mejor»— pero sí quita una ambigüedad que ya salió cara:

1. En `climatology`, `T2M_MAX` y `T2M_MIN` son EXTREMOS ABSOLUTOS del
   periodo, no las medias mensuales de máximas y mínimas que pide FAO-56.
   Comprobado: la fila `ANN` vale el máximo de los doce meses (40.43), no
   su promedio (37.16). En `daily`, la máxima de un día ES la máxima de
   ese día: no hay agregación que interpretar ni en la que confiar.
2. FAO-56 prefiere promediar ET0 DIARIAS a calcularla de medias
   mensuales, porque la ecuación no es lineal en T.
3. Produce mm/día de forma nativa, que es justo lo que la tabla guarda.
"""

import logging
import statistics
from collections import defaultdict

from app.data import dias_del_mes
from app.services.clima_era5 import ClienteERA5
from app.services.weather import NASAWeatherClient
from app.utils.penman import calcular_penman_mensual

logger = logging.getLogger(__name__)

# Ventana de la serie diaria. Diez años es el compromiso entre "describe
# el clima y no un año raro" y "no tan atrás como para arrastrar un clima
# que ya no es el de ahora".
ANIO_INICIO_SERIE = 2015
ANIO_FIN_SERIE = 2024

# Altitud de RESPALDO. La que entra en la ecuación es la del DEM de ERA5
# (`ClienteERA5.punto`, ver `calcular_climatologia` más abajo); esto solo se
# usa si ese dato no llega. Medido: mover la altitud entre 0 y 100 m cambia
# la ET0 un 0.27 %, así que no vale la pena fallar una ingesta por ella.
ALTITUD_SUPUESTA_M = 10.0

FUENTE_DIARIA = "daily"
FUENTE_CLIMATOLOGIA = "climatology"

# De dónde salió el viento que entró en la ecuación. `era5` es lo normal;
# `nasa` es el degradado, y queda dicho en la fila porque una ET0 con
# viento de NASA sale ~8.5 % más baja. Ver `app/services/clima_era5.py`.
VIENTO_ERA5 = "era5"
VIENTO_NASA = "nasa"

# De dónde sale la lluvia. `chirps` es lo normal; `nasa_power` es el
# degradado, para un municipio sin CHIRPS cargado. POWER acierta tierra
# adentro (+2.0 %) pero se va un +14.7 % en la costa, donde su celda
# mezcla mar y tierra — medido contra pluviómetros y contra CHIRPS, que
# coinciden. Ver `services/lluvia_observada.py`.
LLUVIA_CHIRPS = "chirps"
LLUVIA_NASA = "nasa_power"


def lluvia_de_chirps(municipio_id: int | None) -> dict[int, float] | None:
    """`{mes: mm/día}` de CHIRPS para un municipio, o `None` si no hay.

    Se lee de `gis.precipitacion_chirps`, que puebla
    `scripts/cargar_chirps.py`. No se baja aquí: son rásteres globales de
    14 MB por mes y la serie completa son 1.7 GB — ver el docstring del
    script para por qué eso no cabe en una tarea de ingesta.
    """
    if municipio_id is None:
        return None
    from sqlalchemy import text

    from app import db

    filas = db.session.execute(text(
        "SELECT mes, precipitacion_mm_dia::float v FROM gis.precipitacion_chirps "
        "WHERE municipio_id = :m"), {"m": municipio_id}).fetchall()
    if len(filas) != 12:
        return None
    return {f.mes: f.v for f in filas}

# Los insumos que Penman-Monteith no puede suplir. Si falta uno, la fila
# no se escribe: ver `NASAWeatherClient.exigir_valor`.
INSUMOS_DIARIOS = (
    "T2M", "T2M_MAX", "T2M_MIN", "RH2M", "WS2M", "WS10M", "ALLSKY_SFC_SW_DWN",
    "PRECTOTCORR",
)

_CLAVES_MES = {
    1: "JAN", 2: "FEB", 3: "MAR", 4: "APR", 5: "MAY", 6: "JUN",
    7: "JUL", 8: "AUG", 9: "SEP", 10: "OCT", 11: "NOV", 12: "DEC",
}


class SinDatosDeNASA(RuntimeError):
    """Ninguna de las dos vías devolvió algo utilizable.

    No se escribe nada y la tarea falla. Dejar la fila vieja y decir que
    todo fue bien sería la peor de las tres salidas: los números viejos
    con el sello del método nuevo.
    """


def _clave_de_mes(data: dict, mes: int) -> str:
    """NASA a veces devuelve 'JAN', a veces '1', a veces '01'."""
    for candidata in (_CLAVES_MES[mes], str(mes), f"{mes:02d}"):
        if candidata in data.get("T2M", {}):
            return candidata
    return _CLAVES_MES[mes]


def clima_desde_climatology(
    cliente: NASAWeatherClient, lat: float, lon: float,
    alt: float = ALTITUD_SUPUESTA_M,
    lluvia_chirps: dict[int, float] | None = None,
) -> list[dict] | None:
    """Vía degradada: promedios mensuales de largo plazo.

    Se conserva como respaldo porque un mal día de la API no puede dejar
    un municipio sin clima. Queda marcada en la fila (`fuente_clima`) para
    que se sepa cuál es cuál — y para que la regla dura del proceso, que
    una fila `daily` no se sobrescriba con una `climatology`, se pueda
    aplicar fila a fila.
    """
    data = cliente.get_climatology(lat, lon)
    if not data:
        return None

    filas = []
    for mes in range(1, 13):
        k = _clave_de_mes(data, mes)
        t_mean = cliente.exigir_valor(data, "T2M", k)
        t_max = cliente.exigir_valor(data, "T2M_MAX", k)
        t_min = cliente.exigir_valor(data, "T2M_MIN", k)
        rh = cliente.exigir_valor(data, "RH2M", k)
        u2 = cliente.exigir_valor(data, "WS2M", k)
        u10 = cliente.exigir_valor(data, "WS10M", k)
        rs = cliente.exigir_valor(data, "ALLSKY_SFC_SW_DWN", k)
        precip = cliente.exigir_valor(data, "PRECTOTCORR", k)

        filas.append({
            "mes": mes,
            "et0_mm_dia": calcular_penman_mensual(
                t_min=t_min, t_max=t_max, t_mean=t_mean, rh=rh,
                u2=u2, rs=rs, lat=lat, alt=alt, mes=mes, u10=u10,
            ),
            "precipitacion_mm_dia": (
                round(lluvia_chirps[mes], 3) if lluvia_chirps else precip),
            "fuente_lluvia": LLUVIA_CHIRPS if lluvia_chirps else LLUVIA_NASA,
            "t_max_c": t_max,
            "t_min_c": t_min,
            "t_media_c": t_mean,
            "rh_pct": rh,
            "viento_2m_ms": u2,
            "viento_10m_ms": u10,
            # La vía degradada no trae ERA5: es el respaldo de un respaldo.
            "viento_10m_era5_ms": None,
            "fuente_viento": VIENTO_NASA,
            "rs_mj_m2_dia": rs,
            "altitud_m": round(alt, 1),
        })
    return filas


def clima_desde_daily(
    cliente: NASAWeatherClient, lat: float, lon: float,
    alt: float = ALTITUD_SUPUESTA_M,
    anio_inicio: int = ANIO_INICIO_SERIE,
    anio_fin: int = ANIO_FIN_SERIE,
    viento_era5: dict[str, float] | None = None,
    lluvia_chirps: dict[int, float] | None = None,
) -> list[dict] | None:
    """Vía preferida: ET0 día a día, y después el promedio del mes.

    El orden importa y es el que recomienda FAO-56: primero la ET0 de cada
    día con SUS insumos, y luego se promedia. Al revés —promediar los
    insumos y calcular una sola ET0— se pierde la convexidad de e°(T).

    Un día al que le falte cualquier insumo se DESCARTA entero, no se
    rellena. Rellenar un hueco es inventar un día.

    `viento_era5` es la serie diaria de ERA5 indexada por `YYYYMMDD`. Si
    se pasa, es la que entra en la ecuación y la de NASA queda solo
    guardada; si no, se usa la de NASA y la fila lo dice. Un día que esté
    en POWER pero no en ERA5 se descarta como cualquier otro hueco: media
    ET0 con el viento de otra fuente sería una ET0 mezclada.
    """
    data = cliente.get_daily(lat, lon, anio_inicio, anio_fin)
    if not data or "T2M" not in data:
        return None

    acumulado = defaultdict(lambda: defaultdict(list))
    descartados = 0

    for fecha in data["T2M"]:
        valores = {
            p: cliente.get_monthly_value(data, p, fecha) for p in INSUMOS_DIARIOS
        }
        if any(v is None for v in valores.values()):
            descartados += 1
            continue

        u10_era5 = viento_era5.get(fecha) if viento_era5 is not None else None
        if viento_era5 is not None and u10_era5 is None:
            descartados += 1
            continue

        anio, mes, dia = int(fecha[:4]), int(fecha[4:6]), int(fecha[6:8])
        dia_juliano = sum(dias_del_mes(m, anio) for m in range(1, mes)) + dia

        et0 = calcular_penman_mensual(
            t_min=valores["T2M_MIN"], t_max=valores["T2M_MAX"],
            t_mean=valores["T2M"], rh=valores["RH2M"],
            u2=0.0, rs=valores["ALLSKY_SFC_SW_DWN"],
            lat=lat, alt=alt, mes=mes,
            u10=u10_era5 if u10_era5 is not None else valores["WS10M"],
            dia_juliano=dia_juliano,
        )

        mes_acum = acumulado[mes]
        mes_acum["et0"].append(et0)
        if u10_era5 is not None:
            mes_acum["ERA5_WS10M"].append(u10_era5)
        for p in INSUMOS_DIARIOS:
            mes_acum[p].append(valores[p])

    if descartados:
        logger.warning(
            "Serie diaria (%s, %s): %s días descartados por insumos faltantes.",
            lat, lon, descartados,
        )

    # Doce meses o nada. Un año al que le falte un mes entero no describe
    # el clima de nadie, y prefiero caer al respaldo antes que guardar
    # once meses con el sello del método nuevo.
    if len(acumulado) != 12:
        logger.warning(
            "Serie diaria (%s, %s) incompleta: %s meses con datos.",
            lat, lon, len(acumulado),
        )
        return None

    filas = []
    for mes in range(1, 13):
        m = acumulado[mes]
        media = statistics.mean
        filas.append({
            "mes": mes,
            "et0_mm_dia": round(media(m["et0"]), 3),
            "precipitacion_mm_dia": (
                round(lluvia_chirps[mes], 3) if lluvia_chirps
                else round(media(m["PRECTOTCORR"]), 3)),
            "fuente_lluvia": LLUVIA_CHIRPS if lluvia_chirps else LLUVIA_NASA,
            "t_max_c": round(media(m["T2M_MAX"]), 2),
            "t_min_c": round(media(m["T2M_MIN"]), 2),
            "t_media_c": round(media(m["T2M"]), 2),
            "rh_pct": round(media(m["RH2M"]), 2),
            "viento_2m_ms": round(media(m["WS2M"]), 3),
            "viento_10m_ms": round(media(m["WS10M"]), 3),
            "viento_10m_era5_ms": (
                round(media(m["ERA5_WS10M"]), 3) if m["ERA5_WS10M"] else None),
            "fuente_viento": VIENTO_ERA5 if m["ERA5_WS10M"] else VIENTO_NASA,
            "rs_mj_m2_dia": round(media(m["ALLSKY_SFC_SW_DWN"]), 3),
            "altitud_m": round(alt, 1),
        })
    return filas


class SerieDiariaNoDisponible(RuntimeError):
    """La vía buena no contestó, y todavía no toca conformarse.

    Se levanta para que el reintento de Celery vuelva a probar `daily` en
    vez de bajar a `climatology` a la primera. Ver `obtener_clima`.
    """


def obtener_clima(
    cliente: NASAWeatherClient, lat: float, lon: float,
    alt: float = ALTITUD_SUPUESTA_M,
    permitir_respaldo: bool = True,
    cliente_era5: ClienteERA5 | None = None,
    municipio_id: int | None = None,
) -> tuple[list[dict], str]:
    """La cascada: `daily` → `climatology` → se levanta `SinDatosDeNASA`.

    Devuelve `(filas, fuente)`. La fuente viaja hasta la fila de la base
    porque es lo que permite no degradar un municipio bueno: ver la regla
    en `app.tasks.update_municipio_climatology`.

    ── Por qué existe `permitir_respaldo` ──────────────────────────────

    Con la cascada bajando a la primera, un tropiezo PASAJERO de la API
    deja al municipio en la vía degradada — y ahí se queda, porque la
    puerta de re-ingesta lo ve al día (su versión es la vigente) y no lo
    vuelve a pedir nunca. Pasó de verdad en la primera corrida: 4 de los
    106 cayeron a `climatology` y, al comprobarlos después uno por uno, su
    serie diaria estaba completa. No les faltaba el dato: les falló la
    llamada.

    La corrección va AQUÍ y no en la puerta. Hacer que la puerta persiga
    las filas degradadas sonaba natural, pero significa que un municipio
    cuya celda de verdad no tenga serie diaria mete a la aplicación entera
    en mantenimiento TODOS los días para volver a fallar. El respaldo es
    el último recurso de esta corrida, no el primero: se agotan los
    reintentos de Celery contra `daily` y solo entonces se baja.
    """
    # El viento de ERA5 primero. Si no llega, se sigue con el de NASA y la
    # fila lo dice: una ET0 con viento de NASA sale ~8.5 % más baja, así
    # que la diferencia tiene que quedar registrada y no diluida en un
    # promedio. No se levanta excepción por esto —clima degradado es mejor
    # que ningún clima— pero sí se avisa.
    # El cliente se puede inyectar: así las pruebas no salen a la red, que
    # es la diferencia entre una prueba que comprueba la lógica y una que
    # comprueba que hoy hay internet.
    era5 = cliente_era5 if cliente_era5 is not None else ClienteERA5()

    # La altitud del sitio, del DEM. Si no llega se sigue con el supuesto
    # de siempre: es una afinación de medio punto porcentual, no algo por
    # lo que valga la pena fallar una ingesta.
    punto = era5.punto(lat, lon) if hasattr(era5, "punto") else None
    if punto and punto.get("altitud_m") is not None:
        alt = punto["altitud_m"]

    viento_era5 = era5.viento_diario(lat, lon, ANIO_INICIO_SERIE, ANIO_FIN_SERIE)
    if viento_era5 is None:
        # Mismo razonamiento que con `daily`, un nivel más abajo, y también
        # comprobado en producción: en la primera corrida con ERA5, 6 de
        # los 106 se quedaron con el viento de NASA por un tropiezo de la
        # llamada, y ahí se habrían quedado — su `version_metodo` es la
        # vigente, así que la puerta los ve al día. Se reintenta antes de
        # conformarse, y solo en el último intento se acepta el degradado.
        if not permitir_respaldo:
            raise SerieDiariaNoDisponible(
                f"Sin viento de ERA5 en ({lat}, {lon}); se reintenta antes de "
                f"conformarse con el de NASA, que da una ET0 ~8.5 % más baja."
            )
        logger.warning(
            "Sin viento de ERA5 en (%s, %s) tras agotar los reintentos: se usa "
            "el de NASA, que da una ET0 alrededor de un 8.5 %% más baja.", lat, lon,
        )

    # La lluvia de CHIRPS, si el municipio la tiene cargada. Sustituye a
    # la de NASA, que en la costa se va un +14.7 %.
    lluvia = lluvia_de_chirps(municipio_id)
    if lluvia is None and municipio_id is not None:
        logger.warning(
            "Sin lluvia de CHIRPS para el municipio %s: se usa la de NASA, que "
            "en la costa sale alta. Correr `scripts/cargar_chirps.py`.",
            municipio_id)

    try:
        filas = clima_desde_daily(cliente, lat, lon, alt, viento_era5=viento_era5,
                                  lluvia_chirps=lluvia)
    except Exception as exc:                       # noqa: BLE001
        logger.warning("La vía diaria falló en (%s, %s): %s", lat, lon, exc)
        filas = None

    if filas:
        return filas, FUENTE_DIARIA

    if not permitir_respaldo:
        raise SerieDiariaNoDisponible(
            f"Sin serie diaria en ({lat}, {lon}); se reintenta antes de "
            f"conformarse con `climatology`."
        )

    logger.warning(
        "Sin serie diaria utilizable en (%s, %s) tras agotar los reintentos; "
        "se cae a `climatology`.", lat, lon,
    )
    filas = clima_desde_climatology(cliente, lat, lon, alt, lluvia_chirps=lluvia)
    if filas:
        return filas, FUENTE_CLIMATOLOGIA

    raise SinDatosDeNASA(f"NASA POWER no devolvió nada utilizable en ({lat}, {lon})")
