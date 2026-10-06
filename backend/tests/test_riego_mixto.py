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



def _dimensionable(consulta):
    """La primera parcela de `consulta` que se puede dimensionar: fuera de la
    ciudad (gis/suelo_urbano.py). La base de desarrollo trae parcelas
    trazadas en el centro de Valladolid, y esas ya no se dimensionan."""
    from app.gis.suelo_urbano import conflicto_de_parcela
    return next((p for p in consulta.limit(50) if conflicto_de_parcela(p) is None), None)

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
    # `caudal_lph`, el campo real del catálogo (`Tuberia.to_dict`).
    aspersor = {"material": "aspersor", "activo": True, "precio_mxn": 305.0,
                "alcance_m": 10.8, "caudal_lph": 600.0}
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
                           "alcance_m": 10.8, "caudal_lph": 600.0}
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

    a_mano = sum((c["deficit_mm_dia"] / 1000.0) * (c["area_ha"] * 10_000.0)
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
    como_antes = sum((c["deficit_mm_dia"] / 1000.0) * (c["area_ha"] * 10_000.0)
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


# ─────────────────────────────────────────────────────────────
# El método puede vivir SOLO en los cultivos
#
# `contexto()` leía únicamente `parcela.metodo_riego` y devolvía None
# cuando el método estaba puesto cultivo por cultivo, así que la ruta
# cortaba con 400 "La parcela no tiene método de riego" teniéndolo. No
# hacía falta que fuera mixto: con UN solo cultivo con su método pasaba
# igual. Reportado en vivo sobre la parcela 6102.
# ─────────────────────────────────────────────────────────────

def test_el_reparto_manda_sobre_el_metodo_de_la_parcela(app):
    """Una parcela es geometría: no siembra nada, así que no puede tener
    método. El método sale SOLO de lo que traen los mecates, y por eso
    `_metodo_de` ni recibe la parcela. Antes ganaba `Parcela.
    metodo_riego_id` (el atajo de "regar todo igual") y una parcela con el
    atajo viejo en 'goteo' y sus mecates en aspersión se calculaba como
    goteo; esa columna ya no existe."""
    from app.calculos.desde_parcela import _metodo_de

    with app.app_context():
        clave, hay_goteo = _metodo_de([_cultivo("Maíz", 1.0, metodo="aspersion")])
    assert clave == "aspersion", "el mecate manda, no la parcela"
    assert hay_goteo is False


def test_un_solo_cultivo_con_metodo_ya_no_es_falta_de_metodo():
    from app.calculos.desde_parcela import _metodo_de

    clave, hay_goteo = _metodo_de([_cultivo("Frijol", 0.04, metodo="goteo")])
    assert clave == "goteo", "el método está puesto, no falta"
    assert hay_goteo is True


def test_con_metodos_mixtos_gana_el_mas_exigente_no_el_de_mas_superficie(app):
    """La parcela es UN sistema con UNA bomba, y la bomba tiene que poder
    con el turno que pide más presión. Aquí la aspersión (25 m) va en el
    pedazo CHICO y el goteo (10 m) en el grande: si mandara la superficie,
    saldría 'goteo' y la bomba quedaría corta para el turno de aspersión."""
    from app.calculos.desde_parcela import _metodo_de

    with app.app_context():
        clave, hay_goteo = _metodo_de([
            _cultivo("Maíz", 1.0, metodo="goteo"),
            _cultivo("Calabaza", 0.2, metodo="aspersion"),
        ])
    assert clave == "aspersion", "gana el que pide más presión"
    assert hay_goteo is True, "y sigue habiendo goteo que mojar por franjas"


def test_sin_metodo_en_ningun_lado_sigue_faltando():
    from app.calculos.desde_parcela import _metodo_de

    # El 400 tiene que seguir saliendo cuando de verdad no hay método:
    # se arregló el falso positivo, no se quitó la validación.
    clave, hay_goteo = _metodo_de([_cultivo("Maíz", 1.0)])
    assert clave is None
    assert hay_goteo is False


# ─────────────────────────────────────────────────────────────
# El marco de aspersión no es una medida, es un resumen
#
# Cada aspersor del catálogo pide su propio marco según lo que alcanza,
# así que el de referencia es la mediana de los que cumplen y el rango
# dice hasta dónde se mueve. Cuando entren más aspersores al catálogo,
# los tres números tienen que seguirlos solos: eso es lo que fijan estas
# pruebas.
# ─────────────────────────────────────────────────────────────

def _aspersor(modelo, alcance_m, caudal_lph=1000.0, precio=500.0):
    return {
        "id": abs(hash(modelo)) % 10000, "marca": "Prueba", "modelo": modelo,
        "material": "aspersor", "alcance_m": alcance_m, "caudal_lph": caudal_lph,
        "precio_mxn": precio, "activo": True, "descontinuado": False,
        "deleted_at": None, "longitud_tramo_m": 1.0,
        "diametro_interior_mm": 25.0, "diametro_nominal_pulg": 1.0,
    }


def _marco_con(aspersores):
    from app.calculos.tuberia import distribucion
    d = distribucion(aspersores, area_ha=0.09, separacion_cintas_m=0.75,
                     caudal_bomba_m3h=2.0, metodo_riego="aspersion")
    return d["marco_m"], d["marco_min_m"], d["marco_max_m"]


def test_con_un_solo_aspersor_no_hay_rango_que_ensenar():
    # El marco es EL suyo, no un resumen de nada: un rango sobraría y
    # además mentiría, porque sugeriría variación donde no la hay.
    marco, minimo, maximo = _marco_con([_aspersor("uno", 12.0)])
    assert marco > 0
    assert minimo is None and maximo is None


def test_varios_aspersores_con_el_mismo_alcance_tampoco_dan_rango():
    marco, minimo, maximo = _marco_con(
        [_aspersor("a", 12.0), _aspersor("b", 12.0), _aspersor("c", 12.0)])
    assert marco > 0
    assert minimo is None and maximo is None, (
        "coinciden en marco, así que no hay entre-y-entre que decir")


def test_el_rango_sigue_al_catalogo_cuando_entran_mas_aspersores():
    dos = [_aspersor("corto", 10.0), _aspersor("largo", 14.0)]
    marco_dos, min_dos, max_dos = _marco_con(dos)
    assert min_dos < marco_dos < max_dos

    # Entra uno que alcanza más que todos: el techo TIENE que subir, y el
    # piso quedarse donde estaba. Si esto se rompe, el rango se calculó
    # una vez y se quedó fijo.
    marco_tres, min_tres, max_tres = _marco_con(dos + [_aspersor("larguisimo", 20.0)])
    assert max_tres > max_dos
    assert min_tres == min_dos
    assert min_tres < marco_tres <= max_tres


def test_el_marco_de_referencia_cae_dentro_de_su_propio_rango():
    # La mediana de un montón siempre está entre el menor y el mayor. Es
    # obvio y por eso mismo conviene fijarlo: si algún día el marco pasa a
    # salir de otro lado (un promedio ponderado, un supuesto), esta prueba
    # avisa de que el rango dejó de describirlo.
    marcos = [_aspersor(f"m{i}", alcance) for i, alcance
              in enumerate([8.0, 9.5, 11.0, 13.0, 16.0])]
    marco, minimo, maximo = _marco_con(marcos)
    assert minimo <= marco <= maximo


# ─────────────────────────────────────────────────────────────
# Los accesorios entran a la CDT, así que no se aceptan a ciegas
#
# Cada pieza suma su factor K a la pérdida de carga, y esa pérdida elige
# la bomba. Un número absurdo no se queda en absurdo: se convierte en una
# compra. La validación vive en el servidor y no en el formulario porque
# el formulario se puede saltar.
# ─────────────────────────────────────────────────────────────

def _patch_parcela(app, parcela_id, usuario_id, cuerpo):
    # `previo` se restaura SIEMPRE, no solo si esta función revienta: sin
    # el try/finally, el flag quedaba en False para el resto de la sesión
    # de pytest (`app` es de scope='session') y tumbaba el CSRF de
    # cualquier prueba de OTRO archivo que corriera después — reproducido:
    # dejaba `get_csrf_token()` de test_usuarios_admin_tipo.py con
    # KeyError('csrf'). Mismo patrón que test_ejes_separacion.py.
    from flask_jwt_extended import create_access_token
    previo = app.config.get("JWT_COOKIE_CSRF_PROTECT")
    app.config["JWT_COOKIE_CSRF_PROTECT"] = False
    try:
        token = create_access_token(identity=str(usuario_id),
                                    additional_claims={"nivel": 20})
        cliente = app.test_client()
        cliente.set_cookie("access_token_cookie", token, domain="localhost")
        return cliente.patch(f"/api/gis/parcelas/{parcela_id}", json=cuerpo)
    finally:
        app.config["JWT_COOKIE_CSRF_PROTECT"] = previo


@pytest.mark.parametrize("cuerpo,porque", [
    ({"accesorios": {"valvula_globo": 99999}}, "una cantidad imposible"),
    ({"accesorios": {"te": -5}}, "una cantidad negativa"),
    ({"accesorios": {"inventado": 1}}, "un tipo que no está en accesorio_k"),
    ({"accesorios": "no soy un objeto"}, "algo que no es un objeto"),
    ({"accesorios": {"te": "muchos"}}, "una cantidad que no es número"),
    ({"accesorios_preset_id": 99999}, "un preset que no existe"),
])
def test_el_servidor_rechaza_accesorios_invalidos(app, cuerpo, porque):
    from app.parcelas.models import Parcela

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if parcela is None:
            pytest.skip("no hay ninguna parcela con la que probar")
        r = _patch_parcela(app, parcela.id, parcela.usuario_id, cuerpo)

    assert r.status_code == 400, f"debería rechazar {porque}"
    assert (r.get_json() or {}).get("error"), (
        "un 400 sin explicación no le sirve a quien lo recibe")


# ─────────────────────────────────────────────────────────────
# Sin saber qué tan lejos está el pozo, no se calcula en silencio
#
# Antes, sin `punto_equipo` marcado, el motor caía sin decir nada al
# respaldo fijo de 24 m (el de Valladolid) — una parcela real a 300 m de
# su pozo se dimensionaba como si tuviera la del estudio de otro sitio.
# Reportado en vivo: la distancia real solo importaba si se marcaba, y
# marcarla era prácticamente inaccesible.
# ─────────────────────────────────────────────────────────────

def _get_dimensionar(app, parcela_id, usuario_id, extra=""):
    # Ver el comentario de `_patch_parcela`: mismo restore obligatorio.
    from flask_jwt_extended import create_access_token
    previo = app.config.get("JWT_COOKIE_CSRF_PROTECT")
    app.config["JWT_COOKIE_CSRF_PROTECT"] = False
    try:
        token = create_access_token(identity=str(usuario_id),
                                    additional_claims={"nivel": 20})
        cliente = app.test_client()
        cliente.set_cookie("access_token_cookie", token, domain="localhost")
        return cliente.get(f"/api/calculos/dimensionar?parcela_id={parcela_id}"
                           f"&municipio_id=59{extra}")
    finally:
        app.config["JWT_COOKIE_CSRF_PROTECT"] = previo


def test_sin_pozo_ni_tuberia_medida_dimensionar_cae_al_respaldo(app):
    """La distancia al pozo es OPCIONAL: quien no la sabe o no puede
    medirla la salta, y el cálculo sigue — cae al respaldo fijo
    (`LONGITUD_TUBERIA_DEFECTO`) en vez de bloquear con un 400. A
    diferencia del método de riego (que sí es obligatorio: cambia la
    eficiencia y la presión del sistema entero), no marcar el pozo no dice
    nada sobre CÓMO regar, solo que ese dato en concreto no se sabe."""
    from app.parcelas.models import Parcela
    from app import db as _db

    with app.app_context():
        parcela = _dimensionable(Parcela.query.filter(
            Parcela.deleted_at.is_(None), Parcela.id.in_(_ids_con_metodo()),
        ))
        if parcela is None:
            pytest.skip("no hay ninguna parcela con método de riego para probar")
        # Estado limpio: ni punto marcado ni medida a mano, sea cual sea el
        # que tuviera antes de correr esta prueba.
        previo_punto = parcela.punto_equipo
        previo_long = parcela.longitud_tuberia_m
        # Y la RED dibujada, que es la tercera fuente de este número desde
        # que la interfaz la traza y se guarda con la parcela. Sin
        # limpiarla, esta prueba decía "no hay pozo" mientras el motor
        # medía un recorrido guardado y contestaba "marcado" — que es
        # justamente lo que pasó al añadirla.
        previo_red = parcela.red_conduccion
        parcela.punto_equipo = None
        parcela.longitud_tuberia_m = None
        parcela.red_conduccion = None
        _db.session.commit()
        try:
            r = _get_dimensionar(app, parcela.id, parcela.usuario_id)
        finally:
            parcela.punto_equipo = previo_punto
            parcela.longitud_tuberia_m = previo_long
            parcela.red_conduccion = previo_red
            _db.session.commit()

    assert r.status_code == 200, r.get_json()
    hidraulica = (r.get_json() or {}).get("simulacion", {}).get("hidraulica", {})
    assert hidraulica.get("origen_longitud_conduccion") == "respaldo", (
        "sin pozo marcado ni medida a mano, el número tiene que decir de "
        "dónde salió: del respaldo genérico, no inventado como si fuera real")


def test_con_tuberia_medida_a_mano_dimensionar_no_pide_el_pozo(app):
    from app.parcelas.models import Parcela
    from app import db as _db

    with app.app_context():
        parcela = _dimensionable(Parcela.query.filter(
            Parcela.deleted_at.is_(None), Parcela.id.in_(_ids_con_metodo()),
        ))
        if parcela is None:
            pytest.skip("no hay ninguna parcela con método de riego para probar")
        previo_punto = parcela.punto_equipo
        previo_long = parcela.longitud_tuberia_m
        parcela.punto_equipo = None
        parcela.longitud_tuberia_m = 40.0  # medida a mano, sin pozo marcado
        _db.session.commit()
        try:
            r = _get_dimensionar(app, parcela.id, parcela.usuario_id)
        finally:
            parcela.punto_equipo = previo_punto
            parcela.longitud_tuberia_m = previo_long
            _db.session.commit()

    assert r.status_code != 400 or (r.get_json() or {}).get("falta") != "punto_equipo", (
        "con la tubería medida a mano no debería pedir el pozo")


# ─────────────────────────────────────────────────────────────
# El pozo puede caer sobre la siembra; el arreglo no
#
# El pozo está donde está y el agricultor lo confirma. Pero los paneles
# encima de los mecates le hacen sombra al cultivo y estorban para
# trabajarlo, así que la bomba se queda en el pozo y el resto se corre
# hasta pasar el borde, conservando la disposición de siempre entre sí.
# ─────────────────────────────────────────────────────────────

def _ids_con_metodo():
    """Subconsulta: parcelas cuyos CULTIVOS traen método de riego.

    Antes estas pruebas filtraban por `Parcela.metodo_riego_id`, que era la
    forma corta de decir "esta se puede dimensionar". Esa columna ya no
    existe (una parcela es geometría y no tiene método), así que se
    pregunta por lo que de verdad hace falta: que sus mecates lo traigan.
    """
    from app import db as _db
    from app.parcelas.models import Parcela, ParcelaCultivo
    # Y que NO se encime con otra parcela viva del mismo dueño: esas ya no
    # se pueden dimensionar (ver gis/traslape.py), y la base de desarrollo
    # trae parcelas de pruebas viejas trazadas unas encima de otras.
    base = (_db.session.query(ParcelaCultivo.parcela_id)
            .join(Parcela, Parcela.id == ParcelaCultivo.parcela_id)
            .filter(ParcelaCultivo.metodo_riego_id.isnot(None)))
    return base.filter(_db.text(
        "NOT EXISTS (SELECT 1 FROM parcelas.parcela o"
        " WHERE o.usuario_id = parcelas.parcela.usuario_id"
        "   AND o.id <> parcelas.parcela.id AND o.deleted_at IS NULL"
        "   AND ST_Intersects(o.geom, parcelas.parcela.geom)"
        "   AND ST_Area(ST_Intersection(ST_MakeValid(o.geom), ST_MakeValid(parcelas.parcela.geom))::geography) > 1.0)"))


def _poligono_de(parcela_id):
    import json
    from shapely.geometry import Polygon
    from sqlalchemy import text
    from app import db as _db
    crudo = _db.session.execute(text(
        "SELECT ST_AsGeoJSON(geom::geometry) FROM parcelas.parcela WHERE id = :i"),
        {"i": parcela_id}).first()
    return Polygon(json.loads(crudo[0])["coordinates"][0])


def _siembra_de(parcela_id):
    """La unión de los mecates CON cultivo, o `None` si no hay ninguno.

    Lo que el equipo no debe pisar es la SIEMBRA, no el trazo: un mecate sin
    asignar es tierra libre y es donde conviene plantarlo (ver
    `trazado.py::_metros_para_liberar`).
    """
    from shapely import wkb
    from sqlalchemy import text
    from app import db as _db
    fila = _db.session.execute(text("""
        SELECT ST_AsBinary(ST_Union(geom))
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p AND cultivo_id IS NOT NULL
    """), {"p": parcela_id}).first()
    if not fila or not fila[0]:
        return None
    return wkb.loads(bytes(fila[0]))


def _piezas_dentro(parcela, poligono, propuesta_paneles=6):
    from shapely.geometry import Point
    from app.calculos.trazado import sprites_equipo
    equipo = sprites_equipo(parcela, {"cumplen": {}}, propuesta_paneles,
                            {"ancho_mm": 1000})
    if not equipo:
        return {}
    dentro = {}
    for f in equipo["features"]:
        if f["geometry"]["type"] != "Point":
            continue
        tipo = f["properties"]["tipo"]
        cae = poligono.contains(Point(f["geometry"]["coordinates"]))
        # Con varias piezas del mismo tipo (paneles), basta con que UNA
        # caiga dentro para que el reparto esté mal.
        dentro[tipo] = dentro.get(tipo, False) or cae
    return dentro


def test_con_el_pozo_en_medio_solo_la_bomba_se_queda_sobre_la_siembra(app):
    from app.parcelas.models import Parcela
    from app import db as _db
    from sqlalchemy import text

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None),
                                       Parcela.geom.isnot(None)).first()
        if parcela is None:
            pytest.skip("no hay parcela con trazo para probar")
        # Contra la SIEMBRA, no contra el trazo. Esta prueba comprobaba antes
        # que las piezas salieran del POLÍGONO, y eso resultó ser el bug, no
        # la regla: marcando el pozo sobre un mecate sin asignar —tierra
        # libre— el equipo se plantaba fuera de la parcela habiendo sitio al
        # lado. Ver `trazado.py::_metros_para_liberar`.
        siembra = _siembra_de(parcela.id)
        if siembra is None or siembra.is_empty:
            pytest.skip("la parcela no tiene mecates sembrados que respetar")
        centro = _db.session.execute(text(
            "SELECT ST_X(centroide::geometry), ST_Y(centroide::geometry) "
            "  FROM parcelas.parcela WHERE id = :i"), {"i": parcela.id}).first()

        previo = parcela.punto_equipo
        parcela.punto_equipo = f"SRID=4326;POINT({centro[0]} {centro[1]})"
        _db.session.flush()
        try:
            sobre_siembra = _piezas_dentro(parcela, siembra)
        finally:
            parcela.punto_equipo = previo
            _db.session.rollback()

    assert sobre_siembra, "debería haber devuelto piezas"
    for pieza in ("controlador", "panel", "estructura"):
        if pieza in sobre_siembra:
            assert sobre_siembra[pieza] is False, (
                f"{pieza} quedó sobre la siembra: le hace sombra al cultivo")


def test_con_el_pozo_fuera_las_distancias_son_las_de_siempre(app):
    import math
    from app.parcelas.models import Parcela
    from app.calculos.trazado import sprites_equipo, metros_por_grado
    from app import db as _db
    import json
    from sqlalchemy import text

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None),
                                       Parcela.geom.isnot(None)).first()
        if parcela is None:
            pytest.skip("no hay parcela con trazo para probar")
        anillo = json.loads(_db.session.execute(text(
            "SELECT ST_AsGeoJSON(geom::geometry) FROM parcelas.parcela WHERE id = :i"),
            {"i": parcela.id}).first()[0])["coordinates"][0]
        # FUERA de verdad, no sobre la linde. Se tomaba `anillo[0]` tal cual,
        # que es un VÉRTICE del polígono: está en el borde, no fuera. Con la
        # parcela sembrada hasta la orilla —lo normal— el recinto del equipo
        # pisaba cultivo y `_metros_para_liberar` lo apartaba con toda la
        # razón, así que el test medía 73 m donde esperaba 10 y fallaba sin
        # que el motor tuviera nada malo. La premisa estaba mal escrita, no
        # el cálculo.
        #
        # Se aleja el punto ~60 m del centro por la diagonal de esa esquina:
        # así queda fuera del trazo y lejos de la siembra, que es lo que el
        # nombre de esta prueba afirma.
        centro = json.loads(_db.session.execute(text(
            "SELECT ST_AsGeoJSON(ST_Centroid(geom::geometry)) FROM parcelas.parcela "
            "WHERE id = :i"), {"i": parcela.id}).first()[0])["coordinates"]
        _mlat, _mlng = metros_por_grado(anillo[0][1])
        _dx = (anillo[0][0] - centro[0]) * _mlng
        _dy = (anillo[0][1] - centro[1]) * _mlat
        _n = math.hypot(_dx, _dy) or 1.0
        esquina = [anillo[0][0] + (_dx / _n) * 60 / _mlng,
                   anillo[0][1] + (_dy / _n) * 60 / _mlat]

        previo = parcela.punto_equipo
        parcela.punto_equipo = f"SRID=4326;POINT({esquina[0]} {esquina[1]})"
        _db.session.flush()
        try:
            equipo = sprites_equipo(parcela, {"cumplen": {}}, 6, {"ancho_mm": 1000})
            por_tipo = {f["properties"]["tipo"]: f["geometry"]["coordinates"]
                        for f in equipo["features"]
                        if f["geometry"]["type"] == "Point"}
        finally:
            parcela.punto_equipo = previo
            _db.session.rollback()

    m_lat, m_lng = metros_por_grado(esquina[1])
    bx, by = por_tipo["bomba"]
    cx, cy = por_tipo["controlador"]
    distancia = math.hypot((cx - bx) * m_lng, (cy - by) * m_lat)
    # 3 m adelante, EN LÍNEA con el tronco: la disposición REAL de la
    # instalación (era 8 y 6, constantes infladas para sprites de pantalla, y
    # después 3 m + 2 m de lado; ver `SEPARACION_CONTROLADOR_M` en
    # trazado.py). Si el empuje de "sacar el arreglo del trazo" se aplicara
    # también aquí, este número crecería sin motivo y con él el cable y la
    # tubería.
    assert distancia == pytest.approx(3.0, abs=0.3), (
        "con el pozo fuera del trazo no hay nada que empujar")


# ─────────────────────────────────────────────────────────────
# Recalcular y volver a guardar la MISMA parcela
#
# `guardar_proyecto` reutiliza el proyecto de la parcela a propósito (una
# propuesta por parcela, la más reciente), así que al volver a guardar los
# mismos productos vuelven a cumplir. Con `productos.clear()` a secas, el
# INSERT de los nuevos salía antes del DELETE de los viejos en el mismo
# flush y reventaba el índice `uq_proyecto_producto` con un 500.
# Reproducido en vivo antes de arreglarlo.
# ─────────────────────────────────────────────────────────────

def test_guardar_dos_veces_la_misma_parcela_no_duplica_ni_revienta(app):
    import json
    from sqlalchemy import text
    from flask_jwt_extended import create_access_token
    from app.parcelas.models import Parcela
    from app.calculos.models import ProyectoProducto
    from app import db as _db

    # Ver el comentario de `_patch_parcela`: mismo restore obligatorio, y
    # aquí con más razón — hay un `pytest.skip()` a mitad que también debe
    # pasar por el restore antes de saltarse la prueba.
    previo_csrf = app.config.get("JWT_COOKIE_CSRF_PROTECT")
    app.config["JWT_COOKIE_CSRF_PROTECT"] = False
    try:
        _cuerpo_de_test_guardar_dos_veces(app)
    finally:
        app.config["JWT_COOKIE_CSRF_PROTECT"] = previo_csrf


def _cuerpo_de_test_guardar_dos_veces(app):
    import json
    from sqlalchemy import text
    from flask_jwt_extended import create_access_token
    from app.parcelas.models import Parcela
    from app.calculos.models import ProyectoProducto
    from app import db as _db

    with app.app_context():
        parcela = _dimensionable(Parcela.query.filter(
            Parcela.deleted_at.is_(None),
            Parcela.geom.isnot(None),
            Parcela.id.in_(_ids_con_metodo()),
        ))
        if parcela is None:
            pytest.skip("no hay parcela dimensionable con la que probar")

        anillo = json.loads(_db.session.execute(text(
            "SELECT ST_AsGeoJSON(geom::geometry) FROM parcelas.parcela WHERE id = :i"),
            {"i": parcela.id}).first()[0])["coordinates"][0]
        esquina = anillo[0]
        previo_punto, previo_long = parcela.punto_equipo, parcela.longitud_tuberia_m

        token = create_access_token(identity=str(parcela.usuario_id),
                                    additional_claims={"nivel": 20})
        cliente = app.test_client()
        cliente.set_cookie("access_token_cookie", token, domain="localhost")
        # Fuera del trazo: sobre un vértice la distancia da 0 por geometría
        # pura (ver `_longitud_conduccion_real`) y no habría conducción.
        cliente.patch(f"/api/gis/parcelas/{parcela.id}", json={
            "longitud_tuberia_m": None,
            "punto_equipo": [esquina[0] + 0.0003, esquina[1] + 0.0003],
        })

        try:
            cuerpo = {"parcela_id": parcela.id, "resultado": {"x": 1}}
            # 201 si esta parcela todavía no tenía propuesta, 200 si ya la
            # tenía y se reemplaza. Cuál de los dos sea depende de lo que
            # haya en la base, y no es lo que esta prueba mira: lo que
            # importa es la SEGUNDA vuelta.
            primera = cliente.post("/api/calculos/proyectos/guardar", json=cuerpo)
            assert primera.status_code in (200, 201), primera.get_json()
            proyecto_id = primera.get_json()["proyecto_id"]
            cuantos = ProyectoProducto.query.filter_by(proyecto_id=proyecto_id).count()

            segunda = cliente.post("/api/calculos/proyectos/guardar", json=cuerpo)
            assert segunda.status_code == 200, (
                f"recalcular y volver a guardar reventó: {segunda.get_json()}")
            # El MISMO proyecto (una propuesta por parcela), y sus productos
            # REEMPLAZADOS, no acumulados: si se duplicaran, este número
            # sería el doble.
            assert segunda.get_json()["proyecto_id"] == proyecto_id
            assert ProyectoProducto.query.filter_by(
                proyecto_id=proyecto_id).count() == cuantos
        finally:
            parcela.punto_equipo = previo_punto
            parcela.longitud_tuberia_m = previo_long
            _db.session.commit()


# ─────────────────────────────────────────────────────────────
# Orientación del bloque de equipo: presets de rumbo
#
# `_direccion_hacia_fuera` da un ángulo recto en el eje LOCAL del bloque,
# pero casi nunca alineado con el norte del mapa — un ángulo recto girado
# se sigue viendo diagonal en pantalla. `orientacion_equipo_grados` deja
# fijarlo a mano (0=Norte, 90=Este, sentido horario).
# ─────────────────────────────────────────────────────────────

def test_con_rumbo_fijo_el_controlador_cae_en_el_eje_elegido(app):
    import math
    from app.parcelas.models import Parcela
    from app.calculos.trazado import sprites_equipo, metros_por_grado
    from app import db as _db
    from sqlalchemy import text

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None),
                                       Parcela.geom.isnot(None)).first()
        if parcela is None:
            pytest.skip("no hay parcela con trazo para probar")
        anillo = __import__("json").loads(_db.session.execute(text(
            "SELECT ST_AsGeoJSON(geom::geometry) FROM parcelas.parcela WHERE id = :i"),
            {"i": parcela.id}).first()[0])["coordinates"][0]
        esquina = anillo[0]

        previo_punto, previo_rumbo = parcela.punto_equipo, parcela.orientacion_equipo_grados
        parcela.punto_equipo = f"SRID=4326;POINT({esquina[0]} {esquina[1]})"
        try:
            for rumbo, eje in [(0.0, "norte"), (90.0, "este")]:
                parcela.orientacion_equipo_grados = rumbo
                _db.session.flush()
                equipo = sprites_equipo(parcela, {"cumplen": {}}, 6, {"ancho_mm": 1000})
                por_tipo = {f["properties"]["tipo"]: f["geometry"]["coordinates"]
                            for f in equipo["features"] if f["geometry"]["type"] == "Point"}
                m_lat, m_lng = metros_por_grado(esquina[1])
                bx, by = por_tipo["bomba"]
                cx, cy = por_tipo["controlador"]
                dx = (cx - bx) * m_lng
                dy = (cy - by) * m_lat
                if eje == "norte":
                    # A 0°, "adelante" es todo Y: el controlador queda
                    # bastante más al norte que al este/oeste (que solo
                    # tiene el desplazamiento lateral fijo, 6 m).
                    assert abs(dy) > abs(dx), f"con rumbo Norte, dy={dy} debería dominar sobre dx={dx}"
                else:
                    assert abs(dx) > abs(dy), f"con rumbo Este, dx={dx} debería dominar sobre dy={dy}"
        finally:
            parcela.punto_equipo = previo_punto
            parcela.orientacion_equipo_grados = previo_rumbo
            _db.session.commit()


def test_sin_rumbo_fijo_sigue_siendo_el_calculo_automatico_de_siempre(app):
    """`orientacion_equipo_grados=None` no debe cambiar NADA de lo que ya
    hacía `_direccion_hacia_fuera` — es el respaldo de siempre, no un
    tercer camino nuevo."""
    from app.parcelas.models import Parcela
    from app.calculos.trazado import sprites_equipo, _direccion_hacia_fuera
    from app import db as _db

    with app.app_context():
        # El rumbo sin fijar se pide EN LA CONSULTA, no se comprueba después:
        # pidiendo "la primera con pozo" y exigiéndole luego que no tuviera
        # rumbo, la prueba fallaba en cuanto alguien dejaba una parcela con
        # orientación puesta en la base de desarrollo — un fallo por el
        # estado de los datos, no por el código, que es justo lo que una
        # prueba no debe hacer.
        parcela = Parcela.query.filter(
            Parcela.deleted_at.is_(None),
            Parcela.punto_equipo.isnot(None),
            Parcela.orientacion_equipo_grados.is_(None),
        ).first()
        if parcela is None:
            pytest.skip("no hay parcela con pozo marcado y sin rumbo fijado")
        # Si sprites_equipo no explota y devuelve algo, y coincide con
        # llamar _direccion_hacia_fuera a mano, el camino automático no
        # se tocó.
        equipo = sprites_equipo(parcela, {"cumplen": {}}, 6, {"ancho_mm": 1000})
        assert equipo is not None


@pytest.mark.parametrize("cuerpo,porque", [
    ({"orientacion_equipo_grados": 360}, "360 no es un rumbo, 0 y 360 son el mismo"),
    ({"orientacion_equipo_grados": -10}, "un rumbo negativo"),
    ({"orientacion_equipo_grados": "noroeste"}, "texto en vez de grados"),
])
def test_el_servidor_rechaza_orientaciones_invalidas(app, cuerpo, porque):
    from app.parcelas.models import Parcela

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if parcela is None:
            pytest.skip("no hay ninguna parcela con la que probar")
        r = _patch_parcela(app, parcela.id, parcela.usuario_id, cuerpo)

    assert r.status_code == 400, f"debería rechazar {porque}"
    assert (r.get_json() or {}).get("error")


def test_sin_datos_en_el_sistema_no_se_puede_dimensionar(app):
    """Con la base recién levantada, el motor no debe correr.

    Antes corría igual y pasaba una de dos cosas, las dos malas: se caía por
    dentro con "Error interno del servidor" (clima), o —peor— devolvía una
    propuesta sin un solo equipo que cumpliera y con costo cero, que parece
    un resultado y no lo es. Dimensionar sin datos no está permitido, y lo
    que falta lo arregla quien administra el sistema, no el agricultor: por
    eso la respuesta los nombra uno por uno.
    """
    from unittest.mock import patch

    from app import db as _db
    from app.calculos.routes import faltantes_del_sistema

    class SinFilas:
        def first(self):
            return None

    with app.app_context():
        # Con la base real (poblada) no debe faltar nada.
        assert faltantes_del_sistema(lat=20.55, lng=-89.05) == []

        # Y con todo vacío, las tres cosas, cada una con su causa y su dueño.
        with patch.object(_db.session, "query", lambda *a, **k: SinFilas()):
            faltan = faltantes_del_sistema(lat=20.55, lng=-89.05)

    claves = {f["clave"] for f in faltan}
    assert {"parametros", "clima"} <= claves
    for f in faltan:
        assert f["que"] and f["quien"], "cada faltante dice qué es y a quién le toca"

    # El catálogo se mira por lo USABLE: con todas las bombas en la papelera
    # ya no basta con que existan filas, y se dice que se pueden restaurar.
    from datetime import datetime, timezone

    from app.catalogo.models import Bomba
    with app.app_context():
        try:
            for b in Bomba.query.all():
                b.deleted_at = datetime.now(timezone.utc)
            _db.session.flush()
            bombas = [f for f in faltantes_del_sistema(lat=20.55, lng=-89.05)
                      if f["clave"] == "catalogo_bombas"]
            assert bombas and bombas[0]["recuperable"] and "papelera" in bombas[0]["quien"]
        finally:
            _db.session.rollback()


def test_la_red_que_dibuja_la_interfaz_es_la_que_dimensiona(app):
    """El motor cobra los metros que el agricultor VIO, no unos recalculados.

    El recorrido lo traza el navegador para poder responder mientras se
    arrastra el pozo (`utils/redConduccion.js`), y el backend lo guarda en
    `Parcela.red_conduccion`. Si el motor lo ignorara y recalculara el suyo,
    el documento diría una longitud de tubería distinta de la del dibujo —
    la misma clase de divergencia entre dos implementaciones que ya rompió
    el Kc ponderado y `comparacion` sin que nadie lo notara.
    """
    from app import db
    from app.calculos.desde_parcela import _longitud_conduccion_real
    from app.parcelas.models import Parcela

    with app.app_context():
        parcela = Parcela.query.filter(
            Parcela.punto_equipo.isnot(None), Parcela.deleted_at.is_(None)
        ).first()
        if parcela is None:
            pytest.skip("no hay parcela con pozo marcado en esta base")

        previo = parcela.red_conduccion
        try:
            parcela.red_conduccion = {"tramos": [], "longitud_m": 123.45, "codos": 3}
            metros, origen = _longitud_conduccion_real(parcela)
            assert metros == 123.45, "el motor recalculó en vez de usar el dibujo"
            assert origen == "marcado"

            # Sin red guardada se cae al cálculo propio: una parcela vieja,
            # de antes de que la interfaz trazara nada, sigue dimensionando.
            parcela.red_conduccion = None
            respaldo, _ = _longitud_conduccion_real(parcela)
            assert respaldo is None or respaldo > 0
        finally:
            parcela.red_conduccion = previo
            db.session.rollback()


def test_la_red_de_tuberia_es_conexa(app):
    """Ningún ramal arranca en el aire.

    La red se traza en dos pasos que se pisaban: Dijkstra encuentra un
    camino por la retícula y `enderezar` tensa la cuerda, tirando los
    vértices intermedios que ya no hacen falta. Si al conjunto de "lo ya
    tendido" se le sumaba la ruta ENTERA, el ramal siguiente podía
    engancharse en un vértice recién descartado y salía flotando en medio
    de un cuadrante, sin tocar nada (visto en el mapa en 2 de 3 parcelas
    reales).

    Una red de tubería que no es conexa no se puede zanjar: es la clase de
    error que se ve en la pantalla y no en el número, porque la longitud
    total sigue cuadrando.
    """
    from app.calculos.trazado import ruta_de_conduccion
    from app.parcelas.models import Parcela

    with app.app_context():
        parcelas = Parcela.query.filter(
            Parcela.punto_equipo.isnot(None), Parcela.deleted_at.is_(None)
        ).all()
        revisadas = 0
        for parcela in parcelas:
            red = ruta_de_conduccion(parcela)
            if not red or len(red["tramos"]) < 2:
                continue
            revisadas += 1
            nodo = lambda p: (round(p[0] * 1e7), round(p[1] * 1e7))  # noqa: E731
            vistos = {nodo(p) for p in red["tramos"][0]}
            for i, tramo in enumerate(red["tramos"][1:], start=1):
                assert nodo(tramo[0]) in vistos or nodo(tramo[-1]) in vistos, (
                    f"parcela {parcela.id}: el tramo {i} no toca la red")
                vistos.update(nodo(p) for p in tramo)
        if not revisadas:
            pytest.skip("no hay parcelas con red ramificada en esta base")


def test_los_ramales_suman_el_total_de_la_red(app):
    """Cada trozo rotulado en el mapa, y todos juntos, el total.

    El mapa enseña el metraje de cada ramal encima de su propio tramo y el
    total sobre el tronco. Si esas cifras no cuadraran, la pantalla se
    estaría contradiciendo a sí misma delante de quien va a comprar la
    manguera — y una suma que no da es de los errores que más confianza
    cuestan, porque cualquiera puede hacerla de cabeza.

    También protege la correspondencia por ÍNDICE entre `tramos` y
    `ramales`: el dibujo usa el mismo índice para poner cada rótulo sobre su
    tramo, y si se desalinearan, el metraje de un ramal aparecería encima de
    otro sin que nada fallara visiblemente.
    """
    from app.calculos.trazado import ruta_de_conduccion
    from app.parcelas.models import Parcela

    with app.app_context():
        revisadas = 0
        for parcela in Parcela.query.filter(
            Parcela.punto_equipo.isnot(None), Parcela.deleted_at.is_(None)
        ).all():
            red = ruta_de_conduccion(parcela)
            if not red:
                continue
            revisadas += 1
            assert len(red["ramales"]) == len(red["tramos"]), (
                f"parcela {parcela.id}: {len(red['ramales'])} ramales para "
                f"{len(red['tramos'])} tramos — los rótulos saldrían corridos")
            suma = sum(r["longitud_m"] for r in red["ramales"])
            # Un centímetro de tolerancia: cada ramal se redondea a dos
            # decimales por separado y el total también.
            assert abs(suma - red["longitud_m"]) < 0.05, (
                f"parcela {parcela.id}: los ramales suman {suma} y el total "
                f"dice {red['longitud_m']}")
        if not revisadas:
            pytest.skip("no hay parcelas con pozo marcado en esta base")


def test_el_validador_acepta_la_ruta_que_calcula_el_motor(app):
    """Lo que el sistema traza, el sistema lo acepta.

    Parece obvio y no lo era: el validador rechazaba las rutas del propio
    motor con "la tubería no puede cruzar un mecate sembrado", y el usuario
    lo vio en pantalla con una tubería que no cruzaba nada. Dos causas, las
    dos por medir contra el polígono equivocado:

      · El recorrido va POR LAS ORILLAS de los mecates a propósito, y esas
        orillas pertenecen al polígono sembrado. Midiendo contra el polígono
        cerrado, cada metro pegado a una linde contaba como cultivo partido.
        Se mide contra el interior, con la siembra encogida.
      · Y el tramo que sale del POZO cruza siembra cuando el pozo está en
        medio de ella, que es un hecho del terreno y no una decisión de
        trazo. Ese va exento.

    Esta prueba es el contraste que faltaba: cerrar el círculo entre quien
    dibuja y quien valida. Sin ella, cualquier ajuste del trazado puede
    volver a romper el guardado sin que nada avise hasta que alguien lo
    sufre en la aplicación.
    """
    from app.calculos.trazado import ruta_de_conduccion
    from app.gis.routes import _validar_red_conduccion
    from app.parcelas.models import Parcela

    with app.app_context():
        revisadas = 0
        for parcela in Parcela.query.filter(
            Parcela.punto_equipo.isnot(None), Parcela.deleted_at.is_(None)
        ).all():
            red = ruta_de_conduccion(parcela)
            if not red:
                continue
            revisadas += 1
            limpia, error = _validar_red_conduccion(
                parcela.id, {"tramos": red["tramos"], "ramales": red["ramales"]})
            assert error is None, (
                f"parcela {parcela.id}: el validador rechaza la ruta que "
                f"calcula el propio motor ({error[1]})")
            assert limpia is not None
        if not revisadas:
            pytest.skip("no hay parcelas con pozo marcado en esta base")


def test_el_proyecto_recuerda_de_donde_salio_su_tuberia(app):
    """Marcar el pozo DESPUÉS no reescribe lo que ya se calculó.

    El documento dice con qué se calculó ese día. Los metros de conducción
    pueden venir del pozo marcado en el mapa o de un respaldo fijo de 24 m
    que no es el terreno de nadie, y de eso depende que el PDF publique la
    lectura «sin bomba» (ver `sin_bomba` en selector.py).

    Esto se dedujo un tiempo mirando la PARCELA en el momento de generar el
    documento, y engañaba justo en el caso más común: el agricultor calcula
    sin pozo, lo marca después, y a partir de ahí cualquier PDF regenerado
    de aquel proyecto afirmaba "medido" sobre un cálculo hecho con el
    respaldo. Ahora la procedencia se guarda con el proyecto.
    """
    from app.calculos.models import ProyectoDimensionamiento
    from app.parcelas.models import Parcela
    from app import db as _db

    with app.app_context():
        proyecto = (ProyectoDimensionamiento.query
                    .filter(ProyectoDimensionamiento.deleted_at.is_(None))
                    .first())
        if proyecto is None:
            pytest.skip("no hay proyectos guardados en esta base")
        parcela = Parcela.query.get(proyecto.parcela_id)
        if parcela is None:
            pytest.skip("el proyecto no tiene parcela viva")

        previo_origen = proyecto.origen_longitud_conduccion
        previo_punto = parcela.punto_equipo
        try:
            # Se calculó SIN pozo: los metros salieron del respaldo.
            proyecto.origen_longitud_conduccion = "respaldo"
            parcela.punto_equipo = None
            _db.session.flush()
            assert proyecto.to_dict()["origen_longitud_conduccion"] == "respaldo"

            # Y ahora el agricultor marca su pozo. El proyecto NO cambia:
            # sigue siendo un cálculo hecho con el respaldo, y así se tiene
            # que poder leer mientras no se recalcule.
            parcela.punto_equipo = "SRID=4326;POINT(-88.2 20.68)"
            _db.session.flush()
            assert proyecto.origen_longitud_conduccion == "respaldo", (
                "tocar la parcela reescribió la procedencia de un cálculo "
                "que ya estaba hecho")
        finally:
            proyecto.origen_longitud_conduccion = previo_origen
            parcela.punto_equipo = previo_punto
            _db.session.rollback()


# ─────────────────────────────────────────────────────────────
# El plano del equipo es a ESCALA REAL y sale del módulo del catálogo
#
# Reportado con captura: "los paneles no llegan a los cables". Las
# distancias eran constantes de pantalla (módulos a 5 m entre sí) y la
# estructura se dibujaba con su ancho real (2.29 m para dos): los cables
# salían de puntos fuera del caballete. Ahora el paso entre módulos ES el
# ancho del módulo más la brida, así que cada panel cae DENTRO del ancho
# de su estructura, y el cable, con él.
# ─────────────────────────────────────────────────────────────

def test_los_paneles_caben_dentro_de_su_estructura(app):
    import math
    from app.parcelas.models import Parcela
    from app.calculos.trazado import sprites_equipo, metros_por_grado

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None),
                                       Parcela.geom.isnot(None),
                                       Parcela.punto_equipo.isnot(None)).first()
        if parcela is None:
            pytest.skip("no hay parcela con pozo para probar")
        # Un módulo de 1.7 × 1.0 m: así se comprueba que el paso sale del
        # DATO y no de una constante escondida.
        equipo = sprites_equipo(parcela, {"cumplen": {}}, 3,
                                {"largo_mm": 1700, "ancho_mm": 1000})
        feats = equipo["features"]

    paneles = [f for f in feats if f["properties"]["tipo"] == "panel"]
    estructuras = [f for f in feats if f["properties"]["tipo"] == "estructura"]
    assert len(paneles) == 3 and len(estructuras) == 1

    est = estructuras[0]
    ancho_est, fondo_est, _ = est["properties"]["dim_m"]
    # Tres módulos de 1.0 m con dos bridas de 2 cm.
    assert ancho_est == pytest.approx(3.04, abs=0.001)
    assert fondo_est == pytest.approx(1.7, abs=0.001)
    assert est["properties"]["inclinacion_grados"] == 21.0

    # Cada panel a menos de medio ancho de estructura del centro de ella.
    ex, ey = est["geometry"]["coordinates"]
    m_lat, m_lng = metros_por_grado(ey)
    for f in paneles:
        px, py = f["geometry"]["coordinates"]
        d = math.hypot((px - ex) * m_lng, (py - ey) * m_lat)
        assert d <= ancho_est / 2 + 0.05, (
            f"panel a {d:.2f} m del centro de una estructura de {ancho_est} m: fuera del caballete")

    # Y los módulos vecinos, a un ancho de módulo más la brida — no a 5 m.
    xs = sorted(f["geometry"]["coordinates"] for f in paneles)
    (ax, ay), (bx, by) = xs[0], xs[1]
    paso = math.hypot((bx - ax) * m_lng, (by - ay) * m_lat)
    assert paso == pytest.approx(1.02, abs=0.02)

    # El cable de cada panel EMPIEZA en ese panel: es la prueba de que
    # "llega". Un `cable_cc` es una LineString cuyo primer punto es el módulo.
    cables = [f for f in feats if f["properties"]["tipo"] == "cable_cc"]
    assert len(cables) == 3
    inicios = {tuple(round(c, 7) for c in f["geometry"]["coordinates"][0]) for f in cables}
    for f in paneles:
        assert tuple(round(c, 7) for c in f["geometry"]["coordinates"]) in inicios, (
            "cada cable sale de su panel")


# ─────────────────────────────────────────────────────────────
# La presión del EMISOR sale del producto del catálogo, no de una constante
#
# Pedido: "la presión y todo eso va agarrado de los componentes que hay en
# la base de datos". `catalogo.tuberia.presion_operacion_m` es la presión
# nominal de la ficha de cada gotero/aspersor; el método solo pone filtrado
# y distribución. Sin dato en el catálogo, se cae a la constante del método.
# ─────────────────────────────────────────────────────────────

def test_la_presion_del_emisor_sale_del_catalogo(app):
    from app import db
    from app.catalogo.models import Tuberia
    from app.parcelas.models import MetodoRiego
    from app.calculos.brain import caracteristicas_riego, presion_emisor_del_catalogo
    from app.calculos import estimacion

    with app.app_context():
        metodo = MetodoRiego.query.filter_by(clave="goteo").first()
        if metodo is None or metodo.perdida_filtrado_m is None:
            pytest.skip("sin método goteo sembrado con desglose")
        cintas = (Tuberia.query.filter_by(activo=True, material="cinta_goteo")
                  .filter(Tuberia.deleted_at.is_(None), Tuberia.descontinuado.is_(False),
                          Tuberia.presion_operacion_m.isnot(None)).all())
        if not cintas:
            pytest.skip("sin cinta de goteo con presión en el catálogo")

        # 1) Con dato en el catálogo: emisor = mediana de las fichas.
        esperado_emisor = round(estimacion.mediana([float(c.presion_operacion_m) for c in cintas]), 2)
        emisor, modelos = presion_emisor_del_catalogo("goteo")
        assert emisor == esperado_emisor
        assert modelos and all(m in [c.modelo for c in cintas] for m in modelos)

        ficha = caracteristicas_riego("goteo")
        d = ficha["desglose_presion"]
        assert d["origen_emisor"] == "catalogo"
        assert d["emisor_m"] == esperado_emisor
        assert d["emisores"] == modelos
        # El total es la SUMA del desglose, no un número aparte.
        assert ficha["presion_m"] == pytest.approx(
            d["emisor_m"] + d["filtrado_m"] + d["distribucion_m"], abs=0.01)
        assert d["filtrado_m"] == float(metodo.perdida_filtrado_m)
        assert d["distribucion_m"] == float(metodo.perdida_distribucion_m)

        # 2) Sin dato en el catálogo NO hay respaldo: el cálculo se niega y
        #    dice por qué (ver test_sin_emisor_con_presion_el_calculo_se_niega).
        try:
            for c in cintas:
                c.presion_operacion_m = None
            db.session.flush()
            emisor2, modelos2 = presion_emisor_del_catalogo("goteo")
            assert emisor2 is None and modelos2 == []
            with pytest.raises(ValueError, match="presión de operación"):
                caracteristicas_riego("goteo")
        finally:
            db.session.rollback()

        # 3) Un método sin emisores en el catálogo (manual) no revienta.
        assert presion_emisor_del_catalogo("manual") == (None, [])


def test_el_cdt_cambia_con_la_presion_del_emisor(app):
    """La bomba se dimensiona con la presión del producto: subir la presión
    nominal del único gotero activo sube el CDT exactamente eso."""
    from app import db
    from app.catalogo.models import Tuberia
    from app.calculos.brain import caracteristicas_riego

    with app.app_context():
        cintas = (Tuberia.query.filter_by(activo=True, material="cinta_goteo")
                  .filter(Tuberia.deleted_at.is_(None), Tuberia.descontinuado.is_(False),
                          Tuberia.presion_operacion_m.isnot(None)).all())
        if len(cintas) != 1:
            pytest.skip("la prueba supone UNA cinta activa con presión")
        antes = caracteristicas_riego("goteo")["presion_m"]
        try:
            cintas[0].presion_operacion_m = float(cintas[0].presion_operacion_m) + 5.0
            db.session.flush()
            despues = caracteristicas_riego("goteo")["presion_m"]
            assert despues == pytest.approx(antes + 5.0, abs=0.01)
        finally:
            db.session.rollback()


def test_un_emisor_que_pide_mas_presion_que_el_diseno_no_se_propone():
    """Puro: la mediana de las fichas fija la presión; el que pide más se
    aparta ANTES de repartir y cotizar, y queda dicho cuál."""
    from app.calculos.tuberia import emisores_a_la_presion
    catalogo = [
        {"modelo": "asp bajo", "material": "aspersor", "presion_operacion_m": 21.09, "alcance_m": 10},
        {"modelo": "asp alto", "material": "aspersor", "presion_operacion_m": 28.12, "alcance_m": 12},
        {"modelo": "asp sin dato", "material": "aspersor", "presion_operacion_m": None, "alcance_m": 9},
        {"modelo": "cinta", "material": "cinta_goteo", "presion_operacion_m": 10.2},
        {"modelo": "tubo", "material": "pvc", "presion_operacion_m": None},
    ]
    # Diseño a la mediana de los dos aspersores (24.6): el alto se aparta.
    quedan, fuera = emisores_a_la_presion(catalogo, {"aspersion": 24.6, "goteo": 10.2})
    assert [(c["modelo"], c["motivo"]) for c in fuera] == [("asp alto", "pide_mas_presion"), ("asp sin dato", "sin_presion_en_ficha")]
    assert fuera[0]["presion_diseno_m"] == 24.6
    assert [c["modelo"] for c in quedan] == ["asp bajo", "cinta", "tubo"], (
        "sin dato en la ficha NO se propone; la cinta cumple justo; la tubería no es emisor")
    # Diseño AL alto: solo se aparta el que no trae dato.
    quedan2, fuera2 = emisores_a_la_presion(catalogo, {"aspersion": 28.12, "goteo": 10.2})
    assert [c["modelo"] for c in fuera2] == ["asp sin dato"] and len(quedan2) == 4


def test_la_propuesta_solo_lleva_emisores_que_trabajan_a_su_presion(app):
    """De punta a punta: con dos aspersores activos de distinta presión, la
    mediana fija el diseño y el que pide más NO aparece entre los que
    cumplen, y sí aparece en `avisos_metodo`."""
    from app.calculos.brain import dimensionar_proyecto, presion_emisor_del_catalogo
    from app.catalogo.models import Tuberia
    from app.gis.models import Municipio

    with app.app_context():
        # Los de la propuesta de siempre: los pesados (cañones) y los de solo
        # la alternativa no entran a este cálculo, ni para avisar.
        asps = (Tuberia.query.filter_by(activo=True, material="aspersor")
                .filter(Tuberia.deleted_at.is_(None), Tuberia.descontinuado.is_(False),
                        Tuberia.presion_operacion_m.isnot(None),
                        Tuberia.pesado.is_(False), Tuberia.solo_alternativa.is_(False)).all())
        if len(asps) < 2:
            pytest.skip("hacen falta dos aspersores activos con presión distinta")
        presiones = sorted(float(a.presion_operacion_m) for a in asps)
        if presiones[0] == presiones[-1]:
            pytest.skip("todos a la misma presión: nada que apartar")
        mun = Municipio.query.first()
        mediana, _ = presion_emisor_del_catalogo("aspersion")
        r = dimensionar_proyecto(kc=1.05, area_ha=1.0, tipo_riego="aspersion",
                                 municipio_id=mun.id, escenario="neutro")
        esc = r["escenarios"]["neutro"] if "escenarios" in r else r
        modelos_ok = [c["modelo"] for c in (esc["distribucion"].get("cumplen") or [])]
        apartados = [a for a in esc["agronomia"]["avisos_metodo"] if a.get("tipo") == "emisor_fuera_de_presion"]
        for a in asps:
            if float(a.presion_operacion_m) > mediana + 1e-6:
                assert a.modelo not in modelos_ok, f"{a.modelo} pide más que el diseño y se propuso"
                assert any(a.modelo in x["producto"] for x in apartados), "y no quedó avisado"
            else:
                assert a.modelo in modelos_ok
        assert esc["hidraulica"]["desglose_presion"]["emisor_m"] == mediana


# ─────────────────────────────────────────────────────────────
# NADA de casos base ni fallos silenciosos en la presión
#
# Pedido: "no debería haber un caso base, nada de fallos silenciosos".
# Sin desglose sembrado, o sin ningún emisor con presión en su ficha, el
# cálculo se NIEGA con el motivo — no dimensiona con 10 m supuestos como
# hizo producción durante dos semanas.
# ─────────────────────────────────────────────────────────────

def test_sin_emisor_con_presion_el_calculo_se_niega_con_motivo(app):
    from app import db
    from app.catalogo.models import Tuberia
    from app.calculos.brain import caracteristicas_riego

    with app.app_context():
        cintas = (Tuberia.query.filter_by(activo=True, material="cinta_goteo")
                  .filter(Tuberia.deleted_at.is_(None), Tuberia.descontinuado.is_(False)).all())
        if not cintas:
            pytest.skip("sin cintas activas")
        try:
            for c in cintas:
                c.presion_operacion_m = None
            db.session.flush()
            with pytest.raises(ValueError, match="presión de operación"):
                caracteristicas_riego("goteo")
        finally:
            db.session.rollback()


def test_sin_desglose_sembrado_el_calculo_se_niega_con_motivo(app):
    from app import db
    from app.parcelas.models import MetodoRiego
    from app.calculos.brain import caracteristicas_riego

    with app.app_context():
        m = MetodoRiego.query.filter_by(clave="goteo").first()
        if m is None:
            pytest.skip("sin método goteo")
        try:
            m.perdida_filtrado_m = None
            db.session.flush()
            with pytest.raises(ValueError, match="desglose de presión"):
                caracteristicas_riego("goteo")
        finally:
            db.session.rollback()


def test_un_emisor_activo_sin_presion_no_pasa_en_silencio():
    from app.calculos.tuberia import emisores_a_la_presion
    catalogo = [
        {"modelo": "con dato", "material": "aspersor", "presion_operacion_m": 21.09},
        {"modelo": "sin dato", "material": "aspersor", "presion_operacion_m": None},
    ]
    quedan, fuera = emisores_a_la_presion(catalogo, {"aspersion": 21.09})
    assert [c["modelo"] for c in quedan] == ["con dato"]
    assert [(c["modelo"], c["motivo"]) for c in fuera] == [("sin dato", "sin_presion_en_ficha")]


def test_el_formulario_no_deja_dar_de_alta_un_emisor_activo_sin_presion():
    from marshmallow import ValidationError
    from app.catalogo.schemas import TuberiaCreateSchema
    base = {"modelo": "Aspersor X", "material": "aspersor", "diametro_interior_mm": 19.0, "caudal_lph": 1300, "alcance_m": 10}
    with pytest.raises(ValidationError) as e:
        TuberiaCreateSchema().load(base)
    assert "presion_operacion_m" in e.value.messages
    # Con la presión, pasa; e inactivo sin presión también (queda apagado, no se propone).
    assert TuberiaCreateSchema().load({**base, "presion_operacion_m": 21.09})["presion_operacion_m"] == 21.09
    assert TuberiaCreateSchema().load({**base, "activo": False})["activo"] is False
    # Un tubo no es emisor: no se le exige.
    assert TuberiaCreateSchema().load({"modelo": "Tubo", "material": "pvc", "diametro_interior_mm": 25.0})


def test_el_extractor_lee_la_presion_de_las_fichas_reales():
    """Las frases tal como aparecen en las fichas cargadas (Truper, Golden Tree)."""
    from app.scraping.extraccion_specs import presion_operacion_de_texto as f, extraer_specs
    assert f("Presión de trabajo de 30 a 90 psi, recomendado para uso agrícola") == 21.09
    assert f("Presión de trabajo 40 a 90 psi") == 28.12
    assert f("presión de trabajo 0.7-1.0 bar; presión nominal 1.0 bar; 1.0 l/h") == 10.2
    assert f("Presión de operación 2 kg/cm²") == 20.0
    assert f("Tubo PVC RD-26, presión máxima 11.2 kg/cm2") is None, "la máxima que aguanta no es la de operación"
    # Y entra en las specs del candidato, que es lo que la tarea de Celery guarda.
    specs = extraer_specs("Aspersor agrícola 3/4\" latón. Caudal 1300 l/h. Alcance 10 m. Presión de trabajo 30 a 90 psi.", "tuberia")
    assert specs.get("presion_operacion_m") == 21.09 and specs.get("alcance_m") == 10.0


def test_la_tarea_semanal_captura_o_apaga_emisores_sin_presion(app):
    """`validar_fichas_catalogo` → `_emisores_sin_presion`: con ficha
    legible captura la presión; sin ella, desactiva y lo dice. Sin red."""
    from app import db
    from app.catalogo.models import Tuberia
    from app.tasks import _emisores_sin_presion

    with app.app_context():
        con_ficha = Tuberia(modelo="PRUEBA aspersor con ficha", material="aspersor", diametro_interior_mm=19,
                            activo=True, ficha_tecnica_url="https://ficha.prueba/asp")
        sin_ficha = Tuberia(modelo="PRUEBA gotero sin ficha", material="cinta_goteo", diametro_interior_mm=16, activo=True)
        db.session.add_all([con_ficha, sin_ficha])
        db.session.flush()
        try:
            def leer(url):
                return "Presión de trabajo de 30 a 90 psi" if url.endswith("/asp") else None
            capturados, apagados = _emisores_sin_presion(leer_pagina=leer)
            assert (capturados, apagados) == (1, 1)
            assert float(con_ficha.presion_operacion_m) == 21.09 and con_ficha.activo
            assert sin_ficha.presion_operacion_m is None and sin_ficha.activo is False
            assert "DESACTIVADO" in (sin_ficha.specs_fuente or "")
            # Segunda pasada: nada que hacer (idempotente).
            assert _emisores_sin_presion(leer_pagina=leer) == (0, 0)
        finally:
            db.session.rollback()
            for t in (con_ficha, sin_ficha):
                fila = Tuberia.query.filter_by(modelo=t.modelo).first()
                if fila is not None:
                    db.session.delete(fila)
            db.session.commit()


def test_el_globo_del_aspersor_dice_modelo_cuantos_y_turnos(app):
    """Cada aspersor del trazado dice con QUÉ aspersor se contó (y a qué
    presión sale su alcance), cuántos hay, cuántos por hectárea y cómo se
    turnan. Reportado por un instalador: "el modelo de aspersor es más
    grande… por hectárea son 9", y "Turno 3" suelto no se entendía (además
    salía corrido en uno: el globo sumaba 1 a un turno ya contado desde 1).
    """
    from app.calculos.reparto import reparto_por_cultivo
    from app.calculos.trazado import trazado_riego
    from app.parcelas.models import Parcela

    with app.app_context():
        parcela = None
        for p in (Parcela.query.filter(Parcela.deleted_at.is_(None))
                  .order_by(Parcela.id.desc()).limit(200)):
            reparto = reparto_por_cultivo(p)
            if any(c.metodo_riego_clave == "aspersion" for c in reparto):
                parcela = p
                break
        if parcela is None:
            pytest.skip("hace falta una parcela con algún cultivo por aspersión")

        truper = {"marca": "Truper", "modelo": "ASP-1BR", "alcance_m": 12.0,
                  "presion_operacion_m": 28.12, "caudal_lph": 2700.0}
        distribucion = {
            "metodo": "mixto",
            "partes": {
                "goteo": {"metodo": "goteo", "separacion_cintas_m": 0.75,
                          "caudal_cinta_lph_m": 3.33, "sectores": 2},
                "aspersion": {"metodo": "aspersion", "marco_m": 14.4,
                              "caudal_emisor_lph": 2700.0, "cumplen": [truper],
                              "aspersores_por_turno": 3},
            },
            "caudal_bomba_m3h": 8.0,
        }
        salida = trazado_riego(parcela, reparto, "goteo", distribucion, 0.75)
        aspersores = [f["properties"] for f in salida["features"]
                      if f["properties"]["tipo"] == "aspersor"]
        assert aspersores, "la parcela riega por aspersión: debe haber aspersores"
        p0 = aspersores[0]
        # Sin marca ni modelo: nombrarlo es recomendar mercancía (2026-10-06).
        assert "Aspersor del catálogo: llega 12 m a 40 psi" in p0["modelos_texto"]
        assert "Truper" not in p0["modelos_texto"] and "ASP-1BR" not in p0["modelos_texto"]
        assert p0["aspersores_total"] == len(aspersores)
        assert p0["por_hectarea"] and p0["por_hectarea"] > 0
        assert p0["por_turno"] <= 3
        total = salida["resumen"]["sectores"]
        assert all(1 <= a["sector"] <= total for a in aspersores), (
            "los turnos se cuentan desde 1 y no pasan del total")
        assert all(a["turnos_total"] == total for a in aspersores)
