"""Una parcela, dos métodos de riego — SIMDES.

El agricultor puede regar cada cultivo como le convenga sin dejar de tener
UN solo sistema: una bomba, un arreglo, una conducción. Lo que lo hace
posible es que los sectores no mezclan método, así que cada turno pide
solo la presión de su familia de emisores.
"""
import pytest

from app.calculos.reparto import (
    CultivoEnParcela, area_por_metodo, avisos_de_metodo, eficiencia_ponderada,
    es_mixta, metodos_presentes)
from app.calculos.tuberia import distribucion_mixta


def _cultivo(nombre, area_ha, metodo=None, sugerido=None, motivo=None):
    return CultivoEnParcela(
        cultivo_id=abs(hash(nombre)) % 1000, clave=nombre.lower(),
        nombre=nombre, area_ha=area_ha, kc_medio=1.0,
        metodo_riego_clave=metodo, metodo_sugerido_clave=sugerido,
        motivo_metodo=motivo)


APROV = {"goteo": 0.90, "aspersion": 0.75}


def test_sin_override_todo_hereda_el_metodo_de_la_parcela():
    """El caso normal no cambia: una sola clave, nada de mezcla."""
    rep = [_cultivo("Maíz", 0.4), _cultivo("Calabaza", 0.2)]
    assert metodos_presentes(rep, "goteo") == ["goteo"]
    assert es_mixta(rep, "goteo") is False
    assert eficiencia_ponderada(rep, "goteo", APROV) == 0.9


def test_la_eficiencia_se_pesa_por_superficie_no_se_promedia():
    """0.4 ha de aspersión y 0.2 de goteo NO dan (0.75+0.90)/2.

    El promedio simple solo acierta cuando las áreas son iguales, y aquí
    nunca lo son. Con 2:1 el resultado es 0.80, no 0.825.
    """
    rep = [_cultivo("Maíz", 0.4, metodo="aspersion"), _cultivo("Calabaza", 0.2)]
    assert es_mixta(rep, "goteo") is True
    # (0.4*0.75 + 0.2*0.90) / 0.6
    assert eficiencia_ponderada(rep, "goteo", APROV) == 0.8
    assert eficiencia_ponderada(rep, "goteo", APROV) != pytest.approx(0.825)


def test_cada_metodo_cotiza_contra_su_propia_superficie():
    """Cotizar los dos contra el área total sería pagar dos veces la
    misma tierra: cinta para lo que va por aspersión y aspersores para lo
    que va por goteo."""
    rep = [_cultivo("Maíz", 0.4, metodo="aspersion"), _cultivo("Calabaza", 0.2)]
    areas = area_por_metodo(rep, "goteo")
    assert areas == {"aspersion": 0.4, "goteo": 0.2}
    assert sum(areas.values()) == pytest.approx(0.6)


def test_el_aviso_solo_habla_cuando_hay_sugerencia_y_difiere():
    rep = [
        _cultivo("Maíz", 0.4, sugerido="aspersion", motivo="Hoja erecta."),
        _cultivo("Calabaza", 0.2, sugerido="goteo"),
        _cultivo("Frijol", 0.1),          # sin sugerencia: se calla
    ]
    avisos = avisos_de_metodo(rep, "goteo")
    assert [a["cultivo"] for a in avisos] == ["Maíz"]
    assert avisos[0]["usa"] == "goteo"
    assert avisos[0]["sugerido"] == "aspersion"
    assert avisos[0]["motivo"] == "Hoja erecta."


def test_asignar_el_metodo_sugerido_calla_el_aviso():
    rep = [_cultivo("Maíz", 0.4, metodo="aspersion", sugerido="aspersion")]
    assert avisos_de_metodo(rep, "goteo") == []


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
