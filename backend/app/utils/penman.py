"""
Módulo utilitario para el cálculo de Evapotranspiración de Referencia (ET0).
Implementación de la ecuación de Penman-Monteith de la FAO-56.
"""

import math
from typing import Dict, Any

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
    dias_mes: int = 30
) -> float:
    """
    Calcula la ET0 mensual en mm/mes usando la fórmula de Penman-Monteith (FAO-56).
    
    Args:
        t_min: Temperatura mínima (°C)
        t_max: Temperatura máxima (°C)
        t_mean: Temperatura media (°C)
        rh: Humedad relativa (%)
        u2: Velocidad del viento a 2m (m/s)
        rs: Radiación solar incidente (MJ/m²/día)
        lat: Latitud (grados decimales)
        alt: Altitud sobre el nivel del mar (m)
        mes: Número de mes (1-12)
        dias_mes: Días del mes para la acumulación
        
    Returns:
        ET0 mensual en mm/mes.
    """
    # 1. Constantes y parámetros iniciales
    P = 101.3 * ((293 - 0.0065 * alt) / 293)**5.26  # Presión atmosférica (kPa)
    gamma = 0.665 * 10**-3 * P                       # Constante psicrométrica (kPa/°C)
    
    # 2. Pendiente de la curva de presión de vapor (delta)
    delta = (4098 * (0.6108 * math.exp((17.27 * t_mean) / (t_mean + 237.3)))) / (t_mean + 237.3)**2
    
    # 3. Presión de vapor
    es_tmax = 0.6108 * math.exp((17.27 * t_max) / (t_max + 237.3))
    es_tmin = 0.6108 * math.exp((17.27 * t_min) / (t_min + 237.3))
    es = (es_tmax + es_tmin) / 2
    ea = (rh / 100.0) * es
    
    # 4. Radiación neta (Rn) - Simplificación para climatología mensual
    # Rn = Rns - Rnl
    # Para fines de este backend, usaremos Rs directamente ajustado si no hay Rn
    # En NASA POWER ALLSKY_SFC_SW_DWN es Rs.
    # Usamos factor de albedo estándar 0.23 para pasto de referencia.
    rns = (1 - 0.23) * rs
    
    # Radiación neta de onda larga (Rnl) - Estimación simplificada
    sigma = 4.903 * 10**-9 # Constante de Stefan-Boltzmann [MJ K-4 m-2 day-1]
    tk_max = t_max + 273.16
    tk_min = t_min + 273.16
    rnl = sigma * ((tk_max**4 + tk_min**4) / 2) * (0.34 - 0.14 * math.sqrt(ea)) * 0.8 # Factor 0.8 por nubosidad media
    
    rn = rns - rnl
    g = 0  # Flujo de calor del suelo (insignificante para promedios mensuales)
    
    # 5. Fórmula final FAO-56 Penman-Monteith (diaria)
    numerador = 0.408 * delta * (rn - g) + gamma * (900 / (t_mean + 273)) * u2 * (es - ea)
    denominador = delta + gamma * (1 + 0.34 * u2)
    
    eto_dia = numerador / denominador
    
    return round(eto_dia * dias_mes, 2)
