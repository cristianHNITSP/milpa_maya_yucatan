"""Etiqueta de qué es la página de un candidato, y la verificación que llena el precio.

Pedido: no descartar blogs ni fichas de fabricante, pero que se vea si es tienda o no.
"""
import uuid

from app.scraping.extractor import clasificar_fuente

PRODUCTO = '<script type="application/ld+json">{"@type":"Product","name":"Bomba X","offers":{"price":"%s","priceCurrency":"MXN"}}</script>'
BOTON = '<button class="add-to-cart">Agregar al carrito</button>'
ARTICULO = '<script type="application/ld+json">{"@type":"BlogPosting","headline":"Cómo elegir una bomba"}</script>'


def test_pdf_y_articulo_por_la_url():
    assert clasificar_fuente("https://fab.com/docs/ficha-bomba.PDF?v=2") == "ficha_pdf"
    assert clasificar_fuente("https://agro.com/2026/08/16/como-elegir-bomba/") == "articulo"
    assert clasificar_fuente("https://tienda.mx/blog/riego-por-goteo") == "articulo"


def test_tienda_fabricante_y_articulo_por_la_pagina():
    assert clasificar_fuente("https://tienda.mx/producto/bomba-x", PRODUCTO % "1500", 1500.0) == "tienda"
    assert clasificar_fuente("https://tienda.mx/producto/bomba-x", BOTON, None) == "tienda"
    # Ficha con precio 0 y sin botón (se cotiza): fabricante, no tienda.
    assert clasificar_fuente("https://fab.com/product/bomba-x", PRODUCTO % "0", 0) == "fabricante"
    assert clasificar_fuente("https://fab.com/guia-bombeo", ARTICULO, None) == "articulo"


def test_sin_html_solo_lo_que_dice_la_url():
    assert clasificar_fuente("https://tienda.mx/producto/x", None, 99.0) == "tienda"
    assert clasificar_fuente("https://tienda.mx/producto/x") is None


def test_la_verificacion_llena_el_precio_y_la_etiqueta(app, monkeypatch):
    """Antes solo miraba si seguía vivo: el que llegó sin precio se quedaba sin él."""
    from app import db
    from app.catalogo.models import CandidatoEvento, ProductoCandidato
    import app.tasks as tasks

    url = f"https://tienda-verif.mx/producto/bomba-{uuid.uuid4().hex[:8]}"
    with app.app_context():
        c = ProductoCandidato(tipo_producto="bomba", url=url, titulo_pagina="Bomba X")
        db.session.add(c)
        db.session.commit()
        cid = c.id
    monkeypatch.setattr("app.scraping.cliente.obtener_html", lambda u: ((PRODUCTO % "1500") + BOTON, None))
    try:
        tasks.verificar_candidatos_pendientes(ids=[cid])
        with app.app_context():
            c = db.session.get(ProductoCandidato, cid)
            assert float(c.precio_mxn) == 1500.0 and c.moneda == "MXN"
            assert c.tipo_fuente == "tienda"
            assert CandidatoEvento.query.filter_by(candidato_id=cid, tipo="precio_actualizado").count() == 1
    finally:
        with app.app_context():
            CandidatoEvento.query.filter_by(candidato_id=cid).delete()
            db.session.delete(db.session.get(ProductoCandidato, cid))
            db.session.commit()


def test_un_candidato_pdf_es_su_propio_documento():
    from app.tasks import _extraer_documentos
    docs = _extraer_documentos({"url": "https://fab.com/ficha-bomba.pdf", "titulo_pagina": "Ficha Bomba X"})
    assert docs == [{"url": "https://fab.com/ficha-bomba.pdf", "tipo": "ficha", "titulo": "Ficha Bomba X"}]


def test_descartar_borra_sus_pdf_pero_no_los_que_otro_usa(app, tmp_path, monkeypatch):
    """Pedido: si se descarta, se va con todo y PDF. Pero el PDF se guarda una vez por sha256:
    si otro candidato usa el mismo archivo, se queda."""
    from app import db
    from app.catalogo.fichas import borrar_huerfanas, soltar_documentos
    from app.catalogo.models import CandidatoDocumento, ProductoCandidato

    monkeypatch.setenv("FICHAS_DIR", str(tmp_path))
    solo, compartido = "a" * 64 + ".pdf", "b" * 64 + ".pdf"
    (tmp_path / solo).write_bytes(b"%PDF-1"); (tmp_path / compartido).write_bytes(b"%PDF-1")
    with app.app_context():
        uno = ProductoCandidato(tipo_producto="bomba", url=f"https://t.mx/{uuid.uuid4().hex}")
        otro = ProductoCandidato(tipo_producto="bomba", url=f"https://t.mx/{uuid.uuid4().hex}")
        uno.documentos.append(CandidatoDocumento(url="https://t.mx/a.pdf", tipo="ficha", ruta=solo))
        uno.documentos.append(CandidatoDocumento(url="https://t.mx/b.pdf", tipo="manual", ruta=compartido))
        otro.documentos.append(CandidatoDocumento(url="https://t.mx/b.pdf", tipo="manual", ruta=compartido))
        db.session.add_all([uno, otro]); db.session.commit()
        try:
            rutas = soltar_documentos(uno)
            db.session.commit()
            assert rutas == {solo, compartido}
            assert borrar_huerfanas(rutas) == 1
            assert not (tmp_path / solo).exists(), "el suyo se borra"
            assert (tmp_path / compartido).exists(), "el que otro candidato usa se queda"
            assert CandidatoDocumento.query.filter_by(candidato_id=uno.id).count() == 0
        finally:
            CandidatoDocumento.query.filter(CandidatoDocumento.candidato_id.in_([uno.id, otro.id])).delete()
            ProductoCandidato.query.filter(ProductoCandidato.id.in_([uno.id, otro.id])).delete()
            db.session.commit()


def test_los_pdf_de_un_producto_aprobado_se_ven_en_catalogo(app, tmp_path, monkeypatch):
    from flask_jwt_extended import create_access_token, get_csrf_token
    from app import db
    from app.catalogo.models import Bomba, CandidatoDocumento, ProductoCandidato

    monkeypatch.setenv("FICHAS_DIR", str(tmp_path))
    nombre = "c" * 64 + ".pdf"
    (tmp_path / nombre).write_bytes(b"%PDF-1.4 prueba")
    with app.app_context():
        bomba = Bomba.query.filter(Bomba.deleted_at.is_(None)).first()
        if bomba is None:
            import pytest
            pytest.skip("sin bombas en la base de pruebas")
        c = ProductoCandidato(tipo_producto="bomba", url=f"https://t.mx/{uuid.uuid4().hex}", estado="aprobado")
        c.documentos.append(CandidatoDocumento(url="https://t.mx/ficha.pdf", tipo="ficha", ruta=nombre,
                                               producto_tipo="bomba", producto_id=bomba.id))
        db.session.add(c); db.session.commit()
        bid, cid = bomba.id, c.id
        tok = create_access_token(identity="1", additional_claims={"nivel": 100})
    cli = app.test_client()
    cli.set_cookie("access_token_cookie", tok, domain="localhost")
    cli.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    try:
        r = cli.get(f"/api/catalogo/bombas/{bid}/documentos")
        assert r.status_code == 200
        docs = r.get_json()["documentos"]
        assert any(d["ruta"].startswith(f"/api/catalogo/bombas/{bid}/documentos/") for d in docs)
        pdf = cli.get([d for d in docs if d["url_origen"] == "https://t.mx/ficha.pdf"][0]["ruta"])
        assert pdf.status_code == 200 and pdf.data.startswith(b"%PDF")
        assert cli.get(f"/api/catalogo/paneles/{bid}/documentos/1").status_code == 404
    finally:
        with app.app_context():
            CandidatoDocumento.query.filter_by(candidato_id=cid).delete()
            db.session.delete(db.session.get(ProductoCandidato, cid)); db.session.commit()


def test_una_pagina_que_revienta_no_tumba_la_verificacion(app, monkeypatch):
    """En prod, una página con un atributo que BeautifulSoup+lxml no sabe leer tumbaba la corrida entera."""
    from app import db
    from app.catalogo.models import CandidatoEvento, ProductoCandidato
    import app.tasks as tasks

    with app.app_context():
        malo = ProductoCandidato(tipo_producto="bomba", url=f"https://rara.mx/producto/{uuid.uuid4().hex}")
        bueno = ProductoCandidato(tipo_producto="bomba", url=f"https://buena.mx/producto/{uuid.uuid4().hex}")
        db.session.add_all([malo, bueno]); db.session.commit()
        ids = [malo.id, bueno.id]

    def obtener(url):
        return ("<html revienta>", None) if "rara.mx" in url else ((PRODUCTO % "800") + BOTON, None)

    def puntaje(html, url=""):
        if "revienta" in html:
            raise ValueError("not enough values to unpack (expected 2, got 1)")
        return 4
    monkeypatch.setattr("app.scraping.cliente.obtener_html", obtener)
    monkeypatch.setattr("app.scraping.extractor.puntaje_pagina_producto", puntaje)
    try:
        r = tasks.verificar_candidatos_pendientes(ids=ids)
        assert r["revisados"] == 2 and r["precios"] == 1
        with app.app_context():
            assert float(db.session.get(ProductoCandidato, ids[1]).precio_mxn) == 800.0
            assert db.session.get(ProductoCandidato, ids[0]).enlace_verificado_en is not None
    finally:
        with app.app_context():
            CandidatoEvento.query.filter(CandidatoEvento.candidato_id.in_(ids)).delete()
            ProductoCandidato.query.filter(ProductoCandidato.id.in_(ids)).delete()
            db.session.commit()
