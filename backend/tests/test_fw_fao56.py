"""La fracción mojada, contra lo que dice FAO-56 sobre ella.

El motor multiplicaba TODA la demanda por la fracción mojada, los doce
meses. Eso no es lo que prescribe la fuente, y el error iba en la
dirección que deja al cultivo sin agua:

  · **ec. 60** aplica la fracción a `Kc ini` — `Kc ini = fw · Kc ini(Tab)`
    — la etapa en que el suelo está desnudo y casi todo lo que se va es
    evaporación.
  · el texto añade que «Kc mid is less affected by wetting frequency than
    is Kc ini»: con el dosel cerrado, lo que se va es transpiración, y la
    planta bebe del bulbo húmedo tenga o no mojado el pasillo de al lado.
  · **Tabla 20** da los valores típicos por método: aspersión, lluvia,
    melgas y bordes 1.0; goteo 0.30-0.40; surcos 0.3-1.0 según variante.

Como en `test_penman_fao56.py` y `test_cubeta_fao56.py`, cada afirmación
apunta a un número publicado o a una propiedad física, nunca a la salida
del propio programa.
"""

import pytest

from app.calculos.engine import factor_mojado_del_dia, kc_del_dia

# Un maíz cualquiera, con las duraciones de su curva.
INICIAL, DESARROLLO, MEDIA, FINAL = 20, 35, 40, 30
KC_INI, KC_MED, KC_FIN = 0.30, 1.20, 0.60

# Fracción de un maíz sobre suelo arenoso: banda de 0.45 m entre hileras a
# 0.80 m. Es el caso real más recortado del catálogo.
FW_ARENOSO = 0.5625


def _factor(dia, fw=FW_ARENOSO):
    return factor_mojado_del_dia(dia, fw, INICIAL, DESARROLLO)


# ── La ecuación 60, que es toda la corrección ───────────────────────────

def test_en_la_etapa_inicial_el_factor_ES_la_fraccion_mojada():
    """FAO-56 ec. 60: `Kc ini = fw · Kc ini(Tab)`.

    Es el único sitio donde el documento aplica la fracción, y es donde
    tiene sentido físico: suelo desnudo, evaporación dominante.
    """
    for dia in (0, 5, INICIAL - 1):
        assert _factor(dia) == pytest.approx(FW_ARENOSO)


def test_en_la_etapa_MEDIA_no_corrige_nada():
    """«Kc mid is less affected by wetting frequency than is Kc ini».

    Ésta es la afirmación que el motor violaba. Con el dosel cerrado la
    demanda es transpiración, y recortarla porque el pasillo entre cintas
    está seco no ahorra agua: deja al cultivo corto justo en el mes que
    dimensiona el sistema.
    """
    inicio_media = INICIAL + DESARROLLO
    for dia in (inicio_media, inicio_media + 10, inicio_media + MEDIA - 1):
        assert _factor(dia) == 1.0


def test_en_la_etapa_FINAL_tampoco_corrige():
    fin_media = INICIAL + DESARROLLO + MEDIA
    assert _factor(fin_media + 5) == 1.0


def test_el_desarrollo_va_de_una_a_otra_sin_escalon():
    """Entre las dos etapas hay una rampa, no un salto.

    Y no es una rampa inventada: es la MISMA interpolación lineal que
    `kc_del_dia` ya aplica entre `kc_inicial` y `kc_medio`. Sin ella
    habría un salto de 0.5625 a 1.0 en un solo día, y el mes que cayera
    encima de ese día heredaría el salto entero.
    """
    inicio = INICIAL
    fin = INICIAL + DESARROLLO
    valores = [_factor(d) for d in range(inicio, fin)]

    assert valores[0] == pytest.approx(FW_ARENOSO)          # arranca en fw
    assert valores[-1] < 1.0                                 # aún no llega
    assert all(b >= a for a, b in zip(valores, valores[1:]))  # nunca baja
    # A mitad del desarrollo, a mitad de camino.
    medio = _factor(inicio + DESARROLLO // 2)
    assert medio == pytest.approx(FW_ARENOSO + (1 - FW_ARENOSO) * 0.5, abs=0.02)


# ── Tabla 20: los métodos que mojan todo ────────────────────────────────

def test_con_fraccion_1_no_hay_correccion_en_ningun_dia():
    """Aspersión, lluvia, melgas y bordes: fw = 1.0 en la Tabla 20.

    Mojar toda la superficie no puede reducir nada, y el motor tiene que
    devolver la curva intacta — no una curva multiplicada por uno con
    redondeos por el camino.
    """
    for dia in range(0, INICIAL + DESARROLLO + MEDIA + FINAL):
        assert factor_mojado_del_dia(dia, 1.0, INICIAL, DESARROLLO) == 1.0


def test_sin_dato_de_geometria_no_se_corrige():
    """`None` no es cero ni es uno: es «no sé», y no se inventa.

    Sin geometría declarada se dimensiona como si se mojara todo, que es
    lo prudente, y la propuesta lo dice en su anexo.
    """
    assert factor_mojado_del_dia(10, None, INICIAL, DESARROLLO) == 1.0


# ── La propiedad que importa para no quedarse corto ─────────────────────

def test_la_correccion_nunca_da_MENOS_agua_que_el_modelo_viejo():
    """El motor viejo multiplicaba por `fw` todos los días del ciclo.

    Sea cual sea el día, el factor nuevo tiene que quedar por ENCIMA o
    igual: la corrección solo puede añadir agua, nunca quitarla. Si algún
    día diera menos, habríamos cambiado un error por otro peor.
    """
    for dia in range(0, INICIAL + DESARROLLO + MEDIA + FINAL):
        assert _factor(dia) >= FW_ARENOSO


def test_los_factores_publicados_de_riego_localizado_quedan_por_debajo_en_etapa_media():
    """Keller & Karmeli y Decroix, en el extremo donde sí son comparables.

    Los dos están indexados por COBERTURA del suelo, que este modelo no
    guarda, así que no se adoptan como fórmula. Pero en el extremo de
    dosel cerrado —etapa media, cobertura alta— los dos convergen a 1.0
    (`GC/0.85` con GC ≥ 0.85, y `0.1 + GC` con GC ≥ 0.9), que es
    exactamente lo que devuelve el factor nuevo ahí.

    O sea: en el único punto donde las tres formulaciones hablan de lo
    mismo, coinciden. Y el modelo VIEJO daba 0.5625 en ese punto.
    """
    keller_karmeli = min(1.0, 0.90 / 0.85)
    decroix = min(1.0, 0.1 + 0.90)
    nuestro = _factor(INICIAL + DESARROLLO + 10)

    assert nuestro == pytest.approx(keller_karmeli)
    assert nuestro == pytest.approx(decroix)
    assert FW_ARENOSO < nuestro


# ── Y que la curva completa siga siendo la curva ────────────────────────

def test_la_curva_de_kc_conserva_su_forma(app):
    """Corregir no puede deformar lo que no toca.

    Fuera del ciclo sigue siendo 0 —no hay planta que transpire— y en la
    etapa media sigue valiendo `kc_medio` exacto: la corrección se aplica
    sobre la curva, no la sustituye.
    """
    comunes = dict(kc_inicial=KC_INI, kc_medio=KC_MED, kc_final=KC_FIN,
                   dias_inicial=INICIAL, dias_desarrollo=DESARROLLO,
                   dias_media=MEDIA, dias_final=FINAL)

    assert kc_del_dia(-1, **comunes, fraccion_mojada=FW_ARENOSO) == 0.0
    assert kc_del_dia(999, **comunes, fraccion_mojada=FW_ARENOSO) == 0.0

    en_media = INICIAL + DESARROLLO + 5
    assert kc_del_dia(en_media, **comunes, fraccion_mojada=FW_ARENOSO) == pytest.approx(KC_MED)

    # Y en la etapa inicial sí queda recortado, que es el punto entero.
    assert kc_del_dia(1, **comunes, fraccion_mojada=FW_ARENOSO) == pytest.approx(
        KC_INI * FW_ARENOSO)


# ── El contraste contra la Tabla 20, que no corrige pero avisa ──────────

def test_el_rango_de_la_tabla_20_esta_donde_se_puede_comprobar():
    """FAO-56 Tabla 20, riego por goteo: fw = 0.30 a 0.40.

    Se guarda como constante y no clavado dentro de una condición, para
    que la comparación pueda apuntar al documento y no a una opinión.
    """
    from app.data import FW_GOTEO_FAO_MAX, FW_GOTEO_FAO_MIN

    assert (FW_GOTEO_FAO_MIN, FW_GOTEO_FAO_MAX) == (0.30, 0.40)


def test_una_fraccion_de_goteo_casi_uno_tiene_que_avisar(app):
    """0.94 en goteo describe una ASPERSIÓN, no un goteo.

    Parte de la diferencia con la Tabla 20 es legítima —la tabla describe
    emisores puntuales y una cinta es una fuente lineal que moja banda
    continua— pero «casi no queda franja seca» contradice al propio
    documento que genera el sistema, que dibuja franjas secas entre
    cintas. Uno de los dos está mal.

    El aviso NO corrige el número: la geometría de la parcela sigue
    mandando. Solo dice que hay que ir a mirar.
    """
    from app.calculos.brain import dimensionar_proyecto

    with app.app_context():
        alto = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="goteo",
            fraccion_mojada=0.9375, origen_fraccion_mojada="estimada")
        plausible = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="goteo",
            fraccion_mojada=0.40, origen_fraccion_mojada="medida")
        aspersion = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="aspersion",
            fraccion_mojada=0.9375, origen_fraccion_mojada="estimada")

    aviso = alto["agronomia"]["aviso_fraccion_mojada"]
    assert aviso and aviso["codigo"] == "fw_alta_para_goteo"
    assert aviso["rango_fao"] == [0.30, 0.40]

    # Dentro de lo que FAO tabula, no hay nada que decir.
    assert plausible["agronomia"]["aviso_fraccion_mojada"] is None

    # Y en aspersión mojar todo es lo NORMAL (Tabla 20: fw = 1.0): avisar
    # ahí sería ruido.
    assert aspersion["agronomia"]["aviso_fraccion_mojada"] is None


def test_el_aviso_no_toca_el_calculo(app):
    """Avisar y corregir son cosas distintas.

    Si el aviso cambiara el número, dejaría de ser un aviso y sería una
    corrección silenciosa sobre un dato que nadie ha comprobado.
    """
    from app.calculos.brain import dimensionar_proyecto

    with app.app_context():
        r = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="goteo",
            fraccion_mojada=0.9375, origen_fraccion_mojada="estimada")
        sin_aviso = dimensionar_proyecto(
            lat=20.69, lng=-88.20, kc=1.2, area_ha=0.5, tipo_riego="goteo",
            fraccion_mojada=0.9375, origen_fraccion_mojada="medida")

    assert (r["agronomia"]["mes_critico"]["demanda_m3_dia"]
            == sin_aviso["agronomia"]["mes_critico"]["demanda_m3_dia"])
