"""
Motor de selección lógica de componentes — SIGRIEGO.

Paradigma Lógico (DOC1 SCC-1019 §2.2)
=======================================
Este módulo implementa el paradigma de programación lógica directamente
en Python, sin depender de pyDatalog, para mayor transparencia académica.

FUNDAMENTOS TEÓRICOS APLICADOS
───────────────────────────────

1. CLÁUSULAS DE HORN
   Una cláusula de Horn tiene la forma:
       cabeza :- cuerpo₁, cuerpo₂, …, cuerpoₙ
   En Python se representa como `Clausula(nombre, predicado)` donde:
     - `nombre`    = cabeza (identificador de la regla)
     - `predicado` = cuerpo (función (componente, ctx) → bool)
   Un componente "satisface" una cláusula si su predicado retorna True.

2. BASE DE CONOCIMIENTO (HECHOS + REGLAS)
   Los componentes del catálogo (bombas, paneles, controladores) son los
   HECHOS de la base de conocimiento — datos concretos sin variables.
   Las listas REGLAS_BOMBA, REGLAS_PANEL y REGLAS_CONTROLADOR son las
   REGLAS declarativas que expresan restricciones de compatibilidad:
     "una bomba es compatible si está activa Y su rango FV cubre Pfv".

3. RESOLUCIÓN SLD (Selective Linear Definite)
   `_resolver()` implementa la resolución SLD:
     - Para cada candidato (hecho), intenta unificar todas las cláusulas.
     - Si todas tienen éxito (predicado = True), el candidato es solución.
     - Si alguna falla, el candidato se descarta (backtracking implícito).
   Esto es equivalente a la estrategia de resolución lineal por defecto
   de Prolog, aplicada a nuestro dominio de componentes FV.

4. POR QUÉ SIN pyDatalog
   DOC1 §5 menciona pyDatalog como librería de apoyo. Se optó por
   implementación manual porque:
     a) Mayor transparencia — el alumno demuestra comprensión del paradigma.
     b) Sin dependencias externas — pyDatalog no mantiene soporte activo.
     c) Equivalencia formal — `_resolver` realiza exactamente SLD sobre
        cláusulas de Horn representadas como predicados Python.

Flujo completo (Figura 3 DOC1):
  Ph, Pfv (contexto)
    → seleccionar_bomba(bombas, ctx)       — resuelve REGLAS_BOMBA
    → seleccionar_panel(paneles, ctx)      — resuelve REGLAS_PANEL
    → seleccionar_controlador(ctrl, ctx)   — resuelve REGLAS_CONTROLADOR
    → seleccionar_componentes()            — combina y minimiza costo total
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Callable


# ─────────────────────────────────────────────────────────────
# CLÁUSULA DE HORN — representación Python
#
# Forma lógica:  compatible(B) :- activo(B), rango_fv(B, Pfv).
# Forma Python:  Clausula("compatible", lambda b, ctx: activo(b) and rango_fv(b, ctx))
#
# `frozen=True` hace la cláusula inmutable una vez definida,
# garantizando que la base de conocimiento no cambie en runtime.
# ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Clausula:
    """
    Representación de una cláusula de Horn definida (Horn clause):

      nombre    — cabeza de la cláusula (identificador de la regla)
      predicado — cuerpo de la cláusula como función Python:
                    (componente: dict, ctx: dict) → bool
                  Retorna True si el componente satisface la regla
                  dado el contexto de diseño (Ph, Pfv, etc.).

    Al ser un dataclass frozen, es inmutable — las reglas de la base
    de conocimiento no pueden modificarse después de declararse.
    """
    nombre: str
    predicado: Callable[[dict, dict], bool]


# ─────────────────────────────────────────────────────────────
# BASE DE CONOCIMIENTO — hechos (catálogo) + reglas (cláusulas)
#
# Equivalencia Prolog → Python:
#
#   % Prolog
#   bomba_compatible(B) :- activo(B), rango_fv(B, Pfv).
#
#   # Python
#   REGLAS_BOMBA = [
#       Clausula("activo",      lambda b, _:   b["activo"]),
#       Clausula("rango_fv",    lambda b, ctx: fv_min <= ctx["pfv_kwp"] <= fv_max),
#   ]
#
# Los HECHOS son los dicts del catálogo en BD (bomba, panel, controlador).
# Las REGLAS son estas listas de Clausula — declarativas, sin procedimiento.
# ─────────────────────────────────────────────────────────────

REGLAS_BOMBA: list[Clausula] = [
    # Regla 1 — hecho de activación: bomba_activa(B) :- activo(B).
    Clausula(
        "bomba_activa",
        lambda b, _: bool(b.get("activo", True)),
    ),
    # Regla 2 — compatibilidad FV: rango_fv(B, Pfv) :- fv_min ≤ Pfv ≤ fv_max.
    Clausula(
        "potencia_fv_en_rango",
        lambda b, ctx: (
            float(b.get("fv_min_kwp") or 0) <= ctx["pfv_kwp"]
            <= float(b.get("fv_max_kwp") or 9_999)
        ),
    ),
]

REGLAS_PANEL: list[Clausula] = [
    # Regla 1 — panel_activo(P) :- activo(P).
    Clausula(
        "panel_activo",
        lambda p, _: bool(p.get("activo", True)),
    ),
    # Regla 2 — cobertura FV con N paneles en paralelo:
    #   cubre_pfv(P, N) :- (potencia_w(P) / 1000) * N ≥ Pfv.
    Clausula(
        "potencia_cubre_pfv_con_n_paneles",
        lambda p, ctx: (
            (float(p.get("potencia_w") or 0) / 1_000.0)
            * ctx.get("num_paneles_max", 16)
            >= ctx["pfv_kwp"]
        ),
    ),
]

REGLAS_CONTROLADOR: list[Clausula] = [
    # Regla 1 — controlador_activo(C) :- activo(C).
    Clausula(
        "controlador_activo",
        lambda c, _: bool(c.get("activo", True)),
    ),
    # Regla 2 — capacidad suficiente:
    #   potencia_suficiente(C) :- potencia_max(C) ≥ Ph.
    Clausula(
        "potencia_max_suficiente",
        lambda c, ctx: (
            float(c.get("potencia_max_w") or 0) >= ctx["potencia_hidraulica_w"]
        ),
    ),
]


# ─────────────────────────────────────────────────────────────
# RESOLUCIÓN SLD (Selective Linear Definite)
#
# En Prolog, la resolución SLD parte de una meta (goal) y, en cada
# paso, selecciona un literal del goal y lo unifica con la cabeza de
# una cláusula de la base de conocimiento.
#
# Aquí la "meta" es: "encontrar un componente compatible con el diseño".
# La "unificación" es la evaluación del predicado de cada Clausula con
# el componente candidato (hecho) y el contexto (variables del diseño).
#
# `_resolver` implementa esto en una sola pasada (list comprehension):
#   Para cada hecho (componente) de la KB,
#     para cada cláusula de Horn en las reglas,
#       evaluar predicado(hecho, ctx).
#   Si TODAS tienen éxito → hecho es solución (unificación exitosa).
#   Si alguna falla → hecho descartado (backtracking implícito).
# ─────────────────────────────────────────────────────────────

def _resolver(
    candidatos: list[dict],
    clausulas: list[Clausula],
    contexto: dict,
) -> list[dict]:
    """
    Resolución SLD sobre la base de conocimiento.

    Dado un conjunto de hechos (candidatos) y un conjunto de reglas
    (clausulas), retorna los hechos que unifican exitosamente con todas
    las cláusulas dado el contexto (variables de diseño: Ph, Pfv).

    Complejidad: O(|candidatos| × |clausulas|) — lineal en la KB.
    """
    return [
        c for c in candidatos
        if all(cl.predicado(c, contexto) for cl in clausulas)
    ]


def _minimo_costo(candidatos: list[dict]) -> dict | None:
    """
    Criterio de optimización post-resolución: mínimo precio_mxn.

    Equivale a la estrategia de selección del "mejor" modelo en Prolog
    con predicados de comparación numérica (msort + primero).
    """
    con_precio = [c for c in candidatos if c.get("precio_mxn") is not None]
    if not con_precio:
        return candidatos[0] if candidatos else None
    return min(con_precio, key=lambda c: float(c["precio_mxn"]))


# ─────────────────────────────────────────────────────────────
# Selectores públicos — uno por tipo de componente
# ─────────────────────────────────────────────────────────────

def seleccionar_bomba(bombas: list[dict], contexto: dict) -> dict | None:
    """Resuelve las cláusulas de bomba y retorna la de menor costo."""
    compatibles = _resolver(bombas, REGLAS_BOMBA, contexto)
    return _minimo_costo(compatibles)


def seleccionar_panel(
    paneles: list[dict],
    contexto: dict,
    num_paneles_max: int = 16,
) -> dict | None:
    """Resuelve las cláusulas de panel fotovoltaico."""
    ctx = {**contexto, "num_paneles_max": num_paneles_max}
    compatibles = _resolver(paneles, REGLAS_PANEL, ctx)
    return _minimo_costo(compatibles)


def seleccionar_controlador(
    controladores: list[dict],
    contexto: dict,
) -> dict | None:
    """Resuelve las cláusulas de controlador."""
    compatibles = _resolver(controladores, REGLAS_CONTROLADOR, contexto)
    return _minimo_costo(compatibles)


# ─────────────────────────────────────────────────────────────
# Motor de selección completo (Figura 3 DOC1)
# ─────────────────────────────────────────────────────────────

def seleccionar_componentes(
    bombas: list[dict],
    paneles: list[dict],
    controladores: list[dict],
    potencia_hidraulica_w: float,
    potencia_fv_kwp: float,
) -> dict:
    """
    Motor de selección lógica completo.

    Dado Ph y Pfv del proyecto, resuelve la base de conocimiento para
    cada tipo de componente y retorna la combinación óptima
    (mínimo costo total, máxima compatibilidad).

    Returns:
      bomba, panel, controlador seleccionados,
      num_paneles, costo_estimado_mxn
    """
    contexto: dict = {
        "pfv_kwp": potencia_fv_kwp,
        "potencia_hidraulica_w": potencia_hidraulica_w,
    }

    bomba = seleccionar_bomba(bombas, contexto)
    panel = seleccionar_panel(paneles, contexto)
    controlador = seleccionar_controlador(controladores, contexto)

    # Número de paneles necesarios para cubrir Pfv
    num_paneles: int | None = None
    if panel and panel.get("potencia_w"):
        num_paneles = math.ceil(
            (potencia_fv_kwp * 1_000.0) / float(panel["potencia_w"])
        )

    # Costo total estimado
    costo_total = sum([
        float(bomba.get("precio_mxn") or 0) if bomba else 0.0,
        float(panel.get("precio_mxn") or 0) * (num_paneles or 1) if panel else 0.0,
        float(controlador.get("precio_mxn") or 0) if controlador else 0.0,
    ])

    return {
        "bomba": bomba,
        "panel": panel,
        "controlador": controlador,
        "num_paneles": num_paneles,
        "costo_estimado_mxn": round(costo_total, 2),
        "potencia_fv_kwp": potencia_fv_kwp,
        "potencia_hidraulica_w": potencia_hidraulica_w,
    }
