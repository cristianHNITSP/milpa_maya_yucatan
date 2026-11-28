"""Filtro por fechas y calendario por hora (Candidatos y Catálogo)."""
import uuid
from datetime import datetime, timedelta
from urllib.parse import quote
from zoneinfo import ZoneInfo

import pytest

from app import db
from app.catalogo.models import ProductoCandidato

MERIDA = ZoneInfo("America/Merida")


@pytest.fixture
def investigador(app):
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


@pytest.fixture
def candidato_ayer_19h(app):
    """19:30 de AYER en Mérida = 01:30 UTC de hoy."""
    with app.app_context():
        ayer = datetime.now(MERIDA).replace(hour=19, minute=30, second=0, microsecond=0) - timedelta(days=1)
        c = ProductoCandidato(
            tipo_producto="tuberia", estado="descartado",
            url=f"https://tienda-x.mx/t-{uuid.uuid4().hex[:8]}",
            encontrado_en=ayer)
        db.session.add(c)
        db.session.commit()
        cid = c.id
        yield ayer, cid
        db.session.delete(db.session.get(ProductoCandidato, cid))
        db.session.commit()


def test_agrupa_por_hora_local_de_merida(investigador, candidato_ayer_19h):
    ayer, _ = candidato_ayer_19h
    # En UTC son las 01:30: agrupar en UTC lo pondría en otro día y otra hora.
    assert ayer.astimezone(ZoneInfo("UTC")).hour == 1
    r = investigador.get("/api/catalogo/candidatos/por-hora?estado=descartado&tipo_producto=tuberia&dias=3")
    assert r.status_code == 200
    j = r.get_json()
    celda = [c for c in j["celdas"] if c["dia"] == ayer.date().isoformat() and c["hora"] == 19]
    assert celda and celda[0]["n"] >= 1
    assert all(c["n"] > 0 for c in j["celdas"])
    assert j["total"] == sum(c["n"] for c in j["celdas"])


def test_dias_se_acota_a_1_90(investigador):
    def span(dias):
        j = investigador.get(f"/api/catalogo/candidatos/por-hora?dias={dias}").get_json()
        return (datetime.fromisoformat(j["hasta"]) - datetime.fromisoformat(j["desde"])).days
    assert span(0) >= 1
    assert span(1) == 1
    assert span(7) == 7
    assert span(500) == 90


def test_desde_y_hasta_filtran_candidatos(investigador, candidato_ayer_19h):
    ayer, cid = candidato_ayer_19h
    base = "/api/catalogo/candidatos?estado=descartado&tipo_producto=tuberia"

    def ids(qs):
        return [c["id"] for c in investigador.get(base + qs).get_json()["candidatos"]]

    hora0 = ayer.replace(minute=0)
    desde, hasta = hora0.isoformat(), (hora0 + timedelta(hours=1)).isoformat()
    assert cid in ids(f"&desde={quote(desde)}&hasta={quote(hasta)}")
    # hasta es exclusivo: terminar justo en el instante del registro lo deja fuera
    assert cid not in ids(f"&hasta={quote(ayer.isoformat())}")
    assert cid not in ids(f"&desde={quote(hasta)}")


def test_catalogo_por_hora_y_recurso_desconocido(investigador):
    r = investigador.get("/api/catalogo/bombas/por-hora?dias=7")
    assert r.status_code == 200 and set(r.get_json()) == {"desde", "hasta", "celdas", "total"}
    assert investigador.get("/api/catalogo/nada/por-hora").status_code == 404


def test_catalogo_desde_futuro_no_trae_nada(investigador):
    futuro = (datetime.now(MERIDA) + timedelta(days=2)).isoformat()
    r = investigador.get(f"/api/catalogo/bombas?desde={quote(futuro)}")
    assert r.get_json()["bombas"] == []
