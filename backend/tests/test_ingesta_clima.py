"""La cascada de ingesta: qué se elige, qué se descarta y qué no se pisa.

Sin red: el cliente se sustituye por uno de mentira. Lo que se prueba aquí
es la lógica de decisión, que es lo que puede fallar en silencio.
"""

import pytest

from app.gis.ingesta_clima import (
    FUENTE_CLIMATOLOGIA,
    VIENTO_ERA5,
    VIENTO_NASA,
    FUENTE_DIARIA,
    SerieDiariaNoDisponible,
    SinDatosDeNASA,
    clima_desde_daily,
    obtener_clima,
)
from app.services.weather import NASAWeatherClient

LAT, LON = 20.6896, -88.2017

# Un día cualquiera de Yucatán, con valores plausibles. No se persigue un
# número: se persigue el COMPORTAMIENTO ante datos completos, incompletos
# y ausentes.
DIA_TIPO = {
    "T2M": 26.0, "T2M_MAX": 33.0, "T2M_MIN": 19.0, "RH2M": 72.0,
    "WS2M": 0.01, "WS10M": 1.23, "ALLSKY_SFC_SW_DWN": 20.0,
    "PRECTOTCORR": 2.0,
}

MES_TIPO = {
    "T2M": 26.0, "T2M_MAX": 33.0, "T2M_MIN": 19.0, "RH2M": 72.0,
    "WS2M": 0.01, "WS10M": 1.23, "ALLSKY_SFC_SW_DWN": 20.0,
    "PRECTOTCORR": 2.0,
}


def _serie_diaria(meses=range(1, 13), dias=(1, 2, 3), anio=2020, ajustes=None):
    """Construye una respuesta `daily` de mentira.

    `ajustes` es {"YYYYMMDD": {param: valor}} para estropear días sueltos.
    """
    ajustes = ajustes or {}
    salida = {p: {} for p in DIA_TIPO}
    for mes in meses:
        for d in dias:
            fecha = f"{anio}{mes:02d}{d:02d}"
            for p, v in DIA_TIPO.items():
                salida[p][fecha] = ajustes.get(fecha, {}).get(p, v)
    return salida


def _viento_era5(meses=range(1, 13), dias=(1, 2, 3), anio=2020, valor=2.7):
    return {f"{anio}{m:02d}{d:02d}": valor for m in meses for d in dias}


def _serie_mensual():
    return {p: {f"{m:02d}": v for m in range(1, 13)} for p, v in MES_TIPO.items()}


class ERA5Falso:
    """El cliente de viento, sin red.

    Se inyecta en `obtener_clima` para que las pruebas comprueben la
    lógica y no que hoy haya internet. Antes de esto, la suite tardaba 25 s
    saliendo a Open-Meteo.
    """

    def __init__(self, viento=None, altitud=None):
        self._viento = viento
        self._altitud = altitud

    def viento_diario(self, lat, lon, anio_inicio, anio_fin):
        return self._viento

    def punto(self, lat, lon):
        return {"altitud_m": self._altitud} if self._altitud is not None else None


class ClienteFalso(NASAWeatherClient):
    def __init__(self, diaria=None, mensual=None):
        super().__init__()
        self._diaria = diaria
        self._mensual = mensual
        self.llamadas = []

    def get_daily(self, lat, lon, anio_inicio, anio_fin):
        self.llamadas.append("daily")
        return self._diaria

    def get_climatology(self, lat, lon):
        self.llamadas.append("climatology")
        return self._mensual


# ── La cascada ──────────────────────────────────────────────────────────

def test_se_prefiere_la_via_diaria():
    """`daily` primero, y si funciona ni se pregunta por `climatology`."""
    cliente = ClienteFalso(diaria=_serie_diaria(), mensual=_serie_mensual())
    filas, fuente = obtener_clima(cliente, LAT, LON, cliente_era5=ERA5Falso())

    assert fuente == FUENTE_DIARIA
    assert len(filas) == 12
    assert cliente.llamadas == ["daily"]


def test_sin_serie_diaria_se_cae_a_climatology_y_queda_marcado():
    """El respaldo existe para que un mal día de la API no deje sin clima.

    Pero tiene que quedar DICHO en el dato: es `fuente_clima` lo que
    después impide que esta fila degradada pise a una buena.
    """
    cliente = ClienteFalso(diaria=None, mensual=_serie_mensual())
    filas, fuente = obtener_clima(cliente, LAT, LON, cliente_era5=ERA5Falso())

    assert fuente == FUENTE_CLIMATOLOGIA
    assert len(filas) == 12
    assert cliente.llamadas == ["daily", "climatology"]


def test_si_ninguna_via_sirve_no_se_escribe_nada():
    """Fallar es la salida correcta.

    La alternativa —dejar las filas viejas y devolver éxito— las marcaría
    con la versión del método nuevo, y entonces la puerta de re-ingesta
    dejaría de pedirlas: los números viejos, sellados como nuevos, para
    siempre.
    """
    cliente = ClienteFalso(diaria=None, mensual=None)
    with pytest.raises(SinDatosDeNASA):
        obtener_clima(cliente, LAT, LON, cliente_era5=ERA5Falso())


def test_una_serie_diaria_incompleta_no_se_acepta_a_medias():
    """Once meses no describen un año.

    Es preferible el respaldo completo a un año cojo con el sello de la
    vía buena.
    """
    cliente = ClienteFalso(
        diaria=_serie_diaria(meses=range(1, 12)),   # falta diciembre
        mensual=_serie_mensual(),
    )
    filas, fuente = obtener_clima(cliente, LAT, LON, cliente_era5=ERA5Falso())
    assert fuente == FUENTE_CLIMATOLOGIA
    assert len(filas) == 12


# ── Qué se hace con un día roto ─────────────────────────────────────────

def test_un_dia_con_un_insumo_faltante_se_descarta_entero():
    """No se rellena: rellenar un hueco es inventar un día.

    Y se descarta ENTERO, no solo el insumo que falta: una ET0 calculada
    con siete insumos buenos y uno inventado es una ET0 inventada.
    """
    con_roto = clima_desde_daily(
        ClienteFalso(diaria=_serie_diaria(
            dias=(1, 2, 3), ajustes={"20200401": {"WS10M": -999.0}}
        )),
        LAT, LON,
    )
    # El oráculo: la misma serie SIN ese día. Descartar tiene que dar
    # exactamente lo mismo que si el día nunca hubiera venido.
    sin_ese_dia = clima_desde_daily(
        ClienteFalso(diaria=_serie_diaria(dias=(2, 3))), LAT, LON
    )

    abril_roto = next(f for f in con_roto if f["mes"] == 4)
    abril_sin = next(f for f in sin_ese_dia if f["mes"] == 4)
    assert abril_roto["et0_mm_dia"] == pytest.approx(abril_sin["et0_mm_dia"])

    # Y no es que dé igual: con el -999 leído como 0.0 —que es lo que
    # hacía el lector viejo— el promedio SÍ se mueve.
    con_los_tres = clima_desde_daily(
        ClienteFalso(diaria=_serie_diaria(dias=(1, 2, 3))), LAT, LON
    )
    abril_tres = next(f for f in con_los_tres if f["mes"] == 4)
    assert abril_roto["et0_mm_dia"] != pytest.approx(abril_tres["et0_mm_dia"])


def test_un_mes_entero_roto_tumba_la_via_diaria():
    """Si se cae un mes completo, la vía diaria no entrega un año cojo."""
    ajustes = {f"2020040{d}": {"T2M": -999.0} for d in (1, 2, 3)}
    filas = clima_desde_daily(
        ClienteFalso(diaria=_serie_diaria(ajustes=ajustes)), LAT, LON
    )
    assert filas is None


# ── Lo que sale ─────────────────────────────────────────────────────────

def test_la_fila_lleva_los_dos_vientos():
    """WS2M y WS10M viajan hasta la fila, aunque solo uno entre en la ET0.

    Es lo que deja la anomalía del dosel visible en la base: aquí, 0.01
    contra 1.23 en el mismo renglón.
    """
    filas = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON)
    fila = filas[0]
    assert fila["viento_2m_ms"] == pytest.approx(0.01)
    assert fila["viento_10m_ms"] == pytest.approx(1.23)


def test_la_et0_sale_como_tasa_diaria_plausible():
    """Cota de cordura, no un valor congelado.

    Una ET0 de referencia en Yucatán está entre 2 y 7 mm/día. Si esta
    prueba se rompe, algo se salió de escala por un factor de 30 o de 24 —
    que es exactamente la clase de error que este trabajo vino a quitar.
    """
    filas = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON)
    for fila in filas:
        assert 1.0 < fila["et0_mm_dia"] < 12.0


def test_no_se_baja_al_respaldo_hasta_el_ultimo_intento():
    """El tropiezo pasajero no puede condenar a un municipio.

    Pasó de verdad: en la primera re-ingesta, 4 de los 106 cayeron a
    `climatology` y al comprobarlos después su serie diaria estaba
    COMPLETA. No les faltaba el dato; les falló la llamada. Y ahí se
    habrían quedado, porque la puerta de re-ingesta los ve al día —su
    versión es la vigente— y no vuelve a pedirlos nunca.
    """
    # Con viento de ERA5 disponible, para que lo que se pruebe aquí sea el
    # respaldo de la SERIE y no el del viento (ese tiene su propia prueba).
    cliente = ClienteFalso(diaria=None, mensual=_serie_mensual())
    with pytest.raises(SerieDiariaNoDisponible):
        obtener_clima(cliente, LAT, LON, permitir_respaldo=False,
                      cliente_era5=ERA5Falso(_viento_era5()))
    # Y no se molesta a `climatology` para nada: no es su turno todavía.
    assert cliente.llamadas == ["daily"]


def test_en_el_ultimo_intento_si_se_baja():
    """Agotados los reintentos, mejor degradado que sin clima."""
    cliente = ClienteFalso(diaria=None, mensual=_serie_mensual())
    _, fuente = obtener_clima(cliente, LAT, LON, permitir_respaldo=True,
                              cliente_era5=ERA5Falso(_viento_era5()))
    assert fuente == FUENTE_CLIMATOLOGIA



# ── El viento, que es de otra fuente ────────────────────────────────────

def test_con_viento_de_era5_la_et0_sube_y_queda_dicho():
    """El cambio que corrige el nivel, comprobado de punta a punta.

    NASA POWER da el viento un 52 % bajo sobre Yucatán mientras el resto
    de los insumos concuerda dentro del 3 %. Ese solo insumo explicaba
    TODO el desajuste: la ET0 estaba 9.2 % por debajo de ERA5 y por debajo
    del rango publicado para la península. Y bajo es la dirección que
    duele: menos agua, bomba más chica, cultivo corto de riego.
    """
    con_nasa = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON)
    con_era5 = clima_desde_daily(
        ClienteFalso(diaria=_serie_diaria()), LAT, LON,
        viento_era5=_viento_era5(),
    )

    # La serie de prueba trae WS10M = 1.23 (el de Valladolid) contra 2.7 de
    # ERA5, así que la ET0 tiene que subir.
    assert con_era5[3]["et0_mm_dia"] > con_nasa[3]["et0_mm_dia"]

    # Y la fila dice cuál se usó, sin perder el otro.
    assert con_era5[3]["fuente_viento"] == VIENTO_ERA5
    assert con_era5[3]["viento_10m_era5_ms"] == pytest.approx(2.7)
    assert con_era5[3]["viento_10m_ms"] == pytest.approx(1.23)
    assert con_era5[3]["viento_2m_ms"] == pytest.approx(0.01)


def test_sin_viento_de_era5_se_sigue_con_el_de_nasa_y_se_marca():
    """Clima degradado es mejor que ningún clima, pero tiene que notarse.

    Sin la marca, una fila calculada con el viento bajo se leería igual
    que una buena y su ET0 saldría ~8.5 % corta sin que nadie lo supiera.
    """
    filas = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON)
    assert filas[0]["fuente_viento"] == VIENTO_NASA
    assert filas[0]["viento_10m_era5_ms"] is None


def test_un_dia_sin_viento_de_era5_se_descarta_como_cualquier_hueco():
    """No se mezcla: media ET0 con un viento y media con otro es una ET0
    que no describe ningún sitio.
    """
    completo = _viento_era5()
    del completo["20200401"]
    filas = clima_desde_daily(
        ClienteFalso(diaria=_serie_diaria()), LAT, LON, viento_era5=completo,
    )
    sin_ese_dia = clima_desde_daily(
        ClienteFalso(diaria=_serie_diaria(dias=(2, 3))), LAT, LON,
        viento_era5=_viento_era5(dias=(2, 3)),
    )
    abril_a = next(f for f in filas if f["mes"] == 4)
    abril_b = next(f for f in sin_ese_dia if f["mes"] == 4)
    assert abril_a["et0_mm_dia"] == pytest.approx(abril_b["et0_mm_dia"])


def test_la_cascada_pasa_el_viento_de_era5_a_la_ecuacion():
    """`obtener_clima` no puede quedarse el viento sin usarlo.

    Es el pegamento entre las dos fuentes, y si se rompiera en silencio la
    ET0 volvería a salir un 8.5 % baja sin que ninguna otra prueba lo
    viera: las filas seguirían siendo válidas, solo que con el número
    equivocado.
    """
    cliente = ClienteFalso(diaria=_serie_diaria())
    con_era5, _ = obtener_clima(
        cliente, LAT, LON, cliente_era5=ERA5Falso(_viento_era5()))
    sin_era5, _ = obtener_clima(
        ClienteFalso(diaria=_serie_diaria()), LAT, LON, cliente_era5=ERA5Falso())

    assert con_era5[3]["fuente_viento"] == VIENTO_ERA5
    assert sin_era5[3]["fuente_viento"] == VIENTO_NASA
    assert con_era5[3]["et0_mm_dia"] > sin_era5[3]["et0_mm_dia"]


def test_sin_viento_de_era5_tambien_se_reintenta_antes_de_conformarse():
    """El mismo agujero que con `daily`, un nivel más abajo.

    Comprobado en producción: en la primera corrida con ERA5, 6 de los 106
    municipios se quedaron con el viento de NASA por un tropiezo de la
    llamada. Y ahí se habrían quedado, con una ET0 un 8.5 % baja, porque su
    versión de método es la vigente y la puerta los ve al día.
    """
    cliente = ClienteFalso(diaria=_serie_diaria(), mensual=_serie_mensual())
    with pytest.raises(SerieDiariaNoDisponible):
        obtener_clima(cliente, LAT, LON, permitir_respaldo=False,
                      cliente_era5=ERA5Falso())

    # Agotados los reintentos sí se acepta: una ET0 baja es mejor que
    # ninguna, siempre que la fila diga que lo es.
    filas, _ = obtener_clima(cliente, LAT, LON, permitir_respaldo=True,
                             cliente_era5=ERA5Falso())
    assert filas[0]["fuente_viento"] == VIENTO_NASA


def test_la_altitud_del_terreno_sustituye_al_supuesto():
    """10 m clavados para los 106 municipios era una aproximación.

    Y una innecesaria: el dato viene en la misma respuesta de ERA5 que ya
    se pide para el viento. Progreso está a 1 m y Ticul a 28 — mueve 0.27 %
    de ET0 por cada 100 m, poco, pero no hay razón para suponerlo.
    """
    cliente = ClienteFalso(diaria=_serie_diaria())
    filas, _ = obtener_clima(cliente, LAT, LON,
                             cliente_era5=ERA5Falso(_viento_era5(), altitud=24.0))
    assert filas[0]["altitud_m"] == pytest.approx(24.0)


def test_sin_altitud_se_sigue_con_el_supuesto_y_no_se_falla():
    """Es una afinación de medio punto porcentual.

    Tumbar una ingesta entera porque el DEM no contestó sería cambiar un
    supuesto pequeño por no tener clima.
    """
    from app.gis.ingesta_clima import ALTITUD_SUPUESTA_M

    cliente = ClienteFalso(diaria=_serie_diaria())
    filas, _ = obtener_clima(cliente, LAT, LON,
                             cliente_era5=ERA5Falso(_viento_era5()))
    assert filas[0]["altitud_m"] == pytest.approx(ALTITUD_SUPUESTA_M)


# ── La lluvia, que ahora viene de otra fuente ───────────────────────────

def _lluvia_chirps(valor=2.0):
    return {m: valor for m in range(1, 13)}


def test_con_chirps_la_lluvia_sustituye_a_la_de_nasa_y_queda_dicho():
    """El cambio que corrige el litoral, comprobado de punta a punta.

    NASA POWER acierta tierra adentro (+2.0 % sobre 83 municipios) pero se
    va un +14.7 % en los 23 costeros, donde su celda mezcla mar y tierra.
    Medido dos veces y por caminos distintos —pluviómetros de NOAA y
    CHIRPS— que además señalan el mismo municipio extremo.

    Importa la dirección: la lluvia se RESTA de la demanda, así que
    sobrestimarla hace que el sistema pida menos agua de la necesaria.
    """
    from app.gis.ingesta_clima import LLUVIA_CHIRPS, LLUVIA_NASA

    con = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON,
                            lluvia_chirps=_lluvia_chirps(2.0))
    sin = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON)

    assert con[0]["precipitacion_mm_dia"] == pytest.approx(2.0)
    assert con[0]["fuente_lluvia"] == LLUVIA_CHIRPS
    # La serie de prueba trae PRECTOTCORR = 2.0 fijo, así que sin CHIRPS
    # sale de ahí y la fila lo dice.
    assert sin[0]["fuente_lluvia"] == LLUVIA_NASA


def test_sin_chirps_no_se_falla_pero_se_marca():
    """Un municipio sin CHIRPS cargado sigue teniendo clima.

    Degradado, y dicho en la fila. Tumbar la ingesta porque falta una
    tabla de referencia sería cambiar un sesgo del 15 % en la costa por no
    tener clima en ninguna parte.
    """
    from app.gis.ingesta_clima import LLUVIA_NASA

    filas = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON)
    assert all(f["fuente_lluvia"] == LLUVIA_NASA for f in filas)
    assert all(f["precipitacion_mm_dia"] is not None for f in filas)


def test_la_lluvia_de_chirps_no_toca_la_et0():
    """Son dos insumos distintos y cambiar uno no puede mover el otro.

    La ET₀ sale de temperatura, humedad, radiación y viento; la lluvia no
    entra en Penman-Monteith. Si cambiar la fuente de lluvia moviera la
    ET₀, habría una fuga entre los dos.
    """
    con = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON,
                            lluvia_chirps=_lluvia_chirps(9.9))
    sin = clima_desde_daily(ClienteFalso(diaria=_serie_diaria()), LAT, LON)
    assert [f["et0_mm_dia"] for f in con] == [f["et0_mm_dia"] for f in sin]
