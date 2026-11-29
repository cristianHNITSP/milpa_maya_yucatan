"""Productos sin precio o con datos no indispensables vacíos: se proponen y se avisa."""
import io

from pypdf import PdfReader

from app.calculos.selector import _avisos_por_investigar
from app.catalogo.completitud import deducidos_del_nombre
from app.catalogo.estimador import estimar, sin_estimar


def test_producto_sin_precio_se_avisa_con_tiendas():
    bomba = {"id": 1, "marca": "ACME", "modelo": "X1", "precio_mxn": None, "carga_max_m": 50,
             "caudal_max_m3h": 3, "tipo_bomba": "sumergible", "fv_min_kwp": 0.5, "fv_max_kwp": 2,
             "enlaces": [{"tienda": "Tienda A"}]}
    av = [a for a in _avisos_por_investigar({"bombas": [bomba]}) if a["codigo"] == "precio_por_investigar"]
    assert len(av) == 1 and av[0]["tiendas_consultadas"] == ["Tienda A"]
    assert av[0]["productos"][0]["id"] == 1
    assert av[0]["mensaje"].startswith("Precio por investigar: Bomba ACME X1 no tiene precio publicado")


def test_un_solo_aviso_de_cada_codigo_con_varios_productos():
    sin_precio = lambda i: {"id": i, "marca": "M", "modelo": str(i), "precio_mxn": None, "potencia_w": 500,  # noqa: E731
                            "ancho_mm": 1, "largo_mm": 1, "voltaje_oc_v": 1}
    av = _avisos_por_investigar({"paneles": [sin_precio(1), sin_precio(2)], "bombas": [{"id": 9, "marca": "B"}]})
    assert [a["codigo"] for a in av] == ["precio_por_investigar", "datos_por_investigar"]
    assert len(av[0]["productos"]) == 2 and "Panel M 1 y Panel M 2 no tienen" in av[0]["mensaje"]


def test_producto_con_precio_de_referencia_no_se_avisa():
    p = {"id": 1, "precio_mxn": None, "precio_referencia_mxn": 900, "potencia_w": 550, "ancho_mm": 1100,
         "largo_mm": 2000, "voltaje_oc_v": 49}
    assert _avisos_por_investigar({"paneles": [p]}) == []


def test_dato_no_indispensable_vacio_se_avisa_y_el_indispensable_no():
    panel = {"id": 2, "marca": "SOL", "modelo": "P1", "precio_mxn": 1000, "potencia_w": 550,
             "ancho_mm": 1100, "largo_mm": None, "voltaje_oc_v": 49}
    av = _avisos_por_investigar({"paneles": [panel]})
    assert [a["codigo"] for a in av] == ["datos_por_investigar"]
    assert av[0]["campos"] == ["largo_mm"] and av[0]["productos"][0]["campos"] == ["largo_mm"] and "se recomienda investigarlos." in av[0]["mensaje"]


def test_aplica_de_la_tuberia_se_respeta():
    cinta = {"id": 3, "material": "cinta", "precio_mxn": 10, "longitud_tramo_m": 100, "presion_operacion_m": 10}
    assert _avisos_por_investigar({"laterales": [cinta]}) == []


def test_el_pdf_trae_el_recuadro_y_los_avisos_nuevos(app):
    from app.reportes import generador
    from tests.test_reporte_equipo_completo import _Proyecto
    aviso = _avisos_por_investigar({"bombas": [{"id": 1, "marca": "ACME", "modelo": "X1", "precio_mxn": None,
                                                "carga_max_m": 50, "caudal_max_m3h": 3, "tipo_bomba": "x",
                                                "fv_min_kwp": 1, "fv_max_kwp": 2}]})
    res = {"hidraulica": {"cdt_calculada_m": 30, "caudal_diseno_m3h": 1.5, "tipo_riego": "goteo"},
           "ingenieria": {"potencia_fv_kwp": 0.5, "potencia_hidraulica_w": 300},
           "agronomia": {"desglose_mensual": [], "mes_critico": {"mes": 4}, "metodos_riego": ["goteo"]},
           "propuesta": {"avisos": aviso, "cumplen": {"bombas": [{"marca": "ACME", "modelo": "X1"}]},
                         "requisitos": {"caudal_min_m3h": 1.5, "carga_min_m": 30},
                         "costo_estimado": {"total_mxn": 1000, "categorias": []}}}
    zonas = [{"numero": 1, "area_ha": 0.1, "resultados": {"neutro": res}}]
    texto = " ".join(" ".join((p.extract_text() or "").split()) for p in PdfReader(io.BytesIO(
        generador.construir_pdf(_Proyecto(), zonas))).pages)
    assert "Cómo se eligen los equipos" in texto
    assert "El equipo técnico solo interviene cuando el sistema detecta algo que no cuadra" in texto
    assert "soporte@simdes.mx para corregirlo" in texto
    assert "Precio por investigar: Bomba ACME X1" in texto


def _asp(n):
    return {"material": "aspersor", "alcance_m": 10 + n, "presion_operacion_m": 20 + n,
            "caudal_lph": 500 + 100 * n, "estimados": {}}


def test_motivos_de_sin_estimar():
    cat = [_asp(1), _asp(2)]
    d = {"material": "aspersor"}
    m = sin_estimar("tuberia", d, cat, estimar("tuberia", d, cat))
    assert m["alcance_m"] == {"motivo": "pocos_vecinos", "n": 2, "minimo": 3, "falta": None}
    assert m["precio_mxn"]["motivo"] == "no_se_estima"
    p = sin_estimar("panel_solar", {"marca": "X"}, [], {})
    assert p["voltaje_oc_v"]["motivo"] == "falta_dato_base" and p["voltaje_oc_v"]["falta"] == "potencia_w"
    c = sin_estimar("controlador", {}, [], {})
    assert c["voltaje_entrada_v"]["falta"] == "tipo"


def test_deduce_rd_y_diametro_del_nombre():
    r = deducidos_del_nombre("tuberia", {"nombre": 'Tubo PVC hidráulico RD-26 1-1/2"', "material": "pvc"})
    assert r["presion_max_kg_cm2"] == 11.2 and r["diametro_nominal_pulg"] == 1.5


def test_deduccion_no_pisa_un_dato_lleno():
    r = deducidos_del_nombre("tuberia", {"nombre": 'Tubo PVC RD-26 1-1/2"', "presion_max_kg_cm2": 7})
    assert "presion_max_kg_cm2" not in r
    assert deducidos_del_nombre("panel_solar", {"modelo": "Jinko 550W"}) == {"potencia_w": 550}
