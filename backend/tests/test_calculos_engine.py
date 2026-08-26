import pytest
from app.calculos.engine import (
    calcular_deficit_hidrico,
    calcular_cdt,
    calcular_potencia_bombeo
)

def test_calcular_deficit_hidrico_basico():
    # ET0=5mm/dia, Kc=1.0, Prec=0, Area=0.5ha, Ef=0.85
    # ETc = 5 * 1.0 = 5.0
    # Pe = 0 * 0.5 = 0
    # Deficit = 5.0
    # Demanda = (5.0 / 1000) * 5000 / 0.85 = 29.4117...
    etc, deficit, demanda = calcular_deficit_hidrico(et0_mm=5.0, kc=1.0, precipitacion_mm=0.0, area_ha=0.5)
    
    assert etc == 5.0
    assert deficit == 5.0
    assert 29.41 <= demanda <= 29.42

def test_calcular_deficit_hidrico_con_lluvia():
    # ET0=100mm, Kc=1.0, Prec=100mm, Area=1ha, Ef=1.0
    # ETc = 100
    # Pe = 100 * 0.5 = 50
    # Deficit = 100 - 50 = 50
    # Demanda = (50 / 1000) * 10000 / 1.0 = 500
    etc, deficit, demanda = calcular_deficit_hidrico(100.0, 1.0, 100.0, 1.0, eficiencia_riego=1.0)
    assert etc == 100.0
    assert deficit == 50.0
    assert demanda == 500.0

def test_calcular_cdt_goteo():
    # Prof=18m, Goteo (10m), Long=50m, Fric=0.05
    # CDT = 18 + 10 + (50 * 0.05) = 18 + 10 + 2.5 = 30.5
    #
    # La presión entra como NÚMERO, no como la clave del método: la tabla
    # que traducía "goteo" -> 10.0 vivía dentro de engine.py y era una
    # tercera copia del catálogo de riego (la buena está en
    # parcelas.metodo_riego). El cálculo que se comprueba es el mismo y el
    # resultado esperado no cambia.
    cdt = calcular_cdt(profundidad_pozo_m=18.0, presion_riego_m=10.0, longitud_tuberia_m=50.0, factor_friccion=0.05)
    assert cdt == 30.5


def test_calcular_cdt_sin_presion_usa_el_defecto():
    """Sin presión no se suma cero: se usa el valor de respaldo.

    Sumar cero propondría una bomba que sube el agua del pozo pero no
    alcanza la presión que el emisor necesita para funcionar.
    """
    assert calcular_cdt(profundidad_pozo_m=18.0, longitud_tuberia_m=50.0,
                        factor_friccion=0.05) == 30.5


def test_calcular_cdt_aspersion_pide_mas_carga():
    """Misma parcela, mismo pozo: la aspersión necesita más bomba.

    Es la razón de que la presión sea un dato por método y no una
    constante. 25 m contra 10 m son 15 metros más de carga.
    """
    goteo = calcular_cdt(profundidad_pozo_m=18.0, presion_riego_m=10.0)
    aspersion = calcular_cdt(profundidad_pozo_m=18.0, presion_riego_m=25.0)
    assert aspersion - goteo == 15.0

def test_calcular_potencia_bombeo_valores_reales():
    # Demanda_mes=900m3 (30m3/dia), CDT=30.5m, HSP=5.0
    # Eh_kwh = (30 * 30.5) / (367 * 0.30 * 0.80) = 915 / 88.08 = 10.388...
    # Pfv_kwp = 10.388 / (5.0 * 0.805) = 10.388 / 4.025 = 2.58...
    ph_w, pfv_kwp = calcular_potencia_bombeo(demanda_m3_mes=900.0, cdt_m=30.5, hsp=5.0, dias_mes=30)
    
    assert ph_w > 2000
    assert 2.5 <= pfv_kwp <= 2.7

def test_calcular_potencia_bombeo_sin_sol():
    ph_w, pfv_kwp = calcular_potencia_bombeo(900.0, 30.5, hsp=0.0)
    assert ph_w == 0.0
    assert pfv_kwp == 0.0
