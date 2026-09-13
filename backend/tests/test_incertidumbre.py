"""La banda que acompaña al número, y lo que NO puede hacer.

«ET₀ = 6.09 mm/día» y «agua = 34.61 m³/día» se leen con la misma
autoridad y no la tienen. La banda no es un intervalo estadístico —no hay
con qué calcularlo— sino la traducción del ORIGEN de cada dato, que el
motor ya rastrea, a un margen declarado.
"""

import math

import pytest

from app.calculos.incertidumbre import (
    BANDA_ET0,
    BANDA_MINIMA,
    banda_de,
    banda_del_agua,
    componer,
    rango,
)


def test_medir_estrecha_la_banda_y_suponer_la_ensancha():
    """El orden tiene que ser el que dicta el sentido común.

    Si un dato de respaldo saliera con la misma banda que uno medido con
    cinta métrica, la banda no estaría diciendo nada.
    """
    assert banda_de("medida") < banda_de("preset") < banda_de("estimada")
    assert banda_de("estimada") < banda_de("sin_dato")
    assert banda_de("sin_dato") == banda_de("respaldo")


def test_un_origen_desconocido_se_trata_como_lo_peor():
    """Ante la duda, la banda ancha.

    Un origen que este módulo no sepa traducir es, por definición, uno que
    nadie revisó. Devolver la banda estrecha por omisión sería premiar el
    descuido.
    """
    assert banda_de("inventado_mañana") == banda_de("sin_dato")
    assert banda_de(None) == banda_de("sin_dato")


def test_las_bandas_se_componen_en_cuadratura_y_no_sumando():
    """Sumar supondría que todos los errores se equivocan a la vez.

    Tres fuentes de ±30 % darían ±90 % sumando, que es pesimista hasta lo
    inútil. En cuadratura da 52 %, que es lo que corresponde a errores
    independientes — y el ancho de banda del suelo y el sesgo de un
    reanálisis no tienen ninguna razón para conspirar.
    """
    compuesta = componer(0.30, 0.30, 0.30)
    assert compuesta == pytest.approx(math.sqrt(3) * 0.30, abs=1e-9)
    assert compuesta < 0.90


def test_nada_se_publica_con_menos_del_piso():
    """Una banda del 1 % implicaría una precisión que ninguna entrada tiene."""
    assert componer(0.001) == BANDA_MINIMA
    assert componer() == BANDA_MINIMA


def test_la_aspersion_no_paga_la_duda_del_goteo():
    """En aspersión se moja todo: no hay fracción que estimar.

    Cobrarle la incertidumbre de un dato que no usa sería castigarla por
    la duda de otro método. Sí paga la ET₀ y la lluvia, que las usa
    igual que el goteo.
    """
    aspersion = banda_del_agua("sin_dato", "aspersion")
    goteo = banda_del_agua("sin_dato", "goteo")

    assert goteo > aspersion
    # Solo ET0 y lluvia: poco más que la banda mínima de la ET0 sola.
    assert BANDA_ET0 <= aspersion < 2 * BANDA_ET0


def test_la_costa_ensancha_la_banda_y_el_interior_no():
    """Medido contra pluviómetros: POWER acierta tierra adentro y falla
    en el litoral.

    Progreso, sobre la playa, sale un 62 % alto; Mérida, Valladolid,
    Campeche y Felipe Carrillo Puerto caen dentro de ±10 %. La celda de
    satélite mezcla mar y tierra en la costa.

    Se separan las dos bandas en vez de promediarlas: cobrarle a los
    municipios de interior la duda de la costa sería castigar a la
    mayoría por el problema de unos pocos. Y son la mayoría — 96 de los
    106 municipios no son costeros.
    """
    from app.calculos.incertidumbre import banda_de_la_lluvia

    interior = banda_del_agua("medida", "goteo", altitud_m=24.0)   # Valladolid
    costa = banda_del_agua("medida", "goteo", altitud_m=1.0)       # Progreso

    assert costa > interior
    assert banda_de_la_lluvia(1.0) > banda_de_la_lluvia(24.0)

    # Sin altitud —las filas anteriores a que la ingesta la guardara— se
    # supone interior, que es lo que son casi todos.
    assert banda_del_agua("medida", "goteo", altitud_m=None) == interior


def test_el_error_de_la_lluvia_no_se_traslada_uno_a_uno():
    """La lluvia se RESTA de la demanda, y en el mes crítico apenas participa.

    Medido sobre la parcela de referencia: bajar la lluvia un 40 % sube
    el agua entre 4.0 % y 7.7 %. Meter el 60 % de duda de la costa como
    si fuera 60 % de duda en el resultado sería exagerar seis veces.
    """
    from app.calculos.incertidumbre import BANDA_LLUVIA_COSTA

    costa = banda_del_agua("medida", "goteo", altitud_m=1.0)
    assert costa < BANDA_LLUVIA_COSTA / 2


def test_medir_la_geometria_estrecha_el_agua():
    """Lo que la pantalla le promete a quien vaya con la cinta métrica."""
    assert banda_del_agua("medida", "goteo") < banda_del_agua("estimada", "goteo")


def test_la_duda_del_riego_se_traslada_por_lo_que_de_verdad_mueve():
    """Un error del 35 % en el ancho de banda NO es un 35 % en el agua.

    Y esto estuvo mal publicado. Desde que la fracción mojada solo corrige
    la etapa inicial y el desarrollo (FAO-56 ec. 60), su error apenas
    llega al mes crítico, que suele caer en etapa media con el dosel ya
    cerrado. Medido: bajar el ancho de 0.75 a 0.30 m —un error del 60 %—
    mueve el agua entre 0.0 % y 6.8 % según la fecha de siembra.

    Una banda inflada es tan poco informativa como una optimista: deja de
    distinguir una propuesta medida de una supuesta, que es justo para lo
    que existe.
    """
    from app.calculos.incertidumbre import BANDA_POR_ORIGEN

    estimada = banda_del_agua("estimada", "goteo")
    assert estimada < BANDA_POR_ORIGEN["estimada"] / 3
    # Y sigue por encima del piso: no desaparece, se pone en su sitio.
    assert estimada > BANDA_ET0


def test_la_banda_rodea_al_valor_sin_moverlo():
    """LA propiedad que hace que esto no sea peligroso.

    Un cálculo que se corrige a sí mismo con su propia incertidumbre deja
    de ser auditable. El valor va en el centro exacto.
    """
    r = rango(100.0, 0.20)
    assert r == {"min": 80.0, "max": 120.0, "banda_pct": 20.0}
    assert (r["min"] + r["max"]) / 2 == pytest.approx(100.0)

    assert rango(None, 0.20) is None


def test_publicar_la_banda_no_cambia_el_dimensionamiento(app):
    """Se publica AL LADO, nunca dentro."""
    from app.calculos.brain import dimensionar_proyecto

    with app.app_context():
        con_dato = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="goteo",
            fraccion_mojada=0.9375, origen_fraccion_mojada="medida")
        sin_dato = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="goteo",
            fraccion_mojada=0.9375, origen_fraccion_mojada="sin_dato")

    # Las bandas son distintas...
    assert (con_dato["agronomia"]["banda_demanda"]["banda_pct"]
            < sin_dato["agronomia"]["banda_demanda"]["banda_pct"])
    # ...y el número, idéntico.
    assert (con_dato["agronomia"]["mes_critico"]["demanda_m3_dia"]
            == sin_dato["agronomia"]["mes_critico"]["demanda_m3_dia"])
