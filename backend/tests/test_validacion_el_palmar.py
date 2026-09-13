"""Contra evapotranspiración MEDIDA en Yucatán, no contra otra estimación.

Todo lo demás con lo que se ha contrastado este motor son modelos —ERA5,
IFS, el conjunto de ERA5— o una cubeta cuya normal es de 1951-2010. Falta
lo único que no es ni modelo ni de otra época: una medición directa del
intercambio entre superficie y atmósfera, hecha en la península.

── La fuente ──────────────────────────────────────────────────────────

Uuh-Sonda, Figueroa-Espinoza, Gutiérrez-Jurado & Méndez-Barroso (2022),
«Ecosystem Productivity and Evapotranspiration Dynamics of a Seasonally
Dry Tropical Forest of the Yucatan Peninsula», *JGR: Biogeosciences*,
doi:10.1029/2019JG005629. Torre de covarianza de remolinos en la reserva
estatal El Palmar, noroeste de Yucatán, enero 2017 - agosto 2019.

Y para el desglose estacional, Atmosphere 13(2):271 (2022),
doi:10.3390/atmos13020271, mismo sitio.

── Qué se puede comprobar y qué NO ────────────────────────────────────

Lo medido es la ET REAL de una selva baja caducifolia, no la ET₀ de
referencia. No son la misma magnitud y no pueden compararse de frente.
Pero la relación entre ellas —el coeficiente efectivo del bosque— sí
tiene que caer donde la agronomía dice, y sobre todo hay una cota que NO
se puede violar: una superficie limitada por agua no puede evapotranspirar
MÁS que la referencia. Si nuestra ET₀ saliera por debajo de la ET medida,
estaríamos demostrablemente mal.
"""

import pytest

# ── Lo publicado ───────────────────────────────────────────────────────
ET_ANUAL_2017_MM = 1119.0     # año húmedo
ET_ANUAL_2018_MM = 840.0      # año seco
ET_SECA_TARDIA_MM_DIA = 1.35  # abril-mayo, ±0.24 — el bosque sin hoja
ET_LLUVIA_TARDIA_MM_DIA = 3.36  # septiembre-octubre, ±0.35 — con dosel

# ── Lo que da SIMDES en ese punto (20.87 N, 90.28 O) ───────────────────
SITIO = (20.87, -90.28)


def _et0_del_sitio(app):
    from app.data import dias_del_mes
    from app.gis.interpolacion import interpolar_et0

    with app.app_context():
        mensual = {m: interpolar_et0(*SITIO, m) for m in range(1, 13)}
    if any(v is None for v in mensual.values()):
        pytest.skip("sin climatología cargada para el sitio de El Palmar")
    anual = sum(v * dias_del_mes(m) for m, v in mensual.items())
    return mensual, anual


def test_la_et0_no_puede_quedar_por_debajo_de_la_et_medida(app):
    """La cota dura, y la única que sería una refutación.

    Una selva baja sobre karst está limitada por el agua: no puede
    evapotranspirar más que la referencia. Si nuestra ET₀ anual saliera
    por debajo de los 1119 mm medidos en el año húmedo, el motor estaría
    demostrablemente mal y no habría interpretación que lo salvara.
    """
    _, anual = _et0_del_sitio(app)
    assert anual > ET_ANUAL_2017_MM
    assert anual > ET_ANUAL_2018_MM


def test_el_coeficiente_anual_del_bosque_cae_donde_debe(app):
    """ET medida / ET₀ nuestra, sobre el año entero.

    Un bosque caducifolio que pasa cinco meses sin hoja y vive de la
    lluvia debe quedar bastante por debajo de 1. Entre 0.4 y 0.8 es el
    intervalo agronómicamente sensato; fuera de él, o nuestra ET₀ está
    mal, o el sitio no es lo que dice ser.
    """
    _, anual = _et0_del_sitio(app)
    for et_medida in (ET_ANUAL_2017_MM, ET_ANUAL_2018_MM):
        assert 0.40 < et_medida / anual < 0.80


def test_el_contraste_estacional_distingue_el_bosque_con_hoja_del_bosque_sin_hoja(app):
    """La prueba que de verdad dice si la ET₀ tiene la forma correcta.

    En abril-mayo el bosque está sin hoja y su coeficiente tiene que ser
    bajo (FAO-56 da 0.2-0.3 para superficies desnudas o en reposo). En
    septiembre-octubre, con el dosel cerrado, tiene que subir mucho.

    Que las dos relaciones caigan en su sitio con la MISMA ET₀ debajo es
    lo que muestra que el ciclo anual está bien puesto: una ET₀ con la
    estacionalidad desfasada daría un coeficiente absurdo en uno de los
    dos extremos.
    """
    mensual, _ = _et0_del_sitio(app)

    seca = (mensual[4] + mensual[5]) / 2
    lluvia = (mensual[9] + mensual[10]) / 2

    kc_seca = ET_SECA_TARDIA_MM_DIA / seca
    kc_lluvia = ET_LLUVIA_TARDIA_MM_DIA / lluvia

    # Sin hoja: bajo, como una superficie casi desnuda.
    assert 0.15 < kc_seca < 0.35, f"coeficiente de estación seca {kc_seca:.3f}"
    # Con dosel: alto, pero por debajo de 1 porque el agua limita.
    assert 0.55 < kc_lluvia < 0.95, f"coeficiente de lluvias {kc_lluvia:.3f}"
    # Y la diferencia entre los dos es el ciclo del bosque, que es grande.
    assert kc_lluvia > 2 * kc_seca
