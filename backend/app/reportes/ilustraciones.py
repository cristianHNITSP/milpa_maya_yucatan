"""Las ilustraciones del documento de propuesta, para verlas en la app.

Son los MISMOS dibujos del PDF (`escenas.py`, `graficas.py`) con los mismos
datos que arma `generador.py` para cada zona: aquí no se calcula nada, solo
se pasan a SVG. Así la pantalla y el papel no pueden decir dos cosas.

La app los pinta como `<img>` (nunca metidos en su DOM: los rótulos llevan
nombres del catálogo, que se raspan de tiendas). Un SVG en `<img>` no ve las
fuentes de la página, así que la letra va con respaldos de anchura parecida
o menor que Inter: si no está Inter, el texto cabe igual en sus fondos.
"""
from __future__ import annotations

import threading
from functools import lru_cache

from reportlab.graphics import renderSVG

from app.reportes import generador as g

# Las que dependen de una zona calculada, y las que salen con un ejemplo fijo.
DE_ZONA = ("sistema", "agua_mes", "plano", "croquis", "sol", "horas_pico", "apagado")
GENERICAS = ("sistema", "riego")

_LETRA = "Inter, Helvetica, Arial, sans-serif"
_FUENTES = {
    "Inter": {"family": _LETRA},
    "Inter-Bold": {"family": _LETRA, "weight": "bold"},
    "Inter-Light": {"family": _LETRA, "weight": "300"},
    "Helvetica": {"family": _LETRA},
    "Helvetica-Bold": {"family": _LETRA, "weight": "bold"},
}

# `usar_paleta` reasigna los globales de `generador` (ver su docstring): con
# dos hilos por worker de Gunicorn, dos dibujos a la vez se pintarían con la
# paleta del otro. ponytail: un candado para todo el proceso; un dibujo tarda
# décimas de segundo. Si un día pesa, pasar la paleta a cada función.
_candado = threading.Lock()

# Un ejemplo verosímil de Yucatán para lo que no es de ninguna parcela: un
# pozo de 12 m que baja uno al bombear, algo más de un kWp y una milpa de
# goteo con su tubería.
_EJEMPLO = dict(profundidad_m=12.0, abatimiento_m=1.0, kwp=1.2, tipo_bomba="sumergible",
                mat={"tuberia_m": 60, "tuberia_diametro_mm": 40.9, "cinta_m": 1200,
                     "separacion_cintas_m": 0.9, "separacion_goteros_m": 0.3})


def _a_svg(dibujo) -> bytes:
    return renderSVG.drawToString(dibujo, fontHacks=_FUENTES).encode("utf-8")


def _de_zona(nombre, res, parcela, numero):
    """El `Drawing` de una zona, o `None` si a esa zona no le toca (sin
    aspersores no hay plano; sin horario no hay gráficas de horas)."""
    from app.calculos.horario_riego import horario_de_riego, sol_de_la_parcela

    ancho = g.ANCHO_UTIL
    if nombre == "sistema":
        return g._sistema_de(res, ancho)
    if nombre == "agua_mes":
        return g._agua_por_mes_de(res, ancho)
    if nombre == "plano":
        plano = g._plano_aspersores(res.get("trazado"), parcela, numero, ancho)
        return plano[0] if plano else None
    if nombre == "croquis":
        return g._croquis_de_zonas(parcela, ancho) if parcela is not None else None
    if nombre == "sol":
        sol = sol_de_la_parcela(res)
        if not sol:
            return None
        critico, lluvioso = g._meses_de_referencia(res)
        h0, h1 = g._horas_del_eje([sol[critico - 1]] + ([sol[lluvioso - 1]] if lluvioso else []))
        return g._diagrama_sol(sol[critico - 1], ancho, h0, h1)
    horario = horario_de_riego(res)
    if not horario:
        return None
    elegidos, h0, h1, sup, p_max = g._ejes_del_horario(res, horario)
    if nombre == "horas_pico":
        return g._diagrama_horas_pico(elegidos[0], sup, ancho, h0, h1, p_max)
    return g._diagrama_apagado(list(zip(elegidos, (g.AZUL, g.GRIS))), ancho, h0, h1)


def de_zona(nombre: str, res: dict, parcela, numero: int, paleta: str) -> bytes | None:
    """El SVG de `nombre` con los números de UNA zona (`res` = su resultado
    en un escenario, como lo guarda `por_zona`)."""
    with _candado:
        g.usar_paleta(paleta)
        dibujo = _de_zona(nombre, res, parcela, numero)
        return None if dibujo is None else _a_svg(dibujo)


# «Cómo se conecta» se arma al ancho que le den (el bloque se estira; los
# rótulos no): angosta, sus letras salen un tercio más grandes en un globo de
# teléfono, donde no hay cómo ampliarla. El riego tiene sus medidas fijas.
RIEGO_ANGOSTO = (250, 142)  # ancho y alto de CADA trozo: aspersión arriba, goteo abajo
FORMAS = {"ancha": (g.ANCHO_UTIL, 176), "angosta": (420, 205)}


@lru_cache(maxsize=len(GENERICAS) * len(g.PALETAS_VALIDAS) * len(FORMAS))
def generica(nombre: str, paleta: str, forma: str = "ancha") -> bytes:
    """El SVG de `nombre` con el ejemplo fijo; no cambia, así que se guarda."""
    from app.reportes import escenas
    with _candado:
        g.usar_paleta(paleta)
        if nombre == "riego":
            if forma == "angosta":
                return _a_svg(g._diagrama_riego(*RIEGO_ANGOSTO, apilado=True))
            return _a_svg(g._diagrama_riego(g.ANCHO_UTIL))
        e = _EJEMPLO
        ancho, alto = FORMAS[forma]
        return _a_svg(escenas.sistema(e["profundidad_m"], e["mat"], ancho, alto,
                                      abatimiento_m=e["abatimiento_m"], kwp=e["kwp"],
                                      tipo_bomba=e["tipo_bomba"], de_quien="de un ejemplo"))
