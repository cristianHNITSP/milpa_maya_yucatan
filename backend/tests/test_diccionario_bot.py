"""Diccionario del bot: factores contra pint, glosario como datos, forma
pública, aprendizaje de correcciones, PDFs enlazados, hermano entre tiendas y
el límite de tiendas por producto."""
import json
import pathlib

import pytest

from app.catalogo.capacidad import capacidad_para
from app.scraping import diccionario as d
from app.scraping import unidades as u
from app.scraping.extractor import enlaces_pdf
from app.scraping.extraccion_specs import extraer_specs


# ── Factores contra pint (pint solo está en /tmp/pylib, nunca en requirements) ──

def test_cada_factor_coincide_con_pint():
    pint = pytest.importorskip("pint")
    ur = pint.UnitRegistry()
    comprobados = 0
    for nombre, (_n, base, _d, grupos) in u._DEFINICION.items():
        for _desc, factor, _grafias, expr in grupos:
            if not expr or nombre in ("porcentaje", "presion"):
                continue
            esperado = (1 * ur(expr)).to(_BASE_PINT.get(nombre, base)).magnitude
            assert factor == pytest.approx(esperado, rel=1e-4), (nombre, expr)
            comprobados += 1
    assert comprobados > 20


_BASE_PINT = {"caudal": "meter**3/hour", "caudal_diario": "meter**3/day", "separacion": "meter", "largo": "meter", "potencia": "watt", "diametro_mm": "millimeter",
              "pulgadas": "inch", "voltaje": "volt", "corriente": "ampere"}


def test_factores_de_presion_contra_pint():
    pint = pytest.importorskip("pint")
    ur = pint.UnitRegistry()
    mca = (1 * ur("meter") * ur.standard_gravity * ur("1000 kg/m**3")).to("pascal").magnitude
    for _desc, factor, _g, expr in u._DEFINICION["presion"][3]:
        if expr:
            assert factor == pytest.approx((1 * ur(expr)).to("pascal").magnitude / mca, rel=1e-3), expr


# Cada grupo que entró del glosario (sin expresión propia) se contrasta contra pint con la ancla de su primera grafía.
_ANCLAS_GLOSARIO = {
    "m3/h (glosario)": "meter**3/hour", "l/min (glosario)": "liter/minute", "l/s (glosario)": "liter/second",
    "gpm (glosario)": "gallon/minute", "Imp gpm (glosario)": "imperial_gallon/minute",
    "t/h (glosario)": "metric_ton/hour / (1000 kg/meter**3)",  # agua fría: 1 t = 1 m3
    "ft3/min (glosario)": "foot**3/minute", "l/h (glosario)": "liter/hour", "caudal diario del glosario": "meter**3/day",
    "m (glosario)": "meter", "ft (glosario)": "foot",
    "HP (glosario)": "horsepower", "kW (glosario)": "kilowatt", "W (glosario)": "watt", "CV (glosario)": "metric_horsepower",
    "mm (glosario)": "millimeter", '" (glosario)': "inch", "V (glosario)": "volt", "A (glosario)": "ampere",
    "por ciento": "percent",
}
# Presión: la base del bot es el m.c.a. convencional (9806.65 Pa, NIST), no el bar.
_ANCLAS_PRESION = {
    "metros de columna de agua": "9806.65 pascal", "mca (glosario)": "9806.65 pascal",
    "ft H2O (glosario)": "0.3048 * 9806.65 pascal", "kg/cm2 (glosario)": "kilogram_force/centimeter**2",
    "bar (glosario)": "bar",
}


def test_cada_factor_que_entro_del_glosario_coincide_con_pint():
    pint = pytest.importorskip("pint")
    ur = pint.UnitRegistry()
    vistos = 0
    for nombre, (_n, base, _d, grupos) in u._DEFINICION.items():
        for desc, factor, _g, expr in grupos:
            if expr or nombre == "porcentaje":
                continue
            if nombre == "presion":
                esperado = (1 * ur(_ANCLAS_PRESION[desc])).to("pascal").magnitude / 9806.65
            else:
                ancla = _ANCLAS_GLOSARIO[desc]  # KeyError = un grupo nuevo sin contrastar
                esperado = (1 * ur(ancla)).to(_BASE_PINT.get(nombre, base)).magnitude
            assert factor == pytest.approx(esperado, rel=1e-4), (nombre, desc)
            vistos += 1
    assert vistos > 20


# ── Glosario como datos ──────────────────────────────────────────────────

def test_el_glosario_suma_idiomas_y_unidades_sin_tocar_codigo():
    antes = d.diccionario_publico()
    r = d.cargar_glosario({
        "campos": {"bomba.carga_max_m": {"terminos": {"xx": [{"t": "Foerderhoehe-prueba", "verificado": True}]},
                                         "abreviaturas": ["hxx"]}},
        "unidades": {"caudal": [{"descripcion": "prueba", "factor": 0.06, "grafias": ["l/zzz"]}]},
    })
    assert r["terminos"] == 2 and r["unidades"] == 1
    assert extraer_specs("Foerderhoehe-prueba: 40 m", "bomba")["carga_max_m"] == 40
    assert extraer_specs("Caudal 100 l/zzz", "bomba").get("caudal_max_m3h") == pytest.approx(6)
    assert "xx" in d.diccionario_publico()["idiomas"] and "xx" not in antes["idiomas"]


def test_una_unidad_conocida_con_otro_factor_no_se_pisa():
    r = d.cargar_glosario({"unidades": {"caudal": [{"factor": 5, "grafias": ["gpm"]}]}})
    assert r["unidades"] == 0 and r["omitidos"]
    assert u.convertir(1, "gpm", "caudal", "m3/h") == pytest.approx(0.2271, rel=1e-3)


def test_el_glosario_real_se_carga_si_existe():
    ruta = pathlib.Path(__file__).parents[1] / "app" / "scraping" / "glosario.json"
    if not ruta.exists():
        pytest.skip("sin glosario.json junto a diccionario.py")
    assert isinstance(d.cargar_glosario_de_archivo(ruta), dict)


# ── Forma pública ────────────────────────────────────────────────────────

def test_el_diccionario_publico_es_json_y_cada_regla_se_explica():
    pub = d.diccionario_publico()
    json.dumps(pub)
    assert pub["magnitudes"] and pub["campos"] and pub["reglas"]
    assert all(m["descripcion"] for m in pub["magnitudes"])
    assert all(c["descripcion"] for c in pub["campos"])
    assert all(r["descripcion"] for r in pub["reglas"])
    assert all(g["descripcion"] for c in pub["campos"] for g in c["etiquetas"])


# ── Aprender de una corrección ───────────────────────────────────────────

def test_aprende_la_etiqueta_nueva_y_la_usa():
    texto = "Bomba solar. Rendimiento hidraulico 6 m3/h con cabezal 40 m."
    nuevas = d.aprender_de_texto(texto, "bomba", "caudal_max_m3h", 6)
    et = [a for a in nuevas if a["clase"] == "etiqueta"]
    assert et and {"clase", "campo", "tipo_producto", "forma", "factor", "ejemplo"} <= set(et[0])
    assert extraer_specs(texto, "bomba").get("caudal_max_m3h") in (None, 6)
    aprendidas = [{**a, "estado": "aprendida"} for a in nuevas]
    assert extraer_specs(texto, "bomba", aprendidas=aprendidas)["caudal_max_m3h"] == 6


def test_aprende_una_unidad_nueva_con_su_factor():
    nuevas = d.aprender_de_texto("Caudal 100 lpx", "bomba", "caudal_max_m3h", 6)
    un = [a for a in nuevas if a["clase"] == "unidad"]
    assert un and un[0]["forma"] == "lpx" and un[0]["factor"] == pytest.approx(0.06, rel=0.02)
    aprendidas = [{**a, "estado": "aprendida"} for a in nuevas]
    assert extraer_specs("Caudal 100 lpx", "bomba", aprendidas=aprendidas)["caudal_max_m3h"] == pytest.approx(6, rel=0.02)


def test_no_aprende_de_lo_que_no_vio():
    assert d.aprender_de_texto("Bomba sin datos", "bomba", "caudal_max_m3h", 6) == []
    assert d.aprender_de_texto("Caudal 6 m3/h", "bomba", "marca_inexistente", 6) == []


# ── PDFs enlazados ───────────────────────────────────────────────────────

_HTML = """<a href="/f/ficha-tecnica.pdf">Ficha técnica</a><a href="/f/manual.pdf">Manual de instalación</a>
<a href="/f/curva.pdf">Curva de rendimiento</a><a href="/f/terminos.pdf">Términos y condiciones</a>
<a href="/f/ficha-tecnica.pdf">Ficha otra vez</a><a href="/f/cert.pdf">Certificado CE</a>
<a href="/f/cat.pdf">Catálogo 2026</a>"""


def test_enlaces_pdf_clasifica_sin_duplicados_ni_basura():
    docs = enlaces_pdf(_HTML, "https://t.example/p/1")
    assert [x["tipo"] for x in docs] == ["ficha", "curva", "manual", "certificado"]  # tope 4 de siempre
    assert docs[0]["url"] == "https://t.example/f/ficha-tecnica.pdf" and docs[0]["titulo"] == "Ficha técnica"
    assert not any("terminos" in x["url"] for x in enlaces_pdf(_HTML, "https://t.example/p/1", 50))
    assert [x["tipo"] for x in enlaces_pdf(_HTML, "https://t.example/p/1", 50)][-1] == "catalogo"


# ── Capacidad: tiendas por producto de 3 a 10 ────────────────────────────

def test_tiendas_por_producto_interpola_de_3_a_10():
    assert capacidad_para(None, None, None)["tiendas_por_producto"] == 3
    libre = capacidad_para((8 * 1024**3, 8 * 1024**3), 0.0, 1.0, 0)
    assert libre["tiendas_por_producto"] == 10
    medio = capacidad_para((8 * 1024**3, 8 * 1024**3), 0.75, 9.0, 0)["tiendas_por_producto"]
    assert 3 < medio < 10


# ── El mismo producto escrito distinto en otra tienda ────────────────────

def test_candidato_hermano_junta_escrituras_distintas_y_no_funde_modelos(app):
    from app import db, tasks
    from app.catalogo.models import ProductoCandidato
    url = "https://hermano-prueba.example/"
    ProductoCandidato.query.filter(ProductoCandidato.url.like(url + "%")).delete(synchronize_session=False)
    db.session.add(ProductoCandidato(tipo_producto="bomba", estado="pendiente", marca="HERMANOX", modelo="SP3000",
                                     titulo_pagina="HERMANOX SP3000 1 HP", url=url + "a", tienda="a.example"))
    db.session.commit()
    try:
        otro = {"marca": "HermanoX", "modelo": "SP-3000", "titulo_pagina": "Bomba HermanoX SP-3000 1HP"}
        assert tasks._candidato_hermano_de("bomba", otro).url == url + "a"
        assert tasks._candidato_hermano_de("bomba", {**otro, "modelo": "SP4000",
                                                      "titulo_pagina": "Bomba HermanoX SP4000"}) is None
        assert tasks._candidato_hermano_de("panel_solar", otro) is None
    finally:
        ProductoCandidato.query.filter(ProductoCandidato.url.like(url + "%")).delete(synchronize_session=False)
        db.session.commit()


# ── El glosario REAL: carga en un proceso limpio ─────────────────────────

_BACKEND = pathlib.Path(__file__).parents[1]
_IDIOMAS = ["es", "es-MX", "es-ES", "en", "pt", "it", "fr", "de", "zh", "tr"]

# Cada entrada que NO entra, con su motivo (el resumen de la carga debe traer exactamente estas).
_OMITIDOS_JUSTIFICADOS = {
    "unidades caudal_emisor (gpm/100 ft)": "caudal por longitud de cinta, no por emisor",
    "unidades longitud_diametro (m)": "nadie anota un diámetro en metros",
    "unidades espesor (mm)": "ningún campo lee espesores",
    "unidades espesor (mil)": "ningún campo lee espesores",
    "unidades espesor (µm)": "ningún campo lee espesores",
    "unidades temperatura (°C)": "ningún campo lee temperaturas",
    "unidades temperatura (°F)": "ningún campo lee temperaturas",
    "unidades coef_temp (%/°C)": "ningún campo lee coeficientes de temperatura",
    "unidades coef_temp (mV/°C)": "ningún campo lee coeficientes de temperatura",
    "valor tipo_bomba.centrifuga": "puede ser sumergible o de superficie",
    "valor tipo_bomba.helicoidal_tornillo": "puede ser sumergible o de superficie",
    "valor tipo_controlador.pwm": "el bot no distingue controladores PWM",
}


@pytest.fixture(scope="module")
def carga_limpia():
    """El glosario real en un proceso nuevo: una segunda carga en el mismo proceso da 0 términos nuevos."""
    import subprocess
    import sys
    codigo = ("import json; from app.scraping import diccionario as d; "
              "print(json.dumps({'resumen': d.RESUMEN_GLOSARIO, 'publico': d.diccionario_publico()}))")
    salida = subprocess.run([sys.executable, "-c", codigo], cwd=_BACKEND, capture_output=True, text=True, timeout=120)
    assert salida.returncode == 0, salida.stderr[-800:]
    return json.loads(salida.stdout.strip().splitlines()[-1])


def test_el_glosario_real_entra_y_solo_se_omite_lo_justificado(carga_limpia):
    r = carga_limpia["resumen"]
    assert r["terminos"] > 400 and r["unidades"] > 150 and r["valores"] > 100
    omitidos = {o.split(": ")[0]: o.split(": ", 1)[1] for o in r["omitidos"]}
    assert set(omitidos) == set(_OMITIDOS_JUSTIFICADOS), sorted(set(omitidos) ^ set(_OMITIDOS_JUSTIFICADOS))
    assert not [o for o in r["omitidos"] if "otro factor" in o or "desconocido" in o or "no tiene un campo" in o], "nada se rechaza por canónica distinta"


def test_el_glosario_trae_los_diez_idiomas_en_los_campos_y_lo_sin_campo_queda_de_solo_lectura(carga_limpia):
    pub = carga_limpia["publico"]
    idiomas = {k for c in pub["campos"] for g in c["etiquetas"] for k in g["terminos"]}
    assert set(_IDIOMAS) <= idiomas
    leidos = {s["campo"] for s in pub["solo_lectura"]}
    assert {"npsh_m", "grado_ip", "coef_temp", "noct_c", "eficiencia_bomba_pct", "tipo_celda"} <= leidos
    assert all(s["motivo"] for s in pub["solo_lectura"])
    assert not any(c["campo"] in leidos for c in pub["campos"]), "lo de solo lectura no se extrae"
    campos = {(c["tipo_producto"], c["campo"]) for c in pub["campos"]}
    assert {("bomba", "alimentacion"), ("tuberia", "clase_presion"), ("controlador", "voltaje_entrada_v"),
            ("tuberia", "separacion_emisores_m")} <= campos


def test_los_valores_del_glosario_llegan_a_los_valores_del_bot(carga_limpia):
    cats = {(c["tipo_producto"], c["campo"]): c for c in carga_limpia["publico"]["categorias"]}
    palabras = lambda t, c, v: {p for x in cats[(t, c)]["valores"] if x["valor"] == v for p in x["palabras"]}  # noqa: E731
    assert "Tauchpumpe" in palabras("bomba", "tipo_bomba", "sumergible")
    assert "yüzey pompası" in palabras("bomba", "tipo_bomba", "superficie")
    assert "Frequenzumrichter" in palabras("controlador", "tipo", "vfd")
    assert "滴灌带" in palabras("tuberia", "material", "cinta_goteo")
    assert "PVC-Rohr" in palabras("tuberia", "material", "pvc")


@pytest.mark.parametrize("texto,tipo,campo,esperado", [
    ("扬程: 40 米 流量 6 m3/h", "bomba", "carga_max_m", 40),
    ("Förderhöhe 40 m Förderstrom 6 m3/h", "bomba", "caudal_max_m3h", 6),
    ("Debi 6 m3/saat", "bomba", "caudal_max_m3h", 6),
    ("Hauteur manométrique 40 m", "bomba", "carga_max_m", 40),
    ("Tropferabstand 30 cm", "tuberia", "separacion_emisores_m", 0.3),
    ("espaciamiento entre goteros 0,3 m", "tuberia", "separacion_emisores_m", 0.3),
    ("Pressione di lavoro 1,5 bar", "tuberia", "presion_operacion_m", 15.3),
    ("Potencia: 550 Wp Tensión máx. (Voc) 49.6 V", "panel_solar", "voltaje_oc_v", 49.6),
])
def test_las_palabras_de_otros_idiomas_sirven_para_extraer(texto, tipo, campo, esperado):
    assert extraer_specs(texto, tipo)[campo] == pytest.approx(esperado, rel=0.01)


def test_la_ventana_mppt_se_lee_con_las_palabras_del_glosario():
    assert extraer_specs("MPPT voltage range 30-300 V", "controlador")["voltaje_entrada_v"] == "30-300 V"


# ── Las trampas de NOTAS.md, una por una ─────────────────────────────────

def test_trampa_presion_maxima_en_metros_es_la_carga_de_la_bomba():
    assert extraer_specs("PRESIÓN MÁXIMA 27.5 m", "bomba")["carga_max_m"] == 27.5


def test_trampa_corriente_continua_de_lorentz_es_corriente_sostenida_no_dc():
    assert "alimentacion" not in extraer_specs("Corriente continua máx. 6 A", "bomba")
    # El tipo sale del voltaje, no de esa línea.
    assert extraer_specs("Corriente continua máx. 6 A. Voltaje 30 - 300 V CC", "bomba")["alimentacion"] == "300 VDC"


@pytest.mark.parametrize("texto", ["VOLTAJE CD (60 - 380) VCD", "380 Vcc", "380 V CD", "Gleichstrom 380 V"])
def test_trampa_vcd_cd_y_cc_son_corriente_directa(texto):
    assert extraer_specs(texto, "bomba")["alimentacion"] == "380 VDC"


def test_trampa_poliducto_de_truper_es_electrico_no_riego():
    electrico = 'Poliducto rígido liso para instalaciones eléctricas, naranja 1/2" rollo 100 m'
    assert "material" not in extraer_specs(electrico, "tuberia")
    from app.scraping.extraccion_specs import material_de_tuberia
    assert material_de_tuberia(electrico) is None
    assert extraer_specs('Poliducto negro para riego 1/2" rollo 100 m', "tuberia")["material"] == "poliducto"


def test_trampa_ein_en_lugar_de_a_en_fichas_traducidas_a_maquina():
    assert extraer_specs("Strom bei Pmax: 12,5 Ein", "panel_solar")["corriente_mpp_a"] == 12.5
    assert extraer_specs("Impp: 12.5 A", "panel_solar")["corriente_mpp_a"] == 12.5


def test_trampa_h_con_horas_no_es_la_carga():
    assert "carga_max_m" not in extraer_specs("H: 8 h de sol", "bomba")
    assert extraer_specs("H: 40 m", "bomba")["carga_max_m"] == 40


def test_trampa_cv_de_una_razon_social_no_es_potencia():
    specs = extraer_specs("Hidráulica del Sureste, S.A. de C.V., bomba sumergible 1 HP", "bomba")
    assert specs["potencia_hp"] == 1.0


@pytest.mark.parametrize("texto,esperado", [
    ("Gotero Non-PC", False), ("Gotero autocompensado", True), ("非压力补偿滴灌管", False),
    ("Tropfschlauch druckkompensiert", True), ("damla basınç ayarsız", False), ("damla basınç ayarlı", True),
    ("pressure compensating dripline", True), ("gotero sin autocompensado", False), ("cinta de goteo", None),
])
def test_trampa_la_negacion_pegada_no_es_autocompensado(texto, esperado):
    assert d.es_autocompensado(texto) is esperado


# ── GET /api/catalogo/diccionario ────────────────────────────────────────

def test_la_ruta_del_diccionario_saca_los_sinonimos_de_todos_los_idiomas(app):
    from flask_jwt_extended import create_access_token, get_csrf_token
    tok = create_access_token(identity="1", additional_claims={"nivel": 100})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    r = c.get("/api/catalogo/diccionario")
    assert r.status_code == 200
    cuenta = {i: 0 for i in _IDIOMAS}
    for campo in r.get_json()["campos"]:
        for idioma, terminos in campo["sinonimos"].items():
            cuenta[idioma] = cuenta.get(idioma, 0) + len(terminos)
    print("términos por idioma en la respuesta:", cuenta)
    assert all(cuenta[i] >= 5 for i in _IDIOMAS) and sum(cuenta.values()) > 400, cuenta  # es-ES solo trae unos 16
    assert {"carga_max_m", "alimentacion", "presion_operacion_m"} <= {x["campo"] for x in r.get_json()["campos"]
                                                                          if any(x["sinonimos"].values())}
