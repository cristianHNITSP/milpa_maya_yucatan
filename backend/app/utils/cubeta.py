"""Coeficiente de cubeta clase A (Kp), FAO-56 ecs. 34 y 35.

Módulo aparte de `penman.py` A PROPÓSITO. El valor entero de
`calculos/contraste.py` es que la cubeta sea un instrumento INDEPENDIENTE
de Penman-Monteith: si las dos estimaciones compartieran código, el
contraste dejaría de ser una segunda opinión y pasaría a ser un eco.

── Qué sustituye ───────────────────────────────────────────────────────

El contraste usaba un `Kp` plano de 0.85 para los 46 municipios y los 12
meses. 0.85 no es un valor típico: es el TECHO del rango que publica
FAO-56, o sea el supuesto más favorable posible. Con él, la mitad de los
meses quedaba mal etiquetada — no porque discreparan de verdad, sino
porque se les exigía coincidir con el extremo del rango.

`Kp` depende del viento, de la humedad y de qué hay alrededor de la
cubeta. Calcularlo por fila es lo que convierte el criterio de
«¿cae dentro de 0.65-0.85?» en «¿concuerda con lo que predice FAO-56 para
ESTE mes en ESTE municipio?».
"""

import math

# Rangos de validez que declara FAO-56 para las dos regresiones. Fuera de
# ellos la fórmula no está respaldada, así que los insumos se ACOTAN y se
# dice que se acotaron: extrapolar una regresión en silencio es peor que
# no aplicarla.
U2_MIN, U2_MAX = 1.0, 8.0            # m/s
RH_MIN, RH_MAX = 30.0, 84.0          # %
FETCH_MIN, FETCH_MAX = 1.0, 1000.0   # m

# Cotas del resultado. FAO-56 tabula Kp entre 0.35 y 0.85 para la cubeta
# clase A; fuera de ahí el número ya no describe una cubeta.
KP_MIN, KP_MAX = 0.35, 0.85

# Borde por omisión. Las estaciones meteorológicas de la red nacional
# tienen la cubeta en un predio con pasto, pero no de un kilómetro: 100 m
# es el supuesto conservador entre el 1 m (patio) y el 1000 m (campo
# abierto) que admite la ecuación.
FETCH_DEFECTO_M = 100.0

CASO_A = "verde"   # cubeta rodeada de pasto o cultivo bajo verde (ec. 34)
CASO_B = "seco"    # cubeta rodeada de suelo desnudo o rastrojo (ec. 35)


def kp_fao56(
    u2: float,
    rh: float,
    fetch_m: float = FETCH_DEFECTO_M,
    caso: str = CASO_A,
) -> float:
    """Kp de la cubeta clase A. FAO-56 ec. 34 (caso A) o 35 (caso B).

    Args:
        u2: viento a 2 m, m/s.
        rh: humedad relativa media, %.
        fetch_m: distancia de la superficie homogénea a barlovento, m.
        caso: `CASO_A` si alrededor hay verde, `CASO_B` si hay suelo seco.

    Los insumos se acotan a los rangos de validez de FAO-56 y el resultado
    a [0.35, 0.85].
    """
    u = min(max(u2, U2_MIN), U2_MAX)
    h = min(max(rh, RH_MIN), RH_MAX)
    f = min(max(fetch_m, FETCH_MIN), FETCH_MAX)
    ln_f = math.log(f)

    if caso == CASO_B:
        ln_u = math.log(86.4 * u)
        kp = (
            0.61
            + 0.00341 * h
            - 0.000162 * u * h
            - 0.00000959 * u * f
            + 0.00327 * u * ln_f
            - 0.00289 * u * ln_u
            - 0.0106 * ln_u * ln_f
            + 0.00063 * ln_f ** 2 * ln_u
        )
    else:
        kp = (
            0.108
            - 0.0286 * u
            + 0.0422 * ln_f
            + 0.1434 * math.log(h)
            - 0.000631 * ln_f ** 2 * math.log(h)
        )

    return min(max(kp, KP_MIN), KP_MAX)


def fuera_de_rango(u2: float, rh: float, fetch_m: float = FETCH_DEFECTO_M) -> list[str]:
    """Qué insumos hubo que acotar, para poder decirlo en la respuesta.

    Importa aquí más que en otros sitios: con el viento corregido, muchos
    municipios de tierra adentro quedan por debajo del 1 m/s que la
    regresión admite, y un Kp calculado sobre un viento acotado es una
    estimación con asterisco, no una medición.
    """
    avisos = []
    if not (U2_MIN <= u2 <= U2_MAX):
        avisos.append(f"viento {u2:.2f} m/s fuera de [{U2_MIN}, {U2_MAX}]")
    if not (RH_MIN <= rh <= RH_MAX):
        avisos.append(f"humedad {rh:.1f} % fuera de [{RH_MIN}, {RH_MAX}]")
    if not (FETCH_MIN <= fetch_m <= FETCH_MAX):
        avisos.append(f"borde {fetch_m:.0f} m fuera de [{FETCH_MIN}, {FETCH_MAX}]")
    return avisos
