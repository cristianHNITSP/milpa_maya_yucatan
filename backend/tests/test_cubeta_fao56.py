"""El coeficiente de cubeta, contra FAO-56.

La cubeta es el ÁRBITRO de la ET0 de Penman: es una medición física
independiente. Por eso su Kp se comprueba contra el documento, no contra
nuestro propio cálculo — si el árbitro se calibrara con lo que juzga,
dejaría de arbitrar.

Fuente: FAO-56, ecs. 34 y 35 y Ejemplo 22.
"""

import pytest

from app.utils.cubeta import (
    CASO_A,
    CASO_B,
    KP_MAX,
    KP_MIN,
    fuera_de_rango,
    kp_fao56,
)

# FAO-56, Ejemplo 22: u2 = 1.9 m/s, RHmedia = 73 %, borde = 1000 m.
EJ22_U2, EJ22_RH, EJ22_FETCH = 1.9, 73.0, 1000.0


def test_kp_caso_a_ejemplo_22_del_fao56():
    """Cubeta rodeada de verde ⇒ Kp = 0.83."""
    assert kp_fao56(EJ22_U2, EJ22_RH, EJ22_FETCH, CASO_A) == pytest.approx(0.83, abs=0.005)


def test_kp_caso_b_ejemplo_22_del_fao56():
    """La MISMA cubeta rodeada de suelo seco ⇒ Kp = 0.61.

    Los dos casos con los mismos insumos: si la implementación confundiera
    las ecuaciones, esta prueba lo vería y la del caso A sola no.
    """
    assert kp_fao56(EJ22_U2, EJ22_RH, EJ22_FETCH, CASO_B) == pytest.approx(0.61, abs=0.005)


def test_el_0_85_plano_era_el_techo_del_rango():
    """Por qué había que dejar de usar un escalar.

    0.85 no es un Kp típico: es el máximo que FAO-56 tabula. Exigirle a
    cada mes que coincida con el extremo del rango mal-etiquetaba la mitad
    de ellos. El Kp real de un mes ventoso y seco está muy por debajo.
    """
    ventoso_y_seco = kp_fao56(u2=6.0, rh=35.0)
    calmo_y_humedo = kp_fao56(u2=1.0, rh=80.0)

    assert ventoso_y_seco < 0.85
    assert calmo_y_humedo > ventoso_y_seco
    # El rango que de verdad recorre la fórmula, no un punto.
    assert ventoso_y_seco < 0.6 < calmo_y_humedo


# ── Comportamiento monótono: lo que la física exige ─────────────────────

def test_mas_viento_baja_el_kp():
    """Más viento ⇒ la cubeta evapora relativamente más que el cultivo."""
    assert kp_fao56(u2=1.0, rh=70.0) > kp_fao56(u2=5.0, rh=70.0)


def test_mas_humedad_sube_el_kp():
    assert kp_fao56(u2=2.0, rh=40.0) < kp_fao56(u2=2.0, rh=80.0)


# ── Los rangos de validez ───────────────────────────────────────────────

def test_los_insumos_se_acotan_a_los_rangos_de_fao56():
    """Fuera de [1, 8] m/s y [30, 84] % la regresión no está respaldada.

    Extrapolarla en silencio es peor que no aplicarla, así que el insumo
    se acota. Y el resultado tiene que ser el mismo que en el borde.
    """
    assert kp_fao56(u2=0.1, rh=70.0) == kp_fao56(u2=1.0, rh=70.0)
    assert kp_fao56(u2=20.0, rh=70.0) == kp_fao56(u2=8.0, rh=70.0)
    assert kp_fao56(u2=2.0, rh=5.0) == kp_fao56(u2=2.0, rh=30.0)
    assert kp_fao56(u2=2.0, rh=99.0) == kp_fao56(u2=2.0, rh=84.0)


def test_se_avisa_de_lo_que_hubo_que_acotar():
    """Un Kp sobre un insumo acotado es una estimación con asterisco.

    Importa de verdad aquí: con el viento corregido, muchos municipios de
    tierra adentro quedan por debajo del 1 m/s que la regresión admite.
    """
    assert fuera_de_rango(u2=0.5, rh=70.0)
    assert fuera_de_rango(u2=2.0, rh=95.0)
    assert not fuera_de_rango(u2=2.0, rh=70.0)
    # El aviso dice QUÉ se acotó, no solo que pasó algo.
    assert "viento" in fuera_de_rango(u2=0.5, rh=70.0)[0]


def test_el_resultado_se_queda_dentro_del_rango_de_la_cubeta():
    """Fuera de [0.35, 0.85] el número ya no describe una cubeta clase A."""
    for u2 in (1.0, 2.0, 4.0, 8.0):
        for rh in (30.0, 50.0, 84.0):
            for fetch in (1.0, 100.0, 1000.0):
                assert KP_MIN <= kp_fao56(u2, rh, fetch) <= KP_MAX
