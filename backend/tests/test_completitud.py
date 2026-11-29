"""app/catalogo/completitud.py y el flujo de scripts/completar_catalogo.py con fuentes simuladas."""
import sys
from pathlib import Path

import pytest
from flask_jwt_extended import create_access_token, get_csrf_token

from app import db
from app.catalogo import completitud as c
from app.catalogo.models import Tuberia

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import completar_catalogo as cc  # noqa: E402


# ───────────── puro ─────────────

def test_faltantes_vacio_es_none_o_blanco():
    p = {"material": "aspersor", "caudal_lph": 0, "alcance_m": None, "presion_operacion_m": "  "}
    assert c.faltantes("tuberia", p) == ["alcance_m", "presion_operacion_m"]  # 0 es un dato


def test_objetivo_por_material():
    assert "clase_presion" in c.campos_de("tuberia", {"material": "pvc"})
    assert "clase_presion" not in c.campos_de("tuberia", {"material": "pead"})
    assert "alcance_m" in c.campos_de("tuberia", {"material": "aspersor"})
    assert "diametro_interior_mm" not in c.campos_de("tuberia", {"material": "estructura"})
    assert c.campos_de("tuberia", {"material": "estructura"}) == ["longitud_tramo_m"]
    assert "separacion_emisores_m" not in c.campos_de("tuberia", {"material": "cinta_goteo"})
    assert "potencia_hp" in c.campos_de("bomba", {})


def test_todo_campo_objetivo_es_columna():
    from app.catalogo.campos import _modelos
    for tipo, obj in c.CAMPOS_OBJETIVO.items():
        cols = {x.name for x in _modelos()[tipo].__table__.columns}
        for lista in (obj.values() if isinstance(obj, dict) else [obj]):
            assert set(lista) <= cols, (tipo, set(lista) - cols)


def test_derivados_area_exacta_y_sin_pisar():
    assert c.derivados("panel_solar", {"largo_mm": 2278, "ancho_mm": 1134, "area_m2": None}) == {"area_m2": 2.58}
    assert c.derivados("panel_solar", {"largo_mm": 2278, "ancho_mm": 1134, "area_m2": 9}) == {}
    assert c.derivados("panel_solar", {"largo_mm": 2278}) == {}
    assert c.derivados("bomba", {"largo_mm": 1, "ancho_mm": 1}) == {}


# ───────────── flujo con fuentes simuladas ─────────────

def _p(**kw):
    return {"id": 1, "material": "aspersor", "marca": "Acme", "modelo": "Acme X100", "caudal_lph": None,
            "alcance_m": None, "presion_operacion_m": None, "estimados": {}, "proveedor": "x", "proveedor_url": "u", **kw}


@pytest.fixture
def fuentes(monkeypatch):
    """Fuente local con texto fijo; extraer_specs devuelve d['specs'] (o d['specs_por_texto'][texto]);
    la búsqueda devuelve d['consultas'][n] (lista de URLs) en la n-ésima llamada."""
    d = {"specs": {}, "specs_por_texto": {}, "locales": [], "consultas": [], "llamadas": [],
         "texto_busqueda": "Acme X100 ficha", "textos": {}, "layouts": {}, "filas": {}}
    from app.scraping import extraccion_specs, motores
    monkeypatch.setattr(cc, "_fuentes_locales", lambda t, p: [{"url": u, "leer": lambda: ("texto", "ok")} for u in d["locales"]])
    monkeypatch.setattr(extraccion_specs, "extraer_specs",
                        lambda texto, tipo, *a: dict(d["specs_por_texto"].get(texto, d["specs"])))

    def multi(consulta, max_resultados_por_motor=8):
        d["llamadas"].append(consulta)
        i = len(d["llamadas"]) - 1
        return [{"href": u} for u in (d["consultas"][i] if i < len(d["consultas"]) else [])]
    monkeypatch.setattr(motores, "buscar_multi_motor", multi)
    monkeypatch.setattr(motores, "bloqueados", lambda: [])
    monkeypatch.setattr(cc.time, "sleep", lambda s: None)
    monkeypatch.setattr(cc, "_bajar_texto", lambda u, f, m: (d["textos"].get(u, d["texto_busqueda"]), "ok", d["layouts"].get(u)))
    monkeypatch.setattr(cc, "_fila_de_tabla", lambda lay, m, t: d["filas"].get(lay))
    monkeypatch.setattr(cc, "_tienda_de", lambda t, i: None)
    return d


def test_solo_llena_vacios_y_no_pisa(fuentes):
    fuentes["locales"] = ["https://f/ficha.pdf"]
    fuentes["specs"] = {"caudal_lph": 999, "alcance_m": 12, "inventado": 1}
    r = cc.planear("tuberia", _p(caudal_lph=300), sin_busqueda=True)
    assert r["cambios"]["alcance_m"] == 12 and "caudal_lph" not in r["cambios"] and "inventado" not in r["cambios"]
    assert r["cambios"]["specs_fuente"] == "https://f/ficha.pdf"
    assert r["faltantes_final"] == ["presion_operacion_m"]


def test_respeta_rangos(fuentes):
    fuentes["locales"] = ["https://f/x"]
    fuentes["specs"] = {"diametro_interior_mm": 9000}
    r = cc.planear("tuberia", _p(material="pvc", diametro_nominal_pulg=1, presion_max_kg_cm2=1, longitud_tramo_m=6,
                                 rugosidad_mm=0.1, clase_presion="x"), sin_busqueda=True)
    assert "diametro_interior_mm" not in r["cambios"]


def test_ignora_fuente_de_otro_material(fuentes):
    fuentes["locales"] = ["https://f/x"]
    fuentes["specs"] = {"material": "pvc", "alcance_m": 10}
    assert cc.planear("tuberia", _p(), sin_busqueda=True)["cambios"] == {}


def test_busqueda_rechaza_otra_ficha(fuentes):
    fuentes["consultas"] = [["https://otra/ficha"]]
    fuentes["texto_busqueda"] = "Zeta Q500 bomba sumergible"
    fuentes["specs"] = {"alcance_m": 10}
    r = cc.planear("tuberia", _p())
    assert r["cambios"] == {} and r["fuentes"][-1]["resultado"] == "otra_ficha"


def test_busqueda_acepta_misma_ficha(fuentes):
    fuentes["consultas"] = [["https://acme/x100.pdf"]]
    fuentes["texto_busqueda"] = "Acme X100 aspersor"
    fuentes["specs"] = {"alcance_m": 10}
    r = cc.planear("tuberia", _p())
    assert r["cambios"]["alcance_m"] == 10


def test_sin_busqueda_no_busca(fuentes):
    fuentes["consultas"] = [["https://acme/x100.pdf"]]
    fuentes["specs"] = {"alcance_m": 10}
    assert cc.planear("tuberia", _p(), sin_busqueda=True)["cambios"] == {} and fuentes["llamadas"] == []


def test_derivado_area_en_panel(fuentes):
    fuentes["locales"] = ["https://f/x"]
    fuentes["specs"] = {"largo_mm": 2000, "ancho_mm": 1000}
    r = cc.planear("panel_solar", {"id": 1, "marca": "A", "modelo": "A1", "estimados": {}, "proveedor": "x"}, sin_busqueda=True)
    assert r["cambios"]["area_m2"] == 2.0


# ───────────── de punta a punta por la API: reemplaza estimados ─────────────

@pytest.fixture
def cliente(app):
    tok = create_access_token(identity="1", additional_claims={"nivel": 100})
    cl = app.test_client()
    cl.set_cookie("access_token_cookie", tok, domain="localhost")
    cl.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return cl


def test_reemplaza_estimado_por_dato_real(fuentes, cliente):
    from app.catalogo.models import Tuberia
    Tuberia.query.filter_by(modelo="prueba-completar-1").delete()
    db.session.commit()
    est = {"alcance_m": {"valor": 8, "metodo": "mediana", "n": 3}}
    r = cliente.post("/api/catalogo/tuberias", json={"modelo": "prueba-completar-1", "material": "aspersor",
                                                    "diametro_interior_mm": 10, "presion_operacion_m": 20, "estimados": est})
    assert r.status_code == 201, r.get_json()
    tid = r.get_json()["tuberia"]["id"]
    try:
        fuentes["locales"] = ["https://f/ficha.pdf"]
        fuentes["specs"] = {"alcance_m": 12, "caudal_lph": 400}
        p = cc._a_dict(db.session.get(Tuberia, tid))
        assert "alcance_m" in p["estimados"]
        log = cc.planear("tuberia", p, sin_busqueda=True)
        assert log["cambios"]["alcance_m"] == 12 and log["estimados_reemplazados"] == ["alcance_m"]
        st, _ = cc.aplicar_cambios(cliente, "tuberia", tid, log["cambios"])
        assert st == 200
        db.session.expire_all()
        t = db.session.get(Tuberia, tid)
        assert float(t.alcance_m) == 12 and float(t.caudal_lph) == 400
        assert "alcance_m" not in (t.estimados or {})
        assert t.specs_fuente == "https://f/ficha.pdf" and t.specs_verificadas_en is not None
    finally:
        db.session.rollback()
        Tuberia.query.filter_by(id=tid).delete()
        db.session.commit()


# ───────────── coherencia física ─────────────

def test_coherente_corriente_controlador():
    ctrl = {"potencia_max_w": 4000, "voltaje_salida_v": 220, "fases": "3"}
    assert not c.coherente("controlador", "corriente_max_a", 150, ctrl)
    assert c.coherente("controlador", "corriente_max_a", 10, ctrl)
    assert c.coherente("controlador", "corriente_max_a", 150, {})  # sin cruce pasa


def test_coherente_potencia_bomba_con_caudal_y_carga():
    dos_hp = {"caudal_max_m3h": 12, "carga_max_m": 40}  # Ph = 1.3 kW
    assert not c.coherente("bomba", "potencia_hp", 10, dos_hp)
    assert c.coherente("bomba", "potencia_hp", 2, dos_hp)


def test_coherente_fv_panel_y_tuberia():
    assert not c.coherente("bomba", "fv_max_kwp", 20, {"potencia_hp": 2})
    assert not c.coherente("bomba", "fv_min_kwp", 3, {"potencia_hp": 2, "fv_max_kwp": 2})
    assert not c.coherente("panel_solar", "num_celdas", 20, {"potencia_w": 550})
    assert c.coherente("panel_solar", "num_celdas", 72, {"potencia_w": 550})
    assert not c.coherente("panel_solar", "ancho_mm", 300, {"potencia_w": 550, "largo_mm": 2000})
    assert c.coherente("panel_solar", "ancho_mm", 1000, {"potencia_w": 400, "largo_mm": 2000})
    assert not c.coherente("panel_solar", "peso_kg", 80, {"largo_mm": 2000, "ancho_mm": 1000})
    assert not c.coherente("tuberia", "presion_max_kg_cm2", 150, {})


def test_flujo_rechaza_incoherente_y_lo_registra(fuentes):
    fuentes["locales"] = ["https://f/x.pdf"]
    fuentes["specs"] = {"potencia_hp": 10}
    p = {"id": 1, "marca": "K", "modelo": "KOR2 R20-11", "caudal_max_m3h": 12, "carga_max_m": 40, "estimados": {}, "proveedor": "x"}
    r = cc.planear("bomba", p, sin_busqueda=True)
    assert "potencia_hp" not in r["cambios"]
    assert r["fuentes"][0]["rechazados"] == [{"campo": "potencia_hp", "valor": 10, "motivo": "incoherente"}]


def test_coherente_con_valores_de_la_misma_fuente(fuentes):
    fuentes["locales"] = ["https://f/x.pdf"]
    fuentes["specs"] = {"potencia_hp": 10, "caudal_max_m3h": 12, "carga_max_m": 40}
    r = cc.planear("bomba", {"id": 1, "marca": "K", "modelo": "K1", "estimados": {}, "proveedor": "x"}, sin_busqueda=True)
    assert "potencia_hp" not in r["cambios"] and r["cambios"]["caudal_max_m3h"] == 12


# ───────────── listado y serie ─────────────

@pytest.mark.parametrize("url,esperado", [
    ("https://intercompras.com/marcas/usfull", True), ("https://x.com/category/bombas", True),
    ("https://x.com/collections/bombas", True), ("https://x.com/?s=bomba", True),
    ("https://x.com/tienda/?marca=a", True), ("https://x.com/search?q=a", True),
    ("https://x.com/collections/bombas/products/k1", False), ("https://x.com/producto/k1", False),
])
def test_es_listado(url, esperado):
    assert cc.es_listado(url) is esperado


def test_fuente_de_listado_no_se_lee(fuentes):
    fuentes["locales"] = ["https://intercompras.com/marcas/usfull"]
    fuentes["specs"] = {"alcance_m": 10}
    r = cc.planear("tuberia", _p(), sin_busqueda=True)
    assert r["cambios"] == {} and r["fuentes"] == [{"url": "https://intercompras.com/marcas/usfull", "resultado": "listado"}]


SERIE = ("KOR4 R10-5 potencia 1 HP. " + "x " * 600 + "KOR4 R20-11 potencia 2 HP. " + "y " * 600 + "KOR4 R30-3 potencia 10 HP.")


def test_ventana_de_serie():
    v = cc.ventana_de_serie(SERIE, "KOR2 R20-11")
    assert "2 HP" in v and "1 HP" not in v and "10 HP" not in v and len(v) < 900
    assert cc.ventana_de_serie(SERIE, "KOR2 R99-9") is None
    assert cc.ventana_de_serie("KOR4 R20-11 2 HP", "KOR2 R20-11") == "KOR4 R20-11 2 HP"  # no es serie


def test_serie_sin_modelo_descarta_fuente(fuentes, monkeypatch):
    monkeypatch.setattr(cc, "_fuentes_locales", lambda t, p: [{"url": "https://f/s.pdf", "leer": lambda: (SERIE, "ok")}])
    fuentes["specs"] = {"potencia_hp": 10}
    p = {"id": 1, "marca": "K", "modelo": "KOR2 R99-9", "estimados": {}, "proveedor": "x"}
    r = cc.planear("bomba", p, sin_busqueda=True)
    assert r["cambios"] == {} and r["fuentes"][0]["resultado"] == "serie_sin_modelo"


def test_faltantes_final_cuenta_derivados(fuentes):
    fuentes["locales"] = ["https://f/x"]
    fuentes["specs"] = {"largo_mm": 2000, "ancho_mm": 1000}
    p = {"id": 1, "marca": "A", "modelo": "A1", "estimados": {}, "proveedor": "x"}
    r = cc.planear("panel_solar", p, sin_busqueda=True)
    assert r["cambios"]["area_m2"] == 2.0 and "area_m2" not in r["faltantes_final"]


# ───────────── estimar ─────────────

def test_estimados_fv_por_motor_y_rugosidad():
    bomba = {"id": 1, "tipo_bomba": "superficie", "potencia_hp": 2, "estimados": {}}
    e = cc.planear_estimados("bomba", bomba, [bomba])
    assert e["fv_min_kwp"]["valor"] == 1.94 and e["fv_max_kwp"]["valor"] == 2.98 and "Dayliff" in e["fv_min_kwp"]["metodo"]
    t = {"id": 2, "material": "pvc", "estimados": {}, "rugosidad_mm": None}
    assert cc.planear_estimados("tuberia", t, [t])["rugosidad_mm"]["valor"] == 0.0015
    a = {"id": 3, "material": "aspersor", "estimados": {}}
    assert "rugosidad_mm" not in cc.planear_estimados("tuberia", a, [a])


def test_no_estima_fv_si_potencia_es_estimada():
    bomba = {"id": 1, "potencia_hp": 2, "estimados": {"potencia_hp": {"valor": 2}}}
    assert "fv_min_kwp" not in cc.planear_estimados("bomba", bomba, [bomba])
    assert "fv_min_kwp" not in cc.planear_estimados("bomba", {"id": 1, "estimados": {}}, [])


def test_la_mediana_de_vecinos_manda_sobre_la_regla_del_motor():
    vec = [{"id": n, "tipo_bomba": "superficie", "potencia_hp": 2, "fv_min_kwp": 3, "fv_max_kwp": 5, "estimados": {}} for n in (1, 2, 3)]
    b = {"id": 9, "tipo_bomba": "superficie", "potencia_hp": 2, "estimados": {}}
    e = cc.planear_estimados("bomba", b, vec + [b])
    assert e["fv_min_kwp"]["valor"] == 3


@pytest.mark.parametrize("url,marca,esperado", [
    ("https://proveedorsolar.com/paneles-solares/jinko-solar", "Jinko", True),  # la página de la marca
    ("https://proveedorsolar.com/paneles-solares/jinko", "Jinko", True),
    ("https://autosolar.es/panel-solar-24-voltios/panel-solar-605w-jinko", "Jinko", False),
    ("https://agrocoyote.com.mx/producto/HYWP500G/bomba-sumergible-hyundai", "HYUNDAI", False),
])
def test_la_pagina_de_la_marca_es_listado(url, marca, esperado):
    assert cc.es_listado(url, marca) is esperado


def test_descarga_de_bomba_de_mas_de_8_pulgadas_es_incoherente():
    assert not c.coherente("bomba", "diametro_descarga_pulg", 10.24, {})
    assert c.coherente("bomba", "diametro_descarga_pulg", 2.0, {})


# ───────────── búsqueda con varias consultas ─────────────

def test_varias_consultas_en_orden(fuentes):
    r = cc.planear("tuberia", _p(), intentos=3)
    assert fuentes["llamadas"] == ["Acme Acme X100 ficha técnica pdf", "Acme X100 datasheet pdf", "Acme Acme X100 especificaciones"]
    assert r["faltantes_final"]  # nada encontrado: sigue pendiente
    assert len(cc.planear("tuberia", _p(), intentos=2) and fuentes["llamadas"]) == 5


def test_salta_basura_y_urls_ya_probadas(fuentes):
    fuentes["consultas"] = [["https://www.reddit.com/r/x", "https://youtube.com/watch?v=1", "https://acme/a.pdf"],
                            ["https://acme/a.pdf", "https://acme/b"]]
    fuentes["texto_busqueda"] = "Acme X100"
    r = cc.planear("tuberia", _p(), intentos=2)
    urls = [x["url"] for x in r["fuentes"]]
    assert urls == ["https://acme/a.pdf", "https://acme/b"]


def test_pdf_primero_y_maximo_3_por_consulta(fuentes):
    fuentes["consultas"] = [["https://a/1", "https://a/2", "https://a/3", "https://a/4.pdf", "https://a/5"]]
    fuentes["texto_busqueda"] = "Acme X100"
    r = cc.planear("tuberia", _p(), intentos=1)
    assert [x["url"] for x in r["fuentes"]] == ["https://a/4.pdf", "https://a/1", "https://a/2"]


def test_para_en_cuanto_no_queda_pendiente(fuentes):
    fuentes["consultas"] = [["https://acme/a.pdf"], ["https://acme/b.pdf"]]
    fuentes["texto_busqueda"] = "Acme X100"
    fuentes["specs"] = {"caudal_lph": 300, "alcance_m": 10, "presion_operacion_m": 20}
    r = cc.planear("tuberia", _p(), intentos=3)
    assert len(fuentes["llamadas"]) == 1 and r["faltantes_final"] == []


def test_la_fila_de_tabla_manda_sobre_el_texto_completo(fuentes):
    fuentes["consultas"] = [["https://acme/serie.pdf"]]
    fuentes["texto_busqueda"] = "Acme X100 texto completo"
    fuentes["layouts"]["https://acme/serie.pdf"] = "LAYOUT"
    fuentes["filas"]["LAYOUT"] = "FILA X100"
    fuentes["specs_por_texto"] = {"Acme X100 texto completo": {"alcance_m": 99, "caudal_lph": 300},
                                  "FILA X100": {"alcance_m": 12}}
    r = cc.planear("tuberia", _p(), intentos=1)
    assert r["cambios"]["alcance_m"] == 12 and r["cambios"]["caudal_lph"] == 300


def test_rutas_salen_de_completar_dir(monkeypatch, tmp_path):
    monkeypatch.setenv("COMPLETAR_DIR", str(tmp_path))
    assert cc._ruta("a.jsonl") == tmp_path / "a.jsonl"
    monkeypatch.delenv("COMPLETAR_DIR")
    assert str(cc._ruta("a.jsonl")) == "/tmp/a.jsonl"


def test_panel_con_vmp_por_imp_de_otra_potencia_es_incoherente():
    p = {"potencia_w": 460, "voltaje_mpp_v": 40.4, "corriente_mpp_a": 13.0}
    assert not c.coherente("panel_solar", "voltaje_mpp_v", 40.4, p)
    assert c.coherente("panel_solar", "voltaje_mpp_v", 35.4, {**p, "corriente_mpp_a": 13.0})


def test_celdas_que_no_se_fabrican_y_voc_menor_que_vmp():
    assert not c.coherente("panel_solar", "num_celdas", 166, {"potencia_w": 460})
    assert c.coherente("panel_solar", "num_celdas", 144, {"potencia_w": 550})
    assert not c.coherente("panel_solar", "voltaje_oc_v", 30, {"voltaje_mpp_v": 40})


# ───────────── diámetro de descarga, potencia y OCR ─────────────

def _vec(n, q, d, **kw):
    return {"id": n, "tipo_bomba": "superficie", "caudal_max_m3h": q, "diametro_descarga_pulg": d, "estimados": {}, **kw}


def test_diametro_vecinos_mandan_sobre_la_formula():
    vec = [_vec(n, 10 + n * 0.1, 2) for n in (1, 2, 3)]
    b = _vec(9, 10, None)
    e = cc.planear_estimados("bomba", b, vec + [b])
    assert e["diametro_descarga_pulg"]["valor"] == 2 and e["diametro_descarga_pulg"]["n"] == 3


def test_diametro_por_formula_a_medida_comercial_siguiente():
    # 10 m3/h a 2.5 m/s: D = 1.48 pulg -> 1.5
    b = _vec(9, 10, None)
    e = cc.planear_estimados("bomba", b, [b])["diametro_descarga_pulg"]
    assert e["valor"] == 1.5 and "medida comercial siguiente" in e["metodo"]
    b2 = _vec(9, 3, None)  # 3 m3/h: D = 0.81 pulg -> 1
    assert cc.planear_estimados("bomba", b2, [b2])["diametro_descarga_pulg"]["valor"] == 1


def test_diametro_no_se_estima_con_caudal_estimado():
    b = _vec(9, 10, None, estimados={"caudal_max_m3h": {"valor": 10}})
    assert "diametro_descarga_pulg" not in cc.planear_estimados("bomba", b, [b])
    assert "diametro_descarga_pulg" not in cc.planear_estimados("bomba", {"id": 1, "tipo_bomba": "superficie", "estimados": {}}, [])


def test_potencia_por_vecinos_con_caudal_y_carga_parecidos_sin_formula():
    vec = [{"id": n, "tipo_bomba": "superficie", "caudal_max_m3h": 12, "carga_max_m": 40, "potencia_hp": 2, "estimados": {}} for n in (1, 2, 3)]
    b = {"id": 9, "tipo_bomba": "superficie", "caudal_max_m3h": 11, "carga_max_m": 42, "estimados": {}}
    assert cc.planear_estimados("bomba", b, vec + [b])["potencia_hp"]["valor"] == 2
    lejos = {**b, "carga_max_m": 100}
    assert "potencia_hp" not in cc.planear_estimados("bomba", lejos, vec + [lejos])
    assert "potencia_hp" not in cc.planear_estimados("bomba", b, [b])  # sin vecinos: no inventa


def test_ocr_cuando_el_texto_normal_no_trae_nada(monkeypatch):
    import app.scraping.pdf as pdf
    monkeypatch.setattr(pdf, "texto_legible_de_pdf", lambda crudo: "")
    texto = "Acme X100 caudal 300 l/h alcance 12 m " * 5
    monkeypatch.setattr(cc, "_importar", lambda n: (lambda crudo: (texto, "LAYOUT")) if n == "texto_de_pdf_con_ocr" else None)
    assert cc._leer_pdf(b"x") == (texto, "ok", "LAYOUT", True)
    monkeypatch.setattr(pdf, "texto_legible_de_pdf", lambda crudo: texto)
    assert cc._leer_pdf(b"x")[3] is False  # el texto normal sirve: no hay OCR


def test_ocr_ausente_no_truena(monkeypatch):
    import app.scraping.pdf as pdf
    monkeypatch.setattr(pdf, "texto_legible_de_pdf", lambda crudo: "")
    monkeypatch.setattr(cc, "_importar", lambda n: None)
    assert cc._leer_pdf(b"x")[:2] == (None, "sin_datos") or cc._leer_pdf(b"x")[1] == "sin_datos"
    assert cc._leer_imagen(b"x")[1] == "sin_datos"


def test_imagen_con_ocr_y_bitacora_marca_ocr(fuentes, monkeypatch):
    texto = "Acme X100 aspersor " * 10
    monkeypatch.setattr(cc, "_importar", lambda n: (lambda crudo: texto) if n == "texto_ocr_de_imagen" else None)
    assert cc._leer_imagen(b"x") == (texto, "ok", texto, True)
    monkeypatch.setattr(cc, "_fuentes_locales", lambda t, p: [{"url": "https://f/ficha.jpg", "leer": lambda: (texto, "ok", None, True)}])
    fuentes["specs"] = {"alcance_m": 12}
    r = cc.planear("tuberia", _p(), sin_busqueda=True)
    assert r["fuentes"][0]["ocr"] is True and r["cambios"]["alcance_m"] == 12


def test_motores_desactivados_por_entorno(monkeypatch):
    from app.scraping import motores
    monkeypatch.setenv("SEARXNG_URL", "http://searxng:8080")
    monkeypatch.setenv("MOTORES_DESACTIVADOS", "duckduckgo")
    assert motores.motores_habilitados() == ["searxng"]
    monkeypatch.delenv("SEARXNG_URL")
    assert motores.motores_habilitados() == ["duckduckgo"]  # sin otro motor, no se queda sin ninguno


def test_descarga_que_no_cuadra_con_el_caudal_es_incoherente():
    # SunPumps SDS-Q-128 (diafragma, ~0.5 m³/h): 5" es el pozo, no la descarga; 1/2" sí.
    assert not c.coherente("bomba", "diametro_descarga_pulg", 5.0, {"caudal_max_m3h": 0.5})
    assert c.coherente("bomba", "diametro_descarga_pulg", 0.5, {"caudal_max_m3h": 0.5})
    assert c.coherente("bomba", "diametro_descarga_pulg", 1.5, {"caudal_max_m3h": 10})


# ───────────── exportar / completar --desde / aplicar-plan ─────────────

def test_planear_desde_json_sin_base(fuentes, monkeypatch):
    """Sin tocar la base: las fuentes salen de `_enlaces` y la tienda también."""
    monkeypatch.undo()  # quita los mocks de _fuentes_locales y _tienda_de: aquí deben ser los reales
    from app.scraping import extraccion_specs
    monkeypatch.setattr(cc.time, "sleep", lambda s: None)
    monkeypatch.setattr(extraccion_specs, "extraer_specs", lambda texto, tipo, *a: {"alcance_m": 12})
    monkeypatch.setattr(cc, "_bajar_texto", lambda u, f, m: ("texto " * 30, "ok"))
    monkeypatch.setattr(cc, "_bajar_enlace", lambda u, f, m: ("texto " * 30, "ok"))
    p = _p(proveedor=None, proveedor_url=None, ficha_tecnica_url="https://f/ficha.pdf",
           _enlaces=[{"url": "https://t/prod", "tienda": "Tienda", "es_ficha": False}])
    r = cc.planear("tuberia", p, sin_busqueda=True)
    assert [x["url"] for x in r["fuentes"]][0] == "https://f/ficha.pdf"
    assert r["cambios"]["alcance_m"] == 12 and r["cambios"]["proveedor"] == "Tienda"


def test_exportar_a_dict(app, tmp_path):
    import json as _json
    class A: pass
    a = A(); a.salida = str(tmp_path / "f.json")
    cc.cmd_exportar(a)
    d = _json.loads((tmp_path / "f.json").read_text())
    assert set(d) == {"bomba", "panel_solar", "controlador", "tuberia"}
    todos = [p for ps in d.values() for p in ps]
    assert all("_enlaces" in p and "estimados" in p and "id" in p for p in todos)


def _linea(**nuevos):
    return {"tipo": "tuberia", "id": 1, "nuevos": {k: {"valor": v, "fuente": "https://f/x"} for k, v in nuevos.items()},
            "cambios": {**nuevos, "specs_fuente": "https://f/x", "proveedor": "T", "proveedor_url": "https://t"}}


def test_aplicar_plan_respeta_lo_ya_lleno():
    actual = {"material": "aspersor", "alcance_m": 15, "caudal_lph": None, "estimados": {}, "proveedor": "Otro", "proveedor_url": "u"}
    r = cc.filtrar_plan("tuberia", actual, _linea(alcance_m=12, caudal_lph=300))
    assert r == {"caudal_lph": 300, "specs_fuente": "https://f/x"}  # alcance ya lleno; proveedor ya lleno


def test_aplicar_plan_reemplaza_estimado_vigente():
    actual = {"material": "aspersor", "alcance_m": 8, "estimados": {"alcance_m": {"valor": 8}}}
    r = cc.filtrar_plan("tuberia", actual, _linea(alcance_m=12))
    assert r["alcance_m"] == 12 and r["proveedor"] == "T"


def test_aplicar_plan_revisa_coherencia_contra_el_estado_actual():
    linea = {"tipo": "bomba", "id": 1, "nuevos": {"potencia_hp": {"valor": 10, "fuente": "https://f/x"}},
             "cambios": {"potencia_hp": 10, "specs_fuente": "https://f/x"}}
    actual = {"caudal_max_m3h": 12, "carga_max_m": 40, "estimados": {}}  # llegó después y ahora no cuadra
    assert cc.filtrar_plan("bomba", actual, linea) == {}
    assert cc.filtrar_plan("bomba", {"estimados": {}}, linea) == {"potencia_hp": 10, "specs_fuente": "https://f/x"}


def test_aplicar_plan_recalcula_el_derivado():
    linea = {"tipo": "panel_solar", "id": 1, "nuevos": {"largo_mm": {"valor": 2000, "fuente": "u"}, "ancho_mm": {"valor": 1000, "fuente": "u"}},
             "cambios": {"largo_mm": 2000, "ancho_mm": 1000, "area_m2": 99, "specs_fuente": "u"}}
    r = cc.filtrar_plan("panel_solar", {"estimados": {}}, linea)
    assert r["area_m2"] == 2.0


def test_tope_de_potencia_por_tipo_de_bomba():
    # Aqua Pak MAX15-H: 1.5 HP, 3 m³/h, 30 m (razón 4.6) es real; una periférica de 0.5 HP llega a 7.6.
    assert c.coherente("bomba", "potencia_hp", 1.5, {"caudal_max_m3h": 3, "carga_max_m": 30, "tipo_bomba": "sumergible"})
    assert c.coherente("bomba", "potencia_hp", 0.5, {"caudal_max_m3h": 1.2, "carga_max_m": 15, "tipo_bomba": "superficie"})
    assert not c.coherente("bomba", "potencia_hp", 0.5, {"caudal_max_m3h": 1.2, "carga_max_m": 15, "tipo_bomba": "sumergible"})


# ───────────── planes de investigación y ficha_tecnica_url ─────────────

def test_plan_de_investigacion_con_cita_y_sin_cambios():
    linea = {"tipo": "bomba", "id": 1, "marca": "K", "modelo": "K1",
             "nuevos": {"carga_max_m": {"valor": 40, "fuente": "https://f/k1.pdf", "cita": "H max 40 m"}}, "no_encontrado": {"x": "n/d"}}
    r = cc.filtrar_plan("bomba", {"estimados": {}}, linea)
    assert r == {"carga_max_m": 40, "specs_fuente": "https://f/k1.pdf", "ficha_tecnica_url": "https://f/k1.pdf"}


def test_ficha_tecnica_url_solo_si_esta_vacia_y_es_pdf():
    linea = {"tipo": "bomba", "id": 1, "nuevos": {"carga_max_m": {"valor": 40, "fuente": "https://t/prod"}}}
    assert "ficha_tecnica_url" not in cc.filtrar_plan("bomba", {"estimados": {}}, linea)  # no es PDF
    linea["nuevos"]["carga_max_m"]["fuente"] = "https://f/k1.pdf"
    assert "ficha_tecnica_url" not in cc.filtrar_plan("bomba", {"estimados": {}, "ficha_tecnica_url": "https://ya/hay.pdf"}, linea)


# ───────────── documentos anexados directo al producto ─────────────

PDF = b"%PDF-1.4 ficha de prueba completitud"


@pytest.fixture
def anexo(app, cliente, monkeypatch, tmp_path):
    from app.catalogo import fichas
    from app.catalogo.models import CandidatoDocumento, Tuberia
    monkeypatch.setenv("FICHAS_DIR", str(tmp_path))
    monkeypatch.setattr("app.scraping.cliente.obtener_bytes", lambda u, *a, **k: (PDF + u.encode(), None))
    monkeypatch.setattr(fichas, "_url_publica", lambda u: True)
    monkeypatch.setattr("app.tasks._texto_de_pdf", lambda crudo: "texto legible")
    monkeypatch.setattr(fichas, "_comprimir", lambda crudo: crudo)
    Tuberia.query.filter_by(modelo="prueba-anexo-1").delete()
    db.session.commit()
    r = cliente.post("/api/catalogo/tuberias", json={"modelo": "prueba-anexo-1", "material": "estructura",
                                                    "diametro_interior_mm": 10, "longitud_tramo_m": 6})
    assert r.status_code == 201, r.get_json()
    tid = r.get_json()["tuberia"]["id"]
    yield tid, fichas
    db.session.rollback()
    CandidatoDocumento.query.filter_by(producto_tipo="tuberia", producto_id=tid).delete()
    Tuberia.query.filter_by(id=tid).delete()
    db.session.commit()


def test_documento_sin_candidato_queda_ligado_y_se_lista(anexo, cliente):
    tid, fichas = anexo
    d = fichas.anexar_documento_a_producto("tuberia", tid, "https://f/a.pdf", "Ficha")
    db.session.commit()
    assert d.candidato_id is None and d.producto_id == tid and len(d.sha256) == 64 and d.bytes
    r = cliente.get(f"/api/catalogo/tuberias/{tid}/documentos")
    assert r.status_code == 200 and [x["id"] for x in r.get_json()["documentos"]] == [d.id]
    assert cliente.get(r.get_json()["documentos"][0]["ruta"]).status_code == 200


def test_anexar_no_duplica_por_url_ni_por_huella(anexo, monkeypatch):
    tid, fichas = anexo
    a = fichas.anexar_documento_a_producto("tuberia", tid, "https://f/a.pdf")
    assert fichas.anexar_documento_a_producto("tuberia", tid, "https://f/a.pdf").id == a.id  # misma url
    monkeypatch.setattr("app.scraping.cliente.obtener_bytes", lambda u, *a, **k: (PDF + b"https://f/a.pdf", None))
    assert fichas.anexar_documento_a_producto("tuberia", tid, "https://otra/b.pdf").id == a.id  # misma huella
    db.session.commit()
    from app.catalogo.models import CandidatoDocumento
    assert CandidatoDocumento.query.filter_by(producto_tipo="tuberia", producto_id=tid).count() == 1


def test_anexar_devuelve_none_si_no_es_pdf(anexo, monkeypatch):
    tid, fichas = anexo
    monkeypatch.setattr("app.scraping.cliente.obtener_bytes", lambda u, *a, **k: (b"<html>", None))
    assert fichas.anexar_documento_a_producto("tuberia", tid, "https://f/x.pdf") is None


def test_fuentes_pdf_solo_de_campos_aplicados():
    linea = {"nuevos": {"a": {"valor": 1, "fuente": "https://f/x.pdf"}, "b": {"valor": 2, "fuente": "https://t/p"},
                        "c": {"valor": 3, "fuente": "https://f/y.pdf"}}}
    assert cc.fuentes_pdf({"a": 1, "b": 2}, linea) == ["https://f/x.pdf"]


def test_piso_fv_y_panel_flexible():
    assert c.coherente("bomba", "fv_min_kwp", 1.7, {"potencia_hp": 5})  # Evans 5 HP: 1700-5100 W
    flex = {"modelo": "Panel Solar Flexible 100W 12V", "largo_mm": 1000, "ancho_mm": 670}
    assert c.coherente("panel_solar", "peso_kg", 1.9, flex)
    assert not c.coherente("panel_solar", "peso_kg", 1.9, {**flex, "modelo": "Panel 100W 12V"})
