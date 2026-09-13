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
    monkeypatch.setattr("app.tasks.buscar_candidatos_de_categoria_tarea.delay",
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
        lambda tipos, bitacora=None: {
            "nuevos": 3, "actualizados": 1, "fuentes_sumadas": 0, "reingresados": 0,
            "omitidos_conocidos": 2,
        })

    candado.tomar("busqueda-tiendas:categoria:bomba", 60)
    resultado = tasks.buscar_candidatos_de_categoria_tarea("bomba", 1)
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
        lambda tipos, bitacora=None: (_ for _ in ()).throw(RuntimeError("se cayó la red")))

    with pytest.raises(RuntimeError):
        tasks.buscar_candidatos_de_categoria_tarea("panel_solar", 1)

    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1
    assert finales[0]["clave"] == "categoria:panel_solar"
    # En español, sin la traza cruda (§13 del sistema de diseño).
    assert "se cayó la red" not in finales[0]["error"]
    assert "problema del sistema" in finales[0]["error"]


def test_las_dos_tareas_tienen_tope_de_tiempo():
    import app.tasks as tasks
    assert tasks.buscar_candidatos_de_categoria_tarea.soft_time_limit == tasks.SEGUNDOS_BUSQUEDA_CATEGORIA
    assert tasks.buscar_candidatos_de_categoria_tarea.time_limit > tasks.buscar_candidatos_de_categoria_tarea.soft_time_limit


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
        buscar_candidatos("bomba", bitacora=bitacora)

    textos = [paso for _, paso in pasos]
    assert any("consulta uno" in t for t in textos)
    assert any("consulta dos" in t for t in textos)
