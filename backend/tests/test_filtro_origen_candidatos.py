"""El filtro `origen` de la cola de Candidatos: península, fuera de ella y extranjero.

`en_peninsula=1` sigue valiendo como sinónimo de `origen=peninsula`.
"""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token


@pytest.fixture
def investigador(app):
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


@pytest.fixture
def sembrados(app):
    """Cuatro pendientes (los más recientes, así salen en la primera página)."""
    from app import db
    from app.catalogo.models import ProductoCandidato
    datos = {
        "peninsula": dict(en_peninsula=True),
        "fuera": dict(en_peninsula=False, pais_origen="MX", moneda="MXN"),
        "extranjero_pais": dict(en_peninsula=False, pais_origen="US"),
        "extranjero_moneda": dict(en_peninsula=False, moneda="USD"),
    }
    with app.app_context():
        filas = {}
        for k, extra in datos.items():
            c = ProductoCandidato(tipo_producto="bomba", url=f"https://origen-prueba.example/{k}",
                                  marca="PRUEBA-ORIGEN", modelo=k, tienda="Prueba", estado="pendiente", **extra)
            db.session.add(c)
            filas[k] = c
        db.session.commit()
        ids = {k: c.id for k, c in filas.items()}
        yield ids
        for i in ids.values():
            f = db.session.get(ProductoCandidato, i)
            if f is not None:
                db.session.delete(f)
        db.session.commit()


def _ids(cliente, consulta):
    r = cliente.get(f"/api/catalogo/candidatos?por_pagina=50&{consulta}")
    assert r.status_code == 200
    return {c["id"] for c in r.get_json()["candidatos"]}


def test_peninsula(investigador, sembrados):
    ids = _ids(investigador, "origen=peninsula")
    assert sembrados["peninsula"] in ids
    assert not ids & {sembrados["fuera"], sembrados["extranjero_pais"], sembrados["extranjero_moneda"]}


def test_en_peninsula_es_sinonimo(investigador, sembrados):
    assert _ids(investigador, "en_peninsula=1") == _ids(investigador, "origen=peninsula")


def test_fuera_de_la_peninsula(investigador, sembrados):
    ids = _ids(investigador, "origen=fuera")
    assert {sembrados["fuera"], sembrados["extranjero_pais"], sembrados["extranjero_moneda"]} <= ids
    assert sembrados["peninsula"] not in ids


def test_extranjero_por_pais_o_por_moneda(investigador, sembrados):
    ids = _ids(investigador, "origen=extranjero")
    assert {sembrados["extranjero_pais"], sembrados["extranjero_moneda"]} <= ids
    assert not ids & {sembrados["peninsula"], sembrados["fuera"]}


def test_sin_origen_trae_todos(investigador, sembrados):
    assert set(sembrados.values()) <= _ids(investigador, "")
