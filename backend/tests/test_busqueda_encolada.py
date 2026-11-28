"""La búsqueda de tiendas corre en el worker, no dentro de la petición.

Vivía dentro del request. El paso a paso ya salía por el bus de eventos, así
que funcionaba, pero ocupaba un worker de gunicorn los segundos que dura
—varios motores, y cada resultado se abre con su pausa; alguno es una ficha
en PDF que hay que descargar—. Con cuatro workers, cuatro búsquedas
simultáneas dejaban el API sin atender a nadie más, y una que pasara del
tiempo de espera del proxy se perdía entera aunque el trabajo ya estuviera
hecho.

Ahora la ruta valida, encola y contesta 202. Lo que se prueba aquí es lo que
sostiene ese cambio:

  · que la ruta NO busca (si buscara, el 202 sería mentira);
  · que la tarea publica su aviso final SIEMPRE, también cuando revienta
    —sin él la pantalla se queda en "Buscando…" para siempre y no hay forma
    de saber que ya no hay nadie trabajando—;
  · que el candado impide encolar dos veces el mismo trabajo, que es lo que
    el "no vuelvas a pulsar" del navegador no puede garantizar con varios
    workers.
"""
import pytest

from app.common import candado


# ── El candado ───────────────────────────────────────────────────────────

class _RedisFalso:
    """Lo justo de la interfaz: `set(nx=, ex=)` y `delete`."""

    def __init__(self):
        self.claves = {}

    def set(self, clave, valor, nx=False, ex=None):
        if nx and clave in self.claves:
            return None
        self.claves[clave] = valor
        return True

    def delete(self, clave):
        self.claves.pop(clave, None)


def test_el_candado_deja_pasar_al_primero_y_para_al_segundo(monkeypatch):
    monkeypatch.setattr(candado, "_obtener_cliente", lambda: _RedisFalso())
    falso = _RedisFalso()
    monkeypatch.setattr(candado, "_obtener_cliente", lambda: falso)

    assert candado.tomar("busqueda-tiendas:bombas:14", 600) is True
    assert candado.tomar("busqueda-tiendas:bombas:14", 600) is False
    # Otro producto no se ve afectado: el candado es por trabajo, no global.
    assert candado.tomar("busqueda-tiendas:bombas:15", 600) is True


def test_soltar_permite_volver_a_tomarlo(monkeypatch):
    falso = _RedisFalso()
    monkeypatch.setattr(candado, "_obtener_cliente", lambda: falso)

    assert candado.tomar("x", 600) is True
    candado.soltar("x")
    assert candado.tomar("x", 600) is True


def test_sin_redis_no_se_niega_el_trabajo(monkeypatch):
    """Un candado protege de trabajo repetido, no de corromper datos.

    Negar el servicio porque Redis está caído sería peor que hacer la
    búsqueda dos veces.
    """
    monkeypatch.setattr(candado, "_obtener_cliente", lambda: None)
    assert candado.tomar("x", 600) is True
    candado.soltar("x")  # no explota


def test_un_redis_que_falla_tampoco_niega_el_trabajo(monkeypatch):
    class Roto:
        def set(self, *a, **k):
            raise RuntimeError("caído")

        def delete(self, *a, **k):
            raise RuntimeError("caído")

    monkeypatch.setattr(candado, "_obtener_cliente", lambda: Roto())
    assert candado.tomar("x", 600) is True
    candado.soltar("x")


# ── El aviso final ───────────────────────────────────────────────────────

def test_el_aviso_final_sale_y_suelta_el_candado(monkeypatch):
    import app.tasks as tasks

    publicados = []
    soltados = []
    monkeypatch.setattr(tasks, "publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload, kw)))
    monkeypatch.setattr("app.common.candado.soltar", soltados.append)

    tasks._terminar_busqueda("bombas:14", 7, {"candidatos_nuevos": 3})

    assert soltados == ["busqueda-tiendas:bombas:14"]
    tipo, payload, kw = publicados[0]
    assert tipo == "BUSQUEDA_TIENDAS_LISTA"
    assert payload["clave"] == "bombas:14"
    assert payload["candidatos_nuevos"] == 3
    # SOLO a quien pulsó el botón: el trabajo de un técnico no se le
    # anuncia al panel entero.
    assert kw["usuario_id"] == 7


def test_el_progreso_va_dirigido_a_quien_pulso(monkeypatch):
    import app.tasks as tasks

    publicados = []
    monkeypatch.setattr(tasks, "publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload, kw)))

    avisar = tasks._avisador("candidato:9", 7, {"candidato_id": 9})
    avisar(40, "Revisando ferreteria.mx (2 de 5)")

    tipo, payload, kw = publicados[0]
    assert tipo == "BUSQUEDA_TIENDAS_PROGRESO"
    assert payload == {"clave": "candidato:9", "progreso": 40,
                       "paso": "Revisando ferreteria.mx (2 de 5)",
                       "candidato_id": 9}
    assert kw["usuario_id"] == 7


# ── La ruta encola, no busca ─────────────────────────────────────────────

@pytest.fixture(autouse=True)
def sin_cupo(monkeypatch):
    """El cupo de búsquedas (espera creciente y tope por hora) se prueba en
    `test_cupo_busquedas.py`. Aquí estorba: vive en Redis, que sobrevive entre
    corridas, así que la segunda vez que se corriera este archivo las rutas
    contestarían 429 en vez de lo que cada prueba mira."""
    monkeypatch.setattr("app.catalogo.busquedas.espera_para_buscar", lambda clave, usuario_id, **k: None)
    monkeypatch.setattr("app.catalogo.busquedas.anotar_busqueda", lambda clave, usuario_id, **k: None)


@pytest.fixture
def investigador(app):
    """Cliente autenticado con nivel de investigador.

    El token va en COOKIE y con CSRF, que es como los pide el API (ver
    config.py: JWT_TOKEN_LOCATION = ["cookies"]). Un `Authorization: Bearer`
    devuelve 401 aquí. Mismo montaje que `tests/test_redimensionar.py`.
    """
    from flask_jwt_extended import create_access_token, get_csrf_token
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


def test_la_ruta_del_catalogo_encola_y_no_busca(investigador, una_bomba, monkeypatch):
    """Si la ruta buscara, el 202 sería mentira y el worker de gunicorn
    seguiría ocupado — que es justo lo que este cambio quita."""
    llamadas = {"busco": 0, "encolo": 0}

    def no_deberia(*a, **k):
        llamadas["busco"] += 1
        raise AssertionError("la ruta NO debe buscar: para eso está el worker")

    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_mas_tiendas",
                        no_deberia)

    class TareaFalsa:
        id = "tarea-1"

    import app.tasks as tasks
    monkeypatch.setattr(tasks.buscar_mas_tiendas_producto_tarea, "delay",
                        lambda *a, **k: (llamadas.__setitem__("encolo", 1),
                                         TareaFalsa())[1])
    monkeypatch.setattr("app.catalogo.routes.tomar", lambda clave, seg: True)

    r = investigador.post(f"/api/catalogo/bombas/{una_bomba}/buscar-mas-tiendas")
    assert r.status_code == 202, r.get_json()
    cuerpo = r.get_json()
    # La clave viaja de vuelta para que la pantalla compruebe que escucha la
    # suya: si el servidor y el cliente dejaran de coincidir en cómo se
    # llama la búsqueda, se ve aquí en vez de con una barra girando sola.
    assert cuerpo["clave"] == f"bombas:{una_bomba}"
    assert cuerpo["tarea_id"] == "tarea-1"
    assert llamadas == {"busco": 0, "encolo": 1}


def test_no_se_encola_dos_veces_el_mismo_producto(investigador, una_bomba, monkeypatch):
    """El "no vuelvas a pulsar" del navegador no basta: con varios workers
    de gunicorn, el segundo clic puede caer en otro proceso."""
    monkeypatch.setattr("app.catalogo.routes.tomar", lambda clave, seg: False)

    r = investigador.post(f"/api/catalogo/bombas/{una_bomba}/buscar-mas-tiendas")
    assert r.status_code == 409
    assert "buscando" in r.get_json()["error"].lower()


# ── La tarea, de punta a punta ───────────────────────────────────────────

def test_la_tarea_avisa_aunque_la_busqueda_reviente(app, monkeypatch, una_bomba):
    """Sin aviso final la pantalla se queda en "Buscando…" para siempre.

    Es la peor forma de fallar: no dice que falló, dice que sigue
    trabajando. Por eso `_terminar_busqueda` está en el `except` y no solo
    en el camino feliz.
    """
    import app.tasks as tasks

    publicados = []
    monkeypatch.setattr(tasks, "publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.common.candado.soltar", lambda clave: None)
    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_mas_tiendas",
                        lambda *a, **k: (_ for _ in ()).throw(RuntimeError("se cayó la red")))

    with pytest.raises(RuntimeError):
        tasks.buscar_mas_tiendas_producto_tarea("bombas", una_bomba, 1)

    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1
    assert finales[0]["clave"] == f"bombas:{una_bomba}"
    # En español y sin la traza cruda (§13 del sistema de diseño). Llegó a
    # verse un "value too long for type character varying(200)" de psycopg2
    # en la lista del catálogo: el detalle va al log, no a la pantalla.
    assert "se cayó la red" not in finales[0]["error"]
    assert "problema del sistema" in finales[0]["error"]


def test_una_busqueda_que_se_cuelga_termina_diciendo_que_tardo_de_mas(
        app, monkeypatch, una_bomba):
    """El cuelgue REAL que motivó el límite de tiempo.

    `ddgs` abre sus propios backends y uno se quedó leyendo para siempre:
    la tarea siguió viva 20 minutos, sin avanzar y sin soltar su hueco del
    pool, y la pantalla esperando un aviso que no llegaba. Con
    `soft_time_limit` Celery interrumpe, y lo que importa comprobar es que
    el aviso final SALE y explica el motivo en vez de callarse.
    """
    import app.tasks as tasks
    from celery.exceptions import SoftTimeLimitExceeded

    publicados = []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.common.candado.soltar", lambda clave: None)
    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_mas_tiendas",
                        lambda *a, **k: (_ for _ in ()).throw(SoftTimeLimitExceeded()))

    with pytest.raises(SoftTimeLimitExceeded):
        tasks.buscar_mas_tiendas_producto_tarea("bombas", una_bomba, 1)

    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1
    assert "se detuvo" in finales[0]["error"]
    # Dice cuánto esperó, para que quien lo lea sepa si repetir tiene
    # sentido o si hay algo roto de verdad.
    assert str(tasks.SEGUNDOS_BUSQUEDA_TIENDAS // 60) in finales[0]["error"]


def test_las_dos_tareas_de_busqueda_tienen_tope_de_tiempo():
    """Sin esto no hay nada que interrumpa un cuelgue, y el aviso final
    —que es lo que la pantalla espera— no llega nunca."""
    import app.tasks as tasks

    for tarea in (tasks.buscar_mas_tiendas_producto_tarea,
                  tasks.buscar_mas_tiendas_candidato_tarea):
        assert tarea.soft_time_limit == tasks.SEGUNDOS_BUSQUEDA_TIENDAS
        # El duro va por detrás del blando: si coincidieran, Celery mataría
        # el proceso antes de que diera tiempo a publicar el aviso.
        assert tarea.time_limit > tarea.soft_time_limit


def test_un_producto_borrado_entre_encolar_y_arrancar_no_es_una_averia(
        app, monkeypatch):
    """Se contesta y se cierra, sin reintentos: no hay nada que reintentar."""
    import app.tasks as tasks

    publicados = []
    monkeypatch.setattr(tasks, "publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.common.candado.soltar", lambda clave: None)

    r = tasks.buscar_mas_tiendas_producto_tarea("bombas", 99_999_999, 1)
    assert r == {"estado": "sin_producto"}
    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert "ya no existe" in finales[0]["error"]


def test_una_url_ya_registrada_para_OTRO_producto_no_tumba_la_busqueda(
        app, monkeypatch, una_bomba):
    """El fallo real: `UniqueViolation` en `uq_producto_candidato_url`.

    La restricción es (tipo_producto, url), o sea GLOBAL por tipo. La tarea
    solo miraba los candidatos ligados a ESTE producto, así que una URL ya
    registrada como candidata de otro pasaba el filtro y reventaba el
    INSERT. Y como todos se guardan en el mismo commit, se perdía la
    búsqueda entera: ocho páginas abiertas y ni un candidato guardado.

    Aquí se comprueba lo que importa: la que choca se cuenta y se explica,
    y la buena SE GUARDA.
    """
    import app.tasks as tasks
    from app import db
    from app.catalogo.models import ProductoCandidato

    import uuid as _uuid
    sufijo = _uuid.uuid4().hex[:8]
    chocada = f"https://tienda-ajena.mx/producto/repetida-{sufijo}"
    nueva = f"https://tienda-nueva.mx/producto/inedita-{sufijo}"

    # Ya registrada, pero colgando de OTRO producto (ninguno, de hecho).
    # URL con sufijo único: la base es compartida entre corridas de test
    # (sin aislamiento por transacción, ver conftest.py), así que una URL
    # fija chocaba consigo misma en la segunda corrida.
    db.session.add(ProductoCandidato(
        tipo_producto="bomba", url=chocada, marca="OTRA", modelo="X-1"))
    db.session.commit()

    publicados = []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.common.candado.soltar", lambda clave: None)
    monkeypatch.setattr(
        "app.scraping.busqueda_abierta.buscar_mas_tiendas",
        lambda *a, **k: [
            {"url": chocada, "marca": "GRUNDFOS", "modelo": "SQF-3"},
            {"url": nueva, "marca": "GRUNDFOS", "modelo": "SQF-3"},
        ])

    resultado = tasks.buscar_mas_tiendas_producto_tarea("bombas", una_bomba, 1)

    assert resultado["estado"] == "listo"
    # La buena entró; la repetida no se contó como hallazgo.
    assert resultado["candidatos_nuevos"] == 1
    assert ProductoCandidato.query.filter_by(url=nueva).first() is not None

    final = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"][0]
    assert "error" not in final
    # Y se DICE qué pasó con la otra, en vez de que desaparezca sin más.
    assert final["diagnostico"]["motivos"].get("ya_registrada") == 1
    assert any("otro producto" in l
               for l in final["diagnostico"]["explicacion"])

    ProductoCandidato.query.filter(
        ProductoCandidato.url.in_([chocada, nueva])).delete(
        synchronize_session=False)
    db.session.commit()


def test_ajustar_limite_no_pierde_incrementos_bajo_carrera(app):
    """El otro lado de "¿está validado buscar en simultáneo?": el ajuste
    del backoff por motor era un léase-modifique-escriba en Python
    (`get()` + suma/división + `commit()`), y con dos búsquedas pegándole
    al MISMO motor a la vez la segunda escritura podía pisar a la primera
    sin que nada reventara — un ajuste que simplemente desaparecía.

    Medido antes del arreglo: 60 éxitos concurrentes sobre un motor nuevo
    daban 59, no 60. Ahora el cálculo entero vive DENTRO del
    `INSERT ... ON CONFLICT DO UPDATE`, que Postgres serializa por el
    bloqueo de la fila — la segunda transacción espera a la primera y
    parte de su resultado, nunca del valor viejo.
    """
    import threading
    import uuid as _uuid

    import app.scraping.motores as motores
    from app import db
    from app.catalogo.models import MotorBusquedaEstado

    motor = f"zzz_test_{_uuid.uuid4().hex[:8]}"
    motores._LIMITE_BASE[motor] = 0
    motores._LIMITE_TECHO[motor] = 10_000  # lejos, para que nada sature

    N = 40
    errores = []

    def trabajo():
        try:
            with app.app_context():
                motores._ajustar_limite(motor, exito=True)
        except Exception as exc:  # noqa: BLE001
            errores.append(exc)

    hilos = [threading.Thread(target=trabajo) for _ in range(N)]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join()

    with app.app_context():
        final = motores._limite_actual(motor)
        db.session.execute(
            db.delete(MotorBusquedaEstado).where(MotorBusquedaEstado.motor == motor))
        db.session.commit()

    assert errores == []
    assert final == N


# ── Buscar con lo poco que trajo la tienda ───────────────────────────────
#
# La ruta pedía marca Y modelo antes de dejar buscar. Pero un candidato
# llega justo cuando NO se sabe eso: la tienda publica un título y poco
# más, y encontrarle el nombre real es para lo que sirve el bot. Quien
# revisaba se topaba con "Hace falta marca y modelo" una y otra vez, sin
# más datos con qué llenarlo. Basta con tener algo con qué buscar: el
# modelo si lo hay, y si no, el título de la página.


def _candidato_sin_nombre(titulo="Controlador solar SunPump 5HP 380V"):
    import uuid as _uuid

    from app import db
    from app.catalogo.models import ProductoCandidato

    c = ProductoCandidato(
        tipo_producto="controlador",
        url=f"https://tienda-x.mx/controlador-{_uuid.uuid4().hex[:8]}",
        titulo_pagina=titulo)
    db.session.add(c)
    db.session.commit()
    return c


def test_la_ruta_deja_buscar_un_candidato_sin_marca_ni_modelo(investigador, monkeypatch):
    """Sin marca ni modelo, pero con título, hay con qué buscar."""
    c = _candidato_sin_nombre()

    class TareaFalsa:
        id = "tarea-9"

    import app.tasks as tasks
    monkeypatch.setattr(tasks.buscar_mas_tiendas_candidato_tarea, "delay",
                        lambda *a, **k: TareaFalsa())
    monkeypatch.setattr("app.catalogo.routes.tomar", lambda clave, seg: True)

    r = investigador.post(f"/api/catalogo/candidatos/{c.id}/buscar-mas-tiendas")
    assert r.status_code == 202, r.get_json()


def test_la_ruta_solo_se_niega_si_no_hay_nada_con_que_buscar(investigador, monkeypatch):
    """Sin modelo y sin título no hay consulta posible: ahí sí se dice."""
    c = _candidato_sin_nombre(titulo=None)
    monkeypatch.setattr("app.catalogo.routes.tomar", lambda clave, seg: True)

    r = investigador.post(f"/api/catalogo/candidatos/{c.id}/buscar-mas-tiendas")
    assert r.status_code == 400
    assert "nombre" in r.get_json()["error"].lower()


def test_la_tarea_busca_con_el_titulo_cuando_no_hay_modelo(app, monkeypatch):
    """Lo que de verdad se le pide al buscador."""
    import app.tasks as tasks

    c = _candidato_sin_nombre()
    pedido = {}
    monkeypatch.setattr("app.tasks.publicar", lambda tipo, payload, **kw: None)
    monkeypatch.setattr("app.common.candado.soltar", lambda clave: None)
    monkeypatch.setattr(
        "app.scraping.busqueda_abierta.buscar_mas_tiendas",
        lambda marca, modelo, tipo, **k: (pedido.update(marca=marca, modelo=modelo), [])[1])

    tasks.buscar_mas_tiendas_candidato_tarea(c.id, 1)

    assert pedido["modelo"] == "Controlador solar SunPump 5HP 380V"
