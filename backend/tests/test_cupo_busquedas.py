"""El cupo de «buscar en más tiendas»: castigar al que insiste, no al que revisa.

Antes era una espera fija de una hora por candidato desde la PRIMERA búsqueda.
Quien corregía la marca y quería volver a buscar con el nombre bueno se comía
el mismo castigo que quien machaca el botón. Ahora la espera crece con la
insistencia y hay un tope por persona y hora.
"""
import uuid

import pytest

from app.catalogo import busquedas


@pytest.fixture
def redis_vivo(app):
    """Sin Redis no hay cupo que probar (y el código deja pasar a propósito)."""
    with app.app_context():
        cliente = busquedas._cliente()
        if cliente is None:
            pytest.skip("sin cliente de Redis")
        try:
            cliente.ping()
        except Exception:  # noqa: BLE001
            pytest.skip("Redis no responde en el entorno de pruebas")
        return cliente


@pytest.fixture
def investigador(app):
    """Cliente autenticado con nivel de investigador (cookie + CSRF, como pide
    el API). Mismo montaje que en `test_busqueda_encolada.py`."""
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


@pytest.fixture
def clave():
    return f"prueba:{uuid.uuid4().hex[:12]}"


@pytest.fixture
def quien():
    # Un id de usuario que no choque con el de otra prueba ni con el contador real.
    return 900_000 + int(uuid.uuid4().int % 90_000)


def test_la_primera_busqueda_no_espera(redis_vivo, clave, quien):
    assert busquedas.espera_para_buscar(clave, quien) is None


def test_la_espera_crece_con_la_insistencia(redis_vivo, clave, quien):
    esperas = []
    for _ in range(4):
        busquedas.anotar_busqueda(clave, quien)
        frena = busquedas.espera_para_buscar(clave, quien)
        assert frena is not None, "tras buscar, repetir YA tiene que esperar"
        segundos, motivo = frena
        assert motivo == "repetida"
        esperas.append(segundos)
    # 2 min, 15 min, 1 h, y de ahí no sube más (± el segundo que tarda la prueba).
    assert esperas[0] == pytest.approx(120, abs=5)
    assert esperas[1] == pytest.approx(900, abs=5)
    assert esperas[2] == pytest.approx(3600, abs=5)
    assert esperas[3] == pytest.approx(3600, abs=5)


def test_el_tope_por_hora_frena_aunque_sea_otro_producto(redis_vivo, quien):
    """El tope es de la persona: protege a las tiendas ajenas, no a un producto."""
    for _ in range(busquedas.LIMITE_POR_HORA):
        busquedas.anotar_busqueda(f"prueba:{uuid.uuid4().hex[:12]}", quien)
    frena = busquedas.espera_para_buscar(f"prueba:{uuid.uuid4().hex[:12]}", quien)
    assert frena is not None
    segundos, motivo = frena
    assert motivo == "tope"
    assert 0 < segundos <= 3600


def test_sin_redis_se_deja_pasar(monkeypatch, clave, quien):
    """Un Redis caído limita el abuso, no el trabajo: igual que el candado."""
    monkeypatch.setattr(busquedas, "_cliente", lambda: None)
    busquedas.anotar_busqueda(clave, quien)  # no revienta
    assert busquedas.espera_para_buscar(clave, quien) is None


@pytest.mark.parametrize("segundos,motivo,esperado", [
    (120, "repetida", "2 min"),
    (45, "repetida", "45 s"),
    (1800, "tope", "30 min"),
])
def test_el_aviso_se_lee_en_minutos(segundos, motivo, esperado):
    texto = busquedas.decir_espera(segundos, motivo)
    assert esperado in texto
    assert ("hora" in texto) == (motivo == "tope")


def test_la_ruta_del_candidato_frena_el_segundo_clic(investigador, monkeypatch, redis_vivo):
    """La prueba de verdad: dos clics seguidos sobre el mismo candidato."""
    from app import db
    from app.catalogo.models import ProductoCandidato

    c = ProductoCandidato(
        tipo_producto="controlador",
        url=f"https://tienda-cupo.mx/x-{uuid.uuid4().hex[:8]}",
        titulo_pagina="Controlador solar de prueba 3kW")
    db.session.add(c)
    db.session.commit()

    class TareaFalsa:
        id = "tarea-cupo"

    import app.tasks as tasks
    monkeypatch.setattr(tasks.buscar_mas_tiendas_candidato_tarea, "delay", lambda *a, **k: TareaFalsa())
    monkeypatch.setattr("app.catalogo.routes.tomar", lambda clave, seg: True)

    primera = investigador.post(f"/api/catalogo/candidatos/{c.id}/buscar-mas-tiendas")
    assert primera.status_code == 202, primera.get_json()

    segunda = investigador.post(f"/api/catalogo/candidatos/{c.id}/buscar-mas-tiendas")
    assert segunda.status_code == 429
    assert "vuelve a intentarlo" in segunda.get_json()["error"]
