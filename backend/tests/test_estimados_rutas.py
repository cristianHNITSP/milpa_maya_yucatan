"""POST /estimar y guardar/editar/aprobar con `estimados`."""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token

from app import db
from app.catalogo.models import ProductoCandidato, Tuberia

PRE = "prueba-estimados-"


@pytest.fixture
def cliente(app):
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


@pytest.fixture
def limpio(app):
    def borrar():
        db.session.rollback()
        ProductoCandidato.query.filter(ProductoCandidato.url.like("https://" + PRE + "%")).delete(synchronize_session=False)
        Tuberia.query.filter(Tuberia.modelo.like(PRE + "%")).delete(synchronize_session=False)
        db.session.commit()
    borrar()
    yield
    borrar()


EST = {"alcance_m": {"valor": 12.5, "metodo": "mediana de 4 aspersores del catálogo", "n": 4},
       "presion_operacion_m": {"valor": 20, "metodo": "mediana de 4 aspersores del catálogo", "n": 4}}


def _asp(modelo, **extra):
    return {"modelo": PRE + modelo, "material": "aspersor", "diametro_interior_mm": 10, **extra}


def test_estimar_no_escribe_y_devuelve_forma(cliente, limpio, app):
    with app.app_context():
        for i in range(3):
            db.session.add(Tuberia(modelo=f"{PRE}v{i}", material="aspersor", diametro_interior_mm=10,
                                   alcance_m=10 + i, presion_operacion_m=20, caudal_lph=500))
        db.session.commit()
        n = Tuberia.query.count()
    r = cliente.post("/api/catalogo/estimar", json={"tipo_producto": "tuberia", "datos": {"material": "aspersor"}})
    assert r.status_code == 200
    e = r.get_json()["estimados"]
    assert set(e["alcance_m"]) == {"valor", "metodo", "n"}
    with app.app_context():
        assert Tuberia.query.count() == n
    assert cliente.post("/api/catalogo/estimar", json={"tipo_producto": "x", "datos": {}}).status_code == 400


def test_alta_con_estimados_pone_por_en_y_escribe_la_columna(cliente, limpio, app):
    r = cliente.post("/api/catalogo/tuberias", json=_asp("alta", estimados=EST))
    assert r.status_code == 201, r.get_json()
    t = r.get_json()["tuberia"]
    assert t["alcance_m"] == 12.5 and t["presion_operacion_m"] == 20
    assert t["estimados"]["alcance_m"]["por"] == 1 and t["estimados"]["alcance_m"]["en"]
    assert t["estimados"]["alcance_m"]["n"] == 4


def test_campo_que_no_existe_se_rechaza(cliente, limpio):
    r = cliente.post("/api/catalogo/tuberias", json=_asp("raro", estimados={"inventado": {"valor": 1, "metodo": "x"}}))
    assert r.status_code == 400


def test_editar_un_campo_sin_estimado_lo_quita_de_estimados(cliente, limpio):
    tid = cliente.post("/api/catalogo/tuberias", json=_asp("edita", estimados=EST)).get_json()["tuberia"]["id"]
    r = cliente.patch(f"/api/catalogo/tuberias/{tid}", json={"alcance_m": 15})
    t = r.get_json()["tuberia"]
    assert t["alcance_m"] == 15
    assert set(t["estimados"]) == {"presion_operacion_m"}
    # editar otro campo no toca los estimados que quedan
    t = cliente.patch(f"/api/catalogo/tuberias/{tid}", json={"marca": "X"}).get_json()["tuberia"]
    assert set(t["estimados"]) == {"presion_operacion_m"}


def test_aprobar_pasa_los_estimados_del_candidato_al_producto(cliente, limpio, app):
    with app.app_context():
        c = ProductoCandidato(tipo_producto="tuberia", marca="M", modelo=PRE + "cand", titulo_pagina="t",
                              tienda="t.es", url="https://" + PRE + "1.example/p", precio_mxn=100,
                              estimados={k: {**v, "por": 1, "en": "2026-01-01T00:00:00+00:00"} for k, v in EST.items()})
        db.session.add(c)
        db.session.commit()
        cid = c.id
    r = cliente.post(f"/api/catalogo/candidatos/{cid}/aprobar", json={
        "modo": "nuevo", "datos": _asp("aprobado", alcance_m=12.5, presion_operacion_m=18)})
    assert r.status_code == 200, r.get_json()
    p = r.get_json()["producto"]
    # alcance sigue siendo el estimado; la presion la cambio el tecnico: ya es real
    assert set(p["estimados"]) == {"alcance_m"}
    assert p["estimados"]["alcance_m"]["metodo"].startswith("mediana")


def test_aprobar_con_estimados_en_el_cuerpo(cliente, limpio, app):
    with app.app_context():
        c = ProductoCandidato(tipo_producto="tuberia", marca="M", modelo=PRE + "cand2", titulo_pagina="t",
                              tienda="t.es", url="https://" + PRE + "2.example/p", precio_mxn=100)
        db.session.add(c)
        db.session.commit()
        cid = c.id
    r = cliente.post(f"/api/catalogo/candidatos/{cid}/aprobar", json={
        "modo": "nuevo", "datos": _asp("aprobado2"), "estimados": EST})
    assert r.status_code == 200, r.get_json()
    p = r.get_json()["producto"]
    assert p["alcance_m"] == 12.5 and p["estimados"]["alcance_m"]["por"] == 1


def test_editar_candidato_guarda_estimados_como_specs(cliente, limpio, app):
    with app.app_context():
        c = ProductoCandidato(tipo_producto="tuberia", marca="M", modelo=PRE + "cand3", titulo_pagina="t",
                              tienda="t.es", url="https://" + PRE + "3.example/p", precio_mxn=100)
        db.session.add(c)
        db.session.commit()
        cid = c.id
    r = cliente.patch(f"/api/catalogo/candidatos/{cid}", json={"estimados": EST})
    assert r.status_code == 200, r.get_json()
    c = r.get_json()["candidato"]
    assert c["specs_detectadas"]["alcance_m"] == 12.5 and "alcance_m" in c["estimados"]
    c = cliente.patch(f"/api/catalogo/candidatos/{cid}", json={"specs_detectadas": {"alcance_m": 9}}).get_json()["candidato"]
    assert "alcance_m" not in c["estimados"] and "presion_operacion_m" in c["estimados"]
