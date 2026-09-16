"""El documento de propuesta: un capítulo por zona, la lista de compra y
cuándo regar, todo desde lo guardado.

Se arma igual que en el worker (`tasks.py::_generar_reporte`):
`por_zona.calculo_de_proyecto` sobre un proyecto guardado por los endpoints
reales, y `generador.construir_pdf` con eso. Se lee el texto del PDF y su
índice de marcadores, que es lo que ve quien lo abre.
"""
import io
import re

from pypdf import PdfReader

from app import db
from app.calculos.models import ProyectoDimensionamiento
from app.calculos.por_zona import calculo_de_proyecto, zonas_con_datos
from app.reportes import generador
# Los ayudantes y el cliente con limpieza de las pruebas de zonas: mismas
# parcelas de prueba, mismo rincón de Yucatán con clima resoluble.
from test_zonas_de_riego import (  # noqa: F401  (cliente es un fixture)
    D, LAT, LNG, _crear_parcela_en_fila, _guardar, cliente)


# ── El tope de páginas ─────────────────────────────────────────────────
#
# Unas seis páginas fijas (portada, índice, parcela, compra, precios) y, por
# zona, unas cinco de su capítulo y tres de su horario; la memoria de
# cálculo añade tres o cuatro. Medido en los proyectos de desarrollo: una
# zona 14 y 17 páginas, dos zonas 24 y 30. El tope deja holgura para la
# tabla de precios, que crece con el catálogo, pero salta si alguien
# multiplica escenarios por zonas o repite el capítulo entero dos veces.
def tope_de_paginas(n_zonas, tipo):
    return 10 + (13 if tipo == "tecnico" else 9) * n_zonas


def _parcela_de_dos_pozos(c, H):
    pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
    c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
           json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
    c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
    return pid


def _documento(proyecto_id, **kw):
    db.session.expire_all()
    proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
    zonas = zonas_con_datos(calculo_de_proyecto(proyecto))
    zona_numero = kw.get("zona_numero")
    if zona_numero is not None:
        zonas = [z for z in zonas if z["numero"] == zona_numero]
    pdf = generador.construir_pdf(
        proyecto, zonas, zonas_totales=len(proyecto.parcela.zonas_extra) + 1, **kw)
    lector = PdfReader(io.BytesIO(pdf))
    # Espacios normalizados: una celda estrecha parte "2 bombas y 2
    # controladores" en dos renglones y eso no es lo que se prueba.
    texto = re.sub(r"\s+", " ", " ".join(p.extract_text() or "" for p in lector.pages))
    return lector, texto


def test_dos_zonas_un_capitulo_cada_una_y_la_lista_de_compra(app, cliente):
    c, _, H = cliente
    with app.app_context():
        proyecto_id = _guardar(c, H, _parcela_de_dos_pozos(c, H))["proyecto_id"]
        lector, texto = _documento(proyecto_id)

        assert "Capítulo 3: Zona 1" in texto and "Capítulo 4: Zona 2" in texto, (
            "cada zona es un sistema y lleva su propio capítulo")
        # La lista de compra: una línea por zona y los totales, sin un
        # "total de la parcela" que finja ser un sistema.
        assert "Para la zona 1:" in texto and "Para la zona 2:" in texto
        assert "2 bombas y 2 controladores" in texto
        assert "En total se requerirán 2 bombas" in texto
        assert "Total de la parcela" not in texto
        # Los dos escenarios en el mismo documento.
        assert "Con supuestos prudentes" in texto and "Con supuestos optimistas" in texto
        # Cuándo regar: el sol UNA vez (es de la parcela) y cada zona con su
        # nombre en sus gráficas, sus turnos, su lluvia y su tabla.
        for rotulo in ("Cuándo regar", "Las horas de sol de la parcela",
                       "Zona 1: cuándo prender y apagar", "Zona 2: cuándo prender y apagar",
                       "Zona 1 · Agua del día y hora de apagar", "Zona 2 · El horario, mes a mes",
                       "Si llueve en la Zona 1", "Si cayó la mitad",
                       "Toda la parcela: cuándo queda todo apagado"):
            assert rotulo in texto, f"falta «{rotulo}»"
        # "El plus ecológico" se RETIRÓ a propósito con el bloque `ecologico`
        # de calculos/horario_riego.py (pedido: "esto sobra"); el documento
        # no debe volver a traerlo.
        assert "El plus ecológico" not in texto, "el bloque ecológico se retiró y no debe reaparecer"
        assert texto.count("Las horas de sol de la parcela") == 2, "el sol va una sola vez (más el índice)"
        assert "Riego de " in texto and "Apagar a las " in texto, (
            "los diagramas tienen que decir la ventana de riego y la hora de apagar")
        # Sin memoria en la propuesta; con ella en el técnico.
        assert "Memoria de cálculo" not in texto
        assert len(lector.pages) <= tope_de_paginas(2, "propuesta"), len(lector.pages)

        lector_t, texto_t = _documento(proyecto_id, tipo="tecnico")
        assert "Memoria de cálculo" in texto_t
        assert texto_t.count("Carga dinámica total") >= 2, "una memoria por zona"
        assert len(lector_t.pages) <= tope_de_paginas(2, "tecnico"), len(lector_t.pages)


def test_el_indice_lleva_a_su_pagina_y_se_puede_pulsar(app, cliente):
    c, _, H = cliente
    with app.app_context():
        proyecto_id = _guardar(c, H, _parcela_de_dos_pozos(c, H))["proyecto_id"]
        lector, _ = _documento(proyecto_id)

        # Los marcadores del PDF (el panel lateral del visor).
        capitulos = [e for e in lector.outline if not isinstance(e, list)]
        titulos = [e.title for e in capitulos]
        assert titulos[:2] == ["Capítulo 1: Tu parcela", "Capítulo 2: Resumen y lista de compra"]
        assert "Capítulo 5: Cuándo regar" in titulos

        # El índice impreso dice la misma página a la que lleva el marcador.
        indice = "\n".join((lector.pages[i].extract_text() or "") for i in (1, 2))
        for e in capitulos:
            pagina = lector.get_destination_page_number(e) + 1
            assert re.search(re.escape(e.title) + r"\s+" + str(pagina) + r"\b", indice), (
                f"el índice no dice que «{e.title}» está en la página {pagina}")
            # Y el capítulo empieza de verdad ahí.
            assert e.title in (lector.pages[pagina - 1].extract_text() or "")

        # Cada renglón del índice es un enlace interno.
        enlaces = [a.get_object() for a in lector.pages[1].get("/Annots") or []]
        assert sum(1 for a in enlaces if a.get("/Subtype") == "/Link") >= len(capitulos) - 1


def test_una_sola_zona_no_habla_de_zonas(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        lector, texto = _documento(_guardar(c, H, pid)["proyecto_id"])

        assert "Capítulo 3: Tu sistema" in texto
        assert "Zona" not in texto, (
            "una parcela de un solo pozo no debe mencionar zonas en ningún sitio")
        assert "Hace falta:" in texto and "2 bombas" not in texto
        assert "Las horas de sol de la parcela" in texto and "Cuándo prender y apagar la bomba" in texto
        assert "Toda la parcela: cuándo queda todo apagado" not in texto
        assert len(lector.pages) <= tope_de_paginas(1, "propuesta"), len(lector.pages)


def test_el_documento_de_una_zona_se_identifica_en_el_papel(app, cliente):
    """El PDF separado de la zona 2, impreso junto al de la zona 1, tiene
    que poder distinguirse sin comparar cifras."""
    c, _, H = cliente
    with app.app_context():
        proyecto_id = _guardar(c, H, _parcela_de_dos_pozos(c, H))["proyecto_id"]
        _, texto = _documento(proyecto_id, zona_numero=2)

        assert "Zona 2 de 2" in texto
        assert "SOLO del pozo de la Zona 2" in texto
        assert "Capítulo 3: Zona 2" in texto and "Zona 1" not in texto
        assert "1 bombas" not in texto, "con una sola zona no hay totales que sumar"
