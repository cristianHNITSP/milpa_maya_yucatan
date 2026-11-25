"""Rendimiento y fallos del cliente guardados en la base (app/diagnostico/rendimiento.py)."""
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from flask_jwt_extended import create_access_token, get_csrf_token
from sqlalchemy import text

from app import db
from app.diagnostico import rendimiento as rend

VERSION = f"pytest-{uuid.uuid4().hex[:8]}"


def _sesion():
    return "pytest_" + uuid.uuid4().hex[:12]


def _muestra(**extra):
    m = {"t": 10, "ruta": "/mapa", "mapa": {"z": 15.2, "incl": 40, "base": "ciudad", "en3d": True, "capas": ["vegetacion"]},
         "tres": {"llamadas": 120, "triangulos": 250000}, "cuadros": {"n": 80, "fps": 48, "medMs": 20.8, "p95Ms": 33, "maxMs": 90},
         "carga": {"cpuMs": 9, "gpuMs": 12, "cpuPct": 54, "gpuPct": 72}, "salud": {"generadas": 3}}
    m.update(extra)
    return m


def _lote(sesion=None, **kw):
    return {"sesion": sesion or _sesion(), "version": VERSION, "plataforma": "Android", "navegador": "Chrome",
            "modelo": "Pixel Prueba", "muestras": [_muestra()], **kw}


def _cliente(app, nivel):
    tok = create_access_token(identity="1", additional_claims={"nivel": nivel})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c


@pytest.fixture(autouse=True)
def _limpio(app):
    yield
    with app.app_context():
        db.session.rollback()
        for t in ("rendimiento_cliente", "fallo_cliente", "rendimiento_diario"):
            db.session.execute(text(f"DELETE FROM audit.{t} WHERE version LIKE 'pytest-%' OR version = :v"), {"v": VERSION})
        db.session.execute(text("DELETE FROM audit.rendimiento_cliente WHERE sesion LIKE 'pytest_%'"))
        db.session.commit()


def _filas(app, sesion):
    with app.app_context():
        return db.session.execute(text("SELECT equipo, muestra, modelo, version FROM audit.rendimiento_cliente WHERE sesion = :s ORDER BY id"),
                                  {"s": sesion}).all()


# ── POST /rendimiento ────────────────────────────────────────────────────────
def test_acepta_un_lote_valido(client, app):
    lote = _lote(equipo={"gpu": {"renderer": {"valor": "Mali-G52", "fuente": "informado"}}})
    r = client.post("/api/diagnostico/rendimiento", json=lote)
    assert r.status_code == 204 and r.data == b""
    filas = _filas(app, lote["sesion"])
    assert len(filas) == 2  # cabecera + muestra
    assert filas[0].equipo["gpu"]["renderer"]["valor"] == "Mali-G52" and filas[0].muestra is None
    assert filas[1].muestra["cuadros"]["fps"] == 48 and filas[1].version == VERSION


def test_la_cabecera_se_reemplaza_no_se_duplica(client, app):
    s = _sesion()
    client.post("/api/diagnostico/rendimiento", json=_lote(s, equipo={"ram": {"deviceMemoryGB": {"valor": 4, "fuente": "informado"}}}))
    client.post("/api/diagnostico/rendimiento", json=_lote(s, equipo={"ram": {"deviceMemoryGB": {"valor": 8, "fuente": "informado"}}}))
    filas = _filas(app, s)
    cabeceras = [f for f in filas if f.muestra is None]
    assert len(cabeceras) == 1 and cabeceras[0].equipo["ram"]["deviceMemoryGB"]["valor"] == 8 and len(filas) == 3


@pytest.mark.parametrize("cuerpo", [
    [], "texto", {"muestras": [_muestra()]}, {"sesion": "corta", "muestras": [_muestra()]},
    {"sesion": "x" * 41, "muestras": []}, {"sesion": "sesion_valida_1", "muestras": "no"},
    {"sesion": "sesion_valida_1", "muestras": []}, {"sesion": "sesion_valida_1", "muestras": ["a", 3, None]},
    {"sesion": "sesion_valida_1", "muestras": [_muestra()] * (rend.MAX_MUESTRAS + 1)},
])
def test_rechaza_basura(client, cuerpo, caplog):
    r = client.post("/api/diagnostico/rendimiento", json=cuerpo)
    assert r.status_code == 400
    assert any("[rendimiento-rechazado]" in m for m in caplog.messages), "el rechazo queda en el log"


def test_un_campo_invalido_no_tumba_el_lote(client, app):
    """Parcial: lo inválido se descarta (y se anota), lo desconocido se marca con su motivo, el resto se guarda."""
    s = _sesion()
    m = _muestra(cuadros={"fps": "rápido", "p95Ms": 33.5, "maxMs": float("nan") if False else 1e99},
                 carga={"cpuMs": {"fuente": "desconocido", "motivo": "sin timer query"}, "gpuMs": None, "cpuPct": 50},
                 inventado={"x": 1}, coordenadas=[20.9, -89.6], hilo="no es un grupo")
    r = client.post("/api/diagnostico/rendimiento", json={**_lote(s), "muestras": [m, "basura", _muestra()]})
    assert r.status_code == 204
    guardadas = [f.muestra for f in _filas(app, s) if f.muestra]
    assert len(guardadas) == 2, "la muestra que era basura se descarta, las otras no"
    p = guardadas[0]
    assert p["cuadros"] == {"p95Ms": 33.5} and "fps" not in p["cuadros"]
    assert p["carga"]["cpuMs"] == {"fuente": "desconocido", "motivo": "sin timer query"} and p["carga"]["cpuPct"] == 50
    assert "inventado" not in p and "coordenadas" not in p, "claves desconocidas, descartadas"
    assert {"cuadros.fps", "cuadros.maxMs", "hilo"} <= set(p["_invalidos"])


def test_la_muestra_del_mapa_basico_conserva_modo_motivo_y_teselas(client, app):
    """Leaflet (sin WebGL): `mapa.modo` distingue las muestras del modo básico; three y gobernador llegan como desconocidos."""
    s = _sesion()
    mot = {"fuente": "desconocido", "motivo": "modo básico (sin WebGL)"}
    m = _muestra(mapa={"modo": "basico", "motivo": "sin WebGL", "z": 12, "base": "satelite", "moviendo": True, "teselasListas": False, "teselasCargando": 7},
                 tres=mot, gobierno=mot, arboles=mot)
    assert client.post("/api/diagnostico/rendimiento", json={**_lote(s), "muestras": [m]}).status_code == 204
    p = [f.muestra for f in _filas(app, s) if f.muestra][0]
    assert p["mapa"]["modo"] == "basico" and p["mapa"]["motivo"] == "sin WebGL" and p["mapa"]["teselasCargando"] == 7
    assert p["tres"] == mot and p["gobierno"] == mot and "_invalidos" not in p


def test_topa_los_textos_y_las_listas(client, app):
    s = _sesion()
    m = _muestra(ruta="/" + "a" * 500, mapa={"capas": [f"capa{i}" for i in range(100)], "base": "b" * 500})
    assert client.post("/api/diagnostico/rendimiento", json={**_lote(s), "muestras": [m], "modelo": "m" * 500}).status_code == 204
    f = [x for x in _filas(app, s) if x.muestra][0]
    assert len(f.muestra["ruta"]) <= 160 and len(f.muestra["mapa"]["capas"]) <= 40 and len(f.muestra["mapa"]["base"]) <= 160
    assert len(f.modelo) <= 80


def test_cuerpo_demasiado_grande(client):
    r = client.post("/api/diagnostico/rendimiento", data=json.dumps({"sesion": "sesion_valida_1", "relleno": "x" * 70000}),
                    content_type="application/json")
    assert r.status_code == 413


def test_limite_por_ip(client):
    codigos = [client.post("/api/diagnostico/rendimiento", json={}).status_code for _ in range(302)]
    assert codigos[0] == 400 and codigos[-1] == 429


# ── Lectura: solo técnico o administrador ────────────────────────────────────
@pytest.mark.parametrize("ruta", ["/rendimiento/resumen", "/rendimiento/muestras?sesion=sesion_valida_1", "/historial", "/fallos"])
def test_la_lectura_exige_rol(client, app, ruta):
    url = "/api/diagnostico" + ruta
    assert app.test_client().get(url).status_code == 401  # un cliente nuevo: el de sesión puede traer cookies de otras pruebas
    assert _cliente(app, 10).get(url).status_code == 403
    assert _cliente(app, 50).get(url).status_code == 200


def test_resumen_por_aparato(client, app):
    equipo = {"gpu": {"rendererSinMascara": {"valor": "Adreno (TM) 610", "fuente": "informado"}},
              "ram": {"deviceMemoryGB": {"valor": 4, "fuente": "informado"}},
              "cpu": {"nucleosLogicos": {"valor": 8, "fuente": "informado"}},
              "sistema": {"version": {"valor": 13, "fuente": "informado"}}}
    s1, s2 = _sesion(), _sesion()
    cuerpo = lambda s, fps, cpu: {**_lote(s, equipo=equipo), "muestras": [_muestra(cuadros={"fps": fps, "p95Ms": 40, "maxMs": 120}, carga={"cpuPct": cpu}, salud={"generadas": 2}),
                                                                           _muestra(cuadros={"fps": fps + 10}, carga={"cpuPct": {"fuente": "desconocido", "motivo": "x"}}, salud={"generadas": 2})]}
    client.post("/api/diagnostico/rendimiento", json=cuerpo(s1, 20, 80))
    client.post("/api/diagnostico/rendimiento", json=cuerpo(s2, 40, 60))
    r = _cliente(app, 50).get(f"/api/diagnostico/rendimiento/resumen?version={VERSION}")
    assert r.status_code == 200
    (fila,) = r.get_json()["aparatos"]
    assert (fila["plataforma"], fila["modelo"]) == ("Android", "Pixel Prueba")
    assert fila["sesiones"] == 2 and fila["muestras"] == 4
    assert fila["fps_mediana"] == 35 and fila["fps_p05"] < 25
    assert fila["cpu_pct_presupuesto"] == 70, "los faltantes (desconocido) no cuentan como cero"
    assert fila["gpu"] == "Adreno (TM) 610" and fila["ram_gb"] == "4" and fila["nucleos"] == "8"
    assert fila["recibidas"] == 4 and fila["esperadas"] == 4


def test_muestras_crudas_de_una_sesion(client, app):
    s = _sesion()
    client.post("/api/diagnostico/rendimiento", json=_lote(s, equipo={"app": {"version": {"valor": VERSION, "fuente": "informado"}}}))
    r = _cliente(app, 80).get(f"/api/diagnostico/rendimiento/muestras?sesion={s}")
    j = r.get_json()
    assert j["recibidas"] == 1 and j["esperadas"] == 3 and j["equipo"]["app"]["version"]["valor"] == VERSION
    assert _cliente(app, 80).get("/api/diagnostico/rendimiento/muestras").status_code == 400


# ── Fallos en la base ────────────────────────────────────────────────────────
def test_un_fallo_llega_a_la_tabla_con_su_version(client, app):
    s = _sesion()
    r = client.post("/api/diagnostico/fallos", json={"donde": "página: Mapa", "mensaje": "boom", "version": VERSION, "sesion": s,
                                                       "url": "/mapa?token=secreto#x", "equipo": "Navegador: Prueba", "pila": "a" * 9000})
    assert r.status_code == 204
    with app.app_context():
        f = db.session.execute(text("SELECT * FROM audit.fallo_cliente WHERE sesion = :s"), {"s": s}).mappings().one()
    assert f["version"] == VERSION and f["mensaje"] == "boom" and f["sesion"] == s
    assert f["ruta"] == "/mapa", "la consulta (puede traer datos) no se guarda"
    assert len(f["pila"]) == 4000 and f["equipo"] == "Navegador: Prueba"


def test_un_fallo_se_guarda_aunque_la_base_falle(client, caplog, monkeypatch):
    def _roto(*a, **k): raise RuntimeError("base caída")
    # La base rota SOLO durante la petición: si sigue rota, la limpieza de `_limpio` también falla.
    with monkeypatch.context() as m:
        m.setattr(db.session, "execute", _roto)
        r = client.post("/api/diagnostico/fallos", json={"mensaje": "sigue en el log", "version": VERSION})
    assert r.status_code == 204
    assert any("[fallo-cliente]" in m for m in caplog.messages) and any("no se pudo guardar" in m for m in caplog.messages)


def _fallo(app, version, mensaje, hace_dias=0):
    with app.app_context():
        db.session.execute(text("INSERT INTO audit.fallo_cliente (creado_en, version, donde, mensaje) VALUES (:t, :v, 'Mapa', :m)"),
                           {"t": datetime.now(timezone.utc) - timedelta(days=hace_dias), "v": version, "m": mensaje})
        db.session.commit()


def test_historial_agrupa_por_version(client, app):
    v1, v2 = VERSION + "a", VERSION + "b"
    _fallo(app, v1, "x is undefined", 5); _fallo(app, v2, "x is undefined", 1); _fallo(app, v2, "x is undefined", 0)
    client.post("/api/diagnostico/rendimiento", json={**_lote(), "version": v2})
    h = _cliente(app, 50).get(f"/api/diagnostico/historial?mensaje=x is undefined").get_json()
    mios = [e for e in h["errores"] if e["version"] in (v1, v2)]
    assert {(e["version"], e["n"]) for e in mios} == {(v1, 1), (v2, 2)}
    primeras = {e["version"]: e["primera_vez"] for e in h["versiones_con_errores"] if e["version"] in (v1, v2)}
    assert primeras[v1] < primeras[v2], "se ve en qué versión empezó el error"
    dias = [d for d in h["por_dia"] if d["version"] == v2]
    assert sum(d["errores"] for d in dias) == 2 and sum(d["muestras"] for d in dias) == 1
    solo = _cliente(app, 50).get(f"/api/diagnostico/historial?version={v1}").get_json()
    assert {e["version"] for e in solo["errores"]} == {v1}


# ── Purga ────────────────────────────────────────────────────────────────────
def test_la_purga_respeta_los_plazos(app):
    ahora = datetime.now(timezone.utc)
    with app.app_context():
        for dias, ses in ((rend.RETENCION_MUESTRAS_DIAS + 1, "pytest_vieja"), (10, "pytest_reciente")):
            db.session.execute(text("INSERT INTO audit.rendimiento_cliente (creado_en, sesion, version, plataforma, modelo, muestra) "
                                    "VALUES (:t, :s, :v, 'iOS', 'iPhone X', CAST(:m AS jsonb))"),
                               {"t": ahora - timedelta(days=dias), "s": ses, "v": VERSION, "m": json.dumps(_muestra())})
        db.session.commit()
    _fallo(app, VERSION, "fallo viejo", rend.RETENCION_FALLOS_DIAS + 1)
    _fallo(app, VERSION, "fallo de hace 100 días", 100)  # más viejo que las muestras, pero dentro de los 180
    with app.app_context():
        muestras, fallos = rend.purgar()
        assert muestras >= 1 and fallos >= 1
        quedan = {r[0] for r in db.session.execute(text("SELECT sesion FROM audit.rendimiento_cliente WHERE version = :v"), {"v": VERSION})}
        assert quedan == {"pytest_reciente"}
        msgs = {r[0] for r in db.session.execute(text("SELECT mensaje FROM audit.fallo_cliente WHERE version = :v"), {"v": VERSION})}
        assert msgs == {"fallo de hace 100 días"}
        resumen = db.session.execute(text("SELECT muestras, fps_mediana FROM audit.rendimiento_diario WHERE version = :v AND modelo = 'iPhone X' ORDER BY dia"),
                                     {"v": VERSION}).all()
        assert len(resumen) == 2 and resumen[0].fps_mediana == 48, "lo purgado queda resumido, el historial largo no depende del crudo"


# ── Endurecimiento (revisión de seguridad previa al despliegue) ──────────────
@pytest.mark.parametrize("ruta", ["/api/diagnostico/rendimiento", "/api/diagnostico/fallos"])
def test_json_muy_anidado_da_400_no_500(client, ruta):
    r = client.post(ruta, data="[" * 6000, content_type="application/json")
    assert r.status_code == 400


def test_fallo_con_cuerpo_grande_da_413(client):
    r = client.post("/api/diagnostico/fallos", data=json.dumps({"mensaje": "x", "pila": "a" * 20000}), content_type="application/json")
    assert r.status_code == 413


def test_fallo_con_version_o_sesion_inventadas_no_las_guarda(client, app):
    r = client.post("/api/diagnostico/fallos", json={"mensaje": "raro " + VERSION, "version": "1.0; drop", "sesion": "no valida!"})
    assert r.status_code == 204
    with app.app_context():
        f = db.session.execute(text("SELECT version, sesion FROM audit.fallo_cliente WHERE mensaje = :m"), {"m": "raro " + VERSION}).one()
        db.session.execute(text("DELETE FROM audit.fallo_cliente WHERE mensaje = :m"), {"m": "raro " + VERSION}); db.session.commit()
    assert f.version is None and f.sesion is None


def test_nul_y_sustitutos_no_tumban_el_insert(client, app):
    lote = _lote(modelo="Pixel\x00\ud800")
    lote["muestras"][0]["ruta"] = "/ma\x00pa"
    r = client.post("/api/diagnostico/rendimiento", data=json.dumps(lote), content_type="application/json")
    assert r.status_code == 204
    assert len(_filas(app, lote["sesion"])) == 1


def test_una_sesion_llena_no_guarda_mas(client, app, monkeypatch):
    monkeypatch.setattr(rend, "MAX_FILAS_SESION", 1)
    s = _sesion()
    assert client.post("/api/diagnostico/rendimiento", json=_lote(s)).status_code == 204
    assert client.post("/api/diagnostico/rendimiento", json=_lote(s)).status_code == 204  # 204: el cliente no reintenta
    assert len(_filas(app, s)) == 1


def test_lote_de_mas_de_12_muestras_se_rechaza(client):
    r = client.post("/api/diagnostico/rendimiento", json={**_lote(), "muestras": [_muestra() for _ in range(13)]})
    assert r.status_code == 400


def test_la_busqueda_escapa_comodines():
    assert rend.patron("100%_a!b") == "%100!%!_a!!b%" and rend.patron(None) is None


def test_rango_de_lectura_topado(client, app):
    r = _cliente(app, 50).get("/api/diagnostico/rendimiento/resumen?desde=2020-01-01&hasta=2026-01-01")
    assert r.status_code == 400
    r = _cliente(app, 50).get("/api/diagnostico/historial?desde=0001-01-01")
    assert r.status_code == 400
