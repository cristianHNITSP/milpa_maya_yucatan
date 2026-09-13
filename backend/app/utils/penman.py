"""Evapotranspiración de referencia (ET0) por Penman-Monteith, FAO-56.

Cada función pública corresponde a una ecuación NUMERADA del documento y se
prueba contra un ancla externa (`tests/test_penman_fao56.py`): la tabla
publicada o un ejemplo resuelto del propio FAO-56, nunca contra la salida
de este módulo. Ese es el motivo de que sean funciones y no cuatro líneas
sueltas dentro del cálculo grande: una fórmula que no se puede atacar por
separado no se puede comprobar.

Referencia: Allen, Pereira, Raes & Smith (1998), *Crop evapotranspiration —
Guidelines for computing crop water requirements*, FAO Irrigation and
Drainage Paper 56.
"""

import math

from app.data import dias_del_mes

# Constante solar, MJ m⁻² min⁻¹ (FAO-56 ec. 21).
CONSTANTE_SOLAR = 0.0820

# Stefan-Boltzmann, MJ K⁻⁴ m⁻² día⁻¹ (FAO-56 ec. 39).
STEFAN_BOLTZMANN = 4.903e-9

# Albedo del cultivo de referencia: pasto verde, 0.12 m de alto (ec. 38).
ALBEDO_PASTO = 0.23


# ── Viento ──────────────────────────────────────────────────────────────

# FAO-56 ec. 47 con z = 10 m: 4.87 / ln(67.8·10 − 5.42) = 0.74797…
# Se deja calculado y no clavado como 0.748 para que la prueba ataque la
# ecuación y no un número transcrito.
FACTOR_VIENTO_10M = 4.87 / math.log(67.8 * 10 - 5.42)


def viento_a_2m(u10: float) -> float:
    """Viento medido a 10 m llevado a los 2 m que exige Penman-Monteith.

    FAO-56 ec. 47. Función propia, y no un `* 0.748` en línea, porque es
    la corrección que más mueve la ET0 en este proyecto y tiene que poder
    probarse sola.

    POR QUÉ existe: `WS2M` de NASA POWER tierra adentro no es viento sobre
    pasto de 0.12 m — es viento DENTRO del dosel de la selva baja. Medido
    en Valladolid: WS2M 0.01 m/s contra WS10M 1.23 m/s, una razón de
    0.008 que ningún perfil logarítmico produce. En la costa, donde no hay
    dosel, los dos coinciden (Progreso 4.47 contra 5.43). Penman-Monteith
    supone la superficie de referencia, no la real, así que el viento
    correcto es el de 10 m trasladado por la ecuación.
    """
    return u10 * FACTOR_VIENTO_10M


# ── Radiación ───────────────────────────────────────────────────────────

def radiacion_extraterrestre(lat: float, dia_juliano: int) -> float:
    """Ra en MJ m⁻² día⁻¹ para una latitud y un día del año.

    FAO-56 ecs. 21 (Ra), 23 (distancia relativa Tierra-Sol), 24
    (declinación solar) y 25 (ángulo horario al ocaso).
    """
    phi = math.radians(lat)

    dr = 1 + 0.033 * math.cos(2 * math.pi * dia_juliano / 365)          # ec. 23
    delta = 0.409 * math.sin(2 * math.pi * dia_juliano / 365 - 1.39)    # ec. 24

    # ec. 25. En latitudes altas el argumento se sale de [-1, 1] (sol de
    # medianoche / noche polar); Yucatán no llega ahí, pero acotarlo evita
    # que un dato corrupto de latitud reviente con un ValueError opaco.
    x = -math.tan(phi) * math.tan(delta)
    omega_s = math.acos(max(-1.0, min(1.0, x)))

    return (
        (24 * 60 / math.pi)
        * CONSTANTE_SOLAR
        * dr
        * (
            omega_s * math.sin(phi) * math.sin(delta)
            + math.cos(phi) * math.cos(delta) * math.sin(omega_s)
        )
    )


def radiacion_extraterrestre_mensual(lat: float, mes: int, anio: int | None = None) -> float:
    """Ra promedio del mes, promediando los días REALES del mes.

    No se toma el día 15 como atajo. Es el mismo criterio que
    `app.data.riego.kc_del_mes` ya defiende para el coeficiente de
    cultivo: un mes es el promedio de sus días, y usar un día
    representativo es una aproximación que aquí no hace falta hacer.
    """
    dias = dias_del_mes(mes, anio)
    primero = sum(dias_del_mes(m, anio) for m in range(1, mes))
    return sum(
        radiacion_extraterrestre(lat, primero + d) for d in range(1, dias + 1)
    ) / dias


def radiacion_solar_despejada(ra: float, alt: float) -> float:
    """Rso: la radiación que llegaría con cielo despejado. FAO-56 ec. 37."""
    return (0.75 + 2e-5 * alt) * ra


def factor_nubosidad(rs: float, rso: float) -> float:
    """El término `1.35·Rs/Rso − 0.35` de FAO-56 ec. 39, acotado a (0, 1].

    Sustituye a un `0.8` clavado en el código. Ese 0.8 decía "nubosidad
    media" para los 106 municipios y los 12 meses por igual; el valor real,
    calculado con Rs de NASA y Rso de la ec. 37, va de 0.544 a 0.720 en
    Yucatán. O sea que la radiación neta de onda larga salía sobreestimada
    entre 10 % y 32 %, y la ET0 corta por debajo.

    Las cotas no son cosmética. Rs de satélite a veces supera a Rso, y
    entonces el factor pasa de 1: sería decir que se pierde MÁS calor con
    nubes que a cielo despejado, que es al revés de lo que las nubes
    hacen. El piso de 0.05 evita el otro extremo, un cielo tan cerrado que
    la pérdida de onda larga se anule del todo.
    """
    if rso <= 0:
        # Sin Rso no hay razón que calcular. Se cae al supuesto de cielo
        # despejado (1.0), que es el conservador: máxima pérdida de onda
        # larga, o sea la ET0 más baja de las posibles.
        return 1.0
    return max(0.05, min(1.0, 1.35 * (rs / rso) - 0.35))


# ── Presión de vapor ────────────────────────────────────────────────────

def presion_vapor_saturacion(t: float) -> float:
    """e°(T) en kPa. FAO-56 ec. 11."""
    return 0.6108 * math.exp((17.27 * t) / (t + 237.3))


def pendiente_curva_vapor(t_media: float) -> float:
    """Δ en kPa/°C. FAO-56 ec. 13."""
    return (4098 * presion_vapor_saturacion(t_media)) / (t_media + 237.3) ** 2


# ── La ecuación completa ────────────────────────────────────────────────

def calcular_penman_mensual(
    t_min: float,
    t_max: float,
    t_mean: float,
    rh: float,
    u2: float,
    rs: float,
    lat: float,
    alt: float,
    mes: int,
    dias_mes: int = 1,
    u10: float | None = None,
    dia_juliano: int | None = None,
) -> float:
    """ET0 por Penman-Monteith (FAO-56 ec. 6), en mm/día por omisión.

    `lat` y `mes` eran ARGUMENTOS MUERTOS: estaban en la firma y no se
    usaban, porque la nubosidad iba clavada y no hacía falta saber dónde
    ni cuándo. Ahora los dos entran en el cálculo por la vía de Ra → Rso.

    `dias_mes` vale 1 a propósito: lo que Penman calcula de forma nativa
    es una TASA, y es la tasa lo que la base guarda desde que se quitó el
    par ×30/÷30 (ver `gis.models.ClimatologiaET0`). Se conserva el
    parámetro para quien quiera el total de un periodo, pero el valor por
    omisión ya no finge un mes de 30 días.

    Si se pasa `u10`, se usa ese viento trasladado a 2 m por la ec. 47 y
    se IGNORA `u2`: ver `viento_a_2m` para por qué el WS2M de NASA no
    sirve tierra adentro.

    Si se pasa `dia_juliano`, Ra se calcula para ESE día en vez de
    promediar el mes. Es lo que necesita el paso diario (FAO-56 prefiere
    promediar ET0 diarias a calcularla de medias mensuales, porque la
    ecuación no es lineal en T) y es también lo que hace reproducible el
    Ejemplo 18 del propio FAO-56, que es de un día concreto.
    """
    viento = viento_a_2m(u10) if u10 is not None else u2

    # Presión atmosférica (ec. 7) y constante psicrométrica (ec. 8).
    p = 101.3 * ((293 - 0.0065 * alt) / 293) ** 5.26
    gamma = 0.665e-3 * p

    delta = pendiente_curva_vapor(t_mean)

    # es como media de e°(Tmax) y e°(Tmin) — ec. 12. No e°(Tmedia): la
    # curva es convexa y usar la media subestima es.
    es = (presion_vapor_saturacion(t_max) + presion_vapor_saturacion(t_min)) / 2
    ea = (rh / 100.0) * es

    # Radiación neta de onda corta (ec. 38).
    rns = (1 - ALBEDO_PASTO) * rs

    # Radiación neta de onda larga (ec. 39), con el factor de nubosidad
    # calculado en vez de supuesto.
    ra = (
        radiacion_extraterrestre(lat, dia_juliano)
        if dia_juliano is not None
        else radiacion_extraterrestre_mensual(lat, mes)
    )
    rso = radiacion_solar_despejada(ra, alt)
    tk_max = t_max + 273.16
    tk_min = t_min + 273.16
    rnl = (
        STEFAN_BOLTZMANN
        * ((tk_max ** 4 + tk_min ** 4) / 2)
        * (0.34 - 0.14 * math.sqrt(ea))
        * factor_nubosidad(rs, rso)
    )

    rn = rns - rnl
    g = 0.0  # Flujo de calor del suelo, despreciable a paso diario (ec. 42).

    numerador = (
        0.408 * delta * (rn - g)
        + gamma * (900 / (t_mean + 273)) * viento * (es - ea)
    )
    denominador = delta + gamma * (1 + 0.34 * viento)

    et0_dia = numerador / denominador

    # Tres decimales: la tabla guarda Numeric(6,3) y a dos cifras se
    # perdería la tercera del total mensual al reescalar.
    return round(et0_dia * dias_mes, 3)
