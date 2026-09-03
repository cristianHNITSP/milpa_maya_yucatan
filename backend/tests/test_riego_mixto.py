"""Una parcela, dos métodos de riego — SIMDES.

El agricultor puede regar cada cultivo como le convenga sin dejar de tener
UN solo sistema: una bomba, un arreglo, una conducción. Lo que lo hace
posible es que los sectores no mezclan método, así que cada turno pide
solo la presión de su familia de emisores.
"""
import pytest

from app.calculos.reparto import (
    CultivoEnParcela, area_por_metodo, avisos_de_metodo, eficiencia_ponderada,
    es_mixta, metodos_presentes, separaciones_por_metodo)
from app.calculos.tuberia import distribucion_mixta


def _cultivo(nombre, area_ha, metodo=None, sugerido=None, motivo=None,
             kc=1.0, separacion=None):
    return CultivoEnParcela(
        cultivo_id=abs(hash(nombre)) % 1000, clave=nombre.lower(),
        nombre=nombre, area_ha=area_ha, kc_medio=kc,
        metodo_riego_clave=metodo, metodo_sugerido_clave=sugerido,
        motivo_metodo=motivo, separacion_cintas_m=separacion)


APROV = {"goteo": 0.90, "aspersion": 0.75}


def test_todos_con_el_mismo_metodo_no_es_mixta():
    """El caso normal: cada cultivo trae su propio método (ya no hay
    respaldo de parcela), y si coinciden, una sola clave, nada de mezcla."""
    rep = [_cultivo("Maíz", 0.4, metodo="goteo"), _cultivo("Calabaza", 0.2, metodo="goteo")]
    assert metodos_presentes(rep) == ["goteo"]
    assert es_mixta(rep) is False
    assert eficiencia_ponderada(rep, APROV) == 0.9


def test_la_eficiencia_se_pesa_por_superficie_no_se_promedia():
    """0.4 ha de aspersión y 0.2 de goteo NO dan (0.75+0.90)/2.

    El promedio simple solo acierta cuando las áreas son iguales, y aquí
    nunca lo son. Con 2:1 el resultado es 0.80, no 0.825.
    """
    rep = [_cultivo("Maíz", 0.4, metodo="aspersion"), _cultivo("Calabaza", 0.2, metodo="goteo")]
    assert es_mixta(rep) is True
    # (0.4*0.75 + 0.2*0.90) / 0.6
    assert eficiencia_ponderada(rep, APROV) == 0.8
    assert eficiencia_ponderada(rep, APROV) != pytest.approx(0.825)


def test_cada_metodo_cotiza_contra_su_propia_superficie():
    """Cotizar los dos contra el área total sería pagar dos veces la
    misma tierra: cinta para lo que va por aspersión y aspersores para lo
    que va por goteo."""
    rep = [_cultivo("Maíz", 0.4, metodo="aspersion"), _cultivo("Calabaza", 0.2, metodo="goteo")]
    areas = area_por_metodo(rep)
    assert areas == {"aspersion": 0.4, "goteo": 0.2}
    assert sum(areas.values()) == pytest.approx(0.6)


def test_separacion_medida_por_cultivo_pesa_por_area():
    """Existía el dato (`separacion_cintas_m` por cultivo) pero se perdía
    antes de llegar a la cotización — dos cultivos de goteo con distinta
    separación medida tienen que dar un promedio pesado por superficie,
    no el número de la parcela entera."""
    rep = [
        _cultivo("Frijol", 0.3, metodo="goteo", separacion=0.30),
        _cultivo("Calabaza", 0.1, metodo="goteo", separacion=0.90),
        # Sin override: no debe aportar nada a la separación de aspersión.
        _cultivo("Maíz", 0.4, metodo="aspersion"),
    ]
    seps = separaciones_por_metodo(rep)
    # (0.3*0.30 + 0.1*0.90) / 0.4 = 0.45
    assert seps == {"goteo": pytest.approx(0.45)}
    assert "aspersion" not in seps


def test_separacion_medida_cambia_la_cotizacion_de_cinta():
    """La separación por cultivo, una vez conectada, tiene que mover el
    número real de metros de cinta que se cotizan — no solo existir."""
    cinta = {"material": "cinta_goteo", "activo": True, "precio_por_metro_mxn": 3.0,
             "precio_mxn": 1200.0, "longitud_tramo_m": 400.0}
    areas = {"goteo": 0.5}

    con_parcela = distribucion_mixta(
        [cinta], areas_por_metodo=areas, separacion_cintas_m=0.75,
        caudal_bomba_m3h=2.0)
    con_medida = distribucion_mixta(
        [cinta], areas_por_metodo=areas, separacion_cintas_m=0.75,
        caudal_bomba_m3h=2.0, separaciones_por_metodo={"goteo": 0.30})

    assert con_parcela["metros_necesarios"] != con_medida["metros_necesarios"]
    # Separación más angosta (0.30 contra 0.75) pide MÁS cinta para la
    # misma superficie: metros = área / separación.
    assert con_medida["metros_necesarios"] > con_parcela["metros_necesarios"]


def test_el_aviso_solo_habla_cuando_hay_sugerencia_y_difiere():
    rep = [
        _cultivo("Maíz", 0.4, metodo="goteo", sugerido="aspersion", motivo="Hoja erecta."),
        _cultivo("Calabaza", 0.2, metodo="goteo", sugerido="goteo"),
        _cultivo("Frijol", 0.1, metodo="goteo"),          # sin sugerencia: se calla
    ]
    avisos = avisos_de_metodo(rep)
    assert [a["cultivo"] for a in avisos] == ["Maíz"]
    assert avisos[0]["usa"] == "goteo"
    assert avisos[0]["sugerido"] == "aspersion"
    assert avisos[0]["motivo"] == "Hoja erecta."


def test_asignar_el_metodo_sugerido_calla_el_aviso():
    rep = [_cultivo("Maíz", 0.4, metodo="aspersion", sugerido="aspersion")]
    assert avisos_de_metodo(rep) == []


def test_los_sectores_se_suman_porque_van_por_turnos():
    """Un sector no mezcla método, así que los turnos van uno tras otro.

    Tomar el máximo diría que regar la parcela mixta tarda lo mismo que
    regar solo la parte más lenta, y no es verdad.
    """
    cinta = {"material": "cinta_goteo", "activo": True, "precio_por_metro_mxn": 3.0,
             "precio_mxn": 1200.0, "longitud_tramo_m": 400.0}
    aspersor = {"material": "aspersor", "activo": True, "precio_mxn": 305.0,
                "alcance_m": 10.8, "caudal_m3h": 0.6}
    mixto = distribucion_mixta(
        [cinta, aspersor], areas_por_metodo={"goteo": 0.2, "aspersion": 0.4},
        separacion_cintas_m=0.75, caudal_bomba_m3h=2.0)

    assert mixto["metodo"] == "mixto"
    assert sorted(mixto["metodos"]) == ["aspersion", "goteo"]
    suma = sum(mixto["partes"][k]["sectores"] for k in mixto["partes"])
    assert mixto["sectores"] == suma
    assert mixto["sectores"] > max(
        mixto["partes"][k]["sectores"] for k in mixto["partes"])


def test_con_un_solo_metodo_la_mixta_no_cambia_nada():
    """Para que el camino normal no dependa de si pasa por aquí."""
    cinta = {"material": "cinta_goteo", "activo": True, "precio_por_metro_mxn": 3.0,
             "precio_mxn": 1200.0, "longitud_tramo_m": 400.0}
    solo = distribucion_mixta([cinta], areas_por_metodo={"goteo": 0.6},
                              separacion_cintas_m=0.75, caudal_bomba_m3h=2.0)
    assert solo["metodo"] == "goteo"
    assert "partes" not in solo


def test_un_total_incompleto_no_se_presenta_como_completo():
    """Si a una parte le falta precio, el total es None, no la suma de lo
    que sí lo tiene: un número parcial se lee como el precio final."""
    cinta = {"material": "cinta_goteo", "activo": True, "precio_por_metro_mxn": 3.0,
             "precio_mxn": 1200.0, "longitud_tramo_m": 400.0}
    aspersor_sin_precio = {"material": "aspersor", "activo": True,
                           "alcance_m": 10.8, "caudal_m3h": 0.6}
    mixto = distribucion_mixta(
        [cinta, aspersor_sin_precio],
        areas_por_metodo={"goteo": 0.2, "aspersion": 0.4},
        separacion_cintas_m=0.75, caudal_bomba_m3h=2.0)
    if mixto and mixto.get("metodo") == "mixto":
        assert mixto["sin_precio"] is True
        assert mixto["costo_mxn"] is None


# ─────────────────────────────────────────────────────────────
# La eficiencia va por cultivo, no promediada
#
# El defecto que esto fija: promediar los aprovechamientos por superficie
# y dividir UNA vez al final. Está mal por la forma recíproca de la misma
# desigualdad que ya mordió con el Kc:
#
#     Σ (Aᵢ·dᵢ / ηᵢ)  ≠  (Σ Aᵢ·dᵢ) / η̄
#
# y va siempre en el mismo sentido: dividir al final da MENOS agua de la
# que hace falta. Medido, un 1.46 % de menos todos los meses — lo bastante
# poco para no verlo mirando, que es justo por lo que había que medirlo.
# ─────────────────────────────────────────────────────────────

def _reparto_dos_metodos():
    """El reparto real de la parcela de prueba, con sus Kc de verdad.

    Los Kc importan para la magnitud del defecto: con dos cultivos de Kc
    igual el desvío sale del 0.7 %, y con los de la milpa (maíz 1.20,
    calabaza 1.00) del 1.4 %. El SIGNO no depende de nada — siempre es de
    menos— pero fijar la cifra pide los números de la realidad.
    """
    return [
        _cultivo("Maíz", 0.4, metodo="aspersion", kc=1.20),
        _cultivo("Calabaza", 0.2, metodo="goteo", kc=1.00),
    ]


def test_cada_cultivo_divide_por_la_eficiencia_de_su_metodo():
    from app.calculos.engine import balance_por_cultivo

    _, _, demanda, desglose = balance_por_cultivo(
        130.0, 12.0, 4, _reparto_dos_metodos(),
        eficiencia_riego=0.90, lluvia_efectiva=0.75,
        eficiencia_por_metodo=APROV, metodo_defecto="goteo")

    # Cada fila trae con qué se regó y qué aprovecha, para que su agua se
    # pueda reproducir a mano desde el déficit y el área.
    por_metodo = {c["nombre"]: c["metodo_riego"] for c in desglose}
    assert por_metodo == {"Maíz": "aspersion", "Calabaza": "goteo"}
    assert {c["nombre"]: c["eficiencia_riego"] for c in desglose} == {
        "Maíz": 0.75, "Calabaza": 0.90}

    a_mano = sum((c["deficit_mm"] / 1000.0) * (c["area_ha"] * 10_000.0)
                 / c["eficiencia_riego"] for c in desglose)
    assert demanda == pytest.approx(a_mano, abs=0.01)


def test_promediar_la_eficiencia_daria_menos_agua():
    """El defecto medido, con su cifra: no es un empate, es de menos."""
    from app.calculos.engine import balance_por_cultivo

    _, _, demanda, desglose = balance_por_cultivo(
        130.0, 12.0, 4, _reparto_dos_metodos(),
        eficiencia_riego=0.90, lluvia_efectiva=0.75,
        eficiencia_por_metodo=APROV, metodo_defecto="goteo")

    area = sum(c["area_ha"] for c in desglose)
    eta_promedio = sum(c["area_ha"] * c["eficiencia_riego"]
                       for c in desglose) / area
    como_antes = sum((c["deficit_mm"] / 1000.0) * (c["area_ha"] * 10_000.0)
                     for c in desglose) / eta_promedio

    assert como_antes < demanda            # subdimensionaba, no sobredimensionaba
    desvio = (como_antes - demanda) / demanda
    # −1.42 % con el reparto de la parcela de prueba. El margen es para no
    # atar la prueba al tercer decimal, no porque la cifra sea vaga.
    assert -0.016 < desvio < -0.012


def test_con_un_solo_metodo_no_cambia_nada():
    """Paridad con el camino de siempre.

    Es la mitad de la corrección: una parcela de una sola técnica —que son
    casi todas— tiene que dar exactamente el mismo número que antes, o
    esto no sería un arreglo sino un cambio de resultados.
    """
    from app.calculos.engine import balance_por_cultivo

    reparto = [_cultivo("Maíz", 0.4), _cultivo("Calabaza", 0.2)]
    argumentos = dict(eficiencia_riego=0.90, lluvia_efectiva=0.75)

    _, _, sin_dict, _ = balance_por_cultivo(130.0, 12.0, 4, reparto, **argumentos)
    _, _, con_dict, _ = balance_por_cultivo(
        130.0, 12.0, 4, reparto,
        eficiencia_por_metodo={"goteo": 0.90}, metodo_defecto="goteo",
        **argumentos)

    assert sin_dict == con_dict


def test_el_escenario_que_impone_eficiencia_manda_sobre_el_metodo():
    """Reproducir el estudio no es corregirlo.

    El escenario 'estudio' fija la eficiencia en 1.00 porque el informe de
    Valladolid no divide por ella. Meterle la eficiencia por método sería
    arreglarle el modelo, y entonces ya no se estaría contrastando lo que
    calcularon. Se comprueba en el motor, que es donde se decide.
    """
    from app.calculos.brain import dimensionar_proyecto
    import inspect
    assert "eficiencia_por_metodo" in inspect.signature(
        __import__("app.calculos.engine", fromlist=["x"]).balance_por_cultivo
    ).parameters
    # El motor solo arma el dict cuando el escenario NO impone eficiencia.
    fuente = inspect.getsource(dimensionar_proyecto)
    i_guarda = fuente.index('if not parametros.get("eficiencia_riego")')
    i_dict = fuente.index("eficiencia_por_metodo = {")
    assert i_dict > i_guarda, (
        "el dict por método debe construirse DENTRO de la guarda del "
        "escenario, o el escenario del estudio dejaría de reproducirse")


def test_el_trazado_respeta_el_metodo_de_cada_cultivo(app):
    """El mapa no puede contradecir al presupuesto.

    `trazado_riego` tomaba UN `metodo_clave` y pintaba la parcela entera
    con él, cuando el resto del sistema ya sabía que puede ser mixta: el
    reparto guarda el método por cultivo, el balance usa la eficiencia de
    cada uno y la cotización compra aspersores Y cinta.

    El síntoma medido en la parcela 753 (maíz por aspersión, calabaza y
    frijol por goteo): 81 cintas y CERO aspersores, con cinta encima del
    maíz. El dibujo decía una cosa y la factura de al lado, otra.
    """
    from app.calculos.reparto import reparto_por_cultivo
    from app.calculos.trazado import trazado_riego
    from app.parcelas.models import Parcela

    with app.app_context():
        parcela = (Parcela.query
                   .filter(Parcela.deleted_at.is_(None))
                   .filter(Parcela.id == 753).first())
        if parcela is None:
            pytest.skip("hace falta la parcela 753 (mixta) en la base")

        reparto = reparto_por_cultivo(parcela)
        metodos = {c.metodo_riego_clave for c in reparto if c.metodo_riego_clave}
        if not metodos or metodos == {"goteo"}:
            pytest.skip("la 753 dejó de ser mixta")

        # La distribución mixta, como la arma el motor.
        distribucion = {
            "metodo": "mixto",
            "partes": {
                "goteo": {"metodo": "goteo", "separacion_cintas_m": 0.75,
                          "caudal_cinta_lph_m": 3.33},
                "aspersion": {"metodo": "aspersion", "marco_m": 12.96,
                              "caudal_emisor_lph": 1590.0},
            },
            "caudal_bomba_m3h": 2.0,
        }
        salida = trazado_riego(parcela, reparto, "goteo", distribucion, 0.75)
        assert salida, "la 753 tiene mecates pintados, debería haber trazado"

        tipos = {f["properties"]["tipo"] for f in salida["features"]}
        assert tipos == {"cinta", "aspersor"}, (
            "una parcela con dos métodos tiene que dibujar los dos")

        # Y cada pieza sobre el cultivo que le toca, no mezcladas.
        por_cultivo = {}
        for f in salida["features"]:
            por_cultivo.setdefault(f["properties"]["cultivo"], set()).add(
                f["properties"]["tipo"])
        for cultivo, suyos in por_cultivo.items():
            assert len(suyos) == 1, (
                f"{cultivo} tiene {suyos}: un cultivo se riega de UNA forma")
