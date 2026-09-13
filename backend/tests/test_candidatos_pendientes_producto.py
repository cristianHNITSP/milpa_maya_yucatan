"""Los hallazgos de "Buscar más tiendas" ligados a un producto YA en el
catálogo — para EnlacesProducto.jsx, no para la pestaña Candidatos.

Reportado tal cual: "no quiero que se vaya a candidato, candidato es otra
cosa, no tienen nada que ver con eso". La cola de Candidatos es para
productos NUEVOS que nadie había registrado; esto es lo contrario, una
tienda o un dato de ficha nuevo para un producto que ya se tiene, y antes
la única forma de revisarlo era ir a esa otra pestaña y encontrarlo ahí
mezclado.
"""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token


@pytest.fixture
def investigador(app):
    """Mismo montaje que test_busqueda_encolada.py::investigador."""
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


@pytest.fixture
def una_bomba(app):
    with app.app_context():
        from app.catalogo.models import Bomba
        b = Bomba.query.filter(Bomba.deleted_at.is_(None),
                               Bomba.modelo.isnot(None)).first()
        if b is None:
            pytest.skip("no hay bombas en el catálogo de pruebas")
        return b.id


@pytest.fixture
def candidato_de_esa_bomba(app, una_bomba):
    """Un candidato PENDIENTE, ligado a esa bomba — como lo deja
    `buscar_mas_tiendas_producto_tarea` (app/tasks.py)."""
    from app import db
    from app.catalogo.models import ProductoCandidato
    with app.app_context():
        c = ProductoCandidato(
            tipo_producto="bomba", url="https://ejemplo.mx/prueba-pendiente",
            marca="PRUEBA", modelo="X-1", tienda="Ejemplo MX",
            precio_mxn=999.0, producto_relacionado_id=una_bomba,
            estado="pendiente",
        )
        db.session.add(c)
        db.session.commit()
        cid = c.id
        yield cid
        # Puede que ya no exista (el propio test la aprueba/descarta).
        fila = db.session.get(ProductoCandidato, cid)
        if fila is not None:
            db.session.delete(fila)
            db.session.commit()


def test_lista_solo_los_pendientes_de_ESE_producto(
        investigador, una_bomba, candidato_de_esa_bomba):
    resp = investigador.get(f"/api/catalogo/bombas/{una_bomba}/candidatos-pendientes")
    assert resp.status_code == 200
    candidatos = resp.get_json()["candidatos"]
    ids = [c["id"] for c in candidatos]
    assert candidato_de_esa_bomba in ids
    # Nada de otro producto se cuela: todos apuntan a ESTA bomba.
    assert all(c["producto_relacionado_id"] == una_bomba for c in candidatos)


def test_un_candidato_ya_aprobado_no_sale_en_la_lista(
        app, investigador, una_bomba, candidato_de_esa_bomba):
    from app import db
    from app.catalogo.models import ProductoCandidato
    with app.app_context():
        c = db.session.get(ProductoCandidato, candidato_de_esa_bomba)
        c.estado = "aprobado"
        db.session.commit()

    resp = investigador.get(f"/api/catalogo/bombas/{una_bomba}/candidatos-pendientes")
    ids = [c["id"] for c in resp.get_json()["candidatos"]]
    assert candidato_de_esa_bomba not in ids


def test_recurso_desconocido_da_404(investigador):
    resp = investigador.get("/api/catalogo/inventado/1/candidatos-pendientes")
    assert resp.status_code == 404


def test_producto_inexistente_da_404(investigador):
    resp = investigador.get("/api/catalogo/bombas/999999999/candidatos-pendientes")
    assert resp.status_code == 404
