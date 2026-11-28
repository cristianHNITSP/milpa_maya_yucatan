"""Botón "Buscar" por categoría — descubre candidatos NUEVOS de UNA sola
categoría a demanda (bomba/panel_solar/controlador/tuberia), en vez de
esperar a la corrida mensual que barre las cinco. 'estructura' queda
fuera: no pasa por la cola de candidatos.

Reusa el MISMO bus de eventos que "Buscar más tiendas"
(BUSQUEDA_TIENDAS_PROGRESO/LISTA, EstadoBusquedaTiendas.jsx del frontend)
— reportado tras un primer intento con un toast propio y sin progreso:
"no sale barra de progreso... el botón desaparece".
"""
import pytest
from flask_jwt_extended import create_access_token, get_csrf_token


@pytest.fixture(autouse=True)
def sin_cupo(monkeypatch):
    """El tope por hora se prueba en `test_cupo_busquedas.py`; aquí vive en el
    Redis de desarrollo y sobrevive entre corridas (mismo motivo que en
    `test_busqueda_encolada.py`)."""
    monkeypatch.setattr("app.catalogo.busquedas.espera_para_buscar", lambda clave, usuario_id, **k: None)
    monkeypatch.setattr("app.catalogo.busquedas.anotar_busqueda", lambda clave, usuario_id, **k: None)


@pytest.fixture
def investigador(app):
    with app.app_context():
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c


def test_categoria_desconocida_da_404(investigador):
    resp = investigador.post("/api/catalogo/candidatos/buscar-categoria/inventado")
    assert resp.status_code == 404


def test_estructura_no_tiene_boton(investigador):
    # No pasa por la cola de candidatos — sin ruta para ella.
    resp = investigador.post("/api/catalogo/candidatos/buscar-categoria/estructura")
    assert resp.status_code == 404


def test_encola_y_toma_el_candado(investigador, monkeypatch):
    from app.common import candado
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.delay",
                        lambda *a, **k: type("T", (), {"id": "fake-id"})())
    candado.soltar("busqueda-tiendas:categoria:bomba")
    try:
        r1 = investigador.post("/api/catalogo/candidatos/buscar-categoria/bomba")
        assert r1.status_code == 202
        cuerpo = r1.get_json()
        assert cuerpo["clave"] == "categoria:bomba"

        # Segundo clic mientras la primera sigue "en curso" (candado tomado):
        r2 = investigador.post("/api/catalogo/candidatos/buscar-categoria/bomba")
        assert r2.status_code == 409
    finally:
        candado.soltar("busqueda-tiendas:categoria:bomba")


def test_la_tarea_publica_el_recuento_final_y_suelta_el_candado(app, monkeypatch):
    import app.tasks as tasks
    from app.common import candado

    publicados = []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr(
        "app.tasks._descubrir_candidatos_nuevos",
        lambda tipos, bitacora=None, **kw: {
            "nuevos": 3, "actualizados": 1, "fuentes_sumadas": 0, "reingresados": 0,
            "omitidos_conocidos": 2,
        })

    candado.tomar("busqueda-tiendas:categoria:bomba", 60)
    # `_descubrir_candidatos_nuevos` está parcheado, así que este trozo es
    # el único: `consultas_de` devuelve la lista real y hay que forzar que
    # ESTE sea el último para que publique el resumen.
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["la única"])
    resultado = tasks.buscar_categoria_paso("bomba", 1)
    assert resultado["nuevos"] == 3

    # MISMO evento que "Buscar más tiendas" — es lo que deja reusar
    # EstadoBusquedaTiendas.jsx/useBusquedaTiendas.js tal cual.
    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1
    assert finales[0]["clave"] == "categoria:bomba"
    assert finales[0]["tipo_producto"] == "bomba"
    assert finales[0]["nuevos"] == 3
    assert "diagnostico" in finales[0]
    assert finales[0]["diagnostico"]["nuevos"] == 3
    assert "error" not in finales[0]

    # El candado quedó libre — si `_terminar_busqueda` hubiera soltado un
    # prefijo distinto del que tomó la ruta, esto seguiría bloqueado.
    assert candado.tomar("busqueda-tiendas:categoria:bomba", 1) is True
    candado.soltar("busqueda-tiendas:categoria:bomba")


def test_la_tarea_avisa_aunque_reviente(app, monkeypatch):
    import app.tasks as tasks

    publicados = []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr(
        "app.tasks._descubrir_candidatos_nuevos",
        lambda tipos, bitacora=None, **kw: (_ for _ in ()).throw(RuntimeError("se cayó la red")))

    with pytest.raises(RuntimeError):
        tasks.buscar_categoria_paso("panel_solar", 1)

    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1
    assert finales[0]["clave"] == "categoria:panel_solar"
    # En español, sin la traza cruda (§13 del sistema de diseño).
    assert "se cayó la red" not in finales[0]["error"]
    assert "problema del sistema" in finales[0]["error"]
    # Y lo que el troceado añade: que lo encontrado NO se perdió.
    assert "quedó en Candidatos" in finales[0]["error"]


def test_las_dos_tareas_tienen_tope_de_tiempo():
    import app.tasks as tasks
    from app.catalogo import capacidad
    # Con 150/180 s el worker de producción mató la tarea (SIGKILL a los
    # 180 s). Ahora el límite de Celery es una red: el paso termina solo
    # por su presupuesto cooperativo, que sale de `capacidad_actual()`.
    assert tasks.buscar_categoria_paso.soft_time_limit == tasks.SEGUNDOS_PASO_CATEGORIA == 600
    assert tasks.buscar_categoria_paso.time_limit > tasks.buscar_categoria_paso.soft_time_limit
    # El presupuesto MÁS largo que puede dar la capacidad queda bien por
    # debajo del límite blando: queda margen para la página que ya empezó.
    assert max(capacidad._SEGUNDOS_PRESUPUESTO) + 120 <= tasks.SEGUNDOS_PASO_CATEGORIA


def test_buscar_candidatos_reporta_progreso_por_consulta(app, monkeypatch):
    """`buscar_candidatos` recorre VARIAS consultas de texto — cada una
    debe avisar por la bitácora, no solo la última."""
    from app.scraping.busqueda_abierta import Bitacora, buscar_candidatos

    monkeypatch.setattr(
        "app.scraping.busqueda_abierta.CONSULTAS_POR_TIPO",
        {"bomba": ["consulta uno", "consulta dos"]})
    monkeypatch.setattr("app.scraping.busqueda_abierta._marcas_conocidas", lambda tipo: [])
    monkeypatch.setattr("app.scraping.busqueda_abierta._buscar_y_procesar",
                        lambda *a, **k: [])
    monkeypatch.setattr("app.scraping.busqueda_abierta._expandir_por_relacionados",
                        lambda *a, **k: [])

    pasos = []
    bitacora = Bitacora(avisar=lambda pct, paso: pasos.append((pct, paso)))
    with app.app_context():
        # `list(...)`: `buscar_candidatos` es un GENERADOR desde que cede
        # cada candidato en cuanto pasa (ver su docstring). Llamarlo sin
        # consumirlo no ejecutaría ni una línea del cuerpo, y esta prueba
        # comprueba justo los pasos que publica por el camino.
        list(buscar_candidatos("bomba", bitacora=bitacora))

    textos = [paso for _, paso in pasos]
    assert any("consulta uno" in t for t in textos)
    assert any("consulta dos" in t for t in textos)


# ── Se guarda CONFORME pasan, no al final ───────────────────────────────────
#
# El defecto, medido en los logs del worker:
#
#     15:31:20  Task buscar_candidatos_de_categoria received
#     15:39:19  raised unexpected: SoftTimeLimitExceeded()
#
# Ocho minutos buscando 'bomba' y CERO filas guardadas. Eran dos cosas a la
# vez: `buscar_candidatos` devolvía la lista completa al final (así que el
# bucle de base de datos no empezaba hasta que toda la web estaba
# recorrida) y ese bucle hacía un solo `commit()` por categoría. Al morir la
# tarea, la sesión se iba atrás y se perdía todo lo encontrado y validado.
#
# Reportado tal cual: "veo que conforme buscan no van metiendo los productos
# y pasan las pruebas, si no que los meten hasta el final; lo óptimo es
# meterlos conforme pasen pruebas y luego hasta el mero final dar un
# resumen".

def _candidato(n, tipo="bomba"):
    return {
        "marca": "PRUEBA", "modelo": f"MOD-{n}",
        "titulo_pagina": f"Bomba de prueba {n}",
        "specs_detectadas": None, "tienda": f"tienda{n}.mx",
        "url": f"https://tienda{n}.mx/p/{tipo}-{n}",
        "precio_mxn": 1000 + n, "en_peninsula": True, "envia_zona_rural": None,
        "señas_ubicacion": None, "consulta_busqueda": "prueba",
    }


def test_buscar_candidatos_es_un_generador_que_cede_conforme_encuentra(app, monkeypatch):
    """Si devolviera la lista, nada podría guardarse antes del final."""
    from app.scraping import busqueda_abierta

    monkeypatch.setattr(busqueda_abierta, "CONSULTAS_POR_TIPO",
                        {"bomba": ["una", "dos", "tres"]})
    monkeypatch.setattr(busqueda_abierta, "_marcas_conocidas", lambda t: [])
    monkeypatch.setattr(busqueda_abierta, "_expandir_por_relacionados",
                        lambda *a, **k: [])
    consultas_hechas = []

    def falso(consulta, vistos, **kw):
        consultas_hechas.append(consulta)
        return [_candidato(len(consultas_hechas))]

    monkeypatch.setattr(busqueda_abierta, "_buscar_y_procesar", falso)

    with app.app_context():
        gen = busqueda_abierta.buscar_candidatos("bomba")
        primero = next(gen)
        # LO QUE IMPORTA: ya hay un candidato en la mano y todavía queda
        # búsqueda por hacer. Con la versión de lista, aquí ya se habrían
        # hecho las tres consultas antes de ver nada.
        assert primero["modelo"] == "MOD-1"
        assert len(consultas_hechas) == 1, (
            "cedió el primer candidato pero ya había hecho todas las consultas: "
            "no está cediendo conforme encuentra")
        assert len(list(gen)) == 2


def test_el_presupuesto_de_tiempo_termina_la_busqueda_sola(app, monkeypatch):
    """Terminar sola con su resumen, en vez de que Celery la mate a mitad."""
    from app.scraping import busqueda_abierta

    monkeypatch.setattr(busqueda_abierta, "CONSULTAS_POR_TIPO",
                        {"bomba": ["una", "dos", "tres", "cuatro"]})
    monkeypatch.setattr(busqueda_abierta, "_marcas_conocidas", lambda t: [])
    monkeypatch.setattr(busqueda_abierta, "_expandir_por_relacionados",
                        lambda *a, **k: [])
    hechas = []

    def falso(consulta, vistos, **kw):
        hechas.append(consulta)
        return [_candidato(len(hechas))]

    monkeypatch.setattr(busqueda_abierta, "_buscar_y_procesar", falso)

    pasos = []
    bitacora = busqueda_abierta.Bitacora(avisar=lambda p, t: pasos.append(t))
    with app.app_context():
        # Presupuesto CERO: se agota antes de la primera consulta.
        salida = list(busqueda_abierta.buscar_candidatos(
            "bomba", bitacora=bitacora, segundos_max=0))
    assert salida == [], "con el presupuesto agotado no debe abrir nada"
    assert hechas == []
    assert any("Se acabó el tiempo" in t for t in pasos), (
        "terminar por tiempo tiene que DECIRLO: sin eso la pantalla no "
        "distingue 'no hay nada' de 'no llegué a mirar'")


def test_cada_candidato_se_guarda_en_su_propia_transaccion(app, monkeypatch):
    """Si la búsqueda revienta a mitad, lo ya encontrado SIGUE guardado.

    Es exactamente el caso del log: la tarea muere y antes se perdía todo.
    """
    from app import db
    from app.catalogo.models import ProductoCandidato
    from app import tasks

    def generador_que_revienta(tipo_producto, bitacora=None, segundos_max=None):
        yield _candidato(901)
        yield _candidato(902)
        raise RuntimeError("se cayó la red a mitad")

    monkeypatch.setattr("app.tasks.buscar_candidatos", generador_que_revienta,
                        raising=False)
    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_candidatos",
                        generador_que_revienta)

    urls = [_candidato(901)["url"], _candidato(902)["url"]]
    with app.app_context():
        ProductoCandidato.query.filter(ProductoCandidato.url.in_(urls)).delete(
            synchronize_session=False)
        db.session.commit()
        with pytest.raises(RuntimeError):
            tasks._descubrir_candidatos_nuevos(["bomba"])
        # Los dos que alcanzaron a pasar están en la base, pese al fallo.
        guardados = ProductoCandidato.query.filter(
            ProductoCandidato.url.in_(urls)).all()
        assert len(guardados) == 2, (
            f"solo {len(guardados)} de 2 sobrevivieron al fallo: el guardado "
            "volvió a ser 'todo al final'")
        for g in guardados:
            assert g.estado == "pendiente", "van a Candidatos, no al catálogo"
        ProductoCandidato.query.filter(ProductoCandidato.url.in_(urls)).delete(
            synchronize_session=False)
        db.session.commit()


# ── Una consulta por clic, con cursor en Redis ────────────────────────────

def _cursor_en_memoria(monkeypatch):
    """Redis de mentira para el cursor: lo que importa es qué se guarda."""
    guardado = {}
    monkeypatch.setattr("app.tasks._cursor_categoria",
                        lambda tipo: dict(guardado.get(tipo) or {}))

    def guardar(tipo, cursor):
        if cursor is None:
            guardado.pop(tipo, None)
        else:
            guardado[tipo] = cursor
    monkeypatch.setattr("app.tasks._guardar_cursor_categoria", guardar)
    return guardado


def test_cada_clic_hace_una_consulta_avanza_el_cursor_y_publica(app, monkeypatch):
    """Reportado: "se pone a buscar infinitamente y no hay nada que lo
    detenga... yo debo ser quien vuelve a dar para seguir buscando".

    Un clic = UNA consulta con su aviso final (que dice cuál fue y cuántas
    quedan), NO encola otra, y el siguiente clic sigue por donde iba.
    """
    import app.tasks as tasks

    publicados, encolados = [], []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.apply_async",
                        lambda *a, **k: encolados.append(a))
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.delay",
                        lambda *a, **k: encolados.append(a))
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["una", "dos", "tres"])
    llamadas = []

    def descubrir(tipos, bitacora=None, **kw):
        llamadas.append(kw)
        kw["vistos"].add(f"https://x/{kw['solo_indice']}")
        return {"nuevos": 2, "actualizados": 0}
    monkeypatch.setattr("app.tasks._descubrir_candidatos_nuevos", descubrir)
    cursor = _cursor_en_memoria(monkeypatch)

    # Clic 1: consulta 1 de 3, y termina.
    tasks.buscar_categoria_paso("bomba", 1)
    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1, "cada clic tiene que terminar con su aviso final"
    assert encolados == [], "un clic NO encola la siguiente consulta"
    assert (finales[0]["consulta"], finales[0]["consultas"], finales[0]["quedan"]) == (1, 3, 2)
    assert finales[0]["diagnostico"]["quedan"] == 2
    assert finales[0]["nuevos"] == 2
    assert llamadas[0]["solo_indice"] == 0 and llamadas[0]["con_relacionados"] is False
    assert cursor["bomba"]["indice"] == 1
    assert cursor["bomba"]["vistos"] == ["https://x/0"]

    # Clic 2: sigue por la 2, con lo ya visto.
    tasks.buscar_categoria_paso("bomba", 1)
    assert llamadas[1]["solo_indice"] == 1
    assert "https://x/0" in llamadas[1]["vistos"], "lo visto tiene que viajar entre clics"
    assert cursor["bomba"]["indice"] == 2

    # Clic 3: la última hace la coda de relacionados y cierra la vuelta.
    tasks.buscar_categoria_paso("bomba", 1)
    assert llamadas[2]["con_relacionados"] is True
    assert "bomba" not in cursor, "al cerrar la vuelta el cursor se borra"
    ultimo = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"][-1]
    assert (ultimo["consulta"], ultimo["quedan"]) == (3, 0)

    # Clic 4: otra vuelta desde el principio.
    tasks.buscar_categoria_paso("bomba", 1)
    assert llamadas[3]["solo_indice"] == 0


def test_una_consulta_que_llega_al_limite_de_celery_no_se_da_por_hecha(app, monkeypatch):
    """Antes se daba la consulta por hecha y el cursor avanzaba: se perdía lo
    que faltaba por abrir. Ahora el cursor NO avanza y la tarea se encola sola."""
    import app.tasks as tasks
    from celery.exceptions import SoftTimeLimitExceeded

    publicados, encolados = [], []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.delay",
                        lambda *a, **k: encolados.append((a, k)))
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["una", "dos"])
    monkeypatch.setattr(
        "app.tasks._descubrir_candidatos_nuevos",
        lambda tipos, bitacora=None, **kw: (_ for _ in ()).throw(SoftTimeLimitExceeded()))
    cursor = _cursor_en_memoria(monkeypatch)

    tasks.buscar_categoria_paso("bomba", 1)
    assert [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"] == [], \
        "no hay aviso final: la búsqueda sigue"
    assert len(encolados) == 1, "se vuelve a encolar sola"
    assert cursor["bomba"]["indice"] == 0, "la misma consulta, sin avanzar"
    assert cursor["bomba"]["reencolados"] == 1


def test_un_trozo_encolado_por_la_version_encadenada_corre_una_vez(app, monkeypatch):
    """Compatibilidad con lo que quede en cola al desplegar: un trozo con
    `indice`/`vistos`/`relacionados` en los argumentos se ejecuta, pero
    ya no encadena, y deja el cursor donde tocaba."""
    import app.tasks as tasks

    encolados, publicados = [], []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.apply_async",
                        lambda *a, **k: encolados.append(a))
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["una", "dos", "tres"])
    llamadas = []
    monkeypatch.setattr("app.tasks._descubrir_candidatos_nuevos",
                        lambda tipos, bitacora=None, **kw: llamadas.append(kw) or {"nuevos": 0})
    cursor = _cursor_en_memoria(monkeypatch)

    tasks.buscar_categoria_paso("bomba", 1, 1, ["https://ya"], ["https://rel"], {"nuevos": 5})
    assert llamadas[0]["solo_indice"] == 1 and "https://ya" in llamadas[0]["vistos"]
    assert encolados == []
    assert cursor["bomba"]["indice"] == 2
    assert len([1 for t, _ in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]) == 1


def test_cada_clic_renueva_el_candado_y_el_final_trae_iniciada_en(app, monkeypatch):
    """El candado dura lo que tarda UNA consulta (`_CANDADO_BUSQUEDA_S`):
    un worker que muera a mitad lo suelta solo en minutos, no en 25.

    Y `iniciada_en` (hora del servidor de ESTE clic) va en el aviso final:
    es el `desde` con el que Candidatos enseña "los de esta búsqueda".
    """
    import app.tasks as tasks
    from app.catalogo.routes import _CANDADO_BUSQUEDA_S

    renovados, publicados = [], []
    monkeypatch.setattr("app.common.candado.renovar",
                        lambda clave, segundos: renovados.append((clave, segundos)))
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["una", "dos"])
    monkeypatch.setattr("app.tasks._descubrir_candidatos_nuevos",
                        lambda tipos, bitacora=None, **kw: {"nuevos": 1, "actualizados": 0})
    _cursor_en_memoria(monkeypatch)

    tasks.buscar_categoria_paso("bomba", 1)
    tasks.buscar_categoria_paso("bomba", 1)

    assert renovados == [("busqueda-tiendas:categoria:bomba", _CANDADO_BUSQUEDA_S)] * 2
    assert _CANDADO_BUSQUEDA_S <= 10 * 60
    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert all("iniciada_en" in f for f in finales)
    assert finales[0]["iniciada_en"] <= finales[1]["iniciada_en"]
