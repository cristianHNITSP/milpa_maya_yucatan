"""Aviso de «posible duplicado» en la revisión de candidatos (Anexo IV de IA)."""
from types import SimpleNamespace as P

import pytest
from flask_jwt_extended import create_access_token, get_csrf_token

from app.catalogo.duplicados import posibles_duplicados


def _cand(i, marca, modelo, tipo="bomba"):
    return P(id=i, marca=marca, modelo=modelo, tipo_producto=tipo)


def _prod(i, marca, modelo):
    return P(id=i, marca=marca, modelo=modelo)


CATALOGO = [_prod(10, "Grundfos", "SQFlex 3A-10"), _prod(11, "Lorentz", "PS2-150 HR-07"),
            _prod(12, "Shurflo", "9300")]


def test_mismo_nombre_escrito_distinto_es_duplicado():
    r = posibles_duplicados([_cand(1, "GRUNDFOS", "SQFlex 3A-10 bomba solar")], {"bomba": CATALOGO})
    assert r[1]["id"] == 10 and r[1]["marca"] == "Grundfos" and r[1]["coseno"] >= 0.95


def test_producto_de_otro_tipo_no_cuenta():
    assert posibles_duplicados([_cand(1, "Grundfos", "SQFlex 3A-10")], {"panel_solar": CATALOGO}) == {}


def test_sin_productos_del_tipo_nada():
    assert posibles_duplicados([_cand(1, "Grundfos", "SQFlex 3A-10")], {}) == {}


def test_nombre_distinto_no_avisa():
    assert posibles_duplicados([_cand(1, "Otra", "Cosa Distinta X")], {"bomba": CATALOGO}) == {}


def test_umbral_se_respeta():
    c = [_cand(1, "Grundfos", "SQFlex 9300")]
    assert posibles_duplicados(c, {"bomba": CATALOGO}, umbral=0.999) == {}
    assert 1 in posibles_duplicados(c, {"bomba": CATALOGO}, umbral=0.5)


@pytest.fixture
def cliente(app):
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


def test_endpoint_trae_posible_duplicado(app, cliente):
    from datetime import datetime, timezone
    from app import db
    from app.catalogo.models import Bomba, ProductoCandidato
    with app.app_context():
        b = Bomba.query.filter(Bomba.deleted_at.is_(None), Bomba.activo.is_(True)).first()
        if b is None:
            pytest.skip("sin bombas activas en la BD de pruebas")
        cand = ProductoCandidato(
            tipo_producto="bomba", url="https://ejemplo.mx/dup-test", marca=b.marca,
            modelo=b.modelo, tienda="Ejemplo MX", precio_mxn=1.0, estado="pendiente",
            encontrado_en=datetime.now(timezone.utc))
        db.session.add(cand)
        db.session.commit()
        cid, bid = cand.id, b.id
        try:
            r = cliente.get("/api/catalogo/candidatos?estado=pendiente&tipo_producto=bomba&pagina=1")
            fila = next(c for c in r.get_json()["candidatos"] if c["id"] == cid)
            assert fila["posible_duplicado"]["id"] == bid
            assert fila["posible_duplicado"]["coseno"] >= 0.95
        finally:
            db.session.delete(db.session.get(ProductoCandidato, cid))
            db.session.commit()
