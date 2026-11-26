"""Formas aprendidas: el bot aprende de las correcciones y una persona las revisa."""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token

from app import db, tasks
from app.audit.models import Auditoria
from app.catalogo import formas
from app.catalogo.models import FormaAprendida, ProductoCandidato

PREFIJO = "https://formas-prueba-"
CAMPO = "campo_prueba_formas"


@pytest.fixture(autouse=True)
def limpio(app):
    def borrar():
        db.session.rollback()
        FormaAprendida.query.filter(FormaAprendida.campo.like("campo_prueba_formas%")).delete(synchronize_session=False)
        ProductoCandidato.query.filter(ProductoCandidato.url.like(PREFIJO + "%")).delete(synchronize_session=False)
        db.session.commit()
        formas.limpiar_cache()
    borrar()
    yield
    borrar()


@pytest.fixture
def investigador(app):
    tok = create_access_token(identity="1", additional_claims={"nivel": 100})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c


def _forma(forma="caudal maximo", clase="etiqueta", campo=CAMPO, tipo="bomba", **kw):
    return {"clase": clase, "campo": campo, "tipo_producto": tipo, "forma": forma,
            "factor": kw.get("factor"), "ejemplo": kw.get("ejemplo", "Caudal maximo: 3.5")}


def _candidato(n=1):
    c = ProductoCandidato(tipo_producto="bomba", url=f"{PREFIJO}{n}.example/p", marca="M", modelo=f"MOD-{n}-X")
    db.session.add(c)
    db.session.commit()
    return c


# ── Saneo ────────────────────────────────────────────────────────────────

def test_sanear_acepta_una_forma_buena_y_limpia_el_texto():
    f = formas.sanear({"clase": "unidad", "campo": "x", "forma": "  gal/\nmin \x00", "factor": "0.2271",
                       "ejemplo": "tab\tulado"}, "bomba", "otro")
    assert f == {"tipo_producto": "bomba", "campo": "x", "clase": "unidad", "forma": "gal/ min",
                 "factor": 0.2271, "ejemplo": "tab ulado"}


def test_sanear_usa_el_campo_cambiado_si_la_forma_no_trae_campo():
    assert formas.sanear({"clase": "etiqueta", "forma": "altura"}, "bomba", "carga_max_m")["campo"] == "carga_max_m"


@pytest.mark.parametrize("mala", [
    None, "texto", {}, {"clase": "otra", "forma": "x"}, {"clase": "etiqueta"}, {"clase": "etiqueta", "forma": 7},
    {"clase": "etiqueta", "forma": "   "}, {"clase": "etiqueta", "forma": "x" * 201},
    {"clase": "unidad", "forma": "x", "factor": "abc"}, {"clase": "unidad", "forma": "x", "factor": 0},
    {"clase": "unidad", "forma": "x", "factor": float("inf")}, {"clase": "unidad", "forma": "x", "factor": 1e15},
    {"clase": "unidad", "forma": "x", "factor": float("nan")},
])
def test_sanear_descarta_lo_que_no_sirve(mala):
    assert formas.sanear(mala, "bomba", "campo") is None


def test_sanear_recorta_el_ejemplo_a_300():
    assert len(formas.sanear({"clase": "etiqueta", "forma": "x", "ejemplo": "e" * 900}, "bomba", "c")["ejemplo"]) == 300


# ── Guardar y sumar ──────────────────────────────────────────────────────

def test_guardar_crea_en_estado_aprendida_y_la_segunda_vez_suma_veces(app):
    c = _candidato()
    assert formas.guardar([_forma()], candidato_id=c.id, usuario_id=1, dominio="tienda.example") == 1
    db.session.commit()
    f = FormaAprendida.query.filter_by(campo=CAMPO).one()
    assert (f.estado, f.veces, f.candidato_id, f.usuario_id, f.dominio) == ("aprendida", 1, c.id, 1, "tienda.example")
    formas.guardar([_forma()], candidato_id=c.id, usuario_id=2, dominio="otra.example")
    db.session.commit()
    db.session.refresh(f)
    assert f.veces == 2 and f.usuario_id == 1, "la primera sigue siendo la dueña"
    assert FormaAprendida.query.filter_by(campo=CAMPO).count() == 1


def test_unica_por_tipo_campo_clase_y_forma(app):
    formas.guardar([_forma(), _forma(clase="unidad"), _forma(tipo="panel_solar"), _forma(campo=CAMPO + "2"),
                    _forma(forma="otra")], candidato_id=None, usuario_id=None, dominio=None)
    db.session.commit()
    assert FormaAprendida.query.filter(FormaAprendida.campo.like(CAMPO + "%")).count() == 5
    db.session.add(FormaAprendida(tipo_producto="bomba", campo=CAMPO, clase="etiqueta", forma="caudal maximo"))
    with pytest.raises(Exception):
        db.session.commit()
    db.session.rollback()


def test_la_base_rechaza_clase_y_estado_fuera_de_lista(app):
    for kw in ({"clase": "rara"}, {"estado": "rara"}):
        db.session.add(FormaAprendida(**{"tipo_producto": "bomba", "campo": CAMPO, "clase": "etiqueta",
                                         "forma": "x", **kw}))
        with pytest.raises(Exception):
            db.session.commit()
        db.session.rollback()


# ── La tarea aprender_de_correccion ──────────────────────────────────────

@pytest.fixture
def pagina(monkeypatch):
    p = {"texto": "Caudal maximo: 3.5 m3/h. Altura 40 m"}
    monkeypatch.setattr("app.tasks._texto_de_pagina", lambda url: p["texto"])
    return p


def _doble(monkeypatch, fn):
    monkeypatch.setattr("app.scraping.extraccion_specs.aprender_de_texto", fn, raising=False)


def test_la_tarea_lee_la_pagina_llama_al_extractor_por_campo_y_guarda(app, pagina, monkeypatch):
    c = _candidato()
    llamadas = []

    def aprender(texto, tipo, campo, valor):
        llamadas.append((texto, tipo, campo, valor))
        return [{"clase": "etiqueta", "campo": campo, "tipo_producto": tipo, "forma": "caudal maximo",
                 "factor": None, "ejemplo": "Caudal maximo: 3.5"}]
    _doble(monkeypatch, aprender)

    r = tasks.aprender_de_correccion(c.id, {CAMPO: 3.5, CAMPO + "_b": "40"}, 7)

    assert r == {"estado": "listo", "formas": 2}
    assert [(x[1], x[2], x[3]) for x in llamadas] == [("bomba", CAMPO, 3.5), ("bomba", CAMPO + "_b", "40")]
    assert llamadas[0][0].startswith("Caudal maximo")
    f = FormaAprendida.query.filter_by(campo=CAMPO).one()
    assert (f.usuario_id, f.candidato_id, f.dominio, f.estado) == (7, c.id, "formas-prueba-1.example", "aprendida")


def test_corregir_dos_veces_lo_mismo_suma_veces(app, pagina, monkeypatch):
    c = _candidato()
    _doble(monkeypatch, lambda t, tipo, campo, v: [{"clase": "unidad", "forma": "gpm", "factor": 0.2271}])
    tasks.aprender_de_correccion(c.id, {CAMPO: 5})
    tasks.aprender_de_correccion(c.id, {CAMPO: 6})
    assert FormaAprendida.query.filter_by(campo=CAMPO).one().veces == 2


def test_un_campo_que_revienta_no_tumba_a_los_demas(app, pagina, monkeypatch):
    c = _candidato()

    def aprender(t, tipo, campo, v):
        if campo.endswith("_malo"):
            raise ValueError("raro")
        return [{"clase": "etiqueta", "forma": "altura"}]
    _doble(monkeypatch, aprender)
    r = tasks.aprender_de_correccion(c.id, {CAMPO + "_malo": 1, CAMPO: 2})
    assert r["formas"] == 1 and FormaAprendida.query.filter_by(campo=CAMPO).count() == 1


def test_formas_basura_del_extractor_no_se_guardan_y_hay_tope_por_campo(app, pagina, monkeypatch):
    c = _candidato()
    _doble(monkeypatch, lambda t, tipo, campo, v: [None, {"clase": "x"}, {"clase": "etiqueta", "forma": "y" * 500}]
           + [{"clase": "etiqueta", "forma": f"f{i}"} for i in range(40)])
    tasks.aprender_de_correccion(c.id, {CAMPO: 1})
    assert FormaAprendida.query.filter_by(campo=CAMPO).count() == formas.MAX_FORMAS_POR_CAMPO


def test_sin_pagina_sin_candidato_o_sin_cambios_no_hace_nada(app, pagina, monkeypatch):
    c = _candidato()
    _doble(monkeypatch, lambda *a: pytest.fail("no debía llamarse"))
    pagina["texto"] = None
    assert tasks.aprender_de_correccion(c.id, {CAMPO: 1})["estado"] == "sin_pagina"
    pagina["texto"] = "hola"
    assert tasks.aprender_de_correccion(99999999, {CAMPO: 1})["estado"] == "nada_que_hacer"
    assert tasks.aprender_de_correccion(c.id, {})["estado"] == "nada_que_hacer"


def test_si_el_extractor_aun_no_sabe_aprender_la_tarea_no_revienta(app, pagina, monkeypatch):
    import app.scraping.extraccion_specs as m
    monkeypatch.delattr(m, "aprender_de_texto", raising=False)
    c = _candidato()
    assert tasks.aprender_de_correccion(c.id, {CAMPO: 1})["estado"] == "sin_extractor"


def test_la_pagina_se_lee_con_el_cliente_que_respeta_robots(app, monkeypatch):
    """`_texto_de_pagina` usa `obtener_html` de scraping.cliente (robots, pausa)."""
    vistos = []
    monkeypatch.setattr("app.scraping.cliente.obtener_html", lambda u: vistos.append(u) or ("<p>Hola mundo</p>", None))
    assert tasks._texto_de_pagina("https://x.example/p") == "Hola mundo" and vistos == ["https://x.example/p"]


# ── El bot usa las no rechazadas ─────────────────────────────────────────

def test_formas_para_excluye_rechazadas_y_filtra_por_tipo(app):
    for forma, estado, tipo in (("a", "aprendida", "bomba"), ("b", "aprobada", "bomba"),
                                ("c", "rechazada", "bomba"), ("d", "aprendida", "panel_solar")):
        db.session.add(FormaAprendida(tipo_producto=tipo, campo=CAMPO, clase="etiqueta", forma=forma, estado=estado))
    db.session.commit()
    mias = [f["forma"] for f in formas.formas_para("bomba") if f["campo"] == CAMPO]
    assert mias == ["a", "b"]
    assert set(formas.formas_para("bomba")[0]) == {"clase", "campo", "tipo_producto", "forma", "factor", "ejemplo"}


def test_formas_para_tiene_cache_corta_y_se_limpia_al_revisar(app, investigador):
    f = FormaAprendida(tipo_producto="bomba", campo=CAMPO, clase="etiqueta", forma="a")
    db.session.add(f)
    db.session.commit()
    assert [x["forma"] for x in formas.formas_para("bomba") if x["campo"] == CAMPO] == ["a"]
    FormaAprendida.query.filter_by(id=f.id).update({"estado": "rechazada"})
    db.session.commit()
    assert [x for x in formas.formas_para("bomba") if x["campo"] == CAMPO], "sigue en caché"
    formas.limpiar_cache()
    assert not [x for x in formas.formas_para("bomba") if x["campo"] == CAMPO]


def test_la_busqueda_pasa_las_aprendidas_a_buscar_candidatos(app, monkeypatch):
    db.session.add(FormaAprendida(tipo_producto="bomba", campo=CAMPO, clase="etiqueta", forma="a"))
    db.session.add(FormaAprendida(tipo_producto="bomba", campo=CAMPO, clase="etiqueta", forma="r", estado="rechazada"))
    db.session.commit()
    recibido = {}

    def buscar(tipo, bitacora=None, segundos_max=None, aprendidas=None, **kw):
        recibido["aprendidas"] = aprendidas
        return iter(())
    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_candidatos", buscar)
    tasks._descubrir_candidatos_nuevos(["bomba"])
    assert [f["forma"] for f in recibido["aprendidas"] if f["campo"] == CAMPO] == ["a"]


def test_la_busqueda_no_rompe_si_buscar_candidatos_no_declara_aprendidas(app, monkeypatch):
    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_candidatos",
                        lambda tipo, bitacora=None, segundos_max=None, **kw: iter(()))
    assert tasks._descubrir_candidatos_nuevos(["bomba"])["nuevos"] == 0
    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_candidatos",
                        lambda tipo, bitacora=None, segundos_max=None: iter(()))
    assert tasks._descubrir_candidatos_nuevos(["bomba"])["nuevos"] == 0


# ── «Guardar corrección» encola el aprendizaje ───────────────────────────

@pytest.fixture
def aprendizajes(monkeypatch):
    cola = []
    monkeypatch.setattr(tasks.aprender_de_correccion, "delay", lambda *a: cola.append(a))
    return cola


def test_guardar_correccion_encola_solo_lo_que_cambio(app, investigador, aprendizajes):
    c = _candidato()
    c.specs_detectadas = {"potencia_hp": 1.0, "carga_max_m": 30}
    c.precio_mxn = 1000
    db.session.commit()
    r = investigador.patch(f"/api/catalogo/candidatos/{c.id}", json={
        "marca": "M", "modelo": "NUEVO-9", "precio_mxn": 1000,
        "specs_detectadas": {"potencia_hp": 1, "carga_max_m": 45, "caudal_max_m3h": "3.5", "basura": {"a": 1}, "ok": True},
    })
    assert r.status_code == 200
    assert aprendizajes == [(c.id, {"modelo": "NUEVO-9", "carga_max_m": 45, "caudal_max_m3h": "3.5"}, 1)]


def test_guardar_sin_cambios_reales_no_encola(app, investigador, aprendizajes):
    c = _candidato()
    r = investigador.patch(f"/api/catalogo/candidatos/{c.id}", json={"nota_revision": "ok", "marca": "M"})
    assert r.status_code == 200 and aprendizajes == []


def test_si_no_hay_broker_la_correccion_se_guarda_igual(app, investigador, monkeypatch):
    def roto(*a):
        raise OSError("sin redis")
    monkeypatch.setattr(tasks.aprender_de_correccion, "delay", roto)
    c = _candidato()
    r = investigador.patch(f"/api/catalogo/candidatos/{c.id}", json={"modelo": "OTRO-1"})
    assert r.status_code == 200
    db.session.refresh(c)
    assert c.modelo == "OTRO-1"


# ── Las rutas ────────────────────────────────────────────────────────────

def _sembrar():
    for i, (estado, tipo, veces) in enumerate([("aprendida", "bomba", 3), ("aprobada", "bomba", 9),
                                                ("rechazada", "panel_solar", 1), ("aprendida", "panel_solar", 5)]):
        db.session.add(FormaAprendida(tipo_producto=tipo, campo=CAMPO, clase="etiqueta", forma=f"f{i}",
                                      estado=estado, veces=veces, ejemplo="ej"))
    db.session.add(FormaAprendida(tipo_producto="bomba", campo=CAMPO + "_otro", clase="unidad", forma="gpm", factor=0.2271))
    db.session.commit()


def test_listar_filtra_pagina_y_ordena_por_veces(app, investigador):
    _sembrar()
    r = investigador.get(f"/api/catalogo/formas-aprendidas?campo={CAMPO}").get_json()
    assert [f["forma"] for f in r["items"]] == ["f1", "f3", "f0", "f2"] and r["total"] == 4
    assert investigador.get(f"/api/catalogo/formas-aprendidas?campo={CAMPO}&estado=aprendida&tipo=bomba").get_json()["items"][0]["forma"] == "f0"
    p = investigador.get(f"/api/catalogo/formas-aprendidas?campo={CAMPO}&pagina=2&por_pagina=3").get_json()
    assert [f["forma"] for f in p["items"]] == ["f2"] and p["total"] == 4 and p["meta"]["paginas"] == 2


def test_listar_rechaza_filtros_fuera_de_lista(app, investigador):
    assert investigador.get("/api/catalogo/formas-aprendidas?estado=rara").status_code == 400
    assert investigador.get("/api/catalogo/formas-aprendidas?tipo=rara").status_code == 400
    assert investigador.get("/api/catalogo/formas-aprendidas?campo=' OR 1=1 --").get_json()["items"] == []


def test_revisar_aprueba_rechaza_deja_auditoria_y_limpia_la_cache(app, investigador):
    f = FormaAprendida(tipo_producto="bomba", campo=CAMPO, clase="etiqueta", forma="a")
    db.session.add(f)
    db.session.commit()
    # Auditorías viejas de otra forma con este mismo id (la secuencia se reinicia al migrar).
    Auditoria.query.filter_by(accion="CATALOGO_FORMA_REVISAR", registro_id=str(f.id)).delete()
    db.session.commit()
    assert [x for x in formas.formas_para("bomba") if x["campo"] == CAMPO]

    r = investigador.patch(f"/api/catalogo/formas-aprendidas/{f.id}", json={"estado": "rechazada"})
    assert r.status_code == 200 and r.get_json()["forma"]["estado"] == "rechazada"
    db.session.refresh(f)
    assert f.estado == "rechazada" and f.revisada_por == 1 and f.revisada_en is not None
    assert not [x for x in formas.formas_para("bomba") if x["campo"] == CAMPO], "el bot deja de usarla al momento"
    a = Auditoria.query.filter_by(accion="CATALOGO_FORMA_REVISAR", registro_id=str(f.id)).one()
    assert a.tabla_afectada == "catalogo.forma_aprendida" and a.usuario_id == 1

    assert investigador.patch(f"/api/catalogo/formas-aprendidas/{f.id}", json={"estado": "aprobada"}).status_code == 200
    db.session.refresh(f)
    assert f.estado == "aprobada"


def test_revisar_valida_el_estado_y_la_existencia(app, investigador):
    f = FormaAprendida(tipo_producto="bomba", campo=CAMPO, clase="etiqueta", forma="a")
    db.session.add(f)
    db.session.commit()
    for malo in ({}, {"estado": "aprendida"}, {"estado": "x"}, {"estado": None}, {"estado": ["aprobada"]}):
        assert investigador.patch(f"/api/catalogo/formas-aprendidas/{f.id}", json=malo).status_code == 400
    assert investigador.patch("/api/catalogo/formas-aprendidas/99999999", json={"estado": "aprobada"}).status_code == 404
    db.session.refresh(f)
    assert f.estado == "aprendida"


def test_las_rutas_de_formas_y_diccionario_piden_investigador(app):
    for metodo, url in (("get", "/api/catalogo/formas-aprendidas"), ("patch", "/api/catalogo/formas-aprendidas/1"),
                        ("get", "/api/catalogo/diccionario")):
        assert getattr(app.test_client(), metodo)(url).status_code in (401, 422)
        tok = create_access_token(identity="1", additional_claims={"nivel": 1})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        assert getattr(c, metodo)(url).status_code in (401, 403), url


# ── El diccionario ───────────────────────────────────────────────────────

_PUBLICO = {"idiomas": ["es"], "categorias": [], "patrones": [], "reglas": [],
            "magnitudes": [{"clave": "caudal", "nombre": "Caudal", "unidad_base": "m3/h", "descripcion": "d",
                            "unidades": [{"descripcion": "litros por minuto", "factor": 0.06, "grafias": ["l/min", "lpm"]}]}],
            "campos": [{"tipo_producto": "bomba", "campo": "caudal_max_m3h", "magnitud": "caudal",
                        "etiquetas": [{"terminos": {"es": ["caudal maximo"], "en": ["max flow"]}},
                                      {"terminos": {"es": ["gasto"]}}]}]}


def test_diccionario_sigue_el_contrato_del_cliente(app, investigador, monkeypatch):
    monkeypatch.setattr("app.scraping.extraccion_specs.diccionario_publico", lambda: _PUBLICO, raising=False)
    _sembrar()
    r = investigador.get("/api/catalogo/diccionario").get_json()
    assert r["magnitudes"] == {"caudal": {"canonica": "m3/h", "nombre": "Caudal",
                                          "unidades": [{"grafias": ["l/min", "lpm"], "factor": 0.06}]}}
    assert r["diccionario"] == {"idiomas": ["es"], "categorias": [], "patrones": [], "reglas": []}
    mias = [f for f in r["aprendidas"] if f["campo"].startswith(CAMPO)]
    assert {(f["forma"], f["origen"]) for f in mias} == {("f0", "bot"), ("f1", "persona"), ("f3", "bot"), ("gpm", "bot")}
    assert all(f["estado"] != "rechazada" for f in r["aprendidas"])
    assert all({"tipo_producto", "campo", "magnitud", "unidad", "usa_el_calculo", "indispensable", "para",
                "sinonimos"} <= set(c) for c in r["campos"])
    c = next(c for c in r["campos"] if (c["tipo_producto"], c["campo"]) == ("bomba", "caudal_max_m3h"))
    assert (c["unidad"], c["magnitud"], c["usa_el_calculo"]) == ("m3/h", "caudal", True)
    assert c["sinonimos"] == {"es": ["caudal maximo", "gasto"], "en": ["max flow"]}
    sin = next(c for c in r["campos"] if (c["tipo_producto"], c["campo"]) == ("bomba", "tipo_bomba"))
    assert sin["magnitud"] is None and sin["sinonimos"] == {}


def test_diccionario_sin_la_funcion_del_extractor_sigue_respondiendo(app, investigador, monkeypatch):
    import app.scraping.extraccion_specs as m
    import app.scraping.diccionario as d
    monkeypatch.delattr(m, "diccionario_publico", raising=False)
    monkeypatch.delattr(d, "diccionario_publico", raising=False)
    r = investigador.get("/api/catalogo/diccionario")
    j = r.get_json()
    assert r.status_code == 200 and j["diccionario"] == {} and j["magnitudes"] == {}


def test_campos_del_motor_salen_con_unidad_y_para_que_sirven(app):
    from app.catalogo.campos import campos_del_catalogo
    por = {(c["tipo_producto"], c["campo"]): c for c in campos_del_catalogo()}
    assert {t for t, _ in por} == {"bomba", "panel_solar", "controlador", "tuberia"}
    carga = por["bomba", "carga_max_m"]
    assert (carga["usa_el_calculo"], carga["unidad"]) == (True, "m")
    assert carga["indispensable"].startswith("sí") and "carga" in carga["para"]
    assert por["bomba", "potencia_hp"]["usa_el_calculo"] is False
    assert por["panel_solar", "ancho_mm"]["indispensable"] == "sí para la estructura"
    assert por["controlador", "voltaje_entrada_v"]["usa_el_calculo"] is True
    d = por["tuberia", "diametro_interior_mm"]
    assert (d["unidad"], d["aplica"]) == ("mm", ["pvc", "pead", "poliducto"])
    assert por["tuberia", "alcance_m"]["aplica"] == ["aspersor"]
    assert por["tuberia", "diametro_nominal_pulg"]["usa_el_calculo"] is False
    assert "aplica" not in por["bomba", "carga_max_m"], "solo la tubería distingue materiales"
    assert not [k for k in por if k[1] in ("id", "created_at", "deleted_at", "proveedor_url")]


def test_un_campo_que_el_mapa_no_declara_sale_sin_definir_no_inventado(app):
    from app.catalogo.campos import campos_del_catalogo
    sin = next(c for c in campos_del_catalogo() if (c["tipo_producto"], c["campo"]) == ("bomba", "clave"))
    assert (sin["usa_el_calculo"], sin["unidad"], sin["indispensable"], sin["para"]) == (None,) * 4


def test_el_hueco_del_motor_se_refleja_en_el_diccionario(app, monkeypatch):
    from app.catalogo import campos as m
    monkeypatch.setattr(m, "CAMPOS_DEL_MOTOR", {"bomba": {"caudal_max_m3h": {"usa_el_calculo": True, "unidad": "m3/h"},
                                                          "garantia_anios": {"usa_el_calculo": False, "unidad": "años"}}})
    por = {(c["tipo_producto"], c["campo"]): c for c in m.campos_del_catalogo()}
    assert (por["bomba", "caudal_max_m3h"]["usa_el_calculo"], por["bomba", "caudal_max_m3h"]["unidad"]) == (True, "m3/h")
    assert por["bomba", "garantia_anios"]["usa_el_calculo"] is False
    assert por["bomba", "carga_max_m"]["usa_el_calculo"] is None  # fuera del mapa de prueba


def test_todo_lo_declarado_del_motor_existe_como_columna_y_tiene_forma_valida():
    """Guarda del hueco: cuando se llene CAMPOS_DEL_MOTOR, un campo mal escrito
    o un valor que no sea (bool, str) rompe aquí y no en silencio."""
    from app.catalogo import campos as m
    modelos = m._modelos()
    for tipo, declarados in m.CAMPOS_DEL_MOTOR.items():
        assert tipo in modelos
        for campo, d in declarados.items():
            assert campo in modelos[tipo].__table__.columns, (tipo, campo)
            assert isinstance(d["usa_el_calculo"], bool) and isinstance(d["unidad"], (str, type(None))), (tipo, campo)
            assert isinstance(d["indispensable"], (bool, str)) and isinstance(d["para"], str) and d["para"], (tipo, campo)
            assert "aplica" not in d or tipo == "tuberia", (tipo, campo)
