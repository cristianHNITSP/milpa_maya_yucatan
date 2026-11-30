"""Varios documentos por candidato: guardado, tarea, rutas y ligado al aprobar."""
import io
import hashlib

import pytest
from flask_jwt_extended import create_access_token, get_csrf_token

from app import db, tasks
from app.catalogo import fichas
from app.catalogo.models import CandidatoDocumento, ProductoCandidato

PREFIJO = "https://docs-prueba-"


def _cand(n, **extra):
    return {
        "marca": "DOCSPRUEBA", "modelo": f"DC-{n}-X", "titulo_pagina": f"Bomba {n}",
        "specs_detectadas": None, "tienda": f"tienda{n}.es", "url": f"{PREFIJO}{n}.example/p/{n}",
        "precio_mxn": 2000.0, "en_peninsula": False, "envia_zona_rural": False,
        "señas_ubicacion": None, "consulta_busqueda": "prueba", **extra,
    }


@pytest.fixture
def limpio(app):
    def borrar():
        db.session.rollback()
        ProductoCandidato.query.filter(ProductoCandidato.url.like(PREFIJO + "%")).delete(synchronize_session=False)
        db.session.commit()
    borrar()
    yield
    borrar()


@pytest.fixture
def cola(monkeypatch):
    encolados = []
    monkeypatch.setattr(tasks.guardar_ficha_candidato, "delay", lambda i: encolados.append(i))
    return encolados


def _correr(monkeypatch, candidatos):
    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_candidatos",
                        lambda tipo, bitacora=None, segundos_max=None, **kw: iter(candidatos))
    return tasks._descubrir_candidatos_nuevos(["bomba"])


# ── Saneo de lo que cede el scraping ─────────────────────────────────────

def test_extraer_documentos_sanea_dedupe_y_acota():
    c = {"ficha_pdf_url": "https://t.example/ficha.pdf", "documentos": [
        {"url": "https://t.example/manual.pdf", "tipo": "manual", "titulo": "  Manual\n de   uso "},
        {"url": "https://t.example/ficha.pdf", "tipo": "curva"},     # misma URL que la ficha
        {"url": "javascript:alert(1)", "tipo": "otro"},              # no http
        {"url": "https://t.example/" + "x" * 600},                   # no cabe
        {"url": "https://t.example/raro.pdf", "tipo": "inventado", "titulo": 7},
        "no soy un dict", {"tipo": "ficha"},
    ]}
    docs = tasks._extraer_documentos(c)
    assert "documentos" not in c, "la clave sale del candidato: no es una columna"
    assert [(d["url"], d["tipo"], d["titulo"]) for d in docs] == [
        ("https://t.example/manual.pdf", "manual", "Manual de uso"),
        ("https://t.example/ficha.pdf", "curva", None),
        ("https://t.example/raro.pdf", "otro", None),
    ]
    muchos = {"documentos": [{"url": f"https://t.example/{i}.pdf"} for i in range(50)]}
    assert len(tasks._extraer_documentos(muchos)) == tasks.MAX_DOCUMENTOS_POR_CANDIDATO
    assert tasks._extraer_documentos({}) == []


def test_kw_si_acepta_solo_pasa_lo_que_la_funcion_declara():
    def sin(a, b=1): ...
    def con(a, aprendidas=None): ...
    def libre(a, **kw): ...
    assert tasks._kw_si_acepta(sin, aprendidas=[1]) == {}
    assert tasks._kw_si_acepta(con, aprendidas=[1]) == {"aprendidas": [1]}
    assert tasks._kw_si_acepta(libre, aprendidas=[1]) == {"aprendidas": [1]}


# ── Se guardan al encontrar el candidato ─────────────────────────────────

def test_un_candidato_nuevo_guarda_todos_sus_documentos_y_encola_una_sola_tarea(app, limpio, cola, monkeypatch):
    cand = _cand(1, ficha_pdf_url=PREFIJO + "1.example/ficha.pdf", documentos=[
        {"url": PREFIJO + "1.example/manual.pdf", "tipo": "manual", "titulo": "Manual"},
        {"url": PREFIJO + "1.example/curva.pdf", "tipo": "curva"},
    ])
    _correr(monkeypatch, [cand])
    fila = ProductoCandidato.query.filter_by(url=cand["url"]).one()
    assert sorted((d.tipo, d.ruta) for d in fila.documentos) == [("curva", None), ("ficha", None), ("manual", None)]
    assert cola == [fila.id]
    assert fila.ficha_pdf_url.endswith("ficha.pdf"), "la columna vieja se conserva"
    d = fila.to_dict()
    assert {x["tipo"] for x in d["documentos"]} == {"ficha", "manual", "curva"}
    assert all(set(x) == {"id", "tipo", "titulo", "guardado", "url_origen"} for x in d["documentos"])
    assert not any(x["guardado"] for x in d["documentos"])


def test_sin_documentos_no_encola_nada(app, limpio, cola, monkeypatch):
    _correr(monkeypatch, [_cand(2)])
    assert cola == []


def test_volver_a_encontrarlo_no_duplica_documentos(app, limpio, cola, monkeypatch):
    docs = [{"url": PREFIJO + "3.example/m.pdf", "tipo": "manual"}]
    _correr(monkeypatch, [_cand(3, documentos=list(docs))])
    _correr(monkeypatch, [_cand(3, documentos=docs + [{"url": PREFIJO + "3.example/c.pdf", "tipo": "curva"}])])
    fila = ProductoCandidato.query.filter_by(url=_cand(3)["url"]).one()
    assert sorted(d.tipo for d in fila.documentos) == ["curva", "manual"]


def test_los_documentos_de_otra_tienda_cuelgan_del_mismo_candidato_y_de_su_fuente(app, limpio, cola, monkeypatch):
    a = _cand(4, precio_mxn=3000.0, documentos=[{"url": PREFIJO + "4.example/a.pdf", "tipo": "ficha"}])
    b = _cand(5, modelo=a["modelo"], precio_mxn=2000.0,
              documentos=[{"url": PREFIJO + "5.example/b.pdf", "tipo": "manual"}])
    _correr(monkeypatch, [a, b])
    fila = ProductoCandidato.query.filter_by(url=b["url"]).one()
    assert sorted(d.url for d in fila.documentos) == [PREFIJO + "4.example/a.pdf", PREFIJO + "5.example/b.pdf"]
    archivada = next(f for f in fila.fuentes_adicionales if f["url"] == a["url"])
    assert archivada["documentos"] == [{"url": PREFIJO + "4.example/a.pdf", "tipo": "ficha", "titulo": None}]


def test_unico_por_candidato_y_url(app, limpio):
    fila = ProductoCandidato(tipo_producto="bomba", url=PREFIJO + "6.example/p")
    fila.documentos.append(CandidatoDocumento(url="https://x.example/a.pdf", tipo="ficha"))
    db.session.add(fila)
    db.session.commit()
    db.session.add(CandidatoDocumento(candidato_id=fila.id, url="https://x.example/a.pdf", tipo="otro"))
    with pytest.raises(Exception):
        db.session.commit()
    db.session.rollback()


def test_tipo_de_documento_invalido_lo_rechaza_la_base(app, limpio):
    fila = ProductoCandidato(tipo_producto="bomba", url=PREFIJO + "7.example/p")
    db.session.add(fila)
    db.session.commit()
    db.session.add(CandidatoDocumento(candidato_id=fila.id, url="https://x.example/a.pdf", tipo="virus"))
    with pytest.raises(Exception):
        db.session.commit()
    db.session.rollback()


def test_borrar_el_candidato_borra_sus_documentos(app, limpio):
    fila = ProductoCandidato(tipo_producto="bomba", url=PREFIJO + "8.example/p")
    fila.documentos.append(CandidatoDocumento(url="https://x.example/a.pdf", tipo="ficha"))
    db.session.add(fila)
    db.session.commit()
    fid = fila.id
    ProductoCandidato.query.filter_by(id=fid).delete(synchronize_session=False)  # SQL directo: lo hace la FK
    db.session.commit()
    assert CandidatoDocumento.query.filter_by(candidato_id=fid).count() == 0


# ── La tarea procesa todos los pendientes ────────────────────────────────

def _pdf(texto):
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(288, 288))
    c.setFont("Helvetica", 4)
    c.drawString(4, 280, texto * 3)
    c.save()
    return buf.getvalue()


TEXTO = ("Bomba solar sumergible. Potencia 750 W. Altura maxima 40 m. Caudal 3.5 m3/h. Voltaje 24 a 120 V. "
         "Diametro de salida 1 pulgada. Garantia de dos anos contra defectos de fabrica. ")


@pytest.fixture
def descargas(monkeypatch, tmp_path):
    monkeypatch.setenv("FICHAS_DIR", str(tmp_path / "fichas"))
    monkeypatch.setattr(fichas, "_url_publica", lambda u: True)
    monkeypatch.setattr("app.catalogo.capacidad.capacidad_actual", lambda: {"bytes_max_pdf": 10 ** 7})
    por_url = {}
    monkeypatch.setattr("app.scraping.cliente.obtener_bytes", lambda u: (por_url.get(u), None))
    return por_url


def test_la_tarea_baja_todos_los_pendientes_y_reutiliza_el_dedupe_por_sha(app, limpio, descargas):
    mismo = _pdf(TEXTO)
    descargas.update({PREFIJO + "9.example/f.pdf": mismo, PREFIJO + "9.example/f2.pdf": mismo,
                      PREFIJO + "9.example/m.pdf": _pdf("Manual de instalacion de la bomba. " * 4)})
    fila = ProductoCandidato(tipo_producto="bomba", url=PREFIJO + "9.example/p",
                             ficha_pdf_url=PREFIJO + "9.example/f.pdf")
    fila.documentos += [CandidatoDocumento(url=PREFIJO + "9.example/f.pdf", tipo="ficha"),
                        CandidatoDocumento(url=PREFIJO + "9.example/f2.pdf", tipo="otro"),
                        CandidatoDocumento(url=PREFIJO + "9.example/m.pdf", tipo="manual"),
                        CandidatoDocumento(url=PREFIJO + "9.example/caida.pdf", tipo="curva")]
    db.session.add(fila)
    db.session.commit()

    r = tasks.guardar_ficha_candidato(fila.id)
    db.session.refresh(fila)

    assert r["estado"] == "guardada" and r["guardadas"] == 3
    por_tipo = {d.url.rsplit("/", 1)[1]: d for d in fila.documentos}
    assert por_tipo["caida.pdf"].ruta is None, "el que no se pudo bajar queda pendiente"
    assert por_tipo["f.pdf"].ruta == por_tipo["f2.pdf"].ruta, "mismo PDF, un solo archivo"
    assert por_tipo["f.pdf"].sha256 == hashlib.sha256(mismo).hexdigest()
    assert por_tipo["f.pdf"].bytes == (fichas.directorio() / por_tipo["f.pdf"].ruta).stat().st_size
    assert len(list(fichas.directorio().glob("*.pdf"))) == 2
    assert fila.ficha_pdf_ruta == por_tipo["f.pdf"].ruta, "columna vieja al día"
    assert [d["guardado"] for d in fila.to_dict()["documentos"]] == [True, True, True, False]


def test_una_ficha_de_antes_de_la_tabla_se_convierte_en_documento(app, limpio, descargas):
    descargas[PREFIJO + "10.example/f.pdf"] = _pdf(TEXTO)
    fila = ProductoCandidato(tipo_producto="bomba", url=PREFIJO + "10.example/p",
                             ficha_pdf_url=PREFIJO + "10.example/f.pdf")
    db.session.add(fila)
    db.session.commit()
    assert tasks.guardar_ficha_candidato(fila.id)["estado"] == "guardada"
    db.session.refresh(fila)
    assert [(d.tipo, bool(d.ruta)) for d in fila.documentos] == [("ficha", True)]


def test_un_pdf_hallado_por_busqueda_que_no_nombra_el_producto_no_queda_como_ficha(app, limpio, descargas):
    """El PDF cuyo url ES el del candidato (búsqueda) debe nombrar la marca o el modelo; el que la página del
    candidato enlaza (url distinto) es la ficha que la tienda declara y se queda."""
    ajeno = _pdf(TEXTO)
    descargas.update({PREFIJO + "11.example/p.pdf": ajeno, PREFIJO + "11.example/enlazada.pdf": ajeno})
    fila = ProductoCandidato(tipo_producto="bomba", url=PREFIJO + "11.example/p.pdf", marca="Zzmarca", modelo="ZZ-900",
                             ficha_pdf_url=PREFIJO + "11.example/p.pdf")
    fila.documentos += [CandidatoDocumento(url=PREFIJO + "11.example/p.pdf", tipo="ficha")]
    db.session.add(fila)
    db.session.commit()
    tasks.guardar_ficha_candidato(fila.id)
    db.session.refresh(fila)
    assert [(d.tipo, bool(d.ruta)) for d in fila.documentos] == [("otro", True)]
    assert fila.ficha_pdf_ruta is None

    fila.documentos.append(CandidatoDocumento(url=PREFIJO + "11.example/enlazada.pdf", tipo="ficha"))
    db.session.commit()
    tasks.guardar_ficha_candidato(fila.id)
    db.session.refresh(fila)
    assert sorted((d.url.rsplit("/", 1)[1], d.tipo) for d in fila.documentos) == [("enlazada.pdf", "ficha"), ("p.pdf", "otro")]


# ── Las rutas ────────────────────────────────────────────────────────────

@pytest.fixture
def investigador(app):
    tok = create_access_token(identity="1", additional_claims={"nivel": 100})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c


@pytest.fixture
def con_documentos(app, limpio, monkeypatch, tmp_path):
    monkeypatch.setenv("FICHAS_DIR", str(tmp_path / "fichas"))
    carpeta = tmp_path / "fichas"
    carpeta.mkdir()
    (tmp_path / "secreto.pdf").write_bytes(b"%PDF-1.4 fuera")
    nombres = {k: (k * 32)[:64] + ".pdf" for k in ("ab", "cd", "ef")}
    for n in nombres.values():
        (carpeta / n).write_bytes(b"%PDF-1.4 " + n.encode())
    fila = ProductoCandidato(tipo_producto="bomba", url=PREFIJO + "11.example/p")
    otra = ProductoCandidato(tipo_producto="bomba", url=PREFIJO + "12.example/p")
    fila.documentos += [CandidatoDocumento(url="https://x.example/m.pdf", tipo="manual", ruta=nombres["ab"]),
                        CandidatoDocumento(url="https://x.example/f.pdf", tipo="ficha", ruta=nombres["cd"]),
                        CandidatoDocumento(url="https://x.example/c.pdf", tipo="curva")]
    otra.documentos.append(CandidatoDocumento(url="https://y.example/f.pdf", tipo="ficha", ruta=nombres["ef"]))
    db.session.add_all([fila, otra])
    db.session.commit()
    return fila, otra, tmp_path


def test_ruta_de_documento_sirve_el_pdf_con_nosniff(investigador, con_documentos):
    fila, _, _ = con_documentos
    manual = next(d for d in fila.documentos if d.tipo == "manual")
    r = investigador.get(f"/api/catalogo/candidatos/{fila.id}/documentos/{manual.id}")
    assert r.status_code == 200 and r.mimetype == "application/pdf"
    assert r.data.startswith(b"%PDF") and r.headers["X-Content-Type-Options"] == "nosniff"


def test_el_documento_tiene_que_ser_del_candidato_pedido(investigador, con_documentos):
    fila, otra, _ = con_documentos
    ajeno = otra.documentos[0]
    assert investigador.get(f"/api/catalogo/candidatos/{fila.id}/documentos/{ajeno.id}").status_code == 404
    assert investigador.get(f"/api/catalogo/candidatos/{fila.id}/documentos/99999999").status_code == 404
    assert investigador.get(f"/api/catalogo/candidatos/99999999/documentos/{ajeno.id}").status_code == 404


def test_documento_no_guardado_da_404(investigador, con_documentos):
    fila, _, _ = con_documentos
    curva = next(d for d in fila.documentos if d.tipo == "curva")
    assert investigador.get(f"/api/catalogo/candidatos/{fila.id}/documentos/{curva.id}").status_code == 404


def test_path_traversal_y_enlaces_simbolicos_no_salen_de_fichas_dir(investigador, con_documentos):
    fila, _, tmp = con_documentos
    doc = fila.documentos[0]
    for malo in ("../secreto.pdf", "/etc/passwd", "ab" * 32 + ".pdf/../../secreto.pdf", ".." * 32 + ".pdf"):
        doc.ruta = malo
        db.session.commit()
        assert investigador.get(f"/api/catalogo/candidatos/{fila.id}/documentos/{doc.id}").status_code == 404, malo
    (tmp / "fichas" / ("12" * 32 + ".pdf")).symlink_to(tmp / "secreto.pdf")
    doc.ruta = "12" * 32 + ".pdf"
    db.session.commit()
    assert investigador.get(f"/api/catalogo/candidatos/{fila.id}/documentos/{doc.id}").status_code == 404


def test_ficha_es_alias_de_la_primera_de_tipo_ficha(investigador, con_documentos):
    fila, _, _ = con_documentos
    r = investigador.get(f"/api/catalogo/candidatos/{fila.id}/ficha")
    assert r.status_code == 200 and (b"cd" * 32) in r.data
    # sin documentos de tipo ficha: cae a las columnas viejas
    for d in list(fila.documentos):
        if d.tipo == "ficha":
            d.tipo = "otro"
    fila.ficha_pdf_ruta = "ab" * 32 + ".pdf"
    db.session.commit()
    assert (b"ab" * 32) in investigador.get(f"/api/catalogo/candidatos/{fila.id}/ficha").data


def test_las_rutas_de_documentos_piden_sesion_de_investigador(app, con_documentos):
    fila, _, _ = con_documentos
    doc = fila.documentos[0]
    assert app.test_client().get(f"/api/catalogo/candidatos/{fila.id}/documentos/{doc.id}").status_code in (401, 422)
    tok = create_access_token(identity="1", additional_claims={"nivel": 1})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    assert c.get(f"/api/catalogo/candidatos/{fila.id}/documentos/{doc.id}").status_code in (401, 403)


def test_la_lista_de_candidatos_trae_los_documentos_sin_la_ruta_del_disco(investigador, con_documentos):
    fila, _, _ = con_documentos
    r = investigador.get("/api/catalogo/candidatos?estado=pendiente").get_json()
    c = next(x for x in r["candidatos"] if x["id"] == fila.id)
    assert {d["tipo"] for d in c["documentos"]} == {"manual", "ficha", "curva"}
    assert "ruta" not in str(c["documentos"]) and "ficha_pdf_ruta" not in c


# ── Aprobar: los documentos quedan ligados al producto ───────────────────

def test_al_aprobar_los_documentos_quedan_ligados_al_producto(app, investigador, con_documentos):
    from app.catalogo.models import Bomba
    fila, otra, _ = con_documentos
    bomba = Bomba.query.filter(Bomba.deleted_at.is_(None)).first()
    if bomba is None:
        pytest.skip("sin bombas en la base de pruebas")
    fila.producto_relacionado_id = bomba.id
    fila.marca, fila.modelo = bomba.marca, bomba.modelo
    db.session.commit()
    r = investigador.post(f"/api/catalogo/candidatos/{fila.id}/aprobar",
                          json={"modo": "actualizar_ficha", "producto_id": bomba.id, "campos": {}})
    try:
        assert r.status_code == 200, r.get_json()
        db.session.refresh(fila)
        assert {(d.producto_tipo, d.producto_id) for d in fila.documentos} == {("bomba", bomba.id)}
        assert all(d.producto_id is None for d in otra.documentos), "los de otro candidato no se tocan"
    finally:
        from app.catalogo.models import EnlaceProducto
        EnlaceProducto.query.filter(EnlaceProducto.url == fila.url).delete(synchronize_session=False)
        db.session.commit()


# ── La migración ─────────────────────────────────────────────────────────

def test_la_migracion_de_documentos_cuelga_de_la_anterior_y_hay_una_sola_cabeza():
    from pathlib import Path
    from alembic.script import ScriptDirectory
    guion = ScriptDirectory(str(Path(__file__).resolve().parent.parent / "migrations"))
    assert len(guion.get_heads()) == 1
    assert guion.get_revision("f5c8d3b0a729").down_revision == "e4b7c2a9d618"


def test_las_tablas_nuevas_existen_con_sus_restricciones(app):
    import sqlalchemy as sa
    r = dict(db.session.execute(sa.text(
        "select conname, contype from pg_constraint where conrelid in "
        "('catalogo.candidato_documento'::regclass, 'catalogo.forma_aprendida'::regclass)")).fetchall())
    assert {"uq_candidato_documento_url", "uq_forma_aprendida_forma", "ck_candidato_documento_tipo",
            "ck_forma_aprendida_clase", "ck_forma_aprendida_estado", "fk_candidato_documento_candidato"} <= set(r)
    assert db.session.execute(sa.text(
        "select confdeltype from pg_constraint where conname='fk_candidato_documento_candidato'")).scalar() == "c"
