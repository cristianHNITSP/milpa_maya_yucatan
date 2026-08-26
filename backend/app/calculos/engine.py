"""
Núcleo funcional del módulo de cálculo — SIMDES.
Refactorizado a "Cerebro Dinámico" bajo paradigma funcional y tipado estricto.
"""
from __future__ import annotations
from typing import NamedTuple

# ─────────────────────────────────────────────────────────────
# Constantes de Ingeniería (Tercer Informe CICY / Estándares Riego)
# ─────────────────────────────────────────────────────────────
_ETA_BOMBA: float = 0.30            # Eficiencia conjunto motor-bomba (CICY)
_ETA_TRANSPORTE: float = 0.80       # Eficiencia de conducción
_ETA_PANEL: float = 0.805           # Factor de pérdidas (Temperatura + Suciedad)
_FACTOR_CONVERSION_KWH: float = 367.0  # Factor volumétrico (m4/kWh)

# `_PRESION_RIEGO` vivía aquí como {"goteo": 10.0, "aspersion": 25.0}. Era
# la TERCERA copia de la caracterización del método de riego —la base, el
# diccionario de brain.py y esta— y la única que no se podía corregir sin
# tocar código. Ahora la presión llega como parámetro y su origen es
# `parcelas.metodo_riego.presion_m`; este módulo vuelve a ser lo que dice
# ser: funciones puras de ingeniería, sin catálogos dentro.
_PRESION_RIEGO_DEFECTO: float = 10.0

class ResultadoAgronomico(NamedTuple):
    """Contenedor para balance hídrico mensual."""
    mes: int
    et0_mm: float
    etc_mm: float
    precipitacion_mm: float
    deficit_mm: float
    demanda_m3: float
    hsp: float
    potencia_hidraulica_w: float = 0.0
    potencia_fv_kwp: float = 0.0
    balance_kwh: float = 0.0

# ─────────────────────────────────────────────────────────────
# Funciones Puras
# ─────────────────────────────────────────────────────────────

def calcular_deficit_hidrico(
    et0_mm: float,
    kc: float,
    precipitacion_mm: float,
    area_ha: float,
    eficiencia_riego: float = 0.85,
) -> tuple[float, float, float]:
    """
    Balance hídrico con Tropicalización (50% lluvia útil en suelo kárstico).
    deficit_mm = max(0.0, ETc - Pe).
    """
    etc_mm = et0_mm * kc
    pe_mm = precipitacion_mm * 0.50  # 50% Efectiva (CICY/Yucatán)
    deficit_mm = max(0.0, etc_mm - pe_mm)
    
    area_m2 = area_ha * 10_000.0
    demanda_m3 = (deficit_mm / 1_000.0) * area_m2 / eficiencia_riego
    
    return round(etc_mm, 2), round(deficit_mm, 2), round(demanda_m3, 2)

def calcular_cdt(
    profundidad_pozo_m: float,
    presion_riego_m: float | None = None,
    longitud_tuberia_m: float = 50.0,
    factor_friccion: float = 0.05,
) -> float:
    """Carga Dinámica Total (m.c.a).

    `presion_riego_m` es la presión de trabajo del emisor, en metros de
    columna de agua. Antes esta función recibía la CLAVE del método de
    riego y la traducía con una tabla propia; recibir el número la deja
    como función pura y quita una copia del catálogo (ver arriba).
    """
    presion_riego = (
        presion_riego_m if presion_riego_m is not None else _PRESION_RIEGO_DEFECTO
    )
    perdidas_friccion = longitud_tuberia_m * factor_friccion
    return round(profundidad_pozo_m + presion_riego + perdidas_friccion, 2)

def calcular_potencia_bombeo(
    demanda_m3_mes: float,
    cdt_m: float,
    hsp: float,
    dias_mes: int = 30,
) -> tuple[float, float]:
    """
    Calcula potencia hidráulica (W) y fotovoltaica (kWp).
    Basado en el factor 367 y eficiencias CICY.
    """
    if hsp <= 0 or dias_mes <= 0:
        return 0.0, 0.0

    vol_diario_m3 = demanda_m3_mes / dias_mes
    
    # Eh (kWh) = (V * CDT) / (367 * n_bomba * n_transporte)
    eh_kwh = (vol_diario_m3 * cdt_m) / (
        _FACTOR_CONVERSION_KWH * _ETA_BOMBA * _ETA_TRANSPORTE
    )
    
    # Pfv (kWp) = Eh / (HSP * n_panel)
    pfv_kwp = eh_kwh / (hsp * _ETA_PANEL)
    
    # Ph (W) = (Pfv * 1000) * n_panel (Potencia hidráulica de diseño)
    ph_w = (pfv_kwp * 1_000.0) * _ETA_PANEL
    
    return round(ph_w, 2), round(pfv_kwp, 3)
