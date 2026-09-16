"""`?desde=` en la lista de candidatos: "los de ESTA búsqueda".

Reportado: "al presionar ver candidatos no hay una sección que me los
filtre mejor". El aviso final de una búsqueda de categoría trae la hora
del servidor en que arrancó (`iniciada_en`) y la pantalla pide la lista
a partir de ahí, en vez de aterrizar en la cola entera.
"""
from datetime import datetime, timedelta, timezone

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
def dos_candidatos(app):
    """Uno de hace una hora y otro de ahora mismo, de la misma categoría."""
    from app import db
    from app.catalogo.models import ProductoCandidato
    ahora = datetime.now(timezone.utc)
    with app.app_context():
        viejo = ProductoCandidato(
            tipo_producto="bomba", url="https://ejemplo.mx/desde-viejo",
            marca="PRUEBA", modelo="VIEJO", tienda="Ejemplo MX", precio_mxn=1.0,
            estado="pendiente", encontrado_en=ahora - timedelta(hours=1))
        nuevo = ProductoCandidato(
            tipo_producto="bomba", url="https://ejemplo.mx/desde-nuevo",
            marca="PRUEBA", modelo="NUEVO", tienda="Ejemplo MX", precio_mxn=1.0,
            estado="pendiente", encontrado_en=ahora)
        db.session.add_all([viejo, nuevo])
        db.session.commit()
        ids = (viejo.id, nuevo.id)
        yield ids
        for i in ids:
            fila = db.session.get(ProductoCandidato, i)
            if fila is not None:
                db.session.delete(fila)
        db.session.commit()


def _ids(resp):
    assert resp.status_code == 200
    return {c["id"] for c in resp.get_json()["candidatos"]}


def test_desde_deja_solo_los_encontrados_despues(investigador, dos_candidatos):
    viejo, nuevo = dos_candidatos
    corte = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    ids = _ids(investigador.get(
        f"/api/catalogo/candidatos?estado=pendiente&pagina=1&tipo_producto=bomba&desde={corte}"))
    assert nuevo in ids
    assert viejo not in ids


def test_sin_desde_salen_los_dos(investigador, dos_candidatos):
    ids = _ids(investigador.get(
        "/api/catalogo/candidatos?estado=pendiente&pagina=1&tipo_producto=bomba"))
    assert set(dos_candidatos) <= ids


def test_un_desde_mal_formado_se_ignora(investigador, dos_candidatos):
    """Es un filtro de cortesía: un valor roto no tumba la lista con un 400."""
    ids = _ids(investigador.get(
        "/api/catalogo/candidatos?estado=pendiente&pagina=1&tipo_producto=bomba&desde=ayer"))
    assert set(dos_candidatos) <= ids


def test_el_aviso_final_de_la_categoria_trae_iniciada_en(app, monkeypatch):
    """`buscar_categoria_paso` arrastra `iniciada_en` de trozo en trozo y lo
    publica al terminar: es lo que la pantalla usa como `desde`."""
    import app.tasks as tareas
    publicados = []
    monkeypatch.setattr(tareas, "publicar",
                        lambda evento, payload, **kw: publicados.append((evento, payload)))
    monkeypatch.setattr(tareas, "_descubrir_candidatos_nuevos",
                        lambda *a, **k: {"nuevos": 0, "actualizados": 0})
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de", lambda tipo: ["una"])
    with app.app_context():
        tareas.buscar_categoria_paso("bomba", 1, 0)
    finales = [p for e, p in publicados if e == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1
    datetime.fromisoformat(finales[0]["iniciada_en"])  # ISO 8601 válido
