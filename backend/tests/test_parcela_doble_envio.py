"""El doble toque en "Guardar" creaba dos parcelas idénticas.

Reportado con evidencia real de log: dos POST /api/gis/parcelas exitosos
(201, 201), MISMA sesión, un segundo aparte una vez y siete segundos la
otra — mismo nombre, mismo trazo. La causa real era el frontend (sin
guarda de re-entrada, ver NuevaParcelaModal.jsx); esto prueba la SEGUNDA
barrera, en el servidor.
"""
from uuid import uuid4

import pytest

from app import db
from app.auth.models import Usuario
from app.common.candado import soltar
from app.parcelas.models import Parcela

# Campo abierto de Oxkutzcab: la parcela no puede caer sobre calles ni
# edificios (gis/suelo_urbano.py); el punto de antes, -89.41/20.31, estaba
# en el pueblo.
LNG, LAT, D = -89.398, 20.286, 0.0002


def _anillo(n=3, x0=0):
    x = LNG + x0 * D
    return [[x, LAT], [x + n * D, LAT], [x + n * D, LAT + D],
            [x, LAT + D], [x, LAT]]


@pytest.fixture
def cliente(app):
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        marca = uuid4().hex[:12]
        u = Usuario(username=f"prueba-doble-{marca}",
                    email=f"prueba-doble-{marca}@example.invalid",
                    password_hash="x")
        db.session.add(u)
        db.session.commit()
        uid = u.id
        tok = create_access_token(identity=str(uid), additional_claims={"nivel": 9})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c, uid
        Parcela.query.filter_by(usuario_id=uid).delete()
        db.session.query(Usuario).filter_by(id=uid).delete()
        db.session.commit()


def _cuerpo(nombre="doble prueba", n=3, x0=0):
    return {
        "nombre": nombre,
        "geometry": {"type": "Polygon", "coordinates": [_anillo(n, x0)]},
    }


def test_el_segundo_envio_identico_se_rechaza(cliente):
    c, uid = cliente
    cuerpo = _cuerpo()
    try:
        r1 = c.post("/api/gis/parcelas", json=cuerpo)
        assert r1.status_code == 201, r1.get_data(as_text=True)

        # El "doble toque": mismo nombre, misma geometría, al instante.
        r2 = c.post("/api/gis/parcelas", json=cuerpo)
        assert r2.status_code == 409

        vivas = Parcela.query.filter_by(usuario_id=uid, nombre=cuerpo["nombre"]).count()
        assert vivas == 1
    finally:
        Parcela.query.filter_by(usuario_id=uid).delete()
        db.session.commit()


def test_una_parcela_DISTINTA_no_se_bloquea(cliente):
    """El candado va por CONTENIDO, no por usuario a secas — trazar dos
    parcelas de verdad distintas, seguidas, es un caso legítimo y no debe
    bloquearse."""
    c, uid = cliente
    try:
        r1 = c.post("/api/gis/parcelas", json=_cuerpo(nombre="una"))
        assert r1.status_code == 201

        # En otro sitio: la misma tierra en dos parcelas ya no se permite
        # (gis/traslape.py), y esta prueba es sobre el candado, no sobre eso.
        r2 = c.post("/api/gis/parcelas", json=_cuerpo(nombre="otra", n=4, x0=10))
        assert r2.status_code == 201

        assert Parcela.query.filter_by(usuario_id=uid).count() == 2
    finally:
        Parcela.query.filter_by(usuario_id=uid).delete()
        db.session.commit()


def test_tras_soltar_el_candado_se_puede_reintentar(cliente):
    """No es un bloqueo permanente: pasado el candado (o soltándolo, como
    aquí para no esperar los 8 s reales) se puede volver a intentar —
    cubre el caso de "de verdad se cayó, quiero reintentar"."""
    c, uid = cliente
    cuerpo = _cuerpo()
    try:
        r1 = c.post("/api/gis/parcelas", json=cuerpo)
        assert r1.status_code == 201

        import hashlib
        import json as json_mod
        huella = hashlib.sha256(
            f"{cuerpo['nombre']}|{json_mod.dumps(cuerpo['geometry'], sort_keys=True)}".encode()
        ).hexdigest()
        soltar(f"crear-parcela:{uid}:{huella}")

        # Suelto el candado, lo que frena el reintento YA NO es él: es que
        # esa tierra ya tiene su parcela (la del primer envío, que sí se
        # guardó) — gis/traslape.py. Antes de esa regla el reintento creaba
        # un duplicado exacto encima.
        r2 = c.post("/api/gis/parcelas", json=cuerpo)
        assert r2.status_code == 409
        assert r2.get_json().get("codigo") == "traslape", r2.get_data(as_text=True)
    finally:
        Parcela.query.filter_by(usuario_id=uid).delete()
        db.session.commit()
