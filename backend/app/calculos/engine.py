"""
Núcleo funcional del módulo de cálculo — SIGRIEGO.

Paradigma Funcional (DOC1 SCC-1019 §2.1)
=========================================
Este módulo implementa íntegramente el paradigma funcional en Python,
aplicando sus cuatro características esenciales:

1. FUNCIONES PURAS
   Cada función `calcular_*` satisface la definición formal de función pura:
     - Determinismo   : f(x) siempre retorna el mismo resultado para el mismo x.
     - Sin efectos    : no modifica variables globales, BD, archivos ni estado.
   Esto garantiza reproducibilidad total de los cálculos agronómicos y facilita
   las pruebas unitarias (pytest), ya que no se requieren mocks de estado.

2. INMUTABILIDAD
   `ResultadoMes` es un NamedTuple — estructura de datos inmutable de Python.
   Una vez creado, ningún campo puede modificarse. Las constantes físicas
   (_DENSIDAD_AGUA_KG_M3, _GRAVEDAD_M_S2) son módulo-level y nunca reasignadas.
   Esto evita efectos secundarios no deseados al pasar datos entre funciones.

3. EVALUACIÓN PEREZOSA (lazy evaluation)
   `serie_mensual` es un generador Python (contiene `yield`).
   Produce un ResultadoMes por iteración, bajo demanda, sin cargar todos los
   meses en memoria simultáneamente. Para 106 municipios × 12 meses, esto
   reduce el uso de memoria de O(n·12) a O(1) por iteración.
   Referencia: DOC1 §2.1 — "series temporales … mediante generadores y
   estructuras de evaluación bajo demanda".

4. COMPOSICIÓN DE FUNCIONES
   `calcular_proyecto_completo` actúa como pipeline de composición:
     evaporacion_mm → calcular_eto_simplificada
     eto            → calcular_demanda_hidrica
     demanda        → calcular_potencia_hidraulica
     ph             → calcular_potencia_fv
     pfv, ph        → calcular_energia_disponible / calcular_balance_energetico
   Cada función recibe la salida de la anterior — composición f∘g∘h en Python.

Herramienta: Python 3.12 + GeoPandas (superconjunto de Pandas con SIG).
Framework:   Flask (API REST OOP) — equivalente al DOC1 §2.3 con Django.

Fórmulas de referencia:
  Q   = ETo [m/día] × Kc × Área [m²] / η_riego × días     (FAO-56)
  P   = (Q [m³/s] × ρ × g × H) / η_bomba                  (Potencia hidráulica)
  Pfv = (Ph [kW] × h_día) / (HSP × η_sistema)              (Dimensionamiento FV)
"""
from __future__ import annotations

import math
from typing import Generator, NamedTuple


# ─────────────────────────────────────────────────────────────
# Constantes físicas — inmutabilidad: valores fijos a nivel módulo,
# nunca reasignadas durante la ejecución (paradigma funcional §2.1)
# ─────────────────────────────────────────────────────────────
_DENSIDAD_AGUA_KG_M3: float = 1_000.0
_GRAVEDAD_M_S2: float = 9.81
_HORAS_DIA: float = 24.0


# ─────────────────────────────────────────────────────────────
# Tipo de valor inmutable por mes
# NamedTuple = estructura de datos funcional: inmutable por definición.
# Una vez instanciado, ningún campo puede reasignarse (a diferencia de
# una clase regular o un dict). Esto garantiza que los resultados
# intermedios del pipeline no sean alterados por etapas posteriores.
# ─────────────────────────────────────────────────────────────
class ResultadoMes(NamedTuple):
    mes: int
    eto_mm_dia: float
    demanda_m3: float
    potencia_hidraulica_w: float
    energia_req_kwh: float
    energia_disp_kwh: float
    balance_kwh: float


# ─────────────────────────────────────────────────────────────
# Funciones puras — Hidrología y energía (DOC1 §2.1)
# Cada función cumple:
#   · Determinismo  — f(x) == f(x) siempre
#   · Sin efectos   — no modifica ninguna variable externa
#   · Testeabilidad — pytest sin mocks de estado
# ─────────────────────────────────────────────────────────────

def calcular_eto_simplificada(evaporacion_mm_dia: float) -> float:
    """
    ETo simplificada a partir de evaporación de bandeja (factor 0.75).

    FUNCIÓN PURA — no accede ni modifica estado externo.
    Misma entrada siempre produce la misma salida (determinismo).
    """
    return round(evaporacion_mm_dia * 0.75, 3)


def calcular_demanda_hidrica(
    eto_mm_dia: float,
    kc: float,
    area_ha: float,
    eficiencia_riego: float = 0.85,
    dias_mes: int = 30,
) -> float:
    """
    Demanda hídrica mensual en m³.

    Q_mensual = ETo [m/día] × Kc × Area [m²] / η_riego × días    (FAO-56)

    FUNCIÓN PURA — todos los parámetros son entrada; ninguno se modifica.
    Usada como primera etapa del pipeline de composición.
    """
    eto_m_dia = eto_mm_dia / 1_000.0
    area_m2 = area_ha * 10_000.0
    demanda_m3_dia = eto_m_dia * kc * area_m2 / eficiencia_riego
    return round(demanda_m3_dia * dias_mes, 2)


def calcular_potencia_hidraulica(
    caudal_m3_dia: float,
    altura_total_m: float,
    eficiencia_bomba: float = 0.70,
    horas_bombeo_dia: float = 6.0,
) -> float:
    """
    Potencia hidráulica requerida en Watts.

    P = (Q [m³/s] × ρ × g × H) / η_bomba

    FUNCIÓN PURA — consume la salida de `calcular_demanda_hidrica`
    (composición de funciones: Q → P).
    """
    if horas_bombeo_dia <= 0:
        return 0.0
    caudal_m3_s = caudal_m3_dia / (horas_bombeo_dia * 3_600.0)
    potencia_w = (
        caudal_m3_s * _DENSIDAD_AGUA_KG_M3 * _GRAVEDAD_M_S2 * altura_total_m
    ) / eficiencia_bomba
    return round(potencia_w, 2)


def calcular_potencia_fv(
    potencia_hidraulica_w: float,
    hsp: float,
    eficiencia_sistema: float = 0.90,
) -> float:
    """
    Potencia del sistema fotovoltaico en kWp.

    Pfv = (Ph [kW] × h_día) / (HSP × η_sistema)

    FUNCIÓN PURA — consume Ph (salida de `calcular_potencia_hidraulica`).
    Tercer eslabón en el pipeline de composición: Q → P → Pfv.
    """
    if hsp <= 0 or eficiencia_sistema <= 0:
        return 0.0
    ph_kw = potencia_hidraulica_w / 1_000.0
    return round((ph_kw * _HORAS_DIA) / (hsp * eficiencia_sistema), 3)


def calcular_energia_disponible(hsp: float, potencia_fv_kwp: float) -> float:
    """Energía solar disponible al día en kWh. FUNCIÓN PURA."""
    return round(hsp * potencia_fv_kwp, 3)


def calcular_balance_energetico(
    energia_disponible_kwh: float,
    energia_requerida_kwh: float,
) -> float:
    """Balance energético en kWh. Positivo = superávit, negativo = déficit."""
    return round(energia_disponible_kwh - energia_requerida_kwh, 3)


# ─────────────────────────────────────────────────────────────
# EVALUACIÓN PEREZOSA (DOC1 §2.1)
# `serie_mensual` es un generador Python (contiene `yield`).
# El cuerpo de la función NO se ejecuta al llamarla — devuelve un
# objeto generator. Cada llamada a next() procesa un mes y suspende
# la ejecución hasta la siguiente llamada.
#
# Ventaja para SIGRIEGO: 106 municipios × 12 meses = 1272 iteraciones
# potenciales. Con lazy evaluation, sólo se computa el mes solicitado,
# sin crear una lista de 1272 elementos en memoria.
#
# Referencia DOC1 §2.1: "series temporales de datos climáticos mensuales
# (12 meses × 106 municipios) se procesarán mediante generadores y
# estructuras de evaluación bajo demanda".
# ─────────────────────────────────────────────────────────────

def serie_mensual(
    datos_mensuales: list[dict],
    kc: float,
    area_ha: float,
    altura_total_m: float,
    eficiencia_bomba: float = 0.70,
    eficiencia_riego: float = 0.85,
) -> Generator[ResultadoMes, None, None]:
    """
    Generador perezoso (lazy) — produce un ResultadoMes por iteración.

    La palabra clave `yield` convierte esta función en un generador:
    la ejecución se suspende tras cada yield y se reanuda en la siguiente
    llamada a next(), consumiendo memoria O(1) por iteración.

    Internamente encadena funciones puras (composición):
      evaporacion_mm → ETo → demanda → Ph → Pfv → energía → balance

    datos_mensuales: lista de dicts con claves:
      - mes            (int 1-12)
      - evaporacion_mm (float, mm/día)
      - hsp            (float, kWh/m²/día — Horas Solar Pico)
      - dias           (int, días del mes; default 30)
    """
    for d in datos_mensuales:
        dias = d.get("dias", 30)
        hsp = float(d.get("hsp", 6.0))

        eto = calcular_eto_simplificada(float(d["evaporacion_mm"]))
        demanda = calcular_demanda_hidrica(eto, kc, area_ha, eficiencia_riego, dias)
        ph = calcular_potencia_hidraulica(demanda, altura_total_m, eficiencia_bomba, hsp)
        pfv = calcular_potencia_fv(ph, hsp)
        e_disp = calcular_energia_disponible(hsp, pfv)
        e_req = round(ph / 1_000.0 * dias, 3)
        balance = calcular_balance_energetico(e_disp, e_req)

        yield ResultadoMes(
            mes=int(d["mes"]),
            eto_mm_dia=eto,
            demanda_m3=demanda,
            potencia_hidraulica_w=ph,
            energia_req_kwh=e_req,
            energia_disp_kwh=e_disp,
            balance_kwh=balance,
        )


# ─────────────────────────────────────────────────────────────
# COMPOSICIÓN DE FUNCIONES (DOC1 §2.1)
# `calcular_proyecto_completo` materializa el pipeline completo:
#
#   datos_mensuales
#     └─► serie_mensual()          [generador — lazy]
#           ├─► calcular_eto_simplificada()
#           ├─► calcular_demanda_hidrica()
#           ├─► calcular_potencia_hidraulica()
#           ├─► calcular_potencia_fv()
#           ├─► calcular_energia_disponible()
#           └─► calcular_balance_energetico()
#     └─► list()                   [materialización eager aquí]
#     └─► max() / sum()            [agregación sobre ResultadoMes inmutables]
#
# Cada etapa recibe la salida de la anterior — composición f∘g∘h.
# Referencia DOC1 §2.1: "los cálculos … se encadenarán como funciones
# composibles, facilitando la prueba unitaria de cada componente".
# ─────────────────────────────────────────────────────────────

def calcular_proyecto_completo(
    datos_mensuales: list[dict],
    kc: float,
    area_ha: float,
    altura_total_m: float,
    eficiencia_bomba: float = 0.70,
    eficiencia_riego: float = 0.85,
) -> dict:
    """
    Pipeline de composición de funciones puras — resultado completo del proyecto.

    Convierte el generador perezoso `serie_mensual` en lista (materialización
    eager) solo cuando todos los resultados son necesarios para la agregación.

    Retorna:
      - area_ha, deficit_max_m3_dia, potencia_hidraulica_w
      - potencia_fv_kwp, hsp_promedio
      - resultados_mensuales: list[ResultadoMes._asdict()]
    """
    # Materialización: lazy → eager (único punto donde se evalúa todo el generador)
    resultados: list[ResultadoMes] = list(
        serie_mensual(
            datos_mensuales, kc, area_ha, altura_total_m,
            eficiencia_bomba, eficiencia_riego,
        )
    )

    if not resultados:
        return {"area_ha": area_ha, "resultados_mensuales": []}

    # Mes crítico: máxima demanda hídrica
    mes_critico = max(resultados, key=lambda r: r.demanda_m3)
    hsp_prom = (
        sum(d.get("hsp", 0.0) for d in datos_mensuales) / len(datos_mensuales)
    )
    pfv = calcular_potencia_fv(mes_critico.potencia_hidraulica_w, hsp_prom)

    return {
        "area_ha": area_ha,
        "deficit_max_m3_dia": round(mes_critico.demanda_m3 / 30.0, 2),
        "cdt_m": altura_total_m,
        "potencia_hidraulica_w": mes_critico.potencia_hidraulica_w,
        "potencia_fv_kwp": pfv,
        "hsp_promedio": round(hsp_prom, 2),
        "resultados_mensuales": [r._asdict() for r in resultados],
    }
