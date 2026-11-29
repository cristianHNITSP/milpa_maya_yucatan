"""Lo puro de scripts/depurar_candidatos.py: fusión, rangos, clasificación."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import depurar_candidatos as d  # noqa: E402


def test_fusion_solo_llena_vacios():
    r = d.fusionar({"potencia_w": 550, "voltaje_oc_v": None, "x": ""}, {"potencia_w": 999, "voltaje_oc_v": 49, "x": "y", "z": 1, "w": None})
    assert r == {"potencia_w": 550, "voltaje_oc_v": 49, "x": "y", "z": 1}


def test_fusion_no_muta_el_original():
    a = {"a": 1}
    d.fusionar(a, {"b": 2})
    assert a == {"a": 1}


def test_banderas_de_rango():
    c = {"tipo_producto": "bomba", "specs_detectadas": {"carga_max_m": 900, "caudal_max_m3h": 5, "potencia_hp": 0.05}}
    b = d.banderas(c)
    assert len(b) == 2 and any("carga_max_m" in x for x in b) and any("potencia_hp" in x for x in b)
    assert d.banderas({"tipo_producto": "panel_solar", "specs_detectadas": {"potencia_w": 550, "voltaje_oc_v": 49}}) == []
    assert d.banderas({"tipo_producto": "controlador", "specs_detectadas": {"voltaje_entrada_v": "N/A"}})


def test_precio_por_metro_absurdo():
    c = {"tipo_producto": "tuberia", "precio_mxn": 10, "specs_detectadas": {"longitud_tramo_m": 100}}
    assert any("por metro" in x for x in d.banderas(c))
    assert not d.banderas({**c, "precio_mxn": 500})


def test_indispensables_segun_material_y_tipo_bomba():
    assert "diametro_interior_mm" in d.indispensables("tuberia", {"material": "pvc"})
    assert "alcance_m" not in d.indispensables("tuberia", {"material": "pvc"})
    assert "alcance_m" in d.indispensables("tuberia", {"material": "aspersor"})
    assert "carga_max_m" in d.indispensables("bomba", {})
    assert "diametro_interior_mm" not in d.indispensables("tuberia", {"material": "aspersor"})
    assert "carga_max_m" not in d.indispensables("bomba", {"tipo_bomba": "sumergible", "profundidad_max_m": 80})


def _panel(**kw):
    return {"tipo_producto": "panel_solar", "marca": "M", "modelo": "X", "precio_mxn": 2000,
            "specs_detectadas": {"potencia_w": 550}, **kw}


def test_clasificacion():
    cl = lambda c, roto=False, cat=(): d.clasificar_fila(c, roto, list(cat))["clase"]  # noqa: E731
    assert cl(_panel()) == "completo"
    assert cl(_panel(), roto=True) == "roto"
    assert cl(_panel(precio_mxn=None)) == "incompleto"
    assert cl(_panel(specs_detectadas={"potencia_w": 550, "kit": True})) == "incompleto"
    assert cl(_panel(specs_detectadas={})) == "incompleto"
    assert cl(_panel(specs_detectadas={"potencia_w": 5000})) == "revisar"  # bandera: ni completo ni aprobable


def test_aprobable_solo_falta_relleno_y_se_estima():
    ctrl = {"tipo_producto": "controlador", "marca": None, "modelo": "Variador solar 3HP", "precio_mxn": 900, "specs_detectadas": {"potencia_max_w": 2200}}
    r = d.clasificar_fila(ctrl, False, [])
    assert r["clase"] == "aprobable" and r["relleno_falta"] == ["tipo"] and r["estimados"]["tipo"]["valor"] == "vfd"
    bomba = {"tipo_producto": "bomba", "marca": "M", "modelo": "B", "precio_mxn": 900, "specs_detectadas": {"carga_max_m": 50}}
    r = d.clasificar_fila(bomba, False, [])
    assert r["clase"] == "aprobable" and set(r["relleno_falta"]) == {"alimentacion", "tipo_motor"}
    # el real que falta (carga_max_m) nunca se estima
    r = d.clasificar_fila({**bomba, "specs_detectadas": {}}, False, [])
    assert r["clase"] == "incompleto" and r["reales_faltan"] == ["carga_max_m"]


def test_relleno_de_tuberia_solo_fuera_de_conduccion():
    base = {"tipo_producto": "tuberia", "modelo": "T", "precio_mxn": 10}
    assert d.relleno_falta({**base, "specs_detectadas": {"material": "aspersor"}}) == ["diametro_interior_mm", "longitud_tramo_m"]
    assert d.relleno_falta({**base, "specs_detectadas": {"material": "pvc"}}) == []
    assert "diametro_interior_mm" in d.reales_faltan({**base, "specs_detectadas": {"material": "pvc"}})


def test_estado_de_error():
    assert d.estado_de_error(None) == "ok"
    assert d.estado_de_error("la tienda respondió 404") == "roto"
    assert d.estado_de_error("la tienda respondió 410") == "roto"
    assert d.estado_de_error("la tienda respondió 503") == "temporal"
    assert d.estado_de_error("la tienda respondió 403 (posible bloqueo anti-bot)") == "bloqueada"
    assert d.estado_de_error("error de red: dns") == "roto"
    assert d.estado_de_error("robots.txt de la tienda prohíbe consultar esta URL") == "roto"


def test_modelo_cae_al_titulo_sin_la_tienda():
    assert d.modelo_de({"modelo": "A1", "titulo_pagina": "x"}) == "A1"
    assert d.modelo_de({"modelo": None, "titulo_pagina": "Variador 3HP - Tienda Solar"}) == "Variador 3HP"
    assert d.modelo_de({"titulo_pagina": "Variador 3HP | tienda.mx"}) == "Variador 3HP"
    assert d.modelo_de({"titulo_pagina": "Solo - "}) == "Solo -"
    assert len(d.modelo_de({"titulo_pagina": "x" * 300})) == 200
    assert d.modelo_de({}) is None


def test_controlador_exige_potencia_max_w_real():
    c = {"tipo_producto": "controlador", "modelo": "M", "precio_mxn": 5, "specs_detectadas": {"tipo": "mppt"}}
    assert d.reales_faltan(c) == ["potencia_max_w"]
    assert d.clasificar_fila(c, False, [])["clase"] == "incompleto"
    assert d.clasificar_fila({**c, "specs_detectadas": {"tipo": "mppt", "potencia_max_w": 1000}}, False, [])["clase"] == "completo"


def test_modelo_corto_para_titulos_largos():
    assert d.modelo_corto("Bomba corta") == "Bomba corta"
    largo = "Bomba sumergible solar SP1500DC de acero inoxidable con controlador para pozo profundo 1HP"
    assert d.modelo_corto(largo) == "SP1500DC 1HP"
    assert len(d.modelo_corto("palabra " * 20)) <= 60


def test_misma_ficha_si_y_no():
    ficha = "Ficha tecnica Evans 1HME025 bomba presurizadora 1/4 HP, 0.18 kW"
    si = d.misma_ficha("Evans", "1HME025", "https://x.mx/a.pdf", ficha)
    assert si["coincide"] and "1hme025" in si["tokens_hallados"]
    no = d.misma_ficha("Evans", "1HME025", "https://x.mx/b.pdf", "Ficha Evans modelo 2HME050 de 2 HP")
    assert not no["coincide"] and "1hme025" not in no["tokens_hallados"]
    assert not d.misma_ficha("Evans", "1HME025", "https://x.mx/c.pdf", None)["coincide"]
