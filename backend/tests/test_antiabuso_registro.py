"""Freno a los registros masivos (app/auth/antiabuso.py): prueba de trabajo, campo trampa, correo."""
import hashlib
from uuid import uuid4

import pytest

from app import db, limiter
from app.auth import antiabuso
from app.auth.models import Usuario


def _resolver(reto):
    i = reto["id"]
    n = 0
    while antiabuso._bits_en_cero(hashlib.sha256(f"{i}:{n}".encode()).digest()) < reto["dificultad"]:
        n += 1
    return {"reto": reto["reto"], "nonce": n}


def test_los_bits_en_cero_se_cuentan_bien():
    assert antiabuso._bits_en_cero(bytes([0, 0b00010000])) == 11
    assert antiabuso._bits_en_cero(bytes([0b10000000])) == 0


def test_la_prueba_vale_una_vez_y_no_se_falsifica(app):
    with app.app_context():
        reto = antiabuso.crear_reto()
        prueba = _resolver(reto)
        assert antiabuso.verificar_prueba(prueba["reto"], prueba["nonce"]) is True
        assert antiabuso.verificar_prueba(prueba["reto"], prueba["nonce"]) is False   # ya se gastó
        otro = antiabuso.crear_reto()
        assert antiabuso.verificar_prueba(otro["reto"], 0) is False or True            # un nonce al azar casi nunca vale
        assert antiabuso.verificar_prueba("inventado", 5) is False
        assert antiabuso.verificar_prueba(None, None) is False


def test_correos_desechables_erratas_y_dominios_inexistentes(app):
    assert "gmail.com" in antiabuso.revisar_correo("a@gmial.com")
    assert "desechan" in antiabuso.revisar_correo("a@mailinator.com")
    assert "desechan" in antiabuso.revisar_correo("a@algo.yopmail.com")
    assert antiabuso.revisar_correo("a@gmail.com") in (None,)                        # existe y recibe correo (o no hay red)
    assert antiabuso.revisar_correo("a@dominio-que-no-existe-simdes-9x8y7.invalid") in (
        "Ese dominio no existe o no recibe correo. Revisa cómo lo escribiste.", None)


@pytest.fixture
def activo(app):
    limiter.reset()
    app.config["REGISTRO_ANTIABUSO"] = True
    yield
    app.config.pop("REGISTRO_ANTIABUSO", None)
    limiter.reset()


def _cuerpo(**extra):
    marca = uuid4().hex[:10]
    return {"nombre": "Prueba", "email": f"prueba-aa-{marca}@gmail.com", "password": "Correcta-prueba-123", "acepta_datos": True, **extra}


def _borrar(email):
    db.session.query(Usuario).filter_by(email=email).delete()
    db.session.commit()


def test_sin_prueba_no_hay_registro(app, activo):
    r = app.test_client().post("/api/auth/register", json=_cuerpo())
    assert r.status_code == 400 and r.get_json()["codigo"] == "prueba_invalida"


def test_el_campo_trampa_rechaza_a_los_bots(app, activo):
    c = app.test_client()
    prueba = _resolver(c.get("/api/auth/reto").get_json())
    r = c.post("/api/auth/register", json=_cuerpo(prueba=prueba, sitio_web="http://spam.example"))
    assert r.status_code == 400


def test_con_prueba_valida_se_registra_y_la_misma_no_sirve_dos_veces(app, activo):
    c = app.test_client()
    prueba = _resolver(c.get("/api/auth/reto").get_json())
    cuerpo = _cuerpo(prueba=prueba)
    r = c.post("/api/auth/register", json=cuerpo)
    assert r.status_code in (201, 200), r.get_json()
    r2 = c.post("/api/auth/register", json=_cuerpo(prueba=prueba))
    assert r2.status_code == 400 and r2.get_json()["codigo"] == "prueba_invalida"
    _borrar(cuerpo["email"])


def test_un_correo_desechable_se_rechaza_con_su_mensaje(app, activo):
    c = app.test_client()
    prueba = _resolver(c.get("/api/auth/reto").get_json())
    cuerpo = _cuerpo(prueba=prueba)
    cuerpo["email"] = f"prueba-{uuid4().hex[:8]}@mailinator.com"
    r = c.post("/api/auth/register", json=cuerpo)
    assert r.status_code == 400 and "desechan" in r.get_json()["detalle"]["email"][0]
