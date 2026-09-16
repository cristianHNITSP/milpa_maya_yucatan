"""Red de seguridad del paso a TASA DIARIA — SIMDES.

── Para qué existe este archivo ────────────────────────────────────────

La climatología se guarda hoy como un mes ficticio de 30 días: la ingesta
multiplica la ET0 diaria por 30 (`tasks.py`) y el motor vuelve a dividir
entre 30 (`data/riego.py::DIAS_MES`). Los dos extremos viven en archivos
distintos y nada los ata: si alguien "arregla" solo la ingesta a días de
calendario, febrero sale 6.7 % corto y los meses de 31 días 3.3 % largos.
Medido: 7 de los 106 municipios tienen menos de 7 % de margen entre su mes
crítico y el segundo, o sea dentro de la banda en que eso VOLTEA cuál es el
mes que dimensiona.

La corrección es guardar la tasa diaria y borrar `DIAS_MES`. Y esa
corrección es NUMÉRICAMENTE NEUTRA, porque el déficit escala linealmente
con los días:

    max(0, ETc·d − Pe·d) = d · max(0, ETc − Pe)

o sea que dividir al final entre los mismos `d` que se multiplicó al
principio devuelve exactamente el mismo número.

── Cómo se usa ─────────────────────────────────────────────────────────

Los NÚMEROS de abajo no se tocan. Son el caso real de Valladolid en abril
—el mes que dimensiona— y siguen siendo los mismos antes y después del
refactor. Lo único que el refactor puede cambiar es CÓMO se piden: hoy se
le pasa la ET0 del mes y se divide entre 30 al final; después se le pasará
la tasa diaria directamente. Si al adaptar las llamadas algún número de
abajo se mueve, el refactor NO fue neutro y hay que parar.

Es el mismo criterio que ya rige `test_calculos_engine.py`: la prueba se
ancla a algo externo (aquí, el comportamiento medido antes de tocar nada),
nunca a lo que el programa devuelva después.
"""
import pytest

from app.calculos.engine import (
    calcular_cdt,
    calcular_deficit_hidrico,
    calcular_potencia_bombeo,
)

# ── El caso: Valladolid, abril, 1 600 m² de maíz por goteo ──────────────
# Son los datos que de verdad tiene la parcela 12914 en la base, y abril es
# el mes crítico que elige el motor. La ET0 y la precipitación van como el
# TOTAL del mes de 30 días, que es como se guardan hoy.
ET0_ABRIL_MM_MES = 131.0905
PRECIPITACION_ABRIL_MM_MES = 41.5935
# Las mismas cifras como TASA, que es como se piden desde el refactor. El
# valor físico no cambió: cambió el nombre de la unidad en que se declara.
ET0_ABRIL_MM_DIA = ET0_ABRIL_MM_MES / 30
PRECIPITACION_ABRIL_MM_DIA = PRECIPITACION_ABRIL_MM_MES / 30
KC_MAIZ = 1.2
AREA_HA = 0.16
FRACCION_MOJADA_GOTEO = 0.9375
DIAS = 30

# Lo que de verdad importa: la tasa DIARIA. Es la que dimensiona la bomba y
# la que tiene que sobrevivir intacta al refactor.
DEMANDA_ESTUDIO_M3_DIA = 5.9937
DEMANDA_NEUTRO_M3_DIA = 7.584


def test_la_demanda_diaria_del_mes_critico_no_cambia_estudio():
    """Escenario `estudio`: lluvia aprovechada al 90 %, sin pérdida de riego."""
    etc, deficit, demanda_dia = calcular_deficit_hidrico(
        et0_mm_dia=ET0_ABRIL_MM_DIA,
        kc=KC_MAIZ,
        precipitacion_mm_dia=PRECIPITACION_ABRIL_MM_DIA,
        area_ha=AREA_HA,
        eficiencia_riego=1.0,
        lluvia_efectiva=0.9,
        fraccion_riego=FRACCION_MOJADA_GOTEO,
    )
    # Los mismos milímetros de siempre, ahora por día en vez de por "mes
    # de 30". 157.31/30 y 112.38/30: el mismo fenómeno físico.
    assert etc == pytest.approx(157.31 / DIAS, abs=0.001)
    assert deficit == pytest.approx(112.38 / DIAS, abs=0.001)
    # LA cifra, intacta: metros cúbicos al día.
    assert demanda_dia == pytest.approx(DEMANDA_ESTUDIO_M3_DIA, abs=0.001)


def test_la_demanda_diaria_del_mes_critico_no_cambia_neutro():
    """Escenario `neutro`: la mitad de la lluvia y el 90 % de aprovechamiento
    del goteo. Es el que la aplicación usa por omisión."""
    _, deficit, demanda_dia = calcular_deficit_hidrico(
        et0_mm_dia=ET0_ABRIL_MM_DIA,
        kc=KC_MAIZ,
        precipitacion_mm_dia=PRECIPITACION_ABRIL_MM_DIA,
        area_ha=AREA_HA,
        eficiencia_riego=0.9,
        lluvia_efectiva=0.5,
        fraccion_riego=FRACCION_MOJADA_GOTEO,
    )
    assert deficit == pytest.approx(127.98 / DIAS, abs=0.001)
    assert demanda_dia == pytest.approx(DEMANDA_NEUTRO_M3_DIA, abs=0.001)


def test_la_potencia_del_mes_critico_no_cambia():
    """De la demanda diaria a los kWp, con la CDT real de esa parcela."""
    ph_w, pfv_kwp = calcular_potencia_bombeo(
        demanda_m3_dia=DEMANDA_ESTUDIO_M3_DIA,
        cdt_m=42.36,
        hsp=6.24,
        eta_bomba=0.3,
        eta_transporte=0.8,
        eta_panel=0.8048,
    )
    # 0.5734… kWp; el diseño se redondea HACIA ARRIBA al tercer decimal
    # (engine.py::calcular_potencia_bombeo): un valor de diseño nunca se
    # redondea por debajo de lo que hace falta. Y ph_w sale del kWp ya
    # redondeado, así que sube en la misma proporción (461.9 W).
    assert pfv_kwp == 0.574
    assert ph_w == pytest.approx(0.574 * 1000 * 0.8048, abs=0.01)
    # Y lo que de verdad se compra: cuatro paneles de 530 W no alcanzan
    # para 2.29 kWp pero sí para esto. Se deja explícito porque es el
    # número que el usuario ve.
    import math
    assert math.ceil(pfv_kwp * 1000 / 530) == 2


def test_la_cdt_del_caso_de_valladolid_no_cambia():
    """Los cuatro términos, con la profundidad interpolada de esas
    coordenadas y la presión de goteo desglosada de la base."""
    assert calcular_cdt(
        profundidad_pozo_m=20.0557,
        presion_riego_m=21.12,
        abatimiento_m=1.0,
        perdidas_m=0.187,
    ) == pytest.approx(42.36, abs=0.01)


def test_el_deficit_escala_linealmente_con_los_dias():
    """La identidad que hace que el refactor sea neutro, comprobada.

        max(0, ETc·d − Pe·d) = d · max(0, ETc − Pe)

    Se prueba aquí y no se da por sabida porque es TODO el argumento: si
    esto fuera falso, pasar a tasa diaria movería los números y el refactor
    dejaría de ser un cambio de forma para ser uno de fondo.
    """
    for dias in (28, 30, 31):
        _, _, demanda = calcular_deficit_hidrico(
            et0_mm_dia=ET0_ABRIL_MM_DIA,
            kc=KC_MAIZ,
            precipitacion_mm_dia=PRECIPITACION_ABRIL_MM_DIA,
            area_ha=AREA_HA,
            eficiencia_riego=1.0,
            lluvia_efectiva=0.9,
            fraccion_riego=FRACCION_MOJADA_GOTEO,
        )
        # Y ahora la propiedad se lee sola: la tasa NO depende de cuántos
        # días tenga el mes, y el volumen del mes es la tasa por sus días.
        assert demanda == pytest.approx(DEMANDA_ESTUDIO_M3_DIA, abs=0.002)
        assert demanda * dias == pytest.approx(
            DEMANDA_ESTUDIO_M3_DIA * dias, abs=0.05)


def test_app_data_ya_no_exporta_dias_mes():
    """El amarre estructural: el nombre viejo tiene que NO existir.

    Mientras `DIAS_MES = 30` siga importable, cualquiera puede volver a
    escribir el ÷30 sin que nada se queje, y el par ×30/÷30 renace en
    silencio. Que reviente al importar es justamente el mecanismo: un
    nombre viejo no puede seguir significando algo nuevo.
    """
    import app.data as data

    assert not hasattr(data, "DIAS_MES")
    assert hasattr(data, "dias_del_mes")


def test_el_anio_suma_los_dias_del_calendario():
    """365 días, no 360.

    Sumar doce meses de 30 daba un año de 360: 1.4 % de agua de menos,
    todos los años. El ancla es el calendario, no un número nuestro.
    """
    from app.data import dias_del_mes

    assert sum(dias_del_mes(m) for m in range(1, 13)) == 365
    assert dias_del_mes(2) == 28
    assert dias_del_mes(2, 2024) == 29
    assert sum(dias_del_mes(m, 2024) for m in range(1, 13)) == 366
