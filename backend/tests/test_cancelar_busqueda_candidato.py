"""Descartar (o aprobar) un candidato a media búsqueda la CANCELA.

Reportado: «descarté el candidato pero el bot seguía buscándolo en vez de
detenerse y decir producto descartado, búsqueda cancelada». En producción
(candidato 347) la búsqueda siguió 73 s después del descarte. La tarea solo
miraba el estado al arrancar y, al terminar, colgaba lo encontrado del
candidato aunque ya estuviera descartado.
"""
import uuid

import pytest
from sqlalchemy import text


@pytest.fixture
def candidato(app):
    from app import db
    from app.catalogo.models import BusquedaTiendas, ProductoCandidato
    c = ProductoCandidato(tipo_producto="bomba", url=f"https://tienda-cancel.mx/b-{uuid.uuid4().hex[:8]}",
                          titulo_pagina="Bomba solar de prueba 1HP")
    db.session.add(c)
    db.session.commit()
    yield c
    db.session.rollback()
    BusquedaTiendas.query.filter_by(clave=f"candidato:{c.id}").delete()
    db.session.delete(db.session.get(ProductoCandidato, c.id))
    db.session.commit()


def test_descartarlo_a_media_busqueda_la_cancela_y_no_escribe_nada(app, candidato, monkeypatch):
    import app.tasks as tasks
    from app import db
    from app.catalogo.models import ProductoCandidato

    publicados = []
    monkeypatch.setattr("app.tasks.publicar", lambda tipo, payload, **kw: publicados.append((tipo, payload)))
    monkeypatch.setattr("app.common.candado.soltar", lambda clave: None)
    vio = {}

    def busqueda_que_ve_el_descarte(marca, modelo, tipo, bitacora=None, **k):
        # Lo que pasa en la pantalla mientras el bot abre páginas: alguien lo descarta.
        with db.engine.begin() as cx:
            cx.execute(text("UPDATE catalogo.producto_candidato SET estado='descartado' WHERE id=:i"),
                        {"i": candidato.id})
        vio["detenerse"] = bitacora.pidio_pausa()
        return [{"url": "https://otra-tienda.mx/bomba-1hp", "tienda": "otra-tienda.mx", "precio_mxn": 1500}]

    monkeypatch.setattr("app.scraping.busqueda_abierta.buscar_mas_tiendas", busqueda_que_ve_el_descarte)

    assert tasks.buscar_mas_tiendas_candidato_tarea(candidato.id, 1) == {"estado": "cancelada"}

    assert vio["detenerse"] is True, "la bitácora tiene que pedir detenerse antes de la página siguiente"
    db.session.expire_all()
    assert (db.session.get(ProductoCandidato, candidato.id).fuentes_adicionales or []) == [], \
        "no se cuelga nada de un candidato descartado"
    finales = [p for t, p in publicados if t == "BUSQUEDA_TIENDAS_LISTA"]
    assert len(finales) == 1 and finales[0]["cancelada"] is True
    assert finales[0]["error"] == "Producto descartado: búsqueda cancelada."


def test_sin_descarte_la_busqueda_sigue_y_guarda_lo_que_encontro(app, candidato, monkeypatch):
    """El freno no estorba al caso normal."""
    import app.tasks as tasks
    from app import db
    from app.catalogo.models import ProductoCandidato

    monkeypatch.setattr("app.tasks.publicar", lambda tipo, payload, **kw: None)
    monkeypatch.setattr("app.common.candado.soltar", lambda clave: None)
    monkeypatch.setattr("app.tasks._encolar_documentos", lambda c: None)
    monkeypatch.setattr(
        "app.scraping.busqueda_abierta.buscar_mas_tiendas",
        lambda marca, modelo, tipo, bitacora=None, **k: (
            [] if bitacora.pidio_pausa() else [{"url": "https://otra-tienda.mx/b", "tienda": "otra-tienda.mx", "precio_mxn": 1500}]))

    assert tasks.buscar_mas_tiendas_candidato_tarea(candidato.id, 1)["estado"] == "listo"
    db.session.expire_all()
    fuentes = db.session.get(ProductoCandidato, candidato.id).fuentes_adicionales
    assert [f["url"] for f in fuentes] == ["https://otra-tienda.mx/b"]


def test_buscar_mas_tiendas_le_pasa_el_freno_al_recorrido_de_paginas(monkeypatch):
    """Sin esto la búsqueda de UN producto no se podía detener de ninguna forma."""
    from app.scraping import busqueda_abierta as ba

    visto = {}
    monkeypatch.setattr(ba, "_buscar_y_procesar", lambda *a, **k: visto.update(k) or [])
    b = ba.Bitacora()
    ba.buscar_mas_tiendas("Truper", "BOS-1/2", "bomba", bitacora=b)
    assert visto["sin_tiempo"] == b.pidio_pausa


def test_la_bitacora_dice_por_que_se_detiene():
    from app.scraping.busqueda_abierta import Bitacora
    pasos = []
    b = Bitacora(avisar=lambda pct, paso: pasos.append(paso), pausa=lambda: True,
                 al_detener="Cancelando: el candidato ya se revisó")
    assert b.pidio_pausa() is True
    assert pasos[-1] == "Cancelando: el candidato ya se revisó"
