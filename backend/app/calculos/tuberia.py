"""Elección y costo de la conducción — SIMDES.

Hasta ahora la tubería era un supuesto: 24 m de 2" con una Te, escritos
primero en `engine.py` y después en `calculos.parametro`. Servía para
calcular la fricción, pero no para decirle a nadie qué comprar ni cuánto
cuesta, que es la mitad del problema para un agricultor.

Este módulo cierra eso: elige el diámetro comercial más chico que mueva
el caudal de diseño sin pasarse de velocidad, y cotiza los metros que
haga falta con los tramos que se venden de verdad.

── El tubo se paga dos veces ───────────────────────────────────────────

La primera versión de este módulo elegía "el más chico que cumpla la
velocidad", y lo justificaba diciendo que la fricción era el 2 % de la
CDT y no valía la pena subir de diámetro. El argumento era circular: ese
2 % venía de suponer 2", que era justo el supuesto que se estaba
quitando. Al medirlo con el diámetro elegido de verdad:

    0.5 ha, escenario del estudio, 24 m de conducción
      1"     fricción 16.03 m   CDT 58.81 m
      2"     fricción  0.86 m   CDT 43.11 m

Quince metros de carga, un 37 % más de energía TODOS LOS DÍAS durante
veinte años, por ahorrarse unos cientos de pesos de tubo una vez.

Así que el criterio es el costo completo: lo que cuesta el tubo más lo
que cuesta la potencia fotovoltaica que su fricción obliga a instalar.

    costo = tramos x precio_tramo  +  kWp_extra x costo_por_kWp

Es la misma lección que el panel y la bomba: optimizar una pieza sin ver
lo que le hace a la de al lado sale caro.

── La velocidad manda ──────────────────────────────────────────────────

El límite no es "cuánta agua cabe" sino cuánta se puede mover sin
maltratar la instalación. Por encima de 1.5 m/s el golpe de ariete al
cerrar deja de ser despreciable y el desgaste sube; la literatura de
riego admite hasta 2.0 en conducción. De ahí que sea un parámetro por
escenario y no una constante:

    neutro    1.5 m/s   pide más diámetro, cuesta más tubo
    estudio   2.0 m/s   aprieta el tubo, ahorra en material

Es de los pocos supuestos donde el prudente es el que gasta.

── Los tramos son enteros ──────────────────────────────────────────────

Un tubo de PVC se vende en tramos de 6 m y un poliducto en rollos de 50
o 100. Nadie vende 24 m de tubo: vende cuatro tramos. El costo se calcula
sobre tramos completos, igual que los paneles se cuentan en piezas.
"""
from __future__ import annotations

import math

# Sin `velocidad_max_m_s` en los parámetros se usa esto. Mismo criterio
# que el resto: el código es el último respaldo, no la fuente.
VELOCIDAD_MAX_DEFECTO = 1.5


def caudal_admisible_m3h(diametro_interior_mm: float,
                         velocidad_max_m_s: float) -> float:
    """Lo que pasa por ese diámetro sin exceder la velocidad."""
    radio_m = float(diametro_interior_mm) / 1000.0 / 2.0
    return math.pi * radio_m ** 2 * float(velocidad_max_m_s) * 3600.0


def tramos_necesarios(longitud_m: float, longitud_tramo_m: float) -> int:
    if not longitud_tramo_m:
        return 0
    return math.ceil(float(longitud_m) / float(longitud_tramo_m))


def candidatas(tuberias: list[dict], caudal_m3h: float,
               velocidad_max_m_s: float = VELOCIDAD_MAX_DEFECTO,
               material: str | None = None) -> list[dict]:
    """Las que mueven ese caudal sin pasarse de velocidad, de menor a
    mayor diámetro. Quien llame decide cuál conviene: para eso hace falta
    saber cuánta energía cuesta la fricción de cada una."""
    salida = []
    for t in tuberias:
        if not t.get("activo", True) or t.get("deleted_at"):
            continue
        if t.get("descontinuado"):
            continue
        if material and t.get("material") != material:
            continue
        interior = t.get("diametro_interior_mm")
        if not interior:
            continue
        admisible = caudal_admisible_m3h(interior, velocidad_max_m_s)
        if admisible < float(caudal_m3h):
            continue
        salida.append((float(interior), admisible, t))

    # Por diámetro; en empate —dos materiales del mismo calibre— primero
    # la que tenga precio, y entre esas la más barata: una tubería sin
    # precio no se puede cotizar.
    salida.sort(key=lambda c: (
        c[0],
        c[2].get("precio_mxn") is None,
        float(c[2].get("precio_mxn") or 0),
    ))
    return salida


def cotizar(entrada: tuple, caudal_m3h: float, longitud_m: float,
            velocidad_max_m_s: float) -> dict:
    """Una candidata, con sus tramos, su costo y su velocidad real."""
    interior, admisible, elegida = entrada
    tramos = tramos_necesarios(longitud_m, elegida.get("longitud_tramo_m") or 0)
    precio = elegida.get("precio_mxn")
    costo = round(float(precio) * tramos, 2) if precio is not None else None
    velocidad_real = (float(caudal_m3h) / 3600.0) / (math.pi * (interior / 2000.0) ** 2)

    return {
        "tuberia": elegida,
        "diametro_interior_mm": interior,
        "tramos": tramos,
        "metros_comprados": round(tramos * float(elegida.get("longitud_tramo_m") or 0), 2),
        "metros_necesarios": round(float(longitud_m), 2),
        "costo_mxn": costo,
        "caudal_admisible_m3h": round(admisible, 3),
        "caudal_diseno_m3h": round(float(caudal_m3h), 3),
        # A qué velocidad va de verdad el agua con el diámetro elegido.
        # Es el número que dice si el tubo quedó holgado o justo.
        "velocidad_real_m_s": round(velocidad_real, 3),
        "velocidad_max_m_s": float(velocidad_max_m_s),
        "sin_precio": precio is None,
    }
