"""Compatibilidad eléctrica panel↔controlador — SIMDES.

El catálogo ya trae los números para verificar esto (`PanelSolar.voltaje_oc_v`
y `Controlador.voltaje_entrada_v`), pero nadie los cruzaba: un controlador
MPPT se emparejaba con una bomba solo por la FK fija del catálogo
(`Bomba.controlador_id`), sin comprobar nunca si el arreglo de paneles que
de verdad se propuso entra en su ventana de voltaje.

`voltaje_entrada_v` es texto semi-libre, capturado por scraping — "48–96
VDC", "200-400 VDC" (guiones distintos), a veces "N/A (interno)". Por eso
esto no BLOQUEA nada: solo avisa cuando el dato SÍ se pudo leer y ninguna
cantidad de paneles en serie cabe en la ventana — ver `equipo_que_cumple` en
selector.py, que es quien decide qué hacer con el aviso. Un texto que no se
pudo parsear no genera aviso: no hay manera de distinguir "sí es
incompatible" de "el scraping vino raro", y lo segundo no es culpa del
arreglo propuesto.
"""
from __future__ import annotations

import re

# Dos números separados por un guion (o su prima larga, la raya en-dash/
# em-dash que a veces mete el scraping): "48–96", "200-400", "48 - 96".
_RE_RANGO = re.compile(r"(-?\d+(?:\.\d+)?)\s*[-–—]\s*(-?\d+(?:\.\d+)?)")

# Hasta cuántos paneles en serie se prueban. Un arreglo real de riego
# agrícola no pasa de una decena; treinta ya es generoso y evita un bucle
# sin tope si algún día un panel trae un voc absurdamente bajo.
_MAX_SERIE = 30


def rango_voltaje_de(texto: str | None) -> tuple[float, float] | None:
    """(v_min, v_max) en volts, a partir de un texto tipo "48–96 VDC".

    `None` si no hay dos números que leer — vacío, "N/A (interno)", un solo
    número sin rango. No se inventa un rango de uno solo: sin el segundo
    número no se sabe si ES el mínimo o el máximo.
    """
    if not texto:
        return None
    m = _RE_RANGO.search(texto)
    if not m:
        return None
    a, b = float(m.group(1)), float(m.group(2))
    return (a, b) if a <= b else (b, a)


def series_compatibles(voc_panel: float, rango: tuple[float, float],
                       maximo: int = _MAX_SERIE) -> list[int]:
    """Cuántos paneles en serie (1..`maximo`) caen dentro de `rango`.

    Contra el Voc (circuito abierto), no el Vmp: es el voltaje que SÍ puede
    alcanzar el arreglo (frío, sin carga), y el que no debe rebasar la
    entrada del controlador — pasarse aquí lo daña, quedarse corto en Vmp
    solo pierde rendimiento.
    """
    v_min, v_max = rango
    if voc_panel is None or voc_panel <= 0:
        return []
    return [n for n in range(1, maximo + 1) if v_min <= voc_panel * n <= v_max]
