"""
Lectura de los parámetros de ingeniería — SIMDES.

`engine.py` no consulta la base: sigue siendo funciones puras a las que
se les pasan los números. Quien los va a buscar es esto, y quien los pasa
es `brain.py`, igual que ya hace con el método de riego.

El respaldo existe para un solo caso: que la tabla esté vacía porque la
migración no ha corrido todavía. Fuera de ahí, si un parámetro falta hay
que verlo, no taparlo — por eso el respaldo lleva los MISMOS valores que
siembra la migración y no otros: si algún día divergen, la diferencia
sería invisible, que es exactamente el problema que este módulo existe
para resolver.
"""
from __future__ import annotations

from app import db
from app.calculos.modelos_parametro import (
    ESCENARIOS, ESCENARIO_POR_DEFECTO, ParametroIngenieria,
)

# Espejo de la semilla de la migración d5f1a83c62e7. Ver el docstring.
_RESPALDO = {
    "neutro": {
        "lluvia_efectiva": 0.50, "longitud_tuberia_m": 24.0,
        "diametro_tuberia_pulg": 2.0, "accesorios_te": 1.0, "perdida_temperatura": 0.10,
        "perdida_espectral": 0.03, "perdida_suciedad": 0.10,
        "perdida_ohmica": 0.01, "perdida_controlador": 0.03,
        "eta_bomba": 0.30, "eta_transporte": 0.80,
        "abatimiento_pozo_m": 1.00, "kp_cubeta": 0.85,
        "costo_montaje_por_panel_mxn": 1400.0,
        # 0 = no impone ninguna; se usa la del método de riego.
        "eficiencia_riego": 0.00,
    },
    "estudio": {
        "lluvia_efectiva": 0.90, "longitud_tuberia_m": 24.0,
        "diametro_tuberia_pulg": 2.0, "accesorios_te": 1.0, "perdida_temperatura": 0.10,
        "perdida_espectral": 0.03, "perdida_suciedad": 0.04,
        "perdida_ohmica": 0.01, "perdida_controlador": 0.03,
        "eta_bomba": 0.30, "eta_transporte": 0.80,
        "abatimiento_pozo_m": 1.00, "kp_cubeta": 0.85,
        "costo_montaje_por_panel_mxn": 900.0,
        # El informe no divide entre la eficiencia del riego: asume que el
        # 100 % del agua bombeada llega a la planta.
        "eficiencia_riego": 1.00,
    },
}


# El escenario 'estudio' es el de los supuestos OPTIMISTAS del informe de
# Valladolid, y se le ha llamado de las dos formas en las conversaciones
# de diseño. Que un nombre u otro cambie el resultado en silencio es una
# trampa: `escenario_valido` manda lo desconocido al neutro, así que
# pedir 'optimista' devolvía el prudente sin avisar. Se acepta como
# sinónimo, y 'pesimista' igual para el neutro por la misma razón.
ALIAS_ESCENARIO = {
    "optimista": "estudio",
    "informe": "estudio",
    "pesimista": "neutro",
    "prudente": "neutro",
}


def escenario_valido(escenario: str | None) -> str:
    """Un escenario desconocido cae al neutro en vez de reventar: llega de
    la query string, o sea de fuera.

    Los sinónimos de `ALIAS_ESCENARIO` sí se respetan: 'optimista' es el
    del estudio, no el neutro.
    """
    if escenario in ESCENARIOS:
        return escenario
    clave = (escenario or "").strip().lower()
    return ALIAS_ESCENARIO.get(clave, ESCENARIO_POR_DEFECTO)


def cargar(escenario: str | None = None) -> dict:
    """Todos los parámetros de un escenario, más de dónde salieron.

    Devuelve un dict plano de clave -> float, con dos añadidos:
      `escenario`  cuál se usó de verdad
      `origen`     'bd' o 'respaldo', para que la respuesta lo pueda decir
    """
    esc = escenario_valido(escenario)
    try:
        filas = ParametroIngenieria.query.filter_by(escenario=esc).all()
    except Exception:
        # Sin base disponible (una prueba unitaria, por ejemplo).
        filas = []

    if not filas:
        return {**_RESPALDO[esc], "escenario": esc, "origen": "respaldo"}

    valores = {f.clave: float(f.valor) for f in filas}
    # Una clave que falte en la tabla se completa del respaldo, sin fallar,
    # pero el origen deja de ser 'bd' a secas para que se note.
    faltan = set(_RESPALDO[esc]) - set(valores)
    for clave in faltan:
        valores[clave] = _RESPALDO[esc][clave]
    return {
        **valores,
        "escenario": esc,
        "origen": "bd" if not faltan else f"bd+respaldo ({', '.join(sorted(faltan))})",
    }


def eficiencia_panel(p: dict) -> float:
    """η_FV a partir de sus cinco pérdidas.

    Antes era el número 0.805 ya multiplicado, escrito en engine.py. Así
    no se podía mover una sola pérdida sin recalcular a mano el producto —
    y la que hay que mover es la suciedad, que es la que separa un techo
    con limpieza de una parcela con deshierbe.
    """
    return (
        (1 - p["perdida_temperatura"])
        * (1 - p["perdida_espectral"])
        * (1 - p["perdida_suciedad"])
        * (1 - p["perdida_ohmica"])
        * (1 - p["perdida_controlador"])
    )


def factores_k() -> dict[str, float]:
    """clave -> K, de `calculos.accesorio_k`.

    Con el diccionario de `engine.py` como respaldo si la tabla no existe
    todavía. Mismos valores en los dos sitios, a propósito: si divergieran,
    la diferencia sería invisible.
    """
    from app.calculos.modelos_parametro import AccesorioK
    try:
        filas = AccesorioK.query.filter_by(activo=True).all()
    except Exception:
        filas = []
    if not filas:
        from app.calculos.engine import FACTOR_K
        return dict(FACTOR_K)
    return {f.clave: float(f.factor_k) for f in filas}
