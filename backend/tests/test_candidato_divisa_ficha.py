"""Candidatos con su moneda original, país de origen y ficha PDF guardada."""
from pathlib import Path

import pytest
import sqlalchemy as sa
from flask_jwt_extended import create_access_token, get_csrf_token

from app import db
from app.catalogo.models import ProductoCandidato

COLUMNAS = {  # nombre: (tipo, largo, precisión, escala)
    "precio_original": ("numeric", None, 12, 2),
    "moneda": ("character varying", 3, None, None),
    "tipo_cambio": ("numeric", None, 12, 6),
    "pais_origen": ("character varying", 2, None, None),
    "ficha_pdf_url": ("character varying", 500, None, None),
    "ficha_pdf_ruta": ("character varying", 300, None, None),
}


# ── La migración ─────────────────────────────────────────────────────────

def _carpeta_de_migraciones() -> Path:
    return Path(__file__).resolve().parent.parent / "migrations"


def test_la_migracion_cuelga_de_la_cabeza_anterior_y_hay_una_sola_cabeza():
    from alembic.script import ScriptDirectory
    guion = ScriptDirectory(str(_carpeta_de_migraciones()))
    assert len(guion.get_heads()) == 1, "dos cabezas: hay que fusionarlas"
    rev = guion.get_revision("e4b7c2a9d618")
    assert rev.down_revision == "a9d2f6c1b834"


def test_la_migracion_sube_y_baja_las_seis_columnas_nulables(app):
    """Se ejecuta upgrade() y downgrade() de la migración sobre una tabla de
    pruebas con la misma forma (no sobre `producto_candidato`: otras pruebas
    la están usando)."""
    import importlib.util

    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    ruta = next(_carpeta_de_migraciones().glob("versions/e4b7c2a9d618_*.py"))
    spec = importlib.util.spec_from_file_location("migracion_candidatos", ruta)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    with db.engine.begin() as con:
        con.execute(sa.text("DROP TABLE IF EXISTS catalogo.producto_candidato_prueba"))
        con.execute(sa.text("CREATE TABLE catalogo.producto_candidato_prueba (id int primary key)"))
        try:
            # La migración nombra `producto_candidato`: se la redirige a la de pruebas.
            class Redirigido:
                def __init__(self, op):
                    self.op = op

                def add_column(self, tabla, col, schema=None):
                    self.op.add_column("producto_candidato_prueba", col, schema=schema)

                def drop_column(self, tabla, col, schema=None):
                    self.op.drop_column("producto_candidato_prueba", col, schema=schema)

            ctx = MigrationContext.configure(con)
            with Operations.context(ctx):
                mod.op = Redirigido(Operations(ctx))
                mod.upgrade()
                filas = con.execute(sa.text(
                    "select column_name, is_nullable from information_schema.columns "
                    "where table_schema='catalogo' and table_name='producto_candidato_prueba' "
                    "and column_name <> 'id'")).fetchall()
                assert {f[0] for f in filas} == set(COLUMNAS)
                assert all(f[1] == "YES" for f in filas)
                mod.downgrade()
                assert con.execute(sa.text(
                    "select count(*) from information_schema.columns "
                    "where table_schema='catalogo' and table_name='producto_candidato_prueba' "
                    "and column_name <> 'id'")).scalar() == 0
        finally:
            con.execute(sa.text("DROP TABLE IF EXISTS catalogo.producto_candidato_prueba"))


def test_la_base_tiene_las_columnas_con_su_tipo(app):
    filas = db.session.execute(sa.text(
        "select column_name, data_type, character_maximum_length, numeric_precision, numeric_scale "
        "from information_schema.columns where table_schema='catalogo' "
        "and table_name='producto_candidato' and column_name = any(:n)"),
        {"n": list(COLUMNAS)}).fetchall()
    assert {f[0]: tuple(f[1:]) for f in filas} == COLUMNAS


# ── Se guardan y se serializan ───────────────────────────────────────────

def _cand(n, **extra):
    return {
        "marca": "DIVISAPRUEBA", "modelo": f"DV-{n}-X", "titulo_pagina": f"Bomba {n}",
        "specs_detectadas": None, "tienda": f"tienda{n}.es",
        "url": f"https://divisa-prueba-{n}.example/p/{n}", "precio_mxn": 2064.0,
        "en_peninsula": False, "envia_zona_rural": False, "señas_ubicacion": None,
        "consulta_busqueda": "prueba", **extra,
    }


@pytest.fixture
def limpio(app):
    def borrar():
        ProductoCandidato.query.filter(ProductoCandidato.url.like("https://divisa-prueba-%")).delete(
            synchronize_session=False)
        db.session.commit()
    borrar()
    yield
    db.session.rollback()
    borrar()


def _correr(monkeypatch, candidatos, encolados=None):
    from app import tasks
    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_candidatos",
                        lambda tipo, bitacora=None, segundos_max=None, **kw: iter(candidatos))
    monkeypatch.setattr(tasks.guardar_ficha_candidato, "delay",
                        lambda i: (encolados if encolados is not None else []).append(i))
    return tasks._descubrir_candidatos_nuevos(["bomba"])


def test_un_candidato_nuevo_guarda_su_moneda_pais_y_ficha_y_encola_la_ficha(app, limpio, monkeypatch):
    encolados = []
    cand = _cand(1, precio_original=120, moneda="usd", tipo_cambio=17.2, pais_origen="es",
                 ficha_pdf_url="https://divisa-prueba-1.example/ficha.pdf")
    _correr(monkeypatch, [cand], encolados)
    fila = ProductoCandidato.query.filter_by(url=cand["url"]).one()
    assert (float(fila.precio_original), fila.moneda, float(fila.tipo_cambio), fila.pais_origen) == \
        (120.0, "USD", 17.2, "ES")
    assert fila.ficha_pdf_url.endswith("ficha.pdf") and fila.ficha_pdf_ruta is None
    assert encolados == [fila.id]
    d = fila.to_dict()
    assert (d["precio_original"], d["moneda"], d["tipo_cambio"], d["pais_origen"]) == (120.0, "USD", 17.2, "ES")
    assert d["ficha_pdf_url"].endswith("ficha.pdf") and d["ficha_pdf_guardada"] is False
    assert "ficha_pdf_ruta" not in d, "la ruta del disco del servidor no sale al cliente"


def test_un_candidato_sin_nada_de_esto_sigue_igual_y_no_encola(app, limpio, monkeypatch):
    encolados = []
    cand = _cand(2)
    _correr(monkeypatch, [cand], encolados)
    fila = ProductoCandidato.query.filter_by(url=cand["url"]).one()
    assert (fila.precio_original, fila.moneda, fila.tipo_cambio, fila.pais_origen, fila.ficha_pdf_url) == \
        (None,) * 5
    assert encolados == []


def test_lo_que_no_cabe_en_su_columna_se_descarta_y_el_candidato_se_guarda(app, limpio, monkeypatch):
    """Viene de una página ajena: un dato malo no puede costar el candidato."""
    cand = _cand(3, precio_original=10 ** 12, moneda="pesos", tipo_cambio="abc", pais_origen="Mexico",
                 ficha_pdf_url="https://divisa-prueba-3.example/" + "a" * 600)
    _correr(monkeypatch, [cand])
    fila = ProductoCandidato.query.filter_by(url=cand["url"]).one()
    assert (fila.precio_original, fila.moneda, fila.tipo_cambio, fila.pais_origen, fila.ficha_pdf_url) == \
        (None,) * 5


def test_una_ficha_que_no_es_http_no_se_guarda(app, limpio, monkeypatch):
    cand = _cand(4, ficha_pdf_url="file:///etc/passwd")
    _correr(monkeypatch, [cand])
    assert ProductoCandidato.query.filter_by(url=cand["url"]).one().ficha_pdf_url is None


def test_al_actualizar_un_candidato_no_se_pierde_lo_que_el_hallazgo_no_trae(app, limpio, monkeypatch):
    primero = _cand(5, precio_original=50, moneda="USD", tipo_cambio=17.0, pais_origen="US")
    _correr(monkeypatch, [primero])
    segundo = _cand(5)  # misma URL, sin ninguno de los campos nuevos
    _correr(monkeypatch, [segundo])
    fila = ProductoCandidato.query.filter_by(url=primero["url"]).one()
    assert fila.moneda == "USD" and float(fila.precio_original) == 50.0


def test_la_misma_ficha_otra_url_se_vuelve_a_pedir(app, limpio, monkeypatch):
    encolados = []
    primero = _cand(6, ficha_pdf_url="https://divisa-prueba-6.example/a.pdf")
    _correr(monkeypatch, [primero], encolados)
    fila = ProductoCandidato.query.filter_by(url=primero["url"]).one()
    fila.ficha_pdf_ruta = "a" * 64 + ".pdf"
    db.session.commit()
    otra = _cand(6, ficha_pdf_url="https://divisa-prueba-6.example/b.pdf")
    _correr(monkeypatch, [otra], encolados)
    db.session.refresh(fila)
    assert fila.ficha_pdf_ruta is None and encolados == [fila.id, fila.id]


def test_otra_tienda_mas_barata_conserva_la_moneda_de_cada_una_en_las_fuentes(app, limpio, monkeypatch):
    caro = _cand(7, precio_mxn=3000.0, precio_original=150, moneda="USD", tipo_cambio=20.0, pais_origen="US")
    barato = _cand(8, marca="DIVISAPRUEBA", modelo=caro["modelo"], precio_mxn=2000.0,
                   precio_original=100, moneda="EUR", tipo_cambio=20.0, pais_origen="ES",
                   ficha_pdf_url="https://divisa-prueba-8.example/f.pdf")
    _correr(monkeypatch, [caro, barato])
    fila = ProductoCandidato.query.filter_by(url=barato["url"]).one()
    assert (fila.moneda, fila.pais_origen) == ("EUR", "ES"), "el precio ganador trae SU moneda"
    archivada = next(f for f in fila.fuentes_adicionales if f["url"] == caro["url"])
    assert (archivada["moneda"], archivada["pais_origen"], archivada["precio_original"]) == ("USD", "US", 150.0)


# ── La ruta de la ficha ──────────────────────────────────────────────────

@pytest.fixture
def investigador(app):
    tok = create_access_token(identity="1", additional_claims={"nivel": 100})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c


def test_la_ruta_sirve_solo_lo_guardado_bajo_fichas_dir(app, limpio, investigador, monkeypatch, tmp_path):
    monkeypatch.setenv("FICHAS_DIR", str(tmp_path / "fichas"))
    (tmp_path / "fichas").mkdir()
    nombre = "ab" * 32 + ".pdf"
    (tmp_path / "fichas" / nombre).write_bytes(b"%PDF-1.4 prueba")
    (tmp_path / "secreto.pdf").write_bytes(b"%PDF-1.4 fuera")

    fila = ProductoCandidato(tipo_producto="bomba", url="https://divisa-prueba-9.example/p", ficha_pdf_ruta=nombre)
    db.session.add(fila)
    db.session.commit()

    r = investigador.get(f"/api/catalogo/candidatos/{fila.id}/ficha")
    assert r.status_code == 200 and r.mimetype == "application/pdf"
    assert r.data.startswith(b"%PDF")

    # Path traversal: ninguna de estas llega al archivo de fuera.
    for malo in ("../secreto.pdf", "../../etc/passwd", "/etc/passwd", nombre.replace("ab", ".."),
                 str(tmp_path / "secreto.pdf"), "ab" * 32 + ".pdf/../../secreto.pdf"):
        fila.ficha_pdf_ruta = malo
        db.session.commit()
        assert investigador.get(f"/api/catalogo/candidatos/{fila.id}/ficha").status_code == 404, malo

    # Un enlace simbólico dentro del directorio que apunta fuera tampoco.
    enlace = tmp_path / "fichas" / ("cd" * 32 + ".pdf")
    enlace.symlink_to(tmp_path / "secreto.pdf")
    fila.ficha_pdf_ruta = enlace.name
    db.session.commit()
    assert investigador.get(f"/api/catalogo/candidatos/{fila.id}/ficha").status_code == 404

    # Sin ficha guardada, o candidato que no existe.
    fila.ficha_pdf_ruta = None
    db.session.commit()
    assert investigador.get(f"/api/catalogo/candidatos/{fila.id}/ficha").status_code == 404
    assert investigador.get("/api/catalogo/candidatos/99999999/ficha").status_code == 404


def test_la_ruta_pide_sesion_de_investigador(app, limpio):
    sin_sesion = app.test_client().get("/api/catalogo/candidatos/1/ficha")
    assert sin_sesion.status_code in (401, 422)
    tok = create_access_token(identity="1", additional_claims={"nivel": 1})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    assert c.get("/api/catalogo/candidatos/1/ficha").status_code in (401, 403)
