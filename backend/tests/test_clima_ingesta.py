"""La ingesta de clima: qué se le pide a la NASA y qué se hace si no viene.

Estas pruebas cazan un modo de falla concreto y ya ocurrido: un dato que
no llega, se convierte en 0.0 y entra en Penman-Monteith como si fuera una
medición. El viento de 0.01 m/s de Valladolid vivió un año así.
"""

import pytest

from app.services.weather import (
    PARAMETROS_CLIMA,
    DatoNASAFaltante,
    NASAWeatherClient,
)


# ── Qué se pide ─────────────────────────────────────────────────────────

def test_se_piden_los_dos_vientos():
    """WS2M y WS10M, los dos.

    Es la RAZÓN entre ambos la que delata que WS2M tierra adentro es
    viento dentro del dosel. Con uno solo no hay nada que comparar.
    """
    assert "WS2M" in PARAMETROS_CLIMA
    assert "WS10M" in PARAMETROS_CLIMA


def test_la_lista_de_parametros_no_sale_del_entorno(monkeypatch):
    """La lista es parte de la fórmula, no configuración de despliegue.

    Se leía de `NASA_POWER_PARAMETERS`, y el `.env` desplegado tiene la
    lista vieja —sin WS10M—. Con eso, pedir el viento a 10 m no habría
    llegado nunca: la respuesta no traería la clave y el lector devolvía
    0.0 en silencio. Ese es el mecanismo exacto del hallazgo.
    """
    monkeypatch.setenv("NASA_POWER_PARAMETERS", "T2M")
    cliente = NASAWeatherClient()
    assert "WS10M" in cliente.parameters
    assert cliente.parameters == ",".join(PARAMETROS_CLIMA)


# ── Qué pasa si no viene ────────────────────────────────────────────────

@pytest.mark.parametrize("respuesta", [
    {},                                # el parámetro no vino
    {"WS10M": {}},                     # vino el parámetro, no el mes
    {"WS10M": {"4": -999.0}},          # vino el nulo estándar de la NASA
    {"WS10M": {"4": None}},
    {"WS10M": {"4": "no-es-un-numero"}},
])
def test_dato_faltante_devuelve_none_y_no_cero(respuesta):
    """`None` significa «no sé». `0.0` significa «no hay viento».

    Son cosas distintas y la fórmula solo protesta ante una de ellas.
    """
    assert NASAWeatherClient.get_monthly_value(respuesta, "WS10M", "4") is None


def test_dato_presente_se_lee_tal_cual():
    datos = {"WS10M": {"4": 1.23}, "WS2M": {"4": 0.01}}
    assert NASAWeatherClient.get_monthly_value(datos, "WS10M", "4") == 1.23
    assert NASAWeatherClient.get_monthly_value(datos, "WS2M", "4") == 0.01


def test_exigir_valor_revienta_en_vez_de_inventar():
    """Un insumo sin el cual la ET0 no significa nada tiene que parar.

    Es la doctrina que este proyecto ya escribió en
    `calculos/queries.py::SinDatosClimaticos`, aplicada donde se estaba
    violando. Fallar cuesta un reintento de Celery.
    """
    with pytest.raises(DatoNASAFaltante) as exc:
        NASAWeatherClient.exigir_valor({"T2M": {"4": -999.0}}, "T2M", "4")
    # El mensaje tiene que decir QUÉ faltó y qué se pidió, o el reintento
    # se investiga a ciegas.
    assert "T2M" in str(exc.value)


def test_el_cero_sigue_siendo_un_valor_legitimo():
    """0.0 no es lo mismo que faltante: la lluvia de un mes seco es 0.

    Si el lector tratara el 0 como ausencia, abril en Yucatán —donde de
    verdad puede no llover— fallaría la ingesta entera.
    """
    assert NASAWeatherClient.get_monthly_value({"PRECTOTCORR": {"4": 0.0}},
                                               "PRECTOTCORR", "4") == 0.0
    assert NASAWeatherClient.exigir_valor({"PRECTOTCORR": {"4": 0.0}},
                                          "PRECTOTCORR", "4") == 0.0


# ── La puerta de la re-ingesta ──────────────────────────────────────────

from app.tasks import MESES_DEL_ANIO, necesita_actualizacion  # noqa: E402


def test_municipio_completo_y_al_dia_no_se_vuelve_a_pedir():
    """El caso normal: no se molesta a la NASA ni se entra en mantenimiento."""
    assert not necesita_actualizacion(
        tiene_historico=True, filas_climatologia=MESES_DEL_ANIO,
        version_min=2, version_actual=2,
    )


def test_metodo_viejo_obliga_a_re_ingerir_aunque_el_anio_este_completo():
    """LA prueba de este PR.

    Este es el escenario que dejaba la corrección sin aplicar: 2026
    completo para los 106 municipios, así que el filtro viejo —«¿tiene
    histórico de este año?»— decía «Nada que actualizar» todos los días.
    Se habría desplegado la física nueva y los números viejos habrían
    seguido en la base hasta enero de 2027.
    """
    assert necesita_actualizacion(
        tiene_historico=True, filas_climatologia=MESES_DEL_ANIO,
        version_min=1, version_actual=2,
    )


def test_ingesta_a_medias_se_completa():
    """Once meses no son un año. Un corte de red a mitad no se queda así."""
    assert necesita_actualizacion(
        tiene_historico=True, filas_climatologia=11,
        version_min=2, version_actual=2,
    )


def test_sin_historico_del_anio_sigue_disparando():
    """El motivo de siempre no se pierde al añadir los otros dos."""
    assert necesita_actualizacion(
        tiene_historico=False, filas_climatologia=MESES_DEL_ANIO,
        version_min=2, version_actual=2,
    )


def test_municipio_sin_una_sola_fila_se_pide_entero():
    """Instalación nueva: `version_min` es None y no puede leerse como al día."""
    assert necesita_actualizacion(
        tiene_historico=True, filas_climatologia=0,
        version_min=None, version_actual=2,
    )
