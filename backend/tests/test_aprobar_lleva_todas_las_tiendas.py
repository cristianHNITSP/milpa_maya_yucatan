"""Aprobar un candidato lleva al producto TODAS sus tiendas activas, no
solo la de origen.

Comprobado en producción: el candidato #84 tenía 6 tiendas encontradas
con "Buscar más tiendas" (tres con precio) y el controlador aprobado
quedó con UN enlace, el PDF de origen sin precio. Reportado: "solo me
salía una fuente".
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
def candidato_con_tiendas(app):
    from app import db
    from app.catalogo.models import ProductoCandidato, PanelSolar, EnlaceProducto
    with app.app_context():
        c = ProductoCandidato(
            tipo_producto="panel_solar", url="https://origen.mx/ficha.pdf",
            marca="PRUEBA", modelo="TIENDAS-3", tienda="origen.mx", precio_mxn=None,
            estado="pendiente",
            fuentes_adicionales=[
                {"id": "a", "url": "https://barata.mx/p", "tienda": "barata.mx",
                 "precio_mxn": 900.0, "activo": True, "agregado_a_mano": False},
                {"id": "b", "url": "https://cara.mx/p", "tienda": "cara.mx",
                 "precio_mxn": 1500.0, "activo": True, "agregado_a_mano": False},
                # Dada de baja por el revisor: NO debe pasar.
                {"id": "c", "url": "https://mala.mx/p", "tienda": "mala.mx",
                 "precio_mxn": 1.0, "activo": False},
                # Repetida (misma URL que el origen): NO se duplica.
                {"id": "d", "url": "https://origen.mx/ficha.pdf", "tienda": "origen.mx"},
            ])
        db.session.add(c)
        db.session.commit()
        cid = c.id
        yield cid
        prod = PanelSolar.query.filter_by(modelo="TIENDAS-3").first()
        if prod is not None:
            EnlaceProducto.query.filter_by(tipo_producto="panel_solar", producto_id=prod.id).delete()
            db.session.delete(prod)
        fila = db.session.get(ProductoCandidato, cid)
        if fila is not None:
            db.session.delete(fila)
        db.session.commit()


def test_aprobar_crea_un_enlace_por_tienda_activa_y_toma_el_precio_mas_barato(
        app, investigador, candidato_con_tiendas):
    from app.catalogo.models import PanelSolar, EnlaceProducto
    r = investigador.post(f"/api/catalogo/candidatos/{candidato_con_tiendas}/aprobar", json={
        "modo": "nuevo",
        "datos": {"marca": "PRUEBA", "modelo": "TIENDAS-3", "potencia_w": 550},
    })
    assert r.status_code == 200, r.get_json()
    with app.app_context():
        prod = PanelSolar.query.filter_by(modelo="TIENDAS-3").one()
        urls = sorted(e.url for e in EnlaceProducto.query.filter_by(
            tipo_producto="panel_solar", producto_id=prod.id))
        assert urls == ["https://barata.mx/p", "https://cara.mx/p", "https://origen.mx/ficha.pdf"], (
            f"se esperaban el origen + las 2 tiendas activas, salió {urls}")
        assert prod.precio_mxn == 900.0, "el precio del producto es el más barato de sus tiendas"


def test_comparar_y_aprobar_tambien_lleva_las_tiendas(app, investigador, candidato_con_tiendas):
    """El camino que se usa en producción (5 de 5 aprobaciones en 72 h)."""
    from app import db
    from app.catalogo.models import PanelSolar, EnlaceProducto, ProductoCandidato
    # Sin `with app.app_context()` propio: la fixture deja el suyo abierto
    # y la petición corre en ESA sesión; cambiar el candidato desde otra
    # sesión anidada dejaba en la de la petición el objeto ya cargado con
    # `producto_relacionado_id=None`.
    prod = PanelSolar(marca="PRUEBA", modelo="TIENDAS-3", potencia_w=550)
    db.session.add(prod)
    db.session.flush()
    db.session.get(ProductoCandidato, candidato_con_tiendas).producto_relacionado_id = prod.id
    db.session.commit()
    pid = prod.id
    r = investigador.post("/api/catalogo/candidatos/comparar-y-aprobar", json={
        "tipo_producto": "panel_solar", "producto_id": pid,
        "aprobar": [candidato_con_tiendas], "descartar": [], "campos": {},
    })
    assert r.status_code == 200, r.get_json()
    urls = sorted(e.url for e in EnlaceProducto.query.filter_by(
        tipo_producto="panel_solar", producto_id=pid))
    assert urls == ["https://barata.mx/p", "https://cara.mx/p", "https://origen.mx/ficha.pdf"]
    db.session.expire_all()
    assert db.session.get(PanelSolar, pid).precio_mxn == 900.0
