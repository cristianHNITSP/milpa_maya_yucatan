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
    # El trozo tiene su propio tope, MUY por debajo del de la categoría
    # entera: es justo la razón de trocear (ninguna tarea se acerca a su
    # límite, así que un buscador colgado no la mata).
    assert tasks.buscar_categoria_paso.soft_time_limit == tasks.SEGUNDOS_PASO_CATEGORIA
    assert tasks.buscar_categoria_paso.time_limit > tasks.buscar_categoria_paso.soft_time_limit
    assert tasks.SEGUNDOS_PASO_CATEGORIA < tasks.SEGUNDOS_BUSQUEDA_CATEGORIA
    # Y su presupuesto propio queda por debajo de su límite blando, para
    # terminar solo en vez de que lo maten.
    assert tasks.SEGUNDOS_PRESUPUESTO_PASO < tasks.SEGUNDOS_PASO_CATEGORIA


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


# ── El troceado: una tarea por consulta, encadenadas ───────────────────────

def test_el_paso_encola_el_siguiente_y_solo_el_ultimo_publica(app, monkeypatch):
    """Lo que compra el troceado: ninguna tarea se acerca a su límite.

    Y la consecuencia que hay que fijar: los trozos intermedios NO publican
    el aviso final (si lo hicieran, la pantalla daría la búsqueda por
    terminada en la primera consulta) y el acumulado viaja entre ellos.
    """
    import app.tasks as tasks

    publicados = []
    encolados = []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.apply_async",
                        lambda args: encolados.append(args))
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["una", "dos", "tres"])
    monkeypatch.setattr(
        "app.tasks._descubrir_candidatos_nuevos",
        lambda tipos, bitacora=None, **kw: {
            "nuevos": 2, "actualizados": 0, "fuentes_sumadas": 0,
            "reingresados": 0, "omitidos_conocidos": 0,
        })

    # Trozo 0 de 3: encola el 1 y NO publica final.
    tasks.buscar_categoria_paso("bomba", 1, 0)
    assert [t for t, _ in publicados if t == "BUSQUEDA_TIENDAS_LISTA"] == [], (
        "un trozo intermedio publicó el aviso final: la pantalla daría la "
        "búsqueda por terminada en la primera consulta")
    assert len(encolados) == 1
    tipo, uid, indice, vistos, relacionados, acumulado = encolados[0]
    assert (tipo, uid, indice) == ("bomba", 1, 1)
    assert acumulado["nuevos"] == 2, "el acumulado tiene que viajar al siguiente"

    # Trozo 1: sigue acumulando y encola el 2.
    tasks.buscar_categoria_paso(*encolados[0])
    assert len(encolados) == 2
    assert encolados[1][5]["nuevos"] == 4

    # Trozo 2 (el último): publica el resumen con el TOTAL de la cadena.
    tasks.buscar_categoria_paso(*encolados[1])
    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1, "el resumen tiene que salir UNA vez, al final"
    assert finales[0]["nuevos"] == 6, (
        f"el resumen dice {finales[0]['nuevos']} en vez del total de la cadena")
    assert finales[0]["destino"] == "candidatos", (
        "el aviso tiene que decir a qué sección lleva su resultado, para que "
        "el panel pueda ofrecer el salto")
    assert len(encolados) == 2, "el último trozo no debe encolar otro"


def test_un_trozo_que_se_pasa_de_tiempo_no_corta_la_cadena(app, monkeypatch):
    """Antes, un buscador colgado mataba la categoría entera. Ahora se
    pierde ESA consulta y las demás siguen."""
    import app.tasks as tasks
    from celery.exceptions import SoftTimeLimitExceeded

    encolados = []
    publicados = []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.apply_async",
                        lambda args: encolados.append(args))
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["una", "dos"])
    monkeypatch.setattr(
        "app.tasks._descubrir_candidatos_nuevos",
        lambda tipos, bitacora=None, **kw: (_ for _ in ()).throw(SoftTimeLimitExceeded()))

    # No revienta la tarea: se sigue con el trozo siguiente.
    tasks.buscar_categoria_paso("bomba", 1, 0)
    assert len(encolados) == 1, (
        "un trozo que se pasó de tiempo cortó la cadena en vez de continuar")
    assert [t for t, _ in publicados if t == "BUSQUEDA_TIENDAS_LISTA"] == []


def test_cada_trozo_renueva_el_candado_y_el_final_trae_iniciada_en(app, monkeypatch):
    """Lo que se vio en los logs: el recargador reinició el worker con el
    trozo 2 a medias; nadie soltó el candado (25 min) y el botón contestaba
    "ya se está buscando" sin nadie buscando. Ahora cada trozo renueva el
    candado con la duración de UN trozo (`_CANDADO_BUSQUEDA_S`), así que una
    cadena muerta lo suelta sola en minutos.

    Y `iniciada_en` (hora del servidor del primer trozo) viaja en el
    acumulado hasta el aviso final: es el `desde` con el que la pantalla
    pide "los candidatos de ESTA búsqueda".
    """
    import app.tasks as tasks
    from app.catalogo.routes import _CANDADO_BUSQUEDA_S

    renovados = []
    publicados = []
    encolados = []
    monkeypatch.setattr("app.common.candado.renovar",
                        lambda clave, segundos: renovados.append((clave, segundos)))
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.apply_async",
                        lambda args: encolados.append(args))
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["una", "dos"])
    monkeypatch.setattr(
        "app.tasks._descubrir_candidatos_nuevos",
        lambda tipos, bitacora=None, **kw: {"nuevos": 1, "actualizados": 0})

    tasks.buscar_categoria_paso("bomba", 1, 0)
    tasks.buscar_categoria_paso(*encolados[0])

    assert renovados == [("busqueda-tiendas:categoria:bomba", _CANDADO_BUSQUEDA_S)] * 2, (
        "cada trozo tiene que renovar el candado con la duración de UN trozo")
    assert _CANDADO_BUSQUEDA_S <= 10 * 60, (
        "el candado ya no cubre la cadena entera: una cadena muerta lo suelta en minutos")
    final = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"][0]
    assert final["iniciada_en"] == encolados[0][5]["iniciada_en"], (
        "la hora de arranque tiene que ser la del PRIMER trozo, no la del último")
