"""Maquetador del manual: la retícula del PDF de propuesta de SIMDES
(Carta, 15 mm a los lados, 29 arriba, 22 abajo; encabezado ligero con filete,
folio y capítulo abajo) llevada a DOCX."""
import io
import re
import uuid
import zipfile
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from PIL import Image, ImageDraw, ImageFont
from docx.shared import Mm, Pt, RGBColor

AQUI = Path(__file__).parent
FUENTES = Path(__file__).resolve().parents[2] / "backend" / "app" / "reportes" / "recursos" / "fuentes"

AZUL, TINTA, GRIS = "235C74", "121A1C", "6E7372"
FILO, SUAVE, HUECO = "D2D4D0", "FAFBF6", "EEF3F5"
ANCHO = Mm(185.9)
CAPTURAS = AQUI / "capturas"
# Alto del hueco de una captura, por tamaño.
ALTO_HUECO = {"pantalla": Pt(330), "media": Pt(220), "recorte": Pt(130)}
PRODUCTO = "SIMDES, manual de usuario"


def _rgb(h):
    return RGBColor.from_string(h)


def _fuente(rpr_padre, nombre):
    """rFonts explícito en los cuatro alfabetos y sin tema: si queda un
    `asciiTheme` heredado de la plantilla, Word lo prefiere al nombre."""
    rpr = rpr_padre.get_or_add_rPr()
    rf = rpr.find(qn("w:rFonts"))
    if rf is None:
        rf = OxmlElement("w:rFonts")
        rpr.insert(0, rf)
    for a in list(rf.attrib):
        rf.attrib.pop(a)
    for a in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        rf.set(qn(a), nombre)


def _borde_inferior(p, color, sz, espacio=1):
    ppr = p._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    b = OxmlElement("w:bottom")
    for k, v in (("w:val", "single"), ("w:sz", str(sz)), ("w:space", str(espacio)), ("w:color", color)):
        b.set(qn(k), v)
    bdr.append(b)
    ppr.append(bdr)


def _campo(p, instr, cache, **fmt):
    for tipo, texto in (("begin", None), (None, instr), ("separate", None), (None, cache), ("end", None)):
        r = p.add_run()
        _fmt(r, **fmt)
        if tipo:
            fc = OxmlElement("w:fldChar")
            fc.set(qn("w:fldCharType"), tipo)
            r._r.append(fc)
        elif texto == instr:
            it = OxmlElement("w:instrText")
            it.set(qn("xml:space"), "preserve")
            it.text = f" {instr} "
            r._r.append(it)
        else:
            r.text = texto


def _fmt(run, fuente="Inter", size=None, color=None, bold=None):
    _fuente(run._r, fuente)
    if size:
        run.font.size = Pt(size)
    if color:
        run.font.color.rgb = _rgb(color)
    if bold is not None:
        run.bold = bold


def _interlineado(pf, alto, antes=0, despues=0):
    # MÍNIMO, nunca exacto: con interlineado exacto, Word y OnlyOffice
    # recortan cualquier imagen pegada en el párrafo a la altura de la línea
    # (reportado: "si pongo una imagen se bugea", y la única salida era
    # dejarla flotante). Para el texto da lo mismo: Inter a 11 pt ya mide
    # ~13.3 pt de línea.
    pf.line_spacing_rule = WD_LINE_SPACING.AT_LEAST
    pf.line_spacing = Pt(alto)
    pf.space_before = Pt(antes)
    pf.space_after = Pt(despues)


def _hueco(que, ancho, alto):
    """PNG del hueco de una captura: fondo claro, filo punteado y qué va ahí.
    Es una IMAGEN (no una tabla) para poder reemplazarla en cualquier editor."""
    k = 4  # px por pt
    w, h = int(ancho / 12700 * k), int(alto / 12700 * k)
    im = Image.new("RGB", (w, h), "#" + HUECO)
    dib = ImageDraw.Draw(im)
    for x in range(0, w, 28):
        dib.line([(x, 1), (x + 14, 1)], fill="#9FB4BD", width=3)
        dib.line([(x, h - 2), (x + 14, h - 2)], fill="#9FB4BD", width=3)
    for y in range(0, h, 28):
        dib.line([(1, y), (1, y + 14)], fill="#9FB4BD", width=3)
        dib.line([(w - 2, y), (w - 2, y + 14)], fill="#9FB4BD", width=3)
    texto = re.sub(r"^el ", "l ", que)  # "de el formulario" → "del formulario"
    lineas = [(f"Anexa aquí imagen de{'' if texto != que else ' '}{texto}", 11, AZUL),
              ("Selecciona este recuadro y usa «Reemplazar imagen»", 8, GRIS)]
    fuentes = [ImageFont.truetype(str(FUENTES / "Inter-Regular.ttf"), t * k) for _, t, _ in lineas]
    altos = [f.getbbox(t)[3] for (t, _, _), f in zip(lineas, fuentes)]
    y = (h - sum(altos) - 10 * k) / 2
    for (t, _, color), f, a in zip(lineas, fuentes, altos):
        dib.text(((w - dib.textlength(t, font=f)) / 2, y), t, font=f, fill="#" + color)
        y += a + 10 * k
    buf = io.BytesIO()
    im.save(buf, "PNG", optimize=True)
    buf.seek(0)
    return buf


def _sin_tabs_de_plantilla(p):
    for pos in (Mm(82.55), Mm(165.1)):
        p.paragraph_format.tab_stops.add_tab_stop(pos, WD_TAB_ALIGNMENT.CLEAR)


# Orden de hijos que exige el esquema de WordprocessingML. python-docx pone
# en su sitio lo que él crea; lo que se agrega a mano aquí va al final y Word
# puede dar el archivo por dañado.
_ORDEN = {
    "pPr": "pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers "
           "pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE "
           "autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents "
           "suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle "
           "rPr sectPr pPrChange",
    "rPr": "rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint "
           "noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u "
           "effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath",
    "tblPr": "tblStyle tblpPr tblOverlap bidiVisual tblStyleRowBandSize tblStyleColBandSize tblW jc "
             "tblCellSpacing tblInd tblBorders shd tblLayout tblCellMar tblLook tblCaption tblDescription",
    "tcPr": "cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText "
            "vAlign hideMark",
}
_ORDEN = {qn("w:" + k): {qn("w:" + n): i for i, n in enumerate(v.split())} for k, v in _ORDEN.items()}


def ordenar_segun_esquema(raiz):
    for el in raiz.iter(*_ORDEN):
        orden = _ORDEN[el.tag]
        hijos = list(el)
        hijos.sort(key=lambda h: orden.get(h.tag, len(orden)))
        for h in hijos:
            el.append(h)


def _anchos_fijos(tabla, anchos):
    """Word respeta `cell.width`; LibreOffice lee la rejilla. Se fijan las dos
    y el trazado fijo, o las columnas salen repartidas por igual."""
    tabla.autofit = False
    tblpr = tabla._tbl.tblPr
    lay = OxmlElement("w:tblLayout")
    lay.set(qn("w:type"), "fixed")
    tblpr.append(lay)
    ancho = OxmlElement("w:tblW")
    ancho.set(qn("w:w"), str(int(sum(anchos) / 635)))
    ancho.set(qn("w:type"), "dxa")
    for viejo in tblpr.findall(qn("w:tblW")):
        tblpr.remove(viejo)
    tblpr.append(ancho)
    for col, w in zip(tabla._tbl.tblGrid.findall(qn("w:gridCol")), anchos):
        col.set(qn("w:w"), str(int(w / 635)))
    for fila in tabla.rows:
        for celda, w in zip(fila.cells, anchos):
            celda.width = w


class Manual:
    def __init__(self, paginas=None, producto=PRODUCTO):
        # `paginas`: {marcador: folio} de la pasada anterior, para el índice.
        # `producto`: el texto del encabezado de cada página interior — el
        # manual dice "SIMDES, manual de usuario"; otros documentos (p. ej.
        # requisitos e infraestructura) necesitan el suyo propio, así que ya
        # no es una constante fija de módulo, es un dato de ESTE documento.
        self.producto = producto
        self.paginas = paginas or {}
        self.doc = Document()
        self.titulos = []  # (nivel, texto, marcador)
        self._n_marca = 0
        self._cap = 0
        self._sec = 0
        self._n_imagen = 0
        self.huecos = 0  # capturas que faltan
        self._estilos()
        s = self.doc.sections[0]
        s.page_width, s.page_height = Mm(215.9), Mm(279.4)
        s.left_margin = s.right_margin = Mm(15)
        s.top_margin, s.bottom_margin = Mm(29), Mm(22)
        s.header_distance, s.footer_distance = Mm(9), Mm(9)

    # ── Estilos ──────────────────────────────────────────────────────────
    def _estilos(self):
        st = self.doc.styles
        normal = st["Normal"]
        _fuente(normal.element, "Inter")
        normal.font.size = Pt(11)
        normal.font.color.rgb = _rgb(TINTA)
        lang = OxmlElement("w:lang")
        lang.set(qn("w:val"), "es-MX")
        normal.element.get_or_add_rPr().append(lang)
        _interlineado(normal.paragraph_format, 13.2, 0, 4.25)

        def estilo(nombre, base="Normal", **k):
            try:
                e = st[nombre]
            except KeyError:
                e = st.add_style(nombre, 1)
            e.base_style = st[base]
            e.font.italic = False
            _fuente(e.element, k.get("fuente", "Inter"))
            e.font.size = Pt(k.get("size", 11))
            e.font.bold = k.get("bold", False)
            e.font.color.rgb = _rgb(k.get("color", TINTA))
            _interlineado(e.paragraph_format, k.get("linea", 13.2), k.get("antes", 0), k.get("despues", 4.25))
            e.paragraph_format.keep_with_next = k.get("junto", False)
            return e

        estilo("Heading 1", size=18, bold=True, color=AZUL, linea=24, despues=29.8, junto=True)
        estilo("Heading 2", size=14, color=AZUL, linea=18, antes=26, despues=10.9, junto=True)
        estilo("Heading 3", size=11, bold=True, linea=13.2, antes=13, despues=4.25, junto=True)
        for n in ("Heading 1", "Heading 2", "Heading 3"):
            rpr = st[n].element.get_or_add_rPr()
            for c in rpr.findall(qn("w:color")):
                c.attrib.pop(qn("w:themeColor"), None)
        estilo("Lista", despues=2.83)
        estilo("Nota", size=9, color=GRIS, linea=11.5, despues=6)
        # Los del índice con su nombre de Word ("toc 1", "toc 2"): así, al
        # pedir «Actualizar tabla» en Word u OnlyOffice, las entradas nuevas
        # salen con este mismo formato (filete abajo incluido).
        for nombre, k in (("toc 1", dict(linea=14, antes=7, despues=1.5)),
                          ("toc 2", dict(size=9, color=GRIS, linea=12, antes=1.5, despues=1.5))):
            e = estilo(nombre, **k)
            ppr = e.element.get_or_add_pPr()
            ppr.append(parse_xml(f'<w:pBdr {nsdecls("w")}><w:bottom w:val="single" w:sz="2" '
                                 f'w:space="2" w:color="{FILO}"/></w:pBdr>'))
            ppr.append(parse_xml(f'<w:tabs {nsdecls("w")}><w:tab w:val="right" '
                                 f'w:pos="{int(ANCHO / 635) - (0 if nombre == "toc 1" else 283)}"/></w:tabs>'))
            if nombre == "toc 2":
                e.paragraph_format.left_indent = Mm(5)
        # El título "Contenido": se ve como capítulo, pero NO es Heading 1
        # (si lo fuera, el índice al actualizarse se listaría a sí mismo).
        estilo("TOC Heading", size=18, bold=True, color=AZUL, linea=24, despues=29.8, junto=True)
        e = estilo("Caption", size=9, color=AZUL, linea=12, antes=4, despues=0)
        e.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER

    # ── Piezas de página ─────────────────────────────────────────────────
    def _encabezado_y_pie(self, seccion, etiqueta):
        seccion.header.is_linked_to_previous = False
        seccion.footer.is_linked_to_previous = False
        h = seccion.header.paragraphs[0]
        h.text = ""
        _interlineado(h.paragraph_format, 22, 0, 0)
        _fmt(h.add_run(self.producto), fuente="Inter Light", size=18, color=AZUL)
        _borde_inferior(h, AZUL, 4, 4)
        f = seccion.footer.paragraphs[0]
        f.text = ""
        _interlineado(f.paragraph_format, 18, 0, 0)
        _sin_tabs_de_plantilla(f)
        f.paragraph_format.tab_stops.add_tab_stop(ANCHO, WD_TAB_ALIGNMENT.RIGHT)
        _campo(f, "PAGE", "1", size=8, color=AZUL, bold=True)
        r = f.add_run("\t" + etiqueta)
        _fmt(r, fuente="Inter Light", size=15, color=AZUL)

    def _seccion_nueva(self, etiqueta=None):
        if self._sec == 0:
            s = self.doc.sections[0]
        else:
            s = self.doc.add_section(WD_SECTION.NEW_PAGE)
        self._sec += 1
        if etiqueta is None:
            s.header.is_linked_to_previous = False
            s.footer.is_linked_to_previous = False
            for parte in (s.header, s.footer):
                parte.paragraphs[0].text = ""
        else:
            self._encabezado_y_pie(s, etiqueta)
        return s

    def _marca(self, p):
        self._n_marca += 1
        nombre = f"_Man{self._n_marca:03d}"
        ini = OxmlElement("w:bookmarkStart")
        ini.set(qn("w:id"), str(self._n_marca))
        ini.set(qn("w:name"), nombre)
        fin = OxmlElement("w:bookmarkEnd")
        fin.set(qn("w:id"), str(self._n_marca))
        p._p.insert(1, ini)
        p._p.append(fin)
        return nombre

    def _texto(self, p, texto, size=None, color=None):
        """`**negrita**` en línea; nada más."""
        for i, trozo in enumerate(re.split(r"\*\*", texto)):
            if trozo:
                r = p.add_run(trozo)
                _fmt(r, size=size, color=color, bold=True if i % 2 else None)

    # ── Portada, índice y final ──────────────────────────────────────────
    def portada(self, titulo, subtitulo, linea1, linea2, colofon):
        s = self._seccion_nueva(None)
        h = s.header.paragraphs[0]
        _interlineado(h.paragraph_format, 30, 0, 0)
        h.add_run().add_picture(str(AQUI / "hoja.png"), height=Mm(8))
        _fmt(h.add_run("  SIM"), size=20, color=TINTA, bold=True)
        _fmt(h.add_run("DES"), size=20, color=AZUL, bold=True)
        f = s.footer.paragraphs[0]
        _sin_tabs_de_plantilla(f)
        f.paragraph_format.tab_stops.add_tab_stop(ANCHO, WD_TAB_ALIGNMENT.RIGHT)
        f.add_run().add_picture(str(AQUI / "logo-cicy.png"), width=Mm(30))
        _fmt(f.add_run("\t" + colofon), size=8, color=GRIS)
        d = self.doc
        p = d.add_paragraph()
        _interlineado(p.paragraph_format, 190, 0, 0)
        p = d.add_paragraph()
        _interlineado(p.paragraph_format, 50, 0, 10)
        _fmt(p.add_run(titulo), fuente="Inter Light", size=40, color=AZUL)
        p = d.add_paragraph()
        _interlineado(p.paragraph_format, 20, 0, 30)
        _fmt(p.add_run(subtitulo), size=15, color=GRIS)
        p = d.add_paragraph()
        _fmt(p.add_run(linea1), bold=True)
        p = d.add_paragraph()
        _interlineado(p.paragraph_format, 13.2, 0, 22)
        _fmt(p.add_run(linea2))

    def indice(self, entradas):
        """`entradas`: [(nivel, texto, marcador)] de una pasada previa. El
        folio va como campo PAGEREF con el valor medido ya puesto: Word lo
        refresca al imprimir, y abre mostrando el número correcto."""
        self._seccion_nueva("Contenido")
        self.doc.add_paragraph("Contenido", style="TOC Heading")
        # Un ÍNDICE de verdad (campo TOC dentro de su control de contenido),
        # con las entradas ya escritas como resultado guardado: abre con los
        # folios medidos, y «Actualizar tabla» lo rehace desde los títulos
        # (añadir o renombrar uno ya no deja el índice viejo). Antes eran
        # líneas sueltas que ningún editor reconocía como índice.
        cuerpo = self.doc.element.body
        sdt = parse_xml(f'<w:sdt {nsdecls("w")}><w:sdtPr><w:docPartObj>'
                        '<w:docPartGallery w:val="Table of Contents"/><w:docPartUnique/>'
                        '</w:docPartObj></w:sdtPr><w:sdtContent/></w:sdt>')
        contenido_sdt = sdt.find(qn("w:sdtContent"))
        primera = None
        for nivel, texto, marca in entradas:
            p = self.doc.add_paragraph(style=f"toc {nivel}")
            if primera is None:
                primera = p
                for tipo, instr in (("begin", None), (None, ' TOC \\o "1-2" \\h \\z \\u '), ("separate", None)):
                    rr = OxmlElement("w:r")
                    if tipo:
                        fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), tipo); rr.append(fc)
                    else:
                        it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = instr; rr.append(it)
                    p._p.append(rr)
            enlace = OxmlElement("w:hyperlink")
            enlace.set(qn("w:anchor"), marca)
            r = OxmlElement("w:r")
            enlace.append(r)
            p._p.append(enlace)
            from docx.text.run import Run
            run = Run(r, p)
            run.text = texto
            _fmt(run, size=11 if nivel == 1 else 9, color=TINTA if nivel == 1 else GRIS)
            p.add_run("\t")
            _campo(p, f"PAGEREF {marca} \\h", str(self.paginas.get(marca, 0)),
                   size=11 if nivel == 1 else 9, color=TINTA if nivel == 1 else GRIS)
            contenido_sdt.append(p._p)
        if primera is not None:
            fin = OxmlElement("w:r")
            fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), "end"); fin.append(fc)
            contenido_sdt[-1].append(fin)
        cuerpo.insert(len(cuerpo) - 1, sdt)

    def contraportada(self, lineas):
        self._seccion_nueva(None)
        d = self.doc
        p = d.add_paragraph()
        _interlineado(p.paragraph_format, 300, 0, 0)
        for i, (titulo, texto) in enumerate(lineas):
            p = d.add_paragraph()
            _interlineado(p.paragraph_format, 15.04, 0, 0)
            _fmt(p.add_run(titulo), size=12, bold=True)
            p = d.add_paragraph()
            _interlineado(p.paragraph_format, 15.04, 0, 17.45)
            _fmt(p.add_run(texto), size=11)
        p = d.add_paragraph()
        p.paragraph_format.space_before = Pt(30)
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        p.add_run().add_picture(str(AQUI / "logo-cicy.png"), width=Mm(30))

    # ── Contenido ────────────────────────────────────────────────────────
    def capitulo(self, titulo):
        self._cap += 1
        self._sub = 0
        self._seccion_nueva(titulo)
        texto = f"Capítulo {self._cap}: {titulo}"
        p = self.doc.add_paragraph(texto, style="Heading 1")
        self.titulos.append((1, texto, self._marca(p)))

    def seccion(self, titulo):
        self._sub += 1
        texto = f"{self._cap}.{self._sub}: {titulo}"
        p = self.doc.add_paragraph(texto, style="Heading 2")
        self.titulos.append((2, texto, self._marca(p)))

    def subtitulo(self, texto):
        self.doc.add_paragraph(texto, style="Heading 3")

    def parrafo(self, texto):
        p = self.doc.add_paragraph()
        self._texto(p, texto)
        return p

    def nota(self, texto):
        p = self.doc.add_paragraph(style="Nota")
        self._texto(p, texto, size=9, color=GRIS)

    def lista(self, items, numerada=False):
        for i, it in enumerate(items, 1):
            p = self.doc.add_paragraph(style="Lista")
            pf = p.paragraph_format
            pf.left_indent, pf.first_line_indent = Mm(6), Mm(-5)
            pf.tab_stops.add_tab_stop(Mm(6))
            _fmt(p.add_run(f"{i}." if numerada else "•"), color=AZUL if numerada else None,
                 bold=True if numerada else None)
            p.add_run("\t")
            self._texto(p, it)
            # Una lista corta no se parte entre páginas.
            pf.keep_with_next = len(items) <= 6 and i < len(items)
        self.doc.paragraphs[-1].paragraph_format.space_after = Pt(8)

    def pasos(self, items):
        self.lista(items, numerada=True)

    def imagen(self, que, tam="pantalla", captura=None, ancho_mm=None, pie=None):
        """Una captura con su pie «Imagen N …» (campo SEQ, el mismo que pone
        «Insertar leyenda» de Word/OnlyOffice: se renumera solo).

        Si `capturas/<captura>` existe, va la captura real; si no, un HUECO que
        también es una imagen, en línea, en su propio párrafo. Nada de tablas
        ni de interlineado exacto: se selecciona y se usa «Reemplazar imagen»
        (o se borra y se inserta otra en ese renglón) y la nueva queda en línea,
        centrada y sin recortes. Reportado: "si pongo una imagen se bugea", con
        el hueco de antes (una tabla de alto fijo) la única salida era dejarla
        flotante. El aire de arriba es menor que el de abajo: la sombra de la
        captura come espacio visual."""
        d = self.doc
        if d.paragraphs:
            d.paragraphs[-1].paragraph_format.keep_with_next = True
        arriba = d.add_paragraph()
        _interlineado(arriba.paragraph_format, 14.35, 0, 0)
        arriba.paragraph_format.keep_with_next = True
        p = d.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        p.paragraph_format.keep_with_next = True
        alto = ALTO_HUECO[tam]
        ruta = CAPTURAS / captura if captura else None
        if ruta and ruta.exists():
            w, h = Image.open(ruta).size
            ancho = Mm(ancho_mm) if ancho_mm else min(ANCHO, int(alto * w / h))
            p.add_run().add_picture(str(ruta), width=ancho)
        else:
            self.huecos += 1
            p.add_run().add_picture(_hueco(que, ANCHO, alto), width=ANCHO, height=alto)
        # Texto alternativo: dice qué captura va ahí aunque se reemplace.
        p._p.findall(".//" + qn("wp:docPr"))[-1].set("descr", f"Captura de {que}")
        self._n_imagen += 1
        texto = pie or (que[0].upper() + que[1:] + ".")
        texto = re.sub(r"^(El|La|Los|Las) ", lambda m: "", texto)
        texto = texto[0].upper() + texto[1:]
        leyenda = d.add_paragraph(style="Caption")
        _fmt(leyenda.add_run("Imagen "), size=9, color=AZUL)
        _campo(leyenda, "SEQ Imagen \\* ARABIC", str(self._n_imagen), size=9, color=AZUL)
        _fmt(leyenda.add_run(" " + texto), size=9, color=AZUL)
        abajo = d.add_paragraph()
        _interlineado(abajo.paragraph_format, 18, 0, 0)

    def figura(self, ruta, ancho_mm=None, pie=None):
        """Una imagen REAL (gráfico, diagrama), a diferencia de `imagen()`
        que es el hueco punteado para que el usuario pegue una captura.
        Mismo aire arriba/abajo asimétrico que `imagen()`, por el mismo
        motivo: una sombra o un borde inferior come espacio visual."""
        d = self.doc
        if d.paragraphs:
            d.paragraphs[-1].paragraph_format.keep_with_next = True
        arriba = d.add_paragraph()
        _interlineado(arriba.paragraph_format, 14.35, 0, 0)
        arriba.paragraph_format.keep_with_next = True
        p = d.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.keep_with_next = bool(pie)
        # SIN esto el párrafo hereda el interlineado EXACTO de 13.2 pt del
        # estilo Normal, y Word recorta la imagen a esa altura de línea: se
        # ve solo una tira de 13.2 pt del fondo de la imagen. Mismo bug que
        # ya se corrigió una vez con el logo del CICY en `contraportada`.
        p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        p.add_run().add_picture(ruta, width=Mm(ancho_mm) if ancho_mm else ANCHO)
        if pie:
            pp = d.add_paragraph()
            pp.alignment = WD_ALIGN_PARAGRAPH.CENTER
            _interlineado(pp.paragraph_format, 12.5, 4, 0)
            _fmt(pp.add_run(pie), size=9, color=GRIS)
        abajo = d.add_paragraph()
        _interlineado(abajo.paragraph_format, 18, 0, 0)

    def tabla(self, encabezados, filas, anchos_mm):
        d = self.doc
        if d.paragraphs:
            d.paragraphs[-1].paragraph_format.keep_with_next = True
        t = d.add_table(rows=1 + len(filas), cols=len(encabezados))
        t.alignment = WD_TABLE_ALIGNMENT.LEFT
        tblpr = t._tbl.tblPr
        bordes = OxmlElement("w:tblBorders")
        for lado in ("top", "left", "bottom", "right", "insideH", "insideV"):
            b = OxmlElement(f"w:{lado}")
            for k, v in (("w:val", "single"), ("w:sz", "4"), ("w:color", FILO)):
                b.set(qn(k), v)
            bordes.append(b)
        tblpr.append(bordes)
        mar = OxmlElement("w:tblCellMar")
        for lado, v in (("top", 70), ("bottom", 70), ("left", 110), ("right", 110)):
            e = OxmlElement(f"w:{lado}")
            e.set(qn("w:w"), str(v))
            e.set(qn("w:type"), "dxa")
            mar.append(e)
        tblpr.append(mar)
        total = sum(anchos_mm)
        _anchos_fijos(t, [Mm(185.9 * a / total) for a in anchos_mm])
        for i, fila in enumerate(t.rows):
            fila._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
            if i == 0:
                fila._tr.get_or_add_trPr().append(OxmlElement("w:tblHeader"))
            valores = encabezados if i == 0 else filas[i - 1]
            for j, celda in enumerate(fila.cells):
                fondo = AZUL if i == 0 else (SUAVE if i % 2 == 0 else "FFFFFF")
                som = OxmlElement("w:shd")
                som.set(qn("w:val"), "clear")
                som.set(qn("w:fill"), fondo)
                celda._tc.get_or_add_tcPr().append(som)
                p = celda.paragraphs[0]
                _interlineado(p.paragraph_format, 11.5, 0, 0)
                if i == 0:
                    _fmt(p.add_run(valores[j]), size=9, color="FFFFFF", bold=True)
                else:
                    self._texto(p, valores[j], size=9)
        espacio = d.add_paragraph()
        _interlineado(espacio.paragraph_format, 14, 0, 0)

    # ── Guardar, con las fuentes dentro ──────────────────────────────────
    def guardar(self, destino, titulo):
        cp = self.doc.core_properties
        cp.title, cp.author, cp.language = titulo, "SIMDES", "es-MX"
        cp.subject = "Manual de usuario de la aplicación SIMDES"
        for parte in [self.doc.element, self.doc.styles.element] + [
                x._element for sec in self.doc.sections for x in (sec.header, sec.footer)]:
            ordenar_segun_esquema(parte)
        self.doc.save(destino)
        incrustar_fuentes(destino)


def _ofuscar(datos, guid):
    """ECMA-376 §17.8.1: los primeros 32 bytes, XOR con la clave que sale del
    GUID leído al revés."""
    hexa = guid.strip("{}").replace("-", "")
    clave = bytes(int(hexa[30 - 2 * i:32 - 2 * i], 16) for i in range(16))
    datos = bytearray(datos)
    for i in range(32):
        datos[i] ^= clave[i % 16]
    return bytes(datos)


def incrustar_fuentes(ruta):
    familias = {
        "Inter": {"embedRegular": "Inter-Regular.ttf", "embedBold": "Inter-Bold.ttf"},
        "Inter Light": {"embedRegular": "Inter-Light.ttf"},
    }
    tmp = Path(str(ruta) + ".tmp")
    with zipfile.ZipFile(ruta) as zin:
        partes = {n: zin.read(n) for n in zin.namelist()}
    tabla = partes["word/fontTable.xml"].decode()
    rels = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">']
    fuentes_xml = []
    n = 0
    for familia, pesos in familias.items():
        embeds = []
        for etiqueta, archivo in pesos.items():
            n += 1
            guid = "{" + str(uuid.uuid4()).upper() + "}"
            partes[f"word/fonts/font{n}.odttf"] = _ofuscar((FUENTES / archivo).read_bytes(), guid)
            rels.append(f'<Relationship Id="rIdF{n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font{n}.odttf"/>')
            embeds.append(f'<w:{etiqueta} r:id="rIdF{n}" w:fontKey="{guid}"/>')
        fuentes_xml.append(f'<w:font w:name="{familia}"><w:charset w:val="00"/><w:family w:val="swiss"/>'
                           f'<w:pitch w:val="variable"/>{"".join(embeds)}</w:font>')
    rels.append("</Relationships>")
    tabla = re.sub(r'<w:font w:name="Inter(?: Light)?">.*?</w:font>', "", tabla, flags=re.S)
    if 'xmlns:r=' not in tabla:
        tabla = tabla.replace("<w:fonts ", '<w:fonts xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ', 1)
    tabla = tabla.replace("</w:fonts>", "".join(fuentes_xml) + "</w:fonts>")
    partes["word/fontTable.xml"] = tabla.encode()
    partes["word/_rels/fontTable.xml.rels"] = "".join(rels).encode()
    tipos = partes["[Content_Types].xml"].decode()
    if 'Extension="odttf"' not in tipos:
        tipos = tipos.replace("<Default ", '<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Default ', 1)
    partes["[Content_Types].xml"] = tipos.encode()
    ajustes = partes["word/settings.xml"].decode()
    if "embedTrueTypeFonts" not in ajustes:
        # Orden del esquema: va justo después de <w:zoom>.
        if "<w:zoom" in ajustes:
            ajustes = re.sub(r"(<w:zoom[^>]*/>)", r"\1<w:embedTrueTypeFonts/>", ajustes, 1)
        else:
            ajustes = re.sub(r"(<w:settings[^>]*>)", r"\1<w:embedTrueTypeFonts/>", ajustes, 1)
    partes["word/settings.xml"] = ajustes.encode()
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for nombre, datos in partes.items():
            zout.writestr(nombre, datos)
    tmp.replace(ruta)
