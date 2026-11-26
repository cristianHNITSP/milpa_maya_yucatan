"""El paso de la búsqueda por categoría ya no muere: se corta solo y se vuelve a encolar.

Producción, worker de ese día: «Hard time limit (180s) exceeded for
buscar_categoria_paso ... exited with signal 9 (SIGKILL)» a las 14:48 y 14:56.
Las búsquedas se quedaban «corriendo» o «Se perdió».
"""
import pytest

import app.tasks as tasks
from app.catalogo import busquedas


@pytest.fixture
def entorno(app, monkeypatch):
    """Todo lo de fuera de la tarea, de mentira: Redis, la fila, el bus."""
    e = type("E", (), {})()
    e.publicados, e.encolados, e.guardado = [], [], {}
    e.estado = "corriendo"
    e.pausas_confirmadas = []
    monkeypatch.setattr("app.tasks.publicar",
                        lambda tipo, payload, **kw: e.publicados.append((tipo, payload)))
    monkeypatch.setattr("app.tasks.buscar_categoria_paso.delay",
                        lambda *a, **k: e.encolados.append((a, k)))
    monkeypatch.setattr("app.scraping.busqueda_abierta.consultas_de",
                        lambda tipo: ["una", "dos", "tres"])
    monkeypatch.setattr("app.tasks._cursor_categoria",
                        lambda tipo: dict(e.guardado.get(tipo) or {}))
    monkeypatch.setattr("app.tasks._guardar_cursor_categoria",
                        lambda tipo, c: e.guardado.pop(tipo, None) if c is None
                        else e.guardado.__setitem__(tipo, c))
    monkeypatch.setattr(busquedas, "arrancar", lambda bid: "sigue")
    monkeypatch.setattr(busquedas, "estado_de", lambda bid: e.estado)
    monkeypatch.setattr(busquedas, "confirmar_pausa",
                        lambda bid: e.pausas_confirmadas.append(bid) or True)
    monkeypatch.setattr(busquedas, "latir", lambda bid: None)
    monkeypatch.setattr(busquedas, "anotar_paso", lambda *a: None)
    monkeypatch.setattr("app.common.candado.renovar", lambda *a: None)
    monkeypatch.setattr("app.common.candado.soltar", lambda *a: None)
    e.finales = lambda: [p for t, p in e.publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    return e


def _presupuesto(monkeypatch, segundos):
    monkeypatch.setattr("app.catalogo.capacidad.capacidad_actual",
                        lambda: {"segundos_presupuesto": segundos, "resultados_por_motor": 8,
                                 "productos_por_listado": 12, "candidatos_por_tipo": 30,
                                 "bytes_max_pdf": 5 * 1024 * 1024})


def _se_acaba_el_presupuesto(monkeypatch, vistos_sin_abrir=("https://sin-abrir",)):
    """Una consulta que consulta la bitácora (como hace `buscar_candidatos` antes
    de cada página) y, al decir ésta que pare, devuelve a `vistos` lo no abierto."""
    def descubrir(tipos, bitacora=None, **kw):
        kw["vistos"].update(["https://abierta", *vistos_sin_abrir])
        assert bitacora.pidio_pausa() is True
        kw["vistos"].difference_update(vistos_sin_abrir)  # lo que hace _buscar_y_procesar
        return {"nuevos": 1}
    monkeypatch.setattr("app.tasks._descubrir_candidatos_nuevos", descubrir)


def test_al_agotarse_el_presupuesto_guarda_el_cursor_sin_avanzar_y_se_encola_sola(entorno, monkeypatch):
    _presupuesto(monkeypatch, 0)
    _se_acaba_el_presupuesto(monkeypatch)

    r = tasks.buscar_categoria_paso("bomba", 1, busqueda_id=77)

    assert r["estado"] == "continua"
    assert entorno.encolados == [(("bomba", 1), {"busqueda_id": 77})], \
        "misma busqueda_id, sin intervención de la persona"
    c = entorno.guardado["bomba"]
    assert c["indice"] == 0, "la consulta NO avanza"
    assert c["vistos"] == ["https://abierta"], "lo no abierto volvió a la fila"
    assert c["reencolados"] == 1
    assert entorno.finales() == [], "la búsqueda sigue: no hay aviso final"
    assert entorno.pausas_confirmadas == [], "no es una pausa de la persona"


def test_si_no_se_agota_el_presupuesto_termina_y_avanza_como_siempre(entorno, monkeypatch):
    _presupuesto(monkeypatch, 3600)
    monkeypatch.setattr("app.tasks._descubrir_candidatos_nuevos",
                        lambda tipos, bitacora=None, **kw: {"nuevos": 2})
    tasks.buscar_categoria_paso("bomba", 1, busqueda_id=77)
    assert entorno.encolados == []
    assert entorno.guardado["bomba"]["indice"] == 1
    assert "reencolados" not in entorno.guardado["bomba"]
    assert len(entorno.finales()) == 1


def test_la_capacidad_viaja_a_buscar_candidatos(entorno, monkeypatch):
    _presupuesto(monkeypatch, 3600)
    visto = {}
    monkeypatch.setattr("app.tasks._descubrir_candidatos_nuevos",
                        lambda tipos, bitacora=None, **kw: visto.update(kw) or {"nuevos": 0})
    tasks.buscar_categoria_paso("bomba", 1)
    assert visto["capacidad"]["resultados_por_motor"] == 8
    assert "segundos_max" not in visto, "el presupuesto lo lleva la bitácora, no un segundo reloj"


def test_si_la_persona_pauso_manda_la_persona_y_no_se_vuelve_a_encolar(entorno, monkeypatch):
    _presupuesto(monkeypatch, 0)
    _se_acaba_el_presupuesto(monkeypatch)
    entorno.estado = "pausando"

    r = tasks.buscar_categoria_paso("bomba", 1, busqueda_id=77)

    assert r["estado"] == "pausada"
    assert entorno.encolados == []
    assert entorno.pausas_confirmadas == [77]
    assert entorno.guardado["bomba"]["indice"] == 0


@pytest.mark.parametrize("estado", ["pausada", "terminada", "error", None])
def test_si_la_fila_ya_no_corre_no_se_vuelve_a_encolar(entorno, monkeypatch, estado):
    _presupuesto(monkeypatch, 0)
    _se_acaba_el_presupuesto(monkeypatch)
    entorno.estado = estado
    tasks.buscar_categoria_paso("bomba", 1, busqueda_id=77)
    assert entorno.encolados == []


def test_soft_time_limit_guarda_el_cursor_y_re_encola(entorno, monkeypatch):
    from celery.exceptions import SoftTimeLimitExceeded
    _presupuesto(monkeypatch, 3600)
    monkeypatch.setattr("app.tasks._descubrir_candidatos_nuevos",
                        lambda tipos, bitacora=None, **kw: (_ for _ in ()).throw(SoftTimeLimitExceeded()))
    r = tasks.buscar_categoria_paso("bomba", 1, busqueda_id=77)
    assert r["estado"] == "continua"
    assert len(entorno.encolados) == 1
    assert entorno.guardado["bomba"]["indice"] == 0


def test_el_freno_de_seguridad_da_la_consulta_por_hecha(entorno, monkeypatch):
    """Una consulta que re-encola sin lograr nada no puede girar para siempre."""
    _presupuesto(monkeypatch, 0)
    _se_acaba_el_presupuesto(monkeypatch)
    entorno.guardado["bomba"] = {"indice": 0, "vistos": [], "relacionados": [],
                                 "reencolados": tasks._REENCOLADOS_MAX}
    tasks.buscar_categoria_paso("bomba", 1, busqueda_id=77)
    assert entorno.encolados == []
    assert len(entorno.finales()) == 1
    assert entorno.guardado["bomba"]["indice"] == 1, "se da por hecha y avanza"


def test_el_avisador_renueva_el_candado_mientras_trabaja(monkeypatch):
    from app.catalogo.routes import _CANDADO_BUSQUEDA_S
    renovados = []
    monkeypatch.setattr("app.tasks.publicar", lambda *a, **k: None)
    monkeypatch.setattr(busquedas, "anotar_paso", lambda *a: None)
    monkeypatch.setattr(busquedas, "latir", lambda *a: None)
    monkeypatch.setattr("app.common.candado.renovar", lambda c, s: renovados.append((c, s)))
    avisar = tasks._avisador("categoria:bomba", 1, {"busqueda_id": 5})
    avisar(10, "uno")
    avisar(20, "dos")  # dentro de los 10 s: no vuelve a renovar
    assert renovados == [("busqueda-tiendas:categoria:bomba", _CANDADO_BUSQUEDA_S)]
