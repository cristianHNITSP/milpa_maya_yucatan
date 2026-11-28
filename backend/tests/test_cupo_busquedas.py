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
    # 1 min, 2 min, 5 min, y de ahí no sube más (± el segundo que tarda la prueba).
    # Era 2 min / 15 min / 1 h: quien corrige un dato mal leído y vuelve a
    # buscar lo sentía como castigo.
    assert esperas[0] == pytest.approx(60, abs=5)
    assert esperas[1] == pytest.approx(120, abs=5)
    assert esperas[2] == pytest.approx(300, abs=5)
    assert esperas[3] == pytest.approx(300, abs=5)


def test_el_tope_por_hora_frena_aunque_sea_otro_producto(redis_vivo, quien):
    """El tope es de la persona: protege a las tiendas ajenas, no a un producto."""
    for _ in range(busquedas.LIMITE_POR_HORA):
        busquedas.anotar_busqueda(f"prueba:{uuid.uuid4().hex[:12]}", quien)
    frena = busquedas.espera_para_buscar(f"prueba:{uuid.uuid4().hex[:12]}", quien)
    assert frena is not None
    segundos, motivo = frena
    assert motivo == "tope"
    assert 0 < segundos <= 3600


def test_el_tope_alcanza_para_un_tecnico_que_revisa_seguido():
    """Con 20 por hora un técnico revisando productos uno tras otro se topaba
    con el tope; una por minuto de media no lo frena."""
    assert busquedas.LIMITE_POR_HORA >= 60
    assert max(busquedas.ESPERA_REPETIR_S) <= 5 * 60


def test_anotar_dice_cuantas_quedan(redis_vivo, quien):
    """Lo que la pantalla usa para avisar ANTES de toparse con el 429."""
    restan = [busquedas.anotar_busqueda(f"prueba:{uuid.uuid4().hex[:12]}", quien) for _ in range(3)]
    assert restan == [busquedas.LIMITE_POR_HORA - n for n in (1, 2, 3)]


def test_la_categoria_cuenta_para_el_tope_pero_no_espera_por_repetir(redis_vivo, clave, quien):
    """En la categoría cada clic es la consulta SIGUIENTE: no hay repetición
    que castigar, pero sí abre páginas ajenas y cuenta para el tope."""
    busquedas.anotar_busqueda(clave, quien, repetir=False)
    assert busquedas.espera_para_buscar(clave, quien, repetir=False) is None
    assert busquedas.espera_para_buscar(clave, quien) is None, "no dejó espera puesta"
    assert int(redis_vivo.get(busquedas._K_HORA.format(quien))) == 1


def test_la_ruta_de_categoria_respeta_el_tope_por_hora(app, redis_vivo, quien, monkeypatch):
    """Antes la búsqueda por categoría (la que más páginas abre) se saltaba
    el cupo: ni contaba ni frenaba."""
    from flask_jwt_extended import create_access_token, get_csrf_token
    encolados = []
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.delay", lambda *a, **k: encolados.append(a))
    redis_vivo.set(busquedas._K_HORA.format(quien), busquedas.LIMITE_POR_HORA, ex=600)
    with app.app_context():
        tok = create_access_token(identity=str(quien), additional_claims={"nivel": 100})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    try:
        r = c.post("/api/catalogo/candidatos/buscar-categoria/bomba")
        assert r.status_code == 429, r.get_json()
        cuerpo = r.get_json()
        assert cuerpo["motivo"] == "tope"
        assert 0 < cuerpo["reintentar_en"] <= 600
        assert "hora" in cuerpo["error"]
        assert encolados == [], "con el tope lleno no se encola nada"
    finally:
        redis_vivo.delete(busquedas._K_HORA.format(quien))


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


@pytest.fixture
def candidato_de_prueba(app):
    """Un candidato pendiente y, al final, nada suyo en la base: la base es la de
    desarrollo y una búsqueda «viva» olvidada aparecería en la campana del usuario 1."""
    from app import db
    from app.catalogo.models import BusquedaTiendas, ProductoCandidato
    c = ProductoCandidato(
        tipo_producto="controlador",
        url=f"https://tienda-cupo.mx/x-{uuid.uuid4().hex[:8]}",
        titulo_pagina="Controlador solar de prueba 3kW")
    db.session.add(c)
    db.session.commit()
    yield c
    db.session.rollback()
    BusquedaTiendas.query.filter_by(clave=f"candidato:{c.id}").delete()
    db.session.delete(db.session.get(ProductoCandidato, c.id))
    db.session.commit()


@pytest.fixture
def sin_encolar(monkeypatch):
    """La ruta de verdad, sin worker ni candado: solo se prueba la regla."""
    class TareaFalsa:
        id = "tarea-cupo"

    import app.tasks as tasks
    monkeypatch.setattr(tasks.buscar_mas_tiendas_candidato_tarea, "delay", lambda *a, **k: TareaFalsa())
    monkeypatch.setattr("app.catalogo.routes.tomar", lambda clave, seg: True)


def test_volver_a_pedir_la_que_corre_engancha_a_ella(investigador, sin_encolar, redis_vivo, candidato_de_prueba):
    """Reportado: salir de la hoja con la búsqueda en marcha y volver a pulsar
    contestaba «ya se buscó hace poco» como si fuera un error, y la pantalla
    perdía la búsqueda que SÍ seguía corriendo. Pedir la misma que corre no es
    insistir: se contesta cuál es, para engancharse a ella."""
    c = candidato_de_prueba
    primera = investigador.post(f"/api/catalogo/candidatos/{c.id}/buscar-mas-tiendas")
    assert primera.status_code == 202, primera.get_json()
    viva = primera.get_json()["busqueda"]
    busquedas.anotar_paso(viva["id"], 40, "Revisando tienda.mx (1 de 3)")

    segunda = investigador.post(f"/api/catalogo/candidatos/{c.id}/buscar-mas-tiendas")
    assert segunda.status_code == 409
    cuerpo = segunda.get_json()
    assert cuerpo["busqueda"]["id"] == viva["id"]
    assert cuerpo["busqueda"]["estado"] == "cola"
    assert [p["paso"] for p in cuerpo["busqueda"]["pasos"]] == ["Revisando tienda.mx (1 de 3)"]


def test_repetir_la_que_ya_termino_da_su_resultado_y_cuando(investigador, sin_encolar, redis_vivo, candidato_de_prueba):
    """Si ya terminó, el freno sigue (no se lanzan dos iguales seguidas), pero
    contesta con la búsqueda que terminó —su resultado— y en cuántos segundos
    se puede repetir, para que la pantalla lo diga sin tratarlo de fallo."""
    c = candidato_de_prueba
    primera = investigador.post(f"/api/catalogo/candidatos/{c.id}/buscar-mas-tiendas")
    assert primera.status_code == 202, primera.get_json()
    busquedas.terminar(f"candidato:{c.id}", 1, {"fuentes_agregadas": 2})

    segunda = investigador.post(f"/api/catalogo/candidatos/{c.id}/buscar-mas-tiendas")
    assert segunda.status_code == 429
    cuerpo = segunda.get_json()
    assert cuerpo["motivo"] == "repetida"
    assert cuerpo["reintentar_en"] == pytest.approx(60, abs=5)
    assert cuerpo["busqueda"]["id"] == primera.get_json()["busqueda"]["id"]
    assert cuerpo["busqueda"]["estado"] == "terminada"
    assert cuerpo["busqueda"]["nuevos"] == 2


def test_los_pasos_se_guardan_en_orden_y_con_tope(redis_vivo):
    """La bitácora de una búsqueda vive en Redis para quien vuelve a abrir la
    hoja (o recarga): sin ella, al volver solo se vería «esperando turno»."""
    bid = 900_000_000 + int(uuid.uuid4().int % 1_000_000)
    for i in range(busquedas.PASOS_TOPE + 5):
        busquedas.anotar_paso(bid, i, f"Paso {i}")
    pasos = busquedas.pasos_de(bid)
    assert len(pasos) == busquedas.PASOS_TOPE
    assert pasos[0]["paso"] == "Paso 5" and pasos[-1]["paso"] == f"Paso {busquedas.PASOS_TOPE + 4}"
    assert pasos[-1]["pct"] == busquedas.PASOS_TOPE + 4 and pasos[-1]["ts"]
    redis_vivo.delete(busquedas._K_PASOS.format(bid))
