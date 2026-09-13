"""Penman-Monteith contra FAO-56, ancla por ancla.

Ninguna de estas pruebas compara el módulo consigo mismo. Todas apuntan a
un número PUBLICADO —un ejemplo resuelto o una tabla del propio FAO-56—,
que es la regla que este proyecto aprendió por las malas: había una prueba
que afirmaba «el informe calcula 0.483 m» cuando el informe dice 0.1083, y
lo único que hacía era congelar un error nuestro.

Fuente: Allen, Pereira, Raes & Smith (1998), FAO Irrigation and Drainage
Paper 56. Ejemplos 8 y 11 en el capítulo 3; ejemplo 18 en el capítulo 4.
"""

import math

import pytest

from app.utils.penman import (
    ALBEDO_PASTO,
    STEFAN_BOLTZMANN,
    calcular_penman_mensual,
    factor_nubosidad,
    radiacion_extraterrestre,
    radiacion_extraterrestre_mensual,
    radiacion_solar_despejada,
    viento_a_2m,
)

# FAO-56, Ejemplo 18: Uccle (Bruselas), 6 de julio.
UCCLE_LAT = 50 + 48 / 60
UCCLE_ALT = 100.0
UCCLE_DIA_JULIANO = 187          # 6 de julio
UCCLE_T_MAX = 21.5
UCCLE_T_MIN = 12.3
UCCLE_ES = 1.997                 # kPa, dado por el ejemplo
UCCLE_EA = 1.409                 # kPa, dado por el ejemplo
UCCLE_RS = 22.07                 # MJ/m²/día
UCCLE_U10_KMH = 10.0             # el ejemplo da el viento a 10 m, en km/h


# ── Radiación extraterrestre (ecs. 21, 23, 24, 25) ──────────────────────

def test_ra_ejemplo_8_del_fao56():
    """20°S, 3 de septiembre (J=246) ⇒ Ra = 32.2 MJ/m²/día."""
    assert radiacion_extraterrestre(-20.0, 246) == pytest.approx(32.2, abs=0.05)


def test_ra_ejemplo_18_del_fao56():
    """50°48'N, 6 de julio (J=187) ⇒ Ra = 41.09 MJ/m²/día.

    Segunda latitud y segundo hemisferio a propósito: una sola comprobación
    puede pasar por casualidad con el signo de la declinación mal puesto.
    """
    assert radiacion_extraterrestre(UCCLE_LAT, UCCLE_DIA_JULIANO) == pytest.approx(
        41.09, abs=0.02
    )


def test_ra_mensual_promedia_el_mes_y_no_toma_el_dia_15():
    """El promedio del mes NO es el valor del día 15.

    Si lo fuera, esta función sobraría. En julio a 50°N la curva de Ra
    está en su máximo y es cóncava, así que el promedio queda por DEBAJO
    del día central — que es justamente el sesgo que se evita.
    """
    lat = UCCLE_LAT
    promedio = radiacion_extraterrestre_mensual(lat, 7)
    dia_15 = radiacion_extraterrestre(lat, 196)   # 15 de julio

    assert promedio != pytest.approx(dia_15, abs=0.01)
    assert promedio < dia_15

    # Y sigue siendo un promedio de verdad: cae entre el mínimo y el
    # máximo de los días del mes.
    dias = [radiacion_extraterrestre(lat, j) for j in range(182, 213)]
    assert min(dias) <= promedio <= max(dias)


# ── Cielo despejado (ec. 37) ────────────────────────────────────────────

def test_rso_ejemplo_18_del_fao56():
    """Ra = 41.09 a 100 m ⇒ Rso = 30.90 MJ/m²/día."""
    assert radiacion_solar_despejada(41.09, UCCLE_ALT) == pytest.approx(30.90, abs=0.01)


# ── Viento (ec. 47) ─────────────────────────────────────────────────────

def test_viento_a_2m_ejemplo_18_del_fao56():
    """10 km/h medidos a 10 m ⇒ u2 = 2.078 m/s."""
    assert viento_a_2m(UCCLE_U10_KMH / 3.6) == pytest.approx(2.078, abs=0.001)


def test_el_factor_a_10m_es_0_748():
    """FAO-56 tabula 0.748 para z = 10 m."""
    assert viento_a_2m(1.0) == pytest.approx(0.748, abs=0.0005)


def test_el_viento_del_dosel_es_incompatible_con_el_perfil_logaritmico():
    """La regresión del hallazgo, escrita como prueba.

    Valladolid: WS2M = 0.01 m/s contra WS10M = 1.23 m/s. La ec. 47 dice
    que sobre pasto de referencia el de 2 m tendría que ser 0.92. Que la
    medición dé 0.01 no significa que no corra el aire: significa que ese
    sensor está DENTRO del dosel y no describe la superficie de
    referencia. Esta prueba existe para que, si alguien vuelve a meter
    WS2M en la fórmula, quede claro qué se está aceptando.
    """
    ws2m_valladolid = 0.01
    ws10m_valladolid = 1.23

    esperado = viento_a_2m(ws10m_valladolid)
    assert esperado == pytest.approx(0.92, abs=0.01)
    assert ws2m_valladolid < esperado / 10          # dos órdenes de magnitud

    # En la costa, sin dosel, los dos sensores sí concuerdan (Progreso).
    assert viento_a_2m(5.43) == pytest.approx(4.06, abs=0.05)


# ── Nubosidad (ec. 39) ──────────────────────────────────────────────────

def test_rnl_ejemplo_11_del_fao56():
    """Rio de Janeiro, mayo: Rnl = 3.5 MJ/m²/día.

    Es la prueba que caza el 0.8 clavado: con el factor calculado sale
    3.5, con 0.8 sale 4.1 — un 16 % más de pérdida de onda larga, o sea
    una ET0 sistemáticamente corta.
    """
    t_max, t_min, ea, rs, rso = 25.1, 19.1, 2.1, 14.5, 18.8
    cuerpo = (
        STEFAN_BOLTZMANN
        * (((t_max + 273.16) ** 4 + (t_min + 273.16) ** 4) / 2)
        * (0.34 - 0.14 * math.sqrt(ea))
    )

    assert cuerpo * factor_nubosidad(rs, rso) == pytest.approx(3.5, abs=0.05)
    assert cuerpo * 0.8 == pytest.approx(4.09, abs=0.05)


def test_el_factor_de_nubosidad_no_pasa_de_uno_aunque_rs_supere_a_rso():
    """Propiedad física, no un número copiado.

    Rs de satélite a veces supera a Rso. Sin cota, el factor pasa de 1: se
    perdería MÁS calor con nubes que a cielo despejado, que es lo
    contrario de lo que las nubes hacen.
    """
    assert factor_nubosidad(rs=35.0, rso=30.0) == 1.0
    assert factor_nubosidad(rs=30.0, rso=30.0) == pytest.approx(1.0)
    assert 0 < factor_nubosidad(rs=1.0, rso=30.0) <= 1.0
    # Sin Rso no hay razón que calcular: se cae a cielo despejado, que es
    # el supuesto conservador (máxima pérdida, ET0 más baja).
    assert factor_nubosidad(rs=20.0, rso=0.0) == 1.0


# ── La ecuación completa (ec. 6) ────────────────────────────────────────

def test_et0_completa_ejemplo_18_del_fao56():
    """Uccle, 6 de julio ⇒ ETo = 3.9 mm/día.

    El equivalente de Blasius para la fricción: un caso resuelto de
    principio a fin por una fuente externa. El módulo da 3.879; el ejemplo
    publica 3.9 porque redondea Δ a 0.122 y γ a 0.0666 por el camino.

    El viento entra como los 10 km/h A 10 M que da el ejemplo, así que
    esta prueba también recorre la ec. 47.
    """
    et0 = calcular_penman_mensual(
        t_min=UCCLE_T_MIN,
        t_max=UCCLE_T_MAX,
        t_mean=(UCCLE_T_MAX + UCCLE_T_MIN) / 2,
        rh=UCCLE_EA / UCCLE_ES * 100,
        u2=0.0,                      # se ignora al pasar u10
        rs=UCCLE_RS,
        lat=UCCLE_LAT,
        alt=UCCLE_ALT,
        mes=7,
        u10=UCCLE_U10_KMH / 3.6,
        dia_juliano=UCCLE_DIA_JULIANO,
    )
    assert et0 == pytest.approx(3.9, abs=0.03)


def test_los_terminos_de_radiacion_del_ejemplo_18():
    """Rns, Rnl y Rn del mismo ejemplo, uno por uno.

    Comprobar solo la ET0 final deja que dos errores se cancelen. Aquí
    cada término se contrasta con el valor que publica el ejemplo:
    Rns 17.00, Rnl 3.71, Rn 13.28.
    """
    ra = radiacion_extraterrestre(UCCLE_LAT, UCCLE_DIA_JULIANO)
    rso = radiacion_solar_despejada(ra, UCCLE_ALT)
    rns = (1 - ALBEDO_PASTO) * UCCLE_RS
    rnl = (
        STEFAN_BOLTZMANN
        * (((UCCLE_T_MAX + 273.16) ** 4 + (UCCLE_T_MIN + 273.16) ** 4) / 2)
        * (0.34 - 0.14 * math.sqrt(UCCLE_EA))
        * factor_nubosidad(UCCLE_RS, rso)
    )

    assert rns == pytest.approx(17.00, abs=0.02)
    assert rnl == pytest.approx(3.71, abs=0.02)
    assert rns - rnl == pytest.approx(13.28, abs=0.03)


def test_u10_manda_sobre_u2():
    """Pasar `u10` tiene que IGNORAR `u2`, no promediarlos ni sumarlos.

    Es la vía por la que se corrige el viento del dosel; si `u2` siguiera
    influyendo, la corrección quedaría a medias y sería peor que no
    hacerla, porque parecería aplicada.
    """
    comunes = dict(
        t_min=UCCLE_T_MIN, t_max=UCCLE_T_MAX, t_mean=16.9,
        rh=70.56, rs=UCCLE_RS, lat=UCCLE_LAT, alt=UCCLE_ALT, mes=7,
        dia_juliano=UCCLE_DIA_JULIANO,
    )
    con_u2_absurdo = calcular_penman_mensual(u2=99.0, u10=2.778, **comunes)
    con_u2_cero = calcular_penman_mensual(u2=0.0, u10=2.778, **comunes)
    assert con_u2_absurdo == con_u2_cero


def test_por_omision_devuelve_una_tasa_diaria():
    """`dias_mes` ya no vale 30.

    El valor por omisión era 30, o sea que la función devolvía el total de
    un mes ficticio. Ahora devuelve lo que Penman calcula de forma nativa:
    mm/día. Multiplicar por los días del mes es cosa de quien quiera un
    volumen, y con el calendario real.
    """
    comunes = dict(
        t_min=UCCLE_T_MIN, t_max=UCCLE_T_MAX, t_mean=16.9, rh=70.56,
        u2=2.078, rs=UCCLE_RS, lat=UCCLE_LAT, alt=UCCLE_ALT, mes=7,
        dia_juliano=UCCLE_DIA_JULIANO,
    )
    tasa = calcular_penman_mensual(**comunes)
    total = calcular_penman_mensual(dias_mes=31, **comunes)
    assert 1.0 < tasa < 15.0                      # es una tasa, no un total
    assert total == pytest.approx(tasa * 31, abs=0.02)
