"""La lluvia contra pluviómetro, y la trampa de unidades que ya se pisó.

La precipitación era el último insumo del motor sin contrastar contra un
instrumento. Importa la dirección: se RESTA de la demanda, así que
sobrestimarla hace que el sistema pida menos agua de la necesaria.
"""

import pytest

from app.services.lluvia_observada import (
    ALTITUD_COSTERA_M,
    DECIMAS_A_MM,
    ESTACIONES,
    SESGO_MEDIDO,
)


def test_ghcn_publica_la_lluvia_en_decimas_de_milimetro():
    """LA trampa, y ya cazada en vivo.

    Sin dividir entre diez, la media daba 36 mm/día — trece metros de
    lluvia al año. Fue lo bastante absurdo para notarse, igual que los
    12 m/s constantes del viento cuando se leía la columna equivocada.

    Es la misma lección las dos veces: el error se vio porque era enorme.
    Uno de escala menor habría entrado como dato bueno.
    """
    assert DECIMAS_A_MM == 0.1
    # 363 décimas es un día de 36.3 mm, no de 363.
    assert 363 * DECIMAS_A_MM == pytest.approx(36.3)


def test_tierra_adentro_la_lluvia_de_satelite_acierta():
    """Cuatro de cinco estaciones dentro de ±10 %.

    Esto CORRIGE una sospecha anterior. Se había apuntado, a partir de un
    solo punto de la costa noroeste, que nuestra lluvia parecía alta en
    todas partes. Como generalización era falsa.
    """
    interior = ("Mérida", "Valladolid", "Campeche", "Felipe Carrillo Puerto")
    for nombre in interior:
        assert abs(SESGO_MEDIDO[nombre]) < 0.10, nombre


def test_en_la_costa_no_se_sostiene():
    """Progreso, sobre la línea de playa, sale un 62 % alto.

    La celda de satélite mezcla mar y tierra. Es un problema de dónde
    está la celda, no del método — y por eso se trata ensanchando la
    banda de esos municipios, no corrigiendo el dato de todos.
    """
    assert SESGO_MEDIDO["Progreso"] > 0.50


def test_la_parcela_de_referencia_nunca_estuvo_afectada():
    """Valladolid está tierra adentro y sale a −3.8 %.

    Importa decirlo: es la parcela contra la que se ha contrastado el
    motor entero, y si su lluvia hubiera estado mal, todo lo demás
    quedaría en entredicho.
    """
    assert abs(SESGO_MEDIDO["Valladolid"]) < 0.05


def test_las_estaciones_declaradas_son_de_la_peninsula():
    assert len(ESTACIONES) == 5
    for sid, nombre, lat, lon in ESTACIONES:
        assert sid.startswith("MX"), nombre
        assert 19.0 <= lat <= 21.8, nombre
        assert -91.0 <= lon <= -87.0, nombre
        assert nombre in SESGO_MEDIDO


def test_el_umbral_de_costa_separa_lo_que_se_midio():
    """Progreso está a 1 m y Valladolid a 24. El corte tiene que caer
    entre los dos, y no a ojo: son los dos casos que se midieron."""
    assert 1.0 < ALTITUD_COSTERA_M < 24.0


# ── Confirmado sobre los 106, contra base publicada ─────────────────────

def test_chirps_confirma_lo_que_dijeron_los_cinco_pluviometros():
    """Cinco estaciones son pocas para afirmar un patrón espacial.

    Se repitió contra CHIRPS v2.0 —satélite corregido con pluviómetros,
    publicado en Scientific Data— municipio por municipio sobre los 106,
    116 meses. Y dice lo mismo: tierra adentro bien (+2.0 %), en el
    litoral alto (+14.7 %).

    Que dos fuentes independientes con métodos distintos señalen el mismo
    patrón —y el mismo municipio extremo, Progreso— es lo que convierte
    una sospecha en un hallazgo.
    """
    from app.services.lluvia_observada import SESGO_CHIRPS, SESGO_MEDIDO

    # Tierra adentro las dos coinciden en que el error es pequeño.
    assert abs(SESGO_CHIRPS["interior"]) < 0.05
    # Y en la costa las dos lo ven grande, en la misma dirección.
    assert SESGO_CHIRPS["costa"] > 3 * abs(SESGO_CHIRPS["interior"])
    assert SESGO_MEDIDO["Progreso"] > 0.50


def test_el_umbral_de_costa_se_apoya_en_las_dos_mediciones():
    """No es un número elegido: separa lo que las dos fuentes separan."""
    from app.services.lluvia_observada import ALTITUD_COSTERA_M, SESGO_CHIRPS

    assert SESGO_CHIRPS["costa"] > SESGO_CHIRPS["interior"]
    # Progreso, 1 m. Valladolid, 24 m. El corte cae entre los dos.
    assert 1.0 < ALTITUD_COSTERA_M < 24.0
