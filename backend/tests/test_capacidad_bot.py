"""La capacidad del bot sale de lo que el servidor tiene libre, no de números fijos."""
import itertools

from app.catalogo import capacidad
from app.catalogo.capacidad import MB, capacidad_actual, capacidad_para

GB = 1024 * MB


def test_servidor_holgado_sube_los_limites():
    c = capacidad_para((6 * GB, 8 * GB), 0.1, 2.0)
    assert c["resultados_por_motor"] == 20
    assert c["productos_por_listado"] == 30
    assert c["candidatos_por_tipo"] == 60
    assert c["segundos_presupuesto"] == 420
    assert c["bytes_max_pdf"] == 25 * MB


def test_servidor_apretado_baja_a_los_valores_de_siempre():
    c = capacidad_para((100 * MB, 8 * GB), 2.0, 20.0)
    assert (c["resultados_por_motor"], c["productos_por_listado"], c["candidatos_por_tipo"]) == (8, 12, 30)
    assert c["segundos_presupuesto"] == 110
    assert c["bytes_max_pdf"] == 5 * MB


def test_sin_ninguna_medida_no_sube_nada():
    c = capacidad_para(None, None, None)
    assert (c["resultados_por_motor"], c["productos_por_listado"], c["segundos_presupuesto"]) == (8, 12, 110)


def test_la_senal_mas_apretada_manda():
    # Memoria y velocidad de sobra, pero el servidor está saturado de CPU.
    c = capacidad_para((6 * GB, 8 * GB), 1.5, 2.0)
    assert c["resultados_por_motor"] == 8


def test_la_memoria_manda_sobre_el_tamano_de_pdf():
    # Holgura por todo lo demás, pero solo quedan 200 MB libres.
    c = capacidad_para((200 * MB, 200 * MB), 0.1, 2.0)
    assert c["bytes_max_pdf"] <= 200 * MB // 20


def test_mas_holgura_nunca_baja_un_limite():
    """Monótona en cada señal: subir memoria libre, bajar carga o bajar
    segundos por página no puede reducir nada."""
    claves = ("resultados_por_motor", "productos_por_listado", "candidatos_por_tipo",
              "segundos_presupuesto", "bytes_max_pdf")
    libres = [50 * MB, 300 * MB, 800 * MB, 2 * GB, 6 * GB]
    cargas = [2.0, 1.0, 0.7, 0.3]
    velocidades = [20.0, 10.0, 5.0, 2.0]
    for carga, vel in itertools.product(cargas, velocidades):
        previo = None
        for libre in libres:
            c = capacidad_para((libre, 8 * GB), carga, vel)
            if previo:
                assert all(c[k] >= previo[k] for k in claves), (libre, carga, vel)
            previo = c
    for libre, vel in itertools.product(libres, velocidades):
        previo = None
        for carga in cargas:  # de más a menos carga
            c = capacidad_para((libre, 8 * GB), carga, vel)
            if previo:
                assert all(c[k] >= previo[k] for k in claves)
            previo = c
    for libre, carga in itertools.product(libres, cargas):
        previo = None
        for vel in velocidades:  # de más a menos lento
            c = capacidad_para((libre, 8 * GB), carga, vel)
            if previo:
                assert all(c[k] >= previo[k] for k in claves)
            previo = c


# ── Lo que se mide (cgroup y /proc simulados) ────────────────────────────

def _escribe(carpeta, nombre, texto):
    (carpeta / nombre).write_text(texto)
    return str(carpeta / nombre)


def test_memoria_con_cgroup_con_tope(tmp_path):
    (tmp_path / "memory.max").write_text(str(2 * GB))
    (tmp_path / "memory.current").write_text(str(512 * MB))
    meminfo = _escribe(tmp_path, "meminfo",
                       f"MemTotal: {16 * GB // 1024} kB\nMemAvailable: {10 * GB // 1024} kB\n")
    libre, total = capacidad._memoria(str(tmp_path), meminfo)
    assert total == 2 * GB
    assert libre == 2 * GB - 512 * MB  # manda el tope del contenedor


def test_memoria_con_cgroup_max_usa_meminfo(tmp_path):
    (tmp_path / "memory.max").write_text("max\n")
    (tmp_path / "memory.current").write_text(str(512 * MB))
    meminfo = _escribe(tmp_path, "meminfo",
                       f"MemTotal: {8 * GB // 1024} kB\nMemAvailable: {3 * GB // 1024} kB\n")
    assert capacidad._memoria(str(tmp_path), meminfo) == (3 * GB, 8 * GB)


def test_memoria_sin_nada_legible_es_none(tmp_path):
    assert capacidad._memoria(str(tmp_path / "no"), str(tmp_path / "tampoco")) is None


def test_capacidad_actual_con_lecturas_simuladas(monkeypatch):
    monkeypatch.setattr(capacidad, "_memoria", lambda: (6 * GB, 8 * GB))
    monkeypatch.setattr(capacidad, "_carga", lambda: 0.1)
    monkeypatch.setattr(capacidad, "segundos_por_pagina", lambda: 2.0)
    monkeypatch.setattr(capacidad, "en_cola", lambda: 0)
    assert capacidad_actual()["resultados_por_motor"] == 20
    # Servidor que se aprieta entre una llamada y la siguiente.
    monkeypatch.setattr(capacidad, "_memoria", lambda: (150 * MB, 8 * GB))
    monkeypatch.setattr(capacidad, "_carga", lambda: 3.0)
    assert capacidad_actual()["resultados_por_motor"] == 8


def test_capacidad_actual_no_lanza_si_la_medicion_revienta(monkeypatch):
    def boom():
        raise OSError("sin /proc")
    monkeypatch.setattr(capacidad, "_memoria", boom)
    assert capacidad_actual()["resultados_por_motor"] == 8


# ── El promedio móvil de segundos por página ──────────────────────────────

class _RedisFalso:
    def __init__(self):
        self.d = {}

    def get(self, k):
        return self.d.get(k)

    def set(self, k, v, ex=None):
        self.d[k] = v


def test_el_promedio_movil_se_mueve_poco_a_poco(monkeypatch):
    falso = _RedisFalso()
    monkeypatch.setattr(capacidad, "_cliente", lambda: falso)
    assert capacidad.segundos_por_pagina() is None
    capacidad.anotar_corrida(60, 10)  # 6 s por página: primera muestra
    assert capacidad.segundos_por_pagina() == 6.0
    capacidad.anotar_corrida(100, 10)  # 10 s: sube, pero no de golpe
    assert 6.0 < capacidad.segundos_por_pagina() < 10.0
    antes = capacidad.segundos_por_pagina()
    capacidad.anotar_corrida(5, 2)  # menos de 3 páginas: no es muestra
    assert capacidad.segundos_por_pagina() == antes


# ── La cola del worker (comparte hueco con los PDF de los usuarios) ───────

def test_con_tareas_esperando_en_la_cola_el_presupuesto_es_el_apretado():
    holgado = capacidad_para((6 * GB, 8 * GB), 0.1, 2.0, cola=0)
    assert holgado["segundos_presupuesto"] == 420
    for esperando in (1, 3, 50):
        c = capacidad_para((6 * GB, 8 * GB), 0.1, 2.0, cola=esperando)
        assert c["segundos_presupuesto"] == 110
        assert c["holgura"] == 0
        assert c["resultados_por_motor"] == 8


def test_si_no_se_puede_mirar_la_cola_no_frena(monkeypatch):
    assert capacidad_para((6 * GB, 8 * GB), 0.1, 2.0, cola=None)["segundos_presupuesto"] == 420
    monkeypatch.setattr(capacidad, "_memoria", lambda: (6 * GB, 8 * GB))
    monkeypatch.setattr(capacidad, "_carga", lambda: 0.1)
    monkeypatch.setattr(capacidad, "segundos_por_pagina", lambda: 2.0)
    monkeypatch.setattr(capacidad, "en_cola", lambda: 4)
    assert capacidad_actual()["segundos_presupuesto"] == 110


def test_en_cola_lee_la_cola_por_omision_del_broker(monkeypatch):
    import redis

    import app.tasks as tasks
    pedidas = []

    class R:
        def llen(self, cola):
            pedidas.append(cola)
            return 3
    monkeypatch.setattr(redis, "from_url", lambda url, **k: R())
    assert capacidad.en_cola() == 3
    assert pedidas == [tasks.celery_app.conf.task_default_queue or "celery"]
    monkeypatch.setattr(redis, "from_url", lambda url, **k: (_ for _ in ()).throw(OSError("sin redis")))
    assert capacidad.en_cola() is None
