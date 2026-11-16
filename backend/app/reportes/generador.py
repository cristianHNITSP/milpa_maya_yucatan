"""
Generación del documento de propuesta, SIMDES.

Produce el PDF que el agricultor se lleva: qué necesita cada zona de su
parcela, qué equipo lo cubre, cuánto cuesta, cuándo regar y qué se ahorra.

── De dónde sale cada número ──────────────────────────────────────────

TODO sale de lo GUARDADO, sin recalcular nada. Desde la versión 10 del motor
cada zona guarda su resultado completo de los dos escenarios
(`calculos.proyecto_zona.escenarios_calculados`), con el equipo que cumplía
y sus precios del día del cálculo. El documento lo lee con
`por_zona.calculo_de_proyecto` y dice exactamente lo que decía la pantalla:
recalcular haría que el PDF de un proyecto viejo no coincidiera con el
proyecto, y volver a preguntarle al catálogo de hoy haría que la lista de
compra del papel y la de la pantalla no sumaran lo mismo.

── Una zona es un sistema; la parcela no ──────────────────────────────

Una parcela con dos pozos tiene dos bombas, dos arreglos y dos tuberías. El
documento lleva un capítulo por zona con su cálculo entero y, antes, la
LISTA DE COMPRA: qué lleva cada zona y cuánto suman. Nunca un "total" que
se presente como el dimensionamiento de un sistema que no existe. Con una
sola zona no aparece la palabra "Zona" en ningún sitio.

── Sobre el equipo ────────────────────────────────────────────────────

Se listan TODAS las opciones que cumplen, con sus precios, no una
recomendación única. Señalar un solo producto convertiría la propuesta en
una recomendación comercial, y ni el proyecto ni quien lo firma están en
condiciones de responder por eso. El documento da los criterios y los
candidatos; quien elige es el usuario.

── Formato ────────────────────────────────────────────────────────────

El de un manual de producto: carta, una columna en bandera, encabezado
corriente con el nombre del producto y un filete, folio y capítulo al pie,
índice con filetes y enlaces, capítulos numerados. Con los colores y la
tipografía de la aplicación (Inter, OFL, embebida en `recursos/fuentes`).
"""
from __future__ import annotations

import hashlib
import io
import logging
import os
import re
from datetime import datetime, timezone
from html import escape
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.lib.fonts import addMapping
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    KeepTogether,
    NextPageTemplate,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus.flowables import Flowable
from reportlab.platypus.tableofcontents import TableOfContents

log = logging.getLogger(__name__)

# Dónde se guardan los PDF. Volumen con nombre y NO `scripts/data/`: ese
# directorio pertenece al host (uid 1000) y los contenedores corren como
# `appuser` (uid 1001), así que escribir ahí falla con Permission denied.
DIRECTORIO = Path(os.getenv("REPORTES_DIR", "/var/lib/simdes/reportes"))

# El logo institucional y las fuentes, junto al generador y no leídos del
# frontend ni del sistema: esto corre en el worker de Celery, que no monta
# ese directorio y cuya imagen no trae fuentes. Copias conscientes.
RECURSOS = Path(__file__).resolve().parent / "recursos"
LOGO = RECURSOS / "logo-cicy.png"
FUENTES = RECURSOS / "fuentes"

# ── Página ──────────────────────────────────────────────────────────────
# Carta, con los márgenes del formato de manual: 15 mm a los lados, más
# arriba para el encabezado corriente y abajo para el folio.
ANCHO_PAGINA, ALTO_PAGINA = letter
MARGEN_LAT = 15 * mm
MARGEN_SUP = 29 * mm
MARGEN_INF = 22 * mm
ANCHO_UTIL = ANCHO_PAGINA - 2 * MARGEN_LAT
PRODUCTO = "SIMDES, propuesta de riego solar"

MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun",
         "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]
NOMBRE_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
              "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

# ── Paleta ──────────────────────────────────────────────────────────────
# Los mismos tokens que la app (client/src/index.css, Preferencias → Paleta),
# no unos inventados para el PDF. Se copian como literales porque el worker no
# ve el frontend: si cambia la identidad hay que tocar los dos sitios.
#
# El papel es SIEMPRE claro (un documento se imprime): de la paleta que el
# usuario tiene elegida salen los acentos, las tintas y los colores de las
# zonas. Deep es oscura de nacimiento en la app; aquí lleva sus mismos azul y
# verde, un tono más hondos para que el texto pase 4.5:1 sobre blanco.
#
# Contraste sobre blanco (WCAG AA pide 4.5:1 para texto): AZUL ≥ 5, TINTA 17,
# GRIS ≥ 4.8, NARANJA ≥ 5. MILPA NO se usa para texto, solo para la hoja de
# la marca y los trazos.
_PALETAS = {
    # La de siempre: la «Default» de la app (azul CICY mate).
    "default": dict(AZUL="#235C74", TINTA="#121A1C", GRIS="#6E7372", GRIS_SUAVE="#FAFBF6",
                    MILPA="#637F45", NARANJA="#9A5B12", FILO="#D2D4D0", ROJIZO="#B0473A",
                    AGUA="#5AA9DD", SUELO="#E7EEDC", ORO="#C9A227", ZONAS=("#235C74", "#9A5B12", "#637F45", "#6E7372", "#B0473A")),
    # La base de la app (verde bosque con oliva y oro).
    "selva": dict(AZUL="#4C7A26", TINTA="#17201A", GRIS="#5B665E", GRIS_SUAVE="#F7F8F2",
                  MILPA="#4C7A26", NARANJA="#8F6A08", FILO="#DDE1D3", ROJIZO="#B0473A",
                  AGUA="#4A9FC4", SUELO="#E8ECDF", ORO="#C9A227", ZONAS=("#4C7A26", "#1F6E93", "#C9A227", "#736E1F", "#B0473A")),
    # Azul profundo (Yucatán Milpa), en su versión para papel.
    "deep": dict(AZUL="#116F9C", TINTA="#0A1112", GRIS="#4A5555", GRIS_SUAVE="#F2F6F7",
                 MILPA="#5E8A3E", NARANJA="#8A6A12", FILO="#C9D1D4", ROJIZO="#B04A3E",
                 AGUA="#3FA3D1", SUELO="#E3ECEE", ORO="#D8B24A", ZONAS=("#116F9C", "#5E8A3E", "#B8922A", "#6E7A2A", "#B04A3E")),
}
PALETAS_VALIDAS = tuple(_PALETAS)


def usar_paleta(nombre: str | None) -> None:
    """Cambia los colores del documento a los de una paleta de la app.

    ponytail: reasigna los globales del módulo, no es seguro entre hilos. Vale
    porque el worker de Celery arma UN documento por proceso a la vez; si
    algún día se arman en paralelo con hilos, pasar la paleta a cada función.
    """
    global AZUL, TINTA, GRIS, GRIS_SUAVE, MILPA, NARANJA, FILO, ROJIZO, AGUA, SUELO, ORO, COLORES_ZONA, MANGUERA, EST
    p = _PALETAS.get(nombre or "default", _PALETAS["default"])
    c = colors.HexColor
    AZUL, TINTA, GRIS, GRIS_SUAVE = c(p["AZUL"]), c(p["TINTA"]), c(p["GRIS"]), c(p["GRIS_SUAVE"])
    MILPA, NARANJA, FILO, ROJIZO = c(p["MILPA"]), c(p["NARANJA"]), c(p["FILO"]), c(p["ROJIZO"])
    AGUA, SUELO, ORO = c(p["AGUA"]), c(p["SUELO"]), c(p["ORO"])
    MANGUERA = AGUA
    # Cinco, no tres: con cuatro pozos la Zona 4 salía del mismo azul que la 1
    # y en el croquis no se distinguían (visto en una parcela de 4 zonas).
    COLORES_ZONA = tuple(c(x) for x in p["ZONAS"])
    if "EST" in globals():  # los estilos de texto se arman una vez: se rehacen con los colores nuevos
        EST = _estilos()


usar_paleta("default")


def _transparente(color, alfa):
    return colors.Color(color.red, color.green, color.blue, alfa)


# ── Tipografía ──────────────────────────────────────────────────────────

def _registrar_fuentes() -> tuple[str, str, str]:
    """(ligera, regular, negrita). Inter si están sus TTF en `recursos`;
    Helvetica si faltan, para que un archivo perdido no tumbe el documento:
    sale con otra letra, pero sale."""
    try:
        registradas = pdfmetrics.getRegisteredFontNames()
        for nombre, archivo in (("Inter-Light", "Inter-Light.ttf"),
                                ("Inter", "Inter-Regular.ttf"),
                                ("Inter-Bold", "Inter-Bold.ttf")):
            if nombre not in registradas:
                pdfmetrics.registerFont(TTFont(nombre, str(FUENTES / archivo)))
        # Para que `<b>` dentro de un párrafo use la negrita de Inter. No hay
        # cursivas: el formato no las usa.
        addMapping("Inter", 0, 0, "Inter")
        addMapping("Inter", 1, 0, "Inter-Bold")
        addMapping("Inter", 0, 1, "Inter")
        addMapping("Inter", 1, 1, "Inter-Bold")
        return "Inter-Light", "Inter", "Inter-Bold"
    except Exception:  # noqa: BLE001
        log.warning("Sin las fuentes Inter en %s; el PDF sale en Helvetica", FUENTES,
                    exc_info=True)
        return "Helvetica", "Helvetica", "Helvetica-Bold"


LIGERA, REGULAR, NEGRITA = _registrar_fuentes()


def _estilos() -> dict:
    cuerpo = ParagraphStyle("cuerpo", fontName=REGULAR, fontSize=11, leading=13.2,
                            textColor=TINTA, alignment=TA_LEFT, spaceAfter=6)
    return {
        "cuerpo": cuerpo,
        "nota": ParagraphStyle("nota", parent=cuerpo, fontSize=9, leading=11.5,
                               textColor=GRIS, spaceAfter=4),
        # Un dato no confirmado que igual entró al cálculo: se dice en el
        # color de aviso de la app, no como otra nota más.
        "aviso": ParagraphStyle("aviso", parent=cuerpo, fontSize=10, leading=12.5,
                                textColor=NARANJA, spaceAfter=6),
        # Sangría francesa: el rótulo sale al margen y el texto que se parte
        # queda alineado debajo del texto, no debajo del rótulo.
        "lista": ParagraphStyle("lista", parent=cuerpo, leftIndent=16,
                                firstLineIndent=-16, spaceAfter=4),
        "h1": ParagraphStyle("h1", parent=cuerpo, fontName=NEGRITA, fontSize=18,
                             leading=22, textColor=AZUL, spaceAfter=14),
        "h2": ParagraphStyle("h2", parent=cuerpo, fontSize=14, leading=17,
                             textColor=AZUL, spaceBefore=16, spaceAfter=6,
                             keepWithNext=1),
        "rotulo": ParagraphStyle("rotulo", parent=cuerpo, fontName=NEGRITA,
                                 fontSize=10, leading=12.5, spaceBefore=8,
                                 spaceAfter=3, keepWithNext=1),
        "portada_titulo": ParagraphStyle("pt", parent=cuerpo, fontName=LIGERA,
                                         fontSize=36, leading=42, textColor=AZUL,
                                         spaceAfter=10),
        "portada_sub": ParagraphStyle("ps", parent=cuerpo, fontSize=14, leading=18,
                                      textColor=GRIS, spaceAfter=40),
        "portada_dato": ParagraphStyle("pd", parent=cuerpo, fontSize=12, leading=16,
                                       spaceAfter=4),
    }


EST = _estilos()

# Estilos de celda. Una celda de ReportLab NO parte el texto si recibe una
# cadena suelta: la escribe en una línea y la deja salir por el borde. Solo
# un `Paragraph` sabe partirse.
_CELDA = ParagraphStyle("celda", fontName=REGULAR, fontSize=8.5, leading=10.5,
                        textColor=TINTA)
_CELDA_DER = ParagraphStyle("celda-der", parent=_CELDA, alignment=TA_RIGHT)
_CELDA_FUERTE = ParagraphStyle("celda-fuerte", parent=_CELDA, fontName=NEGRITA)
_CELDA_DER_FUERTE = ParagraphStyle("celda-der-fuerte", parent=_CELDA_FUERTE,
                                   alignment=TA_RIGHT)
_CELDA_CAB = ParagraphStyle("celda-cab", parent=_CELDA, fontName=NEGRITA,
                            textColor=colors.white)


# ── Formato de cifras ───────────────────────────────────────────────────

def _mxn(valor) -> str:
    """Dice "Sin dato" en vez de '$0.00' cuando no lo hay: un precio ausente
    y uno de cero no son lo mismo, y en una propuesta de compra confundirlos
    es caro."""
    if valor is None:
        return "Sin dato"
    return f"${float(valor):,.2f}"


def _num(valor, decimales=2, sufijo="", vacio="Sin dato") -> str:
    """Un número con formato, o `vacio` si no lo hay. `vacio` cambia según
    lo que signifique el hueco: en un resultado del cálculo "Sin dato" es
    una anomalía; en una ficha del catálogo es un campo que el fabricante no
    publica."""
    if valor is None:
        return vacio
    return f"{float(valor):,.{decimales}f}{sufijo}"


def _fecha_corta(valor) -> str:
    """Una fecha ISO en formato de aquí, o el hueco dicho con palabras."""
    if not valor:
        return "Sin fecha"
    texto = str(valor)[:10]
    try:
        a, m, d = texto.split("-")
        return f"{d}/{m}/{a}"
    except ValueError:
        return texto


def _sin_rayas(texto) -> str:
    """Los textos de `calculos/memoria.py` usan "—" como hueco y "·" como
    separador, y el sistema de diseño los prohíbe en lo que se lee (§3.1).
    Se traducen aquí, al pintarlos, para no tocar el módulo que también usa
    la pantalla."""
    s = "" if texto is None else str(texto)
    if s.strip() in ("—", ""):
        return "Sin dato"
    return s.replace(" · ", ", ").replace(" — ", ". ").replace("—", "sin dato")


def _celda(valor, estilo):
    """Envuelve para que el texto salte de línea. `escape` porque el
    contenido viene de la base (nombres de producto) y `Paragraph`
    interpreta marcado: un `&` en el nombre de una bomba reventaría el
    documento entero."""
    if isinstance(valor, Paragraph):
        return valor
    return Paragraph(escape(str(valor if valor is not None else "")), estilo)


def _tabla(datos, anchos, alineaciones=None, filas_fuertes=()):
    """Tabla del documento. `anchos` son proporciones que se reparten sobre el
    ancho real de la caja, para que ninguna tabla pueda salirse del marco.
    `filas_fuertes` (1 = primera de datos) van en negrita: para destacar se
    usa peso, no símbolos que haya que aprender a leer (§3.1)."""
    total = sum(anchos)
    anchos = [ANCHO_UTIL * a / total for a in anchos]
    alineaciones = alineaciones or {}
    fuertes = set(filas_fuertes)
    cuerpo = [[_celda(c, _CELDA_CAB) for c in datos[0]]]
    for n, fila in enumerate(datos[1:], start=1):
        derecha = _CELDA_DER_FUERTE if n in fuertes else _CELDA_DER
        normal = _CELDA_FUERTE if n in fuertes else _CELDA
        cuerpo.append([
            _celda(c, derecha if alineaciones.get(i) == "RIGHT" else normal)
            for i, c in enumerate(fila)
        ])
    t = Table(cuerpo, colWidths=anchos, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), AZUL),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("GRID", (0, 0), (-1, -1), 0.4, FILO),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, GRIS_SUAVE]),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t


def _p(texto, estilo="cuerpo"):
    return Paragraph(texto, EST[estilo])


def _figura(titulo, dibujo, pie=None) -> KeepTogether:
    """Un diagrama a todo el ancho con su rótulo y su pie, sin partirse, y
    con más aire debajo que arriba: así se lee pegado a su título."""
    partes = [Spacer(1, 4), _p(titulo, "rotulo"), dibujo]
    if pie:
        partes += [Spacer(1, 3), _p(pie, "nota")]
    partes.append(Spacer(1, 12))
    return KeepTogether(partes)


# ── Capítulos, índice, encabezado y pie ─────────────────────────────────

class _Capitulos:
    """Numera capítulos y secciones y les pone el ancla del índice.

    El ancla va DENTRO del título (`<a name>`): así el enlace del índice y el
    marcador del PDF llevan al título mismo, no al principio de la página."""

    def __init__(self):
        self.n = 0
        self.s = 0

    def capitulo(self, titulo, etiqueta=None, numerado=True):
        clave = f"cap{self.n + 1 if numerado else 'x' + titulo[:3]}"
        if numerado:
            self.n += 1
            self.s = 0
            texto = f"Capítulo {self.n}: {titulo}"
        else:
            texto = titulo
        p = Paragraph(f'<a name="{clave}"/>{escape(texto)}', EST["h1"])
        # El índice no se lista a sí mismo: solo pone la etiqueta del pie.
        p._toc = (0, texto if numerado else None, clave, etiqueta or titulo)
        return p

    def seccion(self, titulo):
        self.s += 1
        clave = f"cap{self.n}s{self.s}"
        texto = f"{self.n}.{self.s}: {titulo}"
        p = Paragraph(f'<a name="{clave}"/>{escape(texto)}', EST["h2"])
        p._toc = (1, texto, clave, None)
        return p


class _RenglonIndice(Flowable):
    """Una entrada del índice: texto en su sangría, folio al margen derecho y
    un filete finísimo que va de la sangría al margen. Todo el renglón es un
    enlace al título."""

    def __init__(self, nivel, texto, pagina, clave):
        super().__init__()
        self.nivel, self.texto, self.pagina, self.clave = nivel, texto, pagina, clave
        self.sangria = 0 if nivel == 0 else 18
        self.alto = 20 if nivel == 0 else 15.5

    def wrap(self, ancho, alto):
        self.width = ancho
        return ancho, self.alto

    def draw(self):
        c = self.canv
        fuente, tam = (REGULAR, 11) if self.nivel == 0 else (REGULAR, 10)
        c.setFillColor(TINTA if self.nivel == 0 else GRIS)
        c.setFont(fuente, tam)
        c.drawString(self.sangria, 4.5, self.texto)
        c.drawRightString(self.width, 4.5, str(self.pagina))
        c.setStrokeColor(FILO)
        c.setLineWidth(0.25)
        c.line(self.sangria, 0, self.width, 0)
        if self.clave:
            c.linkRect("", self.clave, (self.sangria, 0, self.width, self.alto),
                       relative=1, thickness=0)


class _Indice(TableOfContents):
    """El índice de ReportLab (que ya sabe juntar las entradas en varias
    pasadas), dibujado con renglones propios. Se parte entre páginas como
    una tabla de una columna."""

    def wrap(self, ancho, alto):
        entradas = self._lastEntries or [(0, "Contenido", 0, None)]
        self._table = Table([[_RenglonIndice(*e)] for e in entradas],
                            colWidths=[ancho],
                            style=[("LEFTPADDING", (0, 0), (-1, -1), 0),
                                   ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                                   ("TOPPADDING", (0, 0), (-1, -1), 0),
                                   ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])
        self.width, self.height = self._table.wrapOn(self.canv, ancho, alto)
        return self.width, self.height


class _Documento(BaseDocTemplate):
    """Portada sin encabezado ni pie; el resto con los dos."""

    def __init__(self, destino, portada_extra, **kw):
        super().__init__(destino, pagesize=letter, leftMargin=MARGEN_LAT,
                         rightMargin=MARGEN_LAT, topMargin=MARGEN_SUP,
                         bottomMargin=MARGEN_INF, **kw)
        marco = Frame(MARGEN_LAT, MARGEN_INF, ANCHO_UTIL,
                      ALTO_PAGINA - MARGEN_SUP - MARGEN_INF, id="caja",
                      leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
        self._portada_extra = portada_extra
        self.capitulo = ""
        self.addPageTemplates([
            PageTemplate("portada", [marco], onPage=self._portada),
            # Al TERMINAR la página y no al empezarla: así el pie ya sabe en
            # qué capítulo quedó, porque su título se dibujó en ella.
            PageTemplate("interior", [marco], onPageEnd=self._cabecera_y_pie),
        ])

    def afterFlowable(self, flowable):
        toc = getattr(flowable, "_toc", None)
        if not toc:
            return
        nivel, texto, clave, etiqueta = toc
        if nivel == 0:
            self.capitulo = etiqueta
        if texto is None:
            return
        self.canv.addOutlineEntry(texto, clave, level=nivel, closed=nivel > 0)
        self.notify("TOCEntry", (nivel, texto, self.page, clave))

    def _portada(self, canv, _doc):
        canv.saveState()
        # La marca: la hoja y SIMDES tipográfico, como en la app
        # (components/MarcaSimdes.jsx): "SIM" en tinta y "DES" en el azul.
        y = ALTO_PAGINA - 22 * mm
        _dibujar_hoja(canv, MARGEN_LAT, y - 4, 26)
        canv.setFont(NEGRITA, 20)
        canv.setFillColor(TINTA)
        canv.drawString(MARGEN_LAT + 34, y + 2, "SIM")
        canv.setFillColor(AZUL)
        canv.drawString(MARGEN_LAT + 34 + pdfmetrics.stringWidth("SIM", NEGRITA, 20),
                        y + 2, "DES")
        if LOGO.exists():
            canv.drawImage(str(LOGO), MARGEN_LAT, MARGEN_INF, width=30 * mm,
                           height=30 * mm, preserveAspectRatio=True,
                           anchor="sw", mask="auto")
        canv.setFont(REGULAR, 8)
        canv.setFillColor(GRIS)
        canv.drawRightString(ANCHO_PAGINA - MARGEN_LAT, MARGEN_INF, self._portada_extra)
        canv.restoreState()

    def _cabecera_y_pie(self, canv, doc):
        canv.saveState()
        tope = ALTO_PAGINA - MARGEN_SUP + 30
        canv.setFillColor(AZUL)
        canv.setFont(LIGERA, 18)
        canv.drawString(MARGEN_LAT, tope, PRODUCTO)
        canv.setStrokeColor(AZUL)
        canv.setLineWidth(0.5)
        canv.line(MARGEN_LAT, tope - 8, ANCHO_PAGINA - MARGEN_LAT, tope - 8)
        canv.setFont(NEGRITA, 8)
        canv.drawString(MARGEN_LAT, 12 * mm, str(doc.page))
        canv.setFont(LIGERA, 15)
        canv.drawRightString(ANCHO_PAGINA - MARGEN_LAT, 11.4 * mm, self.capitulo)
        canv.restoreState()


def _dibujar_hoja(c, x, y, lado):
    """La hoja de SIMDES (Ionicons `leaf-outline`, viewBox 512) con su trazo
    original: escala sin pixelarse y no hay un PNG más que mantener."""
    c.saveState()
    k = lado / 512.0
    c.translate(x, y + lado)
    c.scale(k, -k)
    c.setStrokeColor(MILPA)
    c.setLineWidth(34)
    c.setLineCap(1)
    c.setLineJoin(1)
    pt = c.beginPath()
    pt.moveTo(321.89, 171.42)
    pt.curveTo(233, 114, 141, 155.22, 56, 65.22)
    pt.curveTo(36.2, 44.22, 47.7, 300.72, 154.1, 397.92)
    pt.curveTo(231.89, 468.92, 352, 461, 392.5, 392)
    pt.curveTo(433, 323, 410.78, 228.83, 321.89, 171.42)
    c.drawPath(pt)
    pt2 = c.beginPath()
    pt2.moveTo(173, 253)
    pt2.curveTo(259, 334, 348, 382, 465, 400)
    c.drawPath(pt2)
    c.restoreState()


# ── Diagramas ───────────────────────────────────────────────────────────
#
# Todos con `reportlab.graphics` y no con imágenes: matplotlib son ~60 MB y
# un backend que hay que forzar dentro del contenedor, para dibujos que aquí
# son unas cuantas primitivas. Y así escalan sin pixelarse al imprimir.

def _lienzo(d, ancho, alto, tono=None, radio=9):
    """El fondo de una ilustración: una tarjeta de esquinas redondas con un
    tinte de la paleta y su filo, como las tarjetas de la app. Se dibuja
    PRIMERO; lo demás va encima."""
    from reportlab.graphics.shapes import Rect

    d.add(Rect(0.5, 0.5, ancho - 1, alto - 1, rx=radio, ry=radio,
               fillColor=_transparente(tono or AZUL, 0.045),
               strokeColor=_transparente(FILO, 0.9), strokeWidth=0.6))


def _suave(d, x, y, w, h, color, radio=3, brillo=True):
    """Una pieza redondeada con sombra suave y un brillo a la izquierda: el
    volumen de los dibujos de la app (devl), sin degradados que el PDF no
    dibuja en formas sueltas."""
    from reportlab.graphics.shapes import Rect

    r = min(radio, w / 2, h / 2)
    d.add(Rect(x + 0.6, y - 1.1, w, h, rx=r, ry=r,
               fillColor=_transparente(TINTA, 0.07), strokeColor=None))
    d.add(Rect(x, y, w, h, rx=r, ry=r, fillColor=color, strokeColor=None))
    if brillo and w > 3 and h > 3:
        d.add(Rect(x + w * 0.14, y + h * 0.06, w * 0.24, h * 0.88, rx=r * 0.6, ry=r * 0.6,
                   fillColor=_transparente(colors.white, 0.22), strokeColor=None))


def _gota(d, cx, cy, tam, color):
    """Una gota de agua (punta arriba), el motivo de la app."""
    from reportlab.graphics.shapes import Circle, Polygon

    d.add(Polygon([cx, cy + tam * 1.35, cx - tam * 0.78, cy + tam * 0.25,
                   cx + tam * 0.78, cy + tam * 0.25], fillColor=color, strokeColor=None))
    d.add(Circle(cx, cy, tam * 0.82, fillColor=color, strokeColor=None))
    d.add(Circle(cx - tam * 0.28, cy + tam * 0.1, tam * 0.24,
                 fillColor=_transparente(colors.white, 0.45), strokeColor=None))


def _texto(d, x, y, cadena, tam=7.5, color=None, fuente=None, ancla="start"):
    color = color or TINTA  # a la hora de llamar, no al importar: así sigue a la paleta elegida
    from reportlab.graphics.shapes import String
    d.add(String(x, y, cadena, fontName=fuente or REGULAR, fontSize=tam,
                 fillColor=color, textAnchor=ancla))


# La tubería de PVC (clara, con filo) y la manguera (azul): los mismos que el
# mapa y el diagrama de la app (RIEGO_PVC / RIEGO_TUBO en paleta.js). Iban
# las dos en el mismo azul y "24 m de tubería" con las cintas colgando se
# leía como si fueran lo mismo (reportado).
PVC = colors.HexColor("#DCDED9")
PVC_FILO = colors.HexColor("#5F635E")


def _cota_al_lado(d, x0, y0, x1, y1, texto, tam=6.5, lado=1):
    """Una cota con la medida AL LADO (la `_cota` del plano la pone encima de
    la línea, y aquí taparía las cintas)."""
    from reportlab.graphics.shapes import Line
    d.add(Line(x0, y0, x1, y1, strokeColor=TINTA, strokeWidth=0.6))
    vertical = abs(x1 - x0) < abs(y1 - y0)
    for x, y in ((x0, y0), (x1, y1)):
        if vertical:
            d.add(Line(x - 2.5, y, x + 2.5, y, strokeColor=TINTA, strokeWidth=0.6))
        else:
            d.add(Line(x, y - 2.5, x, y + 2.5, strokeColor=TINTA, strokeWidth=0.6))
    if vertical:
        _texto(d, x0 + 4 * lado, (y0 + y1) / 2 - 2, texto, tam=tam, ancla="start" if lado > 0 else "end")
    else:
        _texto(d, (x0 + x1) / 2, y0 - 9 if lado > 0 else y0 + 4, texto, tam=tam, ancla="middle")


def _diagrama_sistema(profundidad_m, mat, ancho, alto=150):
    """El sistema dibujado con SUS cantidades, en dos vistas.

    De lado: panel, pozo con su profundidad, la TUBERÍA (PVC, del pozo a la
    orilla de los mecates) y la MANGUERA que sigue dentro de lo sembrado,
    cada una con sus metros. Desde arriba: las cintas (o los aspersores) con
    la separación ENTRE CINTAS y la separación ENTRE GOTEROS rotuladas
    aparte, que son dos medidas distintas y se confundían (reportado: "una
    línea cada 1.5 m… un gotero cada 50 cm"). Un dibujo con las cifras de
    esta zona se puede llevar al campo y comprobar."""
    from reportlab.graphics.shapes import Circle, Drawing, Line, Polygon, Rect

    d = Drawing(ancho, alto)
    suelo = 62
    corte = ancho * 0.6
    _lienzo(d, ancho, alto)
    # La tierra: una banda tintada bajo la línea del suelo, con el pozo adentro.
    d.add(Rect(1, 1, corte - 8, suelo - 1, rx=0, ry=0,
               fillColor=_transparente(SUELO, 0.9), strokeColor=None))
    d.add(Line(1, suelo, corte - 8, suelo, strokeColor=FILO, strokeWidth=1.2, strokeLineCap=1))

    # Un panel, siempre: el dibujo enseña cómo se conectan las piezas, no
    # cuántas hay de cada una. Para eso está la tabla.
    panel_x = 20
    d.add(Line(panel_x + 14, suelo, panel_x + 14, suelo + 18,
               strokeColor=TINTA, strokeWidth=1.4))
    d.add(Polygon([panel_x, suelo + 22, panel_x + 30, suelo + 34,
                   panel_x + 34, suelo + 27, panel_x + 4, suelo + 15],
                  fillColor=AZUL, strokeColor=TINTA, strokeWidth=0.7, strokeLineJoin=1))
    d.add(Polygon([panel_x + 3, suelo + 21, panel_x + 14, suelo + 26,
                   panel_x + 16, suelo + 22, panel_x + 6, suelo + 17.5],
                  fillColor=_transparente(colors.white, 0.28), strokeColor=None))
    _texto(d, panel_x - 4, suelo + 42, "Paneles", fuente=NEGRITA, color=AZUL)

    pozo_x = panel_x + 62
    d.add(Rect(pozo_x, suelo - 34, 15, 34, rx=2.5, ry=2.5, fillColor=GRIS_SUAVE,
               strokeColor=FILO, strokeWidth=0.6))
    d.add(Rect(pozo_x + 3, suelo - 26, 9, 15, rx=2, ry=2, fillColor=TINTA, strokeColor=None))
    _gota(d, pozo_x + 7.5, suelo - 40, 2.4, AGUA)
    _texto(d, pozo_x + 20, suelo - 22, "Bomba", tam=7, color=GRIS)
    if profundidad_m is not None:
        d.add(Line(pozo_x - 9, suelo, pozo_x - 9, suelo - 34,
                   strokeColor=TINTA, strokeWidth=0.6))
        _texto(d, pozo_x - 12, suelo - 20, f"{float(profundidad_m):.1f} m", tam=7,
               ancla="end")

    # ── Tubería: del pozo a la orilla ──────────────────────────────────
    y = suelo + 9
    tubo_ini = pozo_x + 15
    orilla = tubo_ini + (corte - 8 - tubo_ini) * 0.48
    d.add(Line(tubo_ini, y, orilla, y, strokeColor=PVC_FILO, strokeWidth=5))
    d.add(Line(tubo_ini, y, orilla, y, strokeColor=PVC, strokeWidth=3.4))
    _texto(d, (tubo_ini + orilla) / 2, y + 7,
           f"{float(mat['tuberia_m']):.0f} m de tubería" if mat.get("tuberia_m") else "Tubería",
           tam=7, ancla="middle", fuente=NEGRITA)
    _texto(d, (tubo_ini + orilla) / 2, suelo - 10, "del pozo a la orilla", tam=6.5,
           ancla="middle", color=GRIS)

    # ── Manguera: dentro de los mecates ────────────────────────────────
    fin = corte - 10
    d.add(Rect(orilla, suelo - 6, fin - orilla, 6, fillColor=SUELO,
               strokeColor=None))
    x = orilla + 8
    while x < fin - 4:
        d.add(Polygon([x - 3, suelo, x + 3, suelo, x, suelo + 7],
                      fillColor=MILPA, strokeColor=None))
        x += 11
    d.add(Line(orilla, y, fin, y, strokeColor=MANGUERA, strokeWidth=2))
    d.add(Circle(orilla, y, 2.6, fillColor=PVC_FILO, strokeColor=None))
    manguera_m = mat.get("manguera_m")
    _texto(d, (orilla + fin) / 2, y + 7,
           f"{float(manguera_m):.0f} m de manguera" if manguera_m else "Manguera",
           tam=7, ancla="middle", fuente=NEGRITA)
    _texto(d, (orilla + fin) / 2, suelo - 16, "dentro de los mecates", tam=6.5,
           ancla="middle", color=GRIS)

    # ── Visto desde arriba ─────────────────────────────────────────────
    x0, x1 = corte + 6, ancho - 8
    techo, piso = alto - 16, 18
    _texto(d, x0, alto - 8, "Visto desde arriba", tam=6.5, color=GRIS)
    d.add(Line(x0 + 6, piso, x0 + 6, techo, strokeColor=MANGUERA, strokeWidth=2))
    if mat.get("separacion_cintas_m"):
        paso_y = (techo - piso) / 4
        filas = [techo - paso_y * (k + 0.5) for k in range(4)]
        fin_cinta = x1 - 46
        for fy in filas:
            d.add(Line(x0 + 6, fy, fin_cinta, fy, strokeColor=AZUL, strokeWidth=0.9))
            gx = x0 + 16
            while gx < fin_cinta - 2:
                d.add(Circle(gx, fy, 1.4, fillColor=TINTA, strokeColor=None))
                gx += 13
        _texto(d, fin_cinta + 3, filas[2] - 2, "cinta", tam=6, color=AZUL)
        _cota_al_lado(d, x1 - 40, filas[0], x1 - 40, filas[1],
                      f"{float(mat['separacion_cintas_m']):.2f} m", lado=1)
        _texto(d, x1 - 36, (filas[0] + filas[1]) / 2 - 10, "entre cintas", tam=6, color=GRIS)
        sg = mat.get("separacion_goteros_m")
        _cota_al_lado(d, x0 + 68, filas[-1] - 7, x0 + 81, filas[-1] - 7,
                      (f"{float(sg) * 100:.0f} cm entre goteros" if sg
                       else "goteros cada 30 cm (supuesto)"), lado=1)
        _texto(d, x0 + 2, piso - 9, "manguera", tam=6, color=AZUL)
    elif mat.get("marco_m"):
        for fy in (techo - 18, piso + 22):
            d.add(Line(x0 + 6, fy, x1 - 10, fy, strokeColor=MANGUERA, strokeWidth=1.2))
            for ax in (x0 + 30, x0 + 70):
                d.add(Circle(ax, fy, 8, fillColor=None, strokeColor=AZUL, strokeWidth=0.5,
                             strokeDashArray=[2, 2]))
                d.add(Circle(ax, fy, 2, fillColor=TINTA, strokeColor=None))
        _cota_al_lado(d, x0 + 30, piso + 8, x0 + 70, piso + 8,
              f"un aspersor cada {float(mat['marco_m']):.1f} m", lado=1)
    return d


def _diagrama_riego(ancho, alto=104):
    """Aspersión y goteo lado a lado y a la misma escala: uno moja el cuadro
    entero y el otro deja seco entre franjas. De esa diferencia sale cuánta
    agua hay que mover, y de ahí el tamaño de la bomba. Equivalente impreso
    de `frontend/src/components/DiagramaRiego.jsx`."""
    from reportlab.graphics.shapes import Circle, Drawing, Line, Rect

    d = Drawing(ancho, alto)
    lado, base, hueco = 74, 16, 44
    x_asp = max(10, (ancho - lado * 2 - hueco) / 2)
    x_got = x_asp + lado + hueco
    for x0, titulo in ((x_asp, "Aspersión"), (x_got, "Goteo")):
        d.add(Rect(x0, base, lado, lado, rx=7, ry=7, fillColor=GRIS_SUAVE,
                   strokeColor=FILO, strokeWidth=0.8))
        _texto(d, x0, base + lado + 8, titulo, fuente=NEGRITA)

    # Translúcidos para que se vea el solape: por eso el marco es MENOR que
    # el alcance del aspersor, sin encimarse quedarían esquinas secas.
    paso = lado / 2
    for fila in (0, 1):
        for col in (0, 1):
            cx = x_asp + paso * (col + 0.5)
            cy = base + paso * (fila + 0.5)
            d.add(Circle(cx, cy, paso * 0.72, fillColor=_transparente(AGUA, 0.2),
                         strokeColor=_transparente(AGUA, 0.5), strokeWidth=0.5))
            d.add(Circle(cx, cy, paso * 0.4, fillColor=_transparente(AGUA, 0.16), strokeColor=None))
            _gota(d, cx, cy - 1.2, 2.3, AGUA)

    n = 5
    paso_g = lado / n
    for i in range(n):
        y = base + paso_g * (i + 0.5)
        d.add(Rect(x_got + 1, y - paso_g * 0.21, lado - 2, paso_g * 0.42, rx=3, ry=3,
                   fillColor=_transparente(AGUA, 0.3), strokeColor=None))
        d.add(Line(x_got + 1, y, x_got + lado - 1, y, strokeColor=_transparente(TINTA, 0.55), strokeWidth=0.5))

    _texto(d, x_asp, 5, "Moja toda la tierra", tam=7, color=GRIS)
    _texto(d, x_got, 5, "Moja franjas, en medio queda seco", tam=7, color=GRIS)
    return d


def _croquis_de_zonas(parcela, ancho):
    """El trazo de la parcela con los pozos, sus tuberías y los mecates de
    cada zona, coloreados por zona. Lo único del documento que enseña de un
    golpe QUÉ riega cada bomba. `None` si no hay geometría que dibujar."""
    import math

    from reportlab.graphics.shapes import Circle, Drawing, Line, Polygon
    from sqlalchemy import text as _sql

    from app import db

    filas = db.session.execute(_sql("""
        SELECT zona_numero, ST_AsText(ST_ExteriorRing(geom::geometry)) AS anillo
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p
    """), {"p": parcela.id}).all()

    def _puntos(wkt):
        try:
            dentro = wkt[wkt.index("(") + 1:wkt.rindex(")")]
            return [tuple(float(v) for v in par.strip().split()[:2])
                    for par in dentro.split(",")]
        except (ValueError, AttributeError):
            return []

    celdas = [(f.zona_numero or 1, _puntos(f.anillo)) for f in filas]
    celdas = [(z, p) for z, p in celdas if len(p) >= 3]
    pozos, tuberias = {}, {}
    for zv in parcela.todas_las_zonas():
        punto = zv.punto_equipo_lnglat()
        if punto is not None:
            pozos[zv.numero] = (float(punto[0]), float(punto[1]))
        for tramo in ((zv.red_conduccion or {}).get("tramos") or []):
            if len(tramo) >= 2:
                tuberias.setdefault(zv.numero, []).append(tramo)
    if not celdas or not pozos:
        return None

    todos = [p for _, ps in celdas for p in ps] + list(pozos.values())
    for tramos in tuberias.values():
        for tramo in tramos:
            todos.extend((float(x), float(y)) for x, y in tramo)
    xs = [p[0] for p in todos]
    ys = [p[1] for p in todos]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    if x1 - x0 <= 0 or y1 - y0 <= 0:
        return None

    # Alto proporcional al terreno con tope, y corregido por el coseno: los
    # grados de longitud miden menos que los de latitud.
    coseno = max(math.cos(math.radians((y0 + y1) / 2)), 0.2)
    alto = min(max(ancho * (y1 - y0) / ((x1 - x0) * coseno), 90), 260)
    margen = 22
    escala = min((ancho - 2 * margen) / ((x1 - x0) * coseno),
                 (alto - 2 * margen) / (y1 - y0))
    dx = margen + ((ancho - 2 * margen) - (x1 - x0) * coseno * escala) / 2
    dy = margen + ((alto - 2 * margen) - (y1 - y0) * escala) / 2

    def px(x, y):
        return dx + (x - x0) * coseno * escala, dy + (y - y0) * escala

    def color_de(numero):
        return COLORES_ZONA[(numero - 1) % len(COLORES_ZONA)]

    d = Drawing(ancho, alto)
    _lienzo(d, ancho, alto, tono=MILPA)
    for numero, puntos in celdas:
        plano = [v for x, y in puntos for v in px(x, y)]
        col = color_de(numero)
        # Cada mecate, una baldosa: relleno de su zona y un filo blanco entre vecinos.
        d.add(Polygon(plano, fillColor=_transparente(col, 0.26), strokeColor=colors.white,
                      strokeWidth=0.9, strokeLineJoin=1))
    # La tubería en TINTA con un filo blanco debajo: del color de su zona se
    # perdía sobre los mecates de esa misma zona (reportado con captura).
    for numero, tramos in tuberias.items():
        for tramo in tramos:
            for (ax, ay), (bx, by) in zip(tramo, tramo[1:]):
                a, b = px(float(ax), float(ay)), px(float(bx), float(by))
                d.add(Line(*a, *b, strokeColor=colors.white, strokeWidth=3, strokeLineCap=1))
                d.add(Line(*a, *b, strokeColor=TINTA, strokeWidth=1.3, strokeLineCap=1))
    for numero, (x, y) in sorted(pozos.items()):
        cx, cy = px(x, y)
        col = color_de(numero)
        d.add(Circle(cx, cy, 9, fillColor=_transparente(col, 0.18), strokeColor=None))
        d.add(Circle(cx, cy, 4.6, fillColor=col, strokeColor=colors.white,
                     strokeWidth=1.4))
        _texto(d, cx + 7, cy - 3, f"Zona {numero}", fuente=NEGRITA, color=col)
    return d


def _hex(color) -> str:
    """'#RRGGBB' de un color del documento, para el marcado de un párrafo."""
    return "#" + color.hexval()[2:].upper()


def _cota(d, x0, y0, x1, y1, texto, vertical=False):
    """Una cota de plano: línea con topes y la medida en medio."""
    from reportlab.graphics.shapes import Group, Line, String

    d.add(Line(x0, y0, x1, y1, strokeColor=GRIS, strokeWidth=0.5))
    t = 2.6
    for x, y in ((x0, y0), (x1, y1)):
        if vertical:
            d.add(Line(x - t, y, x + t, y, strokeColor=GRIS, strokeWidth=0.5))
        else:
            d.add(Line(x, y - t, x, y + t, strokeColor=GRIS, strokeWidth=0.5))
    if vertical:
        g = Group(String(0, 0, texto, fontName=REGULAR, fontSize=6.5,
                         fillColor=TINTA, textAnchor="middle"))
        g.transform = (0, 1, -1, 0, x0 - 3, (y0 + y1) / 2)
        d.add(g)
    else:
        _texto(d, (x0 + x1) / 2, y0 + 3, texto, tam=6.5, ancla="middle")


def _aspersor_sin_marca(modelos_texto) -> str:
    """El texto de los aspersores SIN marca ni modelo. Los cálculos nuevos
    ya lo traen así (trazado.py); los guardados antes de 2026-10-06 traen
    "Aspersor agricola Truper ASP-3/4BR: llega 10 m a 30 psi", y el documento
    no debe nombrar mercancía de nadie: se queda lo de después de los dos
    puntos."""
    lineas = []
    for linea in str(modelos_texto or "").splitlines():
        nombre, _, resto = linea.partition(":")
        if resto and not nombre.startswith(("Aspersor de ", "Aspersor del catálogo")):
            linea = f"Aspersor del catálogo:{resto}"
        if linea and linea not in lineas:
            lineas.append(linea)
    return "; ".join(lineas) or "del catálogo"


def _plano_aspersores(trazado, parcela, zona_numero, ancho):
    """El plano de instalación de la aspersión, como lo entrega un
    instalador: cada aspersor en su sitio con su turno, los laterales que
    los unen, la tubería principal, un alcance de muestra y las cotas que
    hacen falta para replantearlo en campo (separación entre aspersores,
    entre filas y el total). Vectorial: escala sin pixelarse al imprimir.

    `None` si la zona no riega con aspersores. Devuelve (dibujo, leyenda).
    Los laterales salen de `trazado.laterales_de_aspersores`, la MISMA
    cuenta que los cotiza: el dibujo y el presupuesto no pueden diferir.
    """
    import math

    from reportlab.graphics.shapes import Circle, Drawing, Line, Polygon, Rect
    from sqlalchemy import text as _sql

    from app import db
    from app.calculos.trazado import laterales_de_aspersores, marco_de_rejilla

    emisores = ((trazado or {}).get("emisores") or {}).get("features") or []
    asp = [f for f in emisores if (f.get("properties") or {}).get("tipo") == "aspersor"
           and (f.get("geometry") or {}).get("type") == "Point"]
    if not asp:
        return None
    props = asp[0].get("properties") or {}
    marco = float(props.get("marco_m") or 0) or None
    alcance = float(props.get("alcance_m") or props.get("radio_mojado_m") or 0) or None
    angulo = float((getattr(parcela, "rejilla_meta", None) or {}).get("angulo") or 0.0)

    equipo = ((trazado or {}).get("equipo") or {}).get("features") or []
    tuberia = []
    bomba = None
    for f in equipo:
        tipo = (f.get("properties") or {}).get("tipo")
        g = f.get("geometry") or {}
        if tipo == "tuberia":
            tuberia += (g.get("coordinates") or []) if g.get("type") == "MultiLineString" \
                else [g.get("coordinates") or []]
        elif tipo == "bomba" and g.get("type") == "Point":
            bomba = g["coordinates"]
    # Con varias zonas, la tubería y el pozo de ESTA zona salen de la zona
    # misma (lo que se marcó en "Marca tu pozo"): el trazado podía traer la
    # tubería de otra, y el plano de la Zona 2 dibujaba la de la Zona 1,
    # despegada de sus mecates (reportado con captura).
    if parcela is not None and zona_numero:
        for zv in parcela.todas_las_zonas():
            if zv.numero != zona_numero:
                continue
            propios = [t for t in ((zv.red_conduccion or {}).get("tramos") or []) if len(t) >= 2]
            if propios:
                tuberia = propios
            punto = zv.punto_equipo_lnglat()
            if punto is not None:
                bomba = [float(punto[0]), float(punto[1])]
    laterales = laterales_de_aspersores(asp, tuberia, angulo) or {"tramos": [], "longitud_m": 0}

    lngs = [f["geometry"]["coordinates"][0] for f in asp]
    lats = [f["geometry"]["coordinates"][1] for f in asp]
    a_plano, _ = marco_de_rejilla(sum(lngs) / len(lngs), sum(lats) / len(lats), angulo)

    # Los mecates de la zona: el contorno de lo que se riega.
    anillos = []
    if parcela is not None:
        filas = db.session.execute(_sql("""
            SELECT ST_AsText(ST_ExteriorRing(geom::geometry)) AS anillo
              FROM parcelas.parcela_celda
             WHERE parcela_id = :p AND COALESCE(zona_numero, 1) = :z
        """), {"p": parcela.id, "z": zona_numero or 1}).all()
        for f in filas:
            try:
                dentro = f.anillo[f.anillo.index("(") + 1:f.anillo.rindex(")")]
                anillos.append([a_plano(*(float(v) for v in par.split()[:2]))
                                for par in dentro.split(",")])
            except (ValueError, AttributeError):
                continue

    pts = [a_plano(*f["geometry"]["coordinates"][:2]) for f in asp]
    turnos = [(f.get("properties") or {}).get("sector") for f in asp]
    tub = [[a_plano(*c[:2]) for c in t] for t in tuberia if len(t) >= 2]
    lat_pl = [[a_plano(*c[:2]) for c in t] for t in laterales["tramos"]]
    bomba_pl = a_plano(*bomba[:2]) if bomba else None

    todos = pts + [p for a in anillos for p in a] + [p for t in tub for p in t]
    if bomba_pl:
        todos.append(bomba_pl)
    x0 = min(p[0] for p in todos); x1 = max(p[0] for p in todos)
    y0 = min(p[1] for p in todos); y1 = max(p[1] for p in todos)
    if alcance:  # que el círculo de muestra quepa
        x0 = min(x0, min(p[0] for p in pts) - alcance)
        y1 = max(y1, max(p[1] for p in pts) + alcance)
    w, hgt = max(x1 - x0, 1.0), max(y1 - y0, 1.0)
    m_izq, m_der, m_aba, m_arr = 30, 30, 26, 18
    alto = min(max((ancho - m_izq - m_der) * hgt / w + m_aba + m_arr, 150), 330)
    k = min((ancho - m_izq - m_der) / w, (alto - m_aba - m_arr) / hgt)
    ox = m_izq + ((ancho - m_izq - m_der) - w * k) / 2
    oy = m_aba + ((alto - m_aba - m_arr) - hgt * k) / 2

    def px(p):
        return ox + (p[0] - x0) * k, oy + (p[1] - y0) * k

    d = Drawing(ancho, alto)
    _lienzo(d, ancho, alto, tono=MILPA)
    for a in anillos:
        # Cada mecate, una baldosa tintada con su filo blanco entre vecinos.
        d.add(Polygon([v for p in a for v in px(p)], fillColor=_transparente(MILPA, 0.13),
                      strokeColor=colors.white, strokeWidth=0.9, strokeLineJoin=1))
    for t in lat_pl:
        (ax, ay), (bx, by) = px(t[0]), px(t[1])
        d.add(Line(ax, ay, bx, by, strokeColor=AGUA, strokeWidth=1.1, strokeLineCap=1))
    for t in tub:
        for a, b in zip(t, t[1:]):
            # Con un filo blanco debajo: se lee también sobre los laterales.
            d.add(Line(*px(a), *px(b), strokeColor=colors.white, strokeWidth=3.4, strokeLineCap=1))
            d.add(Line(*px(a), *px(b), strokeColor=AZUL, strokeWidth=1.8, strokeLineCap=1))
    if bomba_pl:
        bx, by = px(bomba_pl)
        d.add(Circle(bx, by, 8, fillColor=_transparente(AZUL, 0.16), strokeColor=None))
        d.add(Rect(bx - 3.5, by - 3.5, 7, 7, rx=1.8, ry=1.8, fillColor=AZUL, strokeColor=colors.white,
                   strokeWidth=0.9))
        # Con fondo: la tubería sale justo de aquí y el rótulo caía encima.
        d.add(Rect(bx + 5, by - 4.5, 50, 9, fillColor=colors.white, strokeColor=None))
        _texto(d, bx + 6, by - 2.5, "Pozo y bomba", tam=6.5, color=AZUL, fuente=NEGRITA)

    # Un alcance de muestra, rayado, en el aspersor de arriba a la izquierda.
    if alcance:
        mx, my = min(pts, key=lambda p: (-round(p[1], 1), p[0]))
        cx, cy = px((mx, my))
        r = alcance * k
        d.add(Circle(cx, cy, r, fillColor=_transparente(AGUA, 0.10),
                     strokeColor=AZUL, strokeWidth=0.6))
        d.add(Circle(cx, cy, r * 0.55, fillColor=_transparente(AGUA, 0.12), strokeColor=None))
        paso = max(r / 6, 2.5)
        c = -2 * r
        while c <= 2 * r:  # rectas x - y = c a 45°, recortadas al círculo
            disc = 2 * r * r - c * c
            if disc > 0:
                raiz = math.sqrt(disc)
                xa, xb = (c - raiz) / 2, (c + raiz) / 2
                d.add(Line(cx + xa, cy + xa - c, cx + xb, cy + xb - c,
                           strokeColor=_transparente(AZUL, 0.45), strokeWidth=0.4))
            c += paso
        ang = math.radians(-35)
        d.add(Line(cx, cy, cx + r * math.cos(ang), cy + r * math.sin(ang),
                   strokeColor=TINTA, strokeWidth=0.5))
        _texto(d, cx + r * math.cos(ang) + 2, cy + r * math.sin(ang) - 7,
               f"R{_num(alcance, 0)} m", tam=6.5, fuente=NEGRITA)

    rad = 2.2 if len(pts) <= 120 else 1.4
    con_numero = len(pts) <= 90
    for (x, y), t in zip(pts, turnos):
        cx, cy = px((x, y))
        # El color del punto es su turno (la paleta de zonas, en ciclo): de un
        # vistazo se ve qué se riega junto.
        col = COLORES_ZONA[(int(t) - 1) % len(COLORES_ZONA)] if t is not None else TINTA
        d.add(Circle(cx, cy, rad + 1.6, fillColor=_transparente(col, 0.2), strokeColor=None))
        d.add(Circle(cx, cy, rad, fillColor=col, strokeColor=colors.white, strokeWidth=0.6))
        if con_numero and t is not None:
            _texto(d, cx + rad + 1.4, cy + rad + 0.6, str(t), tam=5.5, color=TINTA,
                   fuente=NEGRITA)

    # Cotas: separación en la fila de arriba, entre las dos filas de arriba
    # y el total de lo regado.
    filas_y = sorted({round(p[1], 1) for p in pts}, reverse=True)
    arriba = sorted(p[0] for p in pts if round(p[1], 1) == filas_y[0])
    if len(arriba) >= 2:
        # Las dos ÚLTIMAS de la fila: las primeras quedan bajo el círculo
        # de muestra, que va arriba a la izquierda.
        xa, ya = px((arriba[-2], filas_y[0]))
        xb, _ = px((arriba[-1], filas_y[0]))
        _cota(d, xa, min(ya + 9, alto - 9), xb, min(ya + 9, alto - 9),
              f"{_num(arriba[-1] - arriba[-2], 1)} m")
    if len(filas_y) >= 2:
        xd = px((x1, 0))[0] + 10
        _cota(d, xd, px((0, filas_y[1]))[1], xd, px((0, filas_y[0]))[1],
              f"{_num(filas_y[0] - filas_y[1], 1)} m", vertical=True)
    if anillos:
        ax0 = min(p[0] for a in anillos for p in a); ax1 = max(p[0] for a in anillos for p in a)
        ay0 = min(p[1] for a in anillos for p in a); ay1 = max(p[1] for a in anillos for p in a)
        _cota(d, px((ax0, 0))[0], 10, px((ax1, 0))[0], 10, f"{_num(ax1 - ax0, 0)} m")
        xi = 12
        _cota(d, xi, px((0, ay0))[1], xi, px((0, ay1))[1], f"{_num(ay1 - ay0, 0)} m",
              vertical=True)

    n_turnos = len({t for t in turnos if t is not None})
    # En una zona MIXTA los turnos van seguidos y no se mezclan métodos: el
    # goteo riega primero y los aspersores empiezan después (p. ej. del 3 al
    # 8). Sin decirlo, un plano que empieza en el turno 3 parecía un error.
    con_turno = [int(t) for t in turnos if t is not None]
    primero = min(con_turno) if con_turno else 1
    antes = ("" if primero <= 1 else
             (f"El turno 1 es del goteo de esta zona" if primero == 2
              else f"Los turnos 1 a {primero - 1} son del goteo de esta zona")
             + f": los aspersores van del {primero} al {max(con_turno)}. ")
    leyenda = (
        f"<b>●</b> Aspersor ({len(pts)}): {escape(_aspersor_sin_marca(props.get('modelos_texto')))}"
        + (f", a {_num(marco, 1)} m como máximo entre sí: dentro de cada mecate se "
           "reparten parejos, así que la separación real es la de las cotas" if marco else "")
        + ". "
        + (f"El color y el número de cada uno son su <b>turno</b> ({n_turnos} de aspersores): los del mismo color se riegan juntos. " if con_numero and n_turnos else "")
        + antes
        + f"<font color='{_hex(AGUA)}'><b>—</b></font> Laterales: "
        f"{_num(laterales['longitud_m'], 0)} m (una línea por fila hasta el cabezal). "
        f"<font color='{_hex(AZUL)}'><b>—</b></font> Tubería principal desde el pozo. "
        "El círculo rayado es el alcance de un aspersor. Las cotas son de centro a centro.")
    return d, leyenda


def _grafica_barras(valores, etiquetas, ancho, alto, destacar=None, unidad=""):
    """Barras de los doce meses. El mes que dimensiona lleva su etiqueta en
    negrita: es el que decide el equipo y tiene que encontrarse de un
    vistazo."""
    from reportlab.graphics.shapes import Drawing, Line, Rect

    maximo = max([v for v in valores if v is not None] or [0])
    if maximo <= 0:
        # Sin datos no se dibuja un eje vacío que parezca una gráfica rota.
        d = Drawing(ancho, 16)
        _texto(d, 0, 4, "Sin datos mensuales registrados", tam=8, color=GRIS)
        return d
    d = Drawing(ancho, alto)
    izq, inf, sup = 44, 16, 6
    util_ancho = ancho - izq
    util_alto = alto - inf - sup
    for i in range(4):
        y = inf + util_alto * i / 3
        d.add(Line(izq, y, ancho, y, strokeColor=FILO, strokeWidth=0.4,
                   strokeDashArray=None if i == 0 else [1.5, 2.5]))
        _texto(d, izq - 4, y - 3, f"{maximo * i / 3:,.1f}{unidad}", tam=6.5,
               color=GRIS, ancla="end")
    paso = util_ancho / len(valores)
    for i, v in enumerate(valores):
        x = izq + i * paso
        if v is not None and v > 0:
            # El mes que dimensiona, a todo color; los demás, más suaves: se
            # encuentra de un vistazo sin pintar nada de otro color.
            fuerte = destacar is None or i == destacar
            _suave(d, x + paso * 0.18, inf, paso * 0.64, max(util_alto * v / maximo, 1.5),
                   AZUL if fuerte else _transparente(AZUL, 0.55), radio=2.6)
        _texto(d, x + paso * 0.5, inf - 10, etiquetas[i], tam=7,
               fuente=NEGRITA if i == destacar else REGULAR,
               color=TINTA if i == destacar else GRIS, ancla="middle")
    return d


def _eje_de_horas(d, x_de, h0, h1, y, alto_util):
    from reportlab.graphics.shapes import Line
    for h in range(int(h0), int(h1) + 1):
        if h % 2:
            continue
        x = x_de(h)
        d.add(Line(x, y, x, y + alto_util, strokeColor=FILO, strokeWidth=0.3))
        _texto(d, x, y - 10, f"{h:02d}:00", tam=6.5, color=GRIS, ancla="middle")


def _hora(hhmm):
    """"08:10" → 8.1667. `None` si no hay hora."""
    if not hhmm:
        return None
    h, m = hhmm.split(":")
    return int(h) + int(m) / 60


def _diagrama_horas_pico(mes, supuestos, ancho, h0, h1, p_max, alto=150):
    """La potencia del arreglo a lo largo del día, contra lo que pide la
    bomba.

    Dos líneas horizontales cuentan la historia: la potencia de la bomba
    (por encima, la bomba va a tope y lo que sobra no se usa) y el umbral de
    presión (por debajo, la bomba da agua pero sin fuerza para repartirla).
    El sombreado es la ventana de riego: de la hora de arrancar a la de
    apagar."""
    from reportlab.graphics.shapes import Drawing, Line, PolyLine, Rect

    d = Drawing(ancho, alto)
    izq, der, inf, sup = 44, 6, 16, 8
    ux, uy = ancho - izq - der, alto - inf - sup

    def X(h):
        return izq + (h - h0) / (h1 - h0) * ux

    def Y(p):
        return inf + min(p, p_max) / p_max * uy

    for i in range(3):
        y = inf + uy * i / 2
        d.add(Line(izq, y, izq + ux, y, strokeColor=FILO, strokeWidth=0.3))
        _texto(d, izq - 4, y - 3, f"{p_max * i / 2:,.0f} W", tam=6.5, color=GRIS,
               ancla="end")
    _eje_de_horas(d, X, h0, h1, inf, uy)

    arranque, apagado = _hora(mes.get("arranque")), _hora(mes.get("apagado"))
    if arranque is not None:
        fin = apagado if apagado is not None else _hora(mes.get("puesta_sol")) or h1
        d.add(Rect(X(arranque), inf, X(fin) - X(arranque), uy, rx=3, ry=3,
                   fillColor=_transparente(AZUL, 0.12), strokeColor=None))
        _texto(d, (X(arranque) + X(fin)) / 2, inf + 6,
               f"Riego de {mes['arranque']} a {mes.get('apagado') or 'la puesta del sol'}",
               tam=7, fuente=NEGRITA, color=AZUL, ancla="middle")

    puntos = [v for c in mes.get("curva") or [] for v in (X(c["hora"]), Y(c["potencia_w"]))]
    if len(puntos) >= 4:
        from reportlab.graphics.shapes import Polygon

        d.add(Polygon([puntos[0], inf] + puntos + [puntos[-2], inf],
                      fillColor=_transparente(AZUL, 0.14), strokeColor=None))
        d.add(PolyLine(puntos, strokeColor=AZUL, strokeWidth=1.8, strokeLineCap=1, strokeLineJoin=1))

    pb = float(supuestos.get("potencia_bomba_w") or 0)
    umbral = float(mes.get("umbral_potencia_w") or 0)
    for valor, color, rayas, rotulo in (
            (pb, TINTA, [4, 2], f"La bomba a toda su potencia: {pb:,.0f} W"),
            (umbral, NARANJA, [1.5, 2], f"Desde aquí sale con presión: {umbral:,.0f} W")):
        if valor <= 0:
            continue
        d.add(Line(izq, Y(valor), izq + ux, Y(valor), strokeColor=color,
                   strokeWidth=0.8, strokeDashArray=rayas))
        _texto(d, izq + ux - 2, Y(valor) + 3, rotulo, tam=7, color=color, ancla="end")
    return d


def _diagrama_apagado(meses, ancho, h0, h1, alto=160):
    """El agua acumulada del día contra la hora, con la línea de lo que pide
    el cultivo. Donde la curva la toca, se apaga la bomba aunque siga
    habiendo sol. `agua_m3` sale de `horario_riego`, con la misma
    integración que decide la hora de apagar: el papel y la pantalla dibujan
    lo mismo."""
    from reportlab.graphics.shapes import Circle, Drawing, Line, PolyLine

    d = Drawing(ancho, alto)
    izq, der, inf, sup = 44, 6, 16, 22
    ux, uy = ancho - izq - der, alto - inf - sup
    tope = max([float(m.get("demanda_m3_dia") or 0) for m, _ in meses] + [0.01]) * 1.15

    def X(h):
        return izq + (h - h0) / (h1 - h0) * ux

    def Y(v):
        return inf + min(v, tope) / tope * uy

    for i in range(3):
        y = inf + uy * i / 2
        d.add(Line(izq, y, izq + ux, y, strokeColor=FILO, strokeWidth=0.3))
        _texto(d, izq - 4, y - 3, f"{tope * i / 2:,.1f} m³", tam=6.5, color=GRIS,
               ancla="end")
    _eje_de_horas(d, X, h0, h1, inf, uy)

    x_leyenda = izq
    for (mes, color), rayas in zip(meses, (None, [3, 2])):
        demanda = float(mes.get("demanda_m3_dia") or 0)
        d.add(Line(x_leyenda, alto - 6, x_leyenda + 16, alto - 6, strokeColor=color,
                   strokeWidth=1.6, strokeDashArray=rayas))
        leyenda = f"{mes['nombre'].capitalize()}: pide {demanda:,.2f} m³ al día"
        _texto(d, x_leyenda + 20, alto - 9, leyenda, tam=7, color=color)
        x_leyenda += 30 + pdfmetrics.stringWidth(leyenda, REGULAR, 7)
        if demanda <= 0:
            continue
        d.add(Line(izq, Y(demanda), izq + ux, Y(demanda), strokeColor=color,
                   strokeWidth=0.5, strokeDashArray=[1, 2]))
        puntos = [v for c in mes.get("curva") or []
                  for v in (X(c["hora"]), Y(float(c.get("agua_m3") or 0)))]
        if len(puntos) >= 4:
            if rayas is None:
                from reportlab.graphics.shapes import Polygon

                d.add(Polygon([puntos[0], inf] + puntos + [puntos[-2], inf],
                              fillColor=_transparente(color, 0.1), strokeColor=None))
            d.add(PolyLine(puntos, strokeColor=color, strokeWidth=1.8,
                           strokeDashArray=rayas, strokeLineCap=1, strokeLineJoin=1))
        apagado = _hora(mes.get("apagado"))
        if apagado is not None:
            d.add(Circle(X(apagado), Y(demanda), 6.5, fillColor=_transparente(color, 0.2), strokeColor=None))
            d.add(Circle(X(apagado), Y(demanda), 3.2, fillColor=color, strokeColor=colors.white, strokeWidth=1))
            _texto(d, X(apagado) + 5, Y(demanda) + 4, f"Apagar a las {mes['apagado']}",
                   tam=7, fuente=NEGRITA, color=color)
    return d


# ── Textos fijos ────────────────────────────────────────────────────────

_NOMBRE_ESCENARIO = {"neutro": "Prudente", "estudio": "Optimista"}


def nombre_escenario(clave) -> str:
    return _NOMBRE_ESCENARIO.get(clave, str(clave))

_EXPLICA_ESCENARIO = (
    "El cálculo se hace dos veces. Con supuestos <b>prudentes</b> se supone "
    "poca lluvia aprovechable y paneles con polvo: sale un sistema con margen, "
    "que aguanta un año malo. Con supuestos <b>optimistas</b> se usan los del "
    "estudio de Valladolid (más lluvia útil, paneles limpios): sale más barato "
    "y deja menos margen si el año viene seco. El detalle del cálculo se da "
    "con los prudentes, y al final se dice qué cambia con los optimistas.")

_EXPLICA_UN_ESCENARIO = {
    "neutro": ("Este documento usa solo los supuestos <b>prudentes</b>: poca lluvia "
               "aprovechable y paneles con polvo. Sale un sistema con margen, que aguanta "
               "un año malo. Con los optimistas saldría más barato y con menos margen; "
               "se pueden pedir en otro documento."),
    "estudio": ("Este documento usa solo los supuestos <b>optimistas</b> del estudio de "
                "Valladolid: más lluvia útil y paneles limpios. Sale más barato y deja "
                "menos margen si el año viene seco. Con los prudentes saldría un sistema "
                "con más margen; se pueden pedir en otro documento."),
}

_ORIGEN_PROFUNDIDAD = {
    "medido": "Medido en este pozo",
    "interpolado": "Estimado de pozos cercanos (CONAGUA)",
    "respaldo": "Valor de respaldo, sin pozos cerca",
}

_ORIGEN_TUBERIA = {
    "marcado": "medida desde donde se marcó el pozo en el mapa",
    "medido": "medida a mano",
    "respaldo": "de referencia, sin confirmar",
}

# Cómo se lee el origen de un dato. Son las palabras que usa el motor,
# traducidas a algo que se pueda leer sin conocer el código.
_ORIGENES = {
    "medido": "Medido en campo",
    "marcado": "Calculado de la geometría dibujada",
    "supuesto": "Calculado de la geometría dibujada",
    "interpolado": "Interpolado de estaciones cercanas",
    "estimado": "Estimado",
    "respaldo": "Valor de respaldo del sistema",
    "parcela": "Declarado en la parcela",
    "catalogo": "Del catálogo",
    "parametro": "De la tabla de parámetros",
    "medida": "Medido en campo con cinta métrica",
    "estimada": "Estimado del tipo de suelo y el marco de siembra",
    "sin_dato": "No se pudo determinar; se supone superficie entera",
    "bd": "De la tabla de parámetros del sistema",
    "respaldo_parametros": "Valores de respaldo del código",
    "escenario": "Del escenario de supuestos elegido",
    "metodo_riego": "Del método de riego (goteo, aspersión…)",
    "neutro": "Prudente (neutro)",
    "estudio": "Optimista (estudio)",
}


def _origen(clave) -> str:
    if not clave:
        return "Valor por omisión"
    texto = str(clave)
    if texto in _ORIGENES:
        return _ORIGENES[texto]
    # `parametros.py` publica "bd+respaldo (clave1, clave2)" cuando faltan
    # filas: se conserva el detalle, que es justo lo que hay que mirar.
    if texto.startswith("bd+respaldo"):
        return f"De la tabla de parámetros, con respaldos {texto[11:].strip()}"
    return texto


# ── Lecturas del resultado guardado ─────────────────────────────────────

def _riego_en_palabras(mat, corto=False) -> str:
    partes = []
    if mat.get("aspersores"):
        partes.append(f"{int(mat['aspersores'])} aspersores")
    if mat.get("cinta_m"):
        partes.append(f"{float(mat['cinta_m']):,.0f} m de cinta de goteo"
                      if not corto else f"{float(mat['cinta_m']):,.0f} m de cinta")
    return " y ".join(partes) or "Sin dato"


_METODO = {"aspersion": "aspersión", "goteo": "goteo"}


def _metodos(res) -> set:
    agro = res.get("agronomia") or {}
    metodos = set(agro.get("metodos_riego") or [])
    tipo = (res.get("hidraulica") or {}).get("tipo_riego")
    if tipo:
        metodos.add(tipo)
    return metodos


def _avisos_de(res, zona) -> list[str]:
    """Todo lo que el cálculo marcó como dudoso, dicho en frases."""
    avisos = []
    prop = res.get("propuesta") or {}
    agro = res.get("agronomia") or {}
    for a in prop.get("avisos") or []:
        texto = a.get("mensaje") if isinstance(a, dict) else a
        if texto:
            avisos.append(str(texto))
        # `sin_bomba` trae las que más cerca estuvieron y por qué no
        # (selector.py::diagnostico_sin_bomba): en papel también tiene que
        # verse, es lo que el técnico necesita para buscar la bomba que falta.
        if isinstance(a, dict) and a.get("candidatas"):
            avisos.append("Las que más cerca estuvieron: " + "; ".join(
                f"{(c.get('marca') or '').strip()} {c.get('modelo')} ({c.get('motivo')})".strip()
                for c in a["candidatas"]) + ".")
    for a in agro.get("avisos_metodo") or []:
        # Dos clases de aviso conviven aquí: el de método por cultivo (usa /
        # sugerido) y el del emisor apartado por presión (trae `mensaje`
        # ya redactado, ver brain.py::emisores_a_la_presion).
        if str(a.get("tipo") or "").startswith("emisor_"):
            # `emisor_fuera_de_presion` y `emisor_sin_presion_en_ficha`:
            # ambos traen `mensaje` ya redactado (brain.py).
            avisos.append(str(a.get("mensaje") or "").strip())
            continue
        avisos.append(
            f"{a.get('cultivo') or 'Un cultivo'} ({_num(a.get('area_ha'), 2, ' ha')}) "
            f"se riega por {_METODO.get(a.get('usa'), a.get('usa'))}, pero le conviene "
            f"{_METODO.get(a.get('sugerido'), a.get('sugerido'))}. "
            f"{a.get('motivo') or ''}".strip())
    fw = agro.get("aviso_fraccion_mojada")
    if isinstance(fw, dict):
        rango = fw.get("rango_fao") or [None, None]
        avisos.append(
            f"La geometría declarada dice que el goteo moja "
            f"{_num((fw.get('valor') or 0) * 100, 0, ' %')} del suelo, y para goteo "
            f"lo normal (FAO) es de {_num((rango[0] or 0) * 100, 0)} a "
            f"{_num((rango[1] or 0) * 100, 0, ' %')}. Revise la separación de las "
            "cintas o el método de riego.")
    if zona.get("sin_pozo"):
        avisos.append("El pozo no está marcado en el mapa: la tubería y la bomba "
                      "salen de una distancia de referencia.")
    if zona.get("mecates_sin_tuberia"):
        avisos.append(f"{zona['mecates_sin_tuberia']} mecates no tienen tubería "
                      "trazada y no entran en este cálculo.")
    return avisos


def _filas_equipo(cumplen) -> dict:
    """Las tablas de equipo que cumple, desde lo guardado. Las N primeras:
    vienen ordenadas por lo que cuesta el conjunto, así que son las que de
    verdad compiten; una lista de veinte se hojea, no se compara."""
    from app.data import MAX_ALTERNATIVAS

    def recorta(clave):
        return list((cumplen or {}).get(clave) or [])[:MAX_ALTERNATIVAS]

    def riego(x):
        return [x.get("marca") or "Sin marca", x.get("modelo") or "Sin modelo",
                _num(x.get("piezas"), 0), _mxn(x.get("costo_total_mxn"))]

    return {
        # Caudal y carga, no caballos: la bomba se elige por cuánta agua
        # mueve a qué altura, y el caudal lo publican todas.
        "bombas": [[b.get("marca") or "Sin marca", b.get("modelo") or "Sin modelo",
                    b.get("tipo_bomba") or "Sin tipo",
                    _num(b.get("caudal_max_m3h"), 2, " m³/h", vacio="No publicado"),
                    _num(b.get("carga_max_m"), 1, " m", vacio="No publicado"),
                    _mxn(b.get("precio_mxn"))] for b in recorta("bombas")],
        # Cuántas piezas y cuánto cuesta el arreglo entero: comparar paneles
        # por su precio suelto engaña, uno de 550 W no vale lo que uno de 250.
        "paneles": [[p.get("marca") or "Sin marca", p.get("modelo") or "Sin modelo",
                     _num(p.get("potencia_w"), 0, " W", vacio="No publicado"),
                     _num(p.get("piezas"), 0, vacio="Sin dato"),
                     _num(p.get("kwp_instalado"), 3, " kWp", vacio="Sin dato"),
                     _mxn(p.get("costo_arreglo_mxn"))] for p in recorta("paneles")],
        # Voltajes y no potencia: los traen todos, y es lo que define a un
        # controlador: casar con el arreglo por un lado y la bomba por otro.
        "controladores": [[c.get("marca") or "Sin marca", c.get("modelo") or "Sin modelo",
                           c.get("tipo") or "Sin tipo",
                           c.get("voltaje_entrada_v") or "No publicado",
                           c.get("voltaje_salida_v") or "No publicado",
                           _mxn(c.get("precio_mxn"))] for c in recorta("controladores")],
        "conduccion": [riego(x) for x in recorta("conduccion")],
        "aspersores": [riego(x) for x in recorta("aspersores")],
        "goteo": [riego(x) for x in recorta("goteo")],
        "estructura": [riego(x) for x in recorta("estructura")],
        "laterales": [riego(x) for x in recorta("laterales")],
    }


_TABLAS_EQUIPO = {
    "bombas": ("Bombas", ["Marca", "Modelo", "Tipo", "Agua", "Altura", "Precio"],
               [2.6, 4.2, 2.4, 2.2, 2.2, 2.9], {3: "RIGHT", 4: "RIGHT", 5: "RIGHT"}),
    "paneles": ("Paneles", ["Marca", "Modelo", "Potencia", "Piezas", "Arreglo", "Costo"],
                [2.6, 4.2, 2.0, 1.6, 2.4, 2.9], {2: "RIGHT", 3: "RIGHT", 4: "RIGHT", 5: "RIGHT"}),
    "controladores": ("Controladores", ["Marca", "Modelo", "Tipo", "Entrada", "Salida", "Precio"],
                      [2.6, 4.2, 2.4, 2.2, 2.2, 2.9], {5: "RIGHT"}),
    "conduccion": ("Tubería (del pozo a la orilla de cada bloque)", ["Marca", "Modelo", "Tramos", "Costo"],
                   [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
    "aspersores": ("Aspersores", ["Marca", "Modelo", "Piezas", "Costo"],
                   [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
    "goteo": ("Cinta de goteo", ["Marca", "Modelo", "Rollos", "Costo"],
              [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
    "estructura": ("Estructura de montaje", ["Marca", "Modelo", "Tramos", "Costo"],
                   [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
    "laterales": ("Manguera dentro de los mecates", ["Marca", "Modelo", "Rollos", "Costo"],
                  [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
}


def _referencias(zonas, escenarios) -> list:
    """De dónde salió cada precio: las tiendas de todo el equipo listado, de
    todas las zonas y los dos escenarios, una sola vez. No es una guía de
    compra, es la fuente del dato."""
    from app.data import MAX_ALTERNATIVAS

    etiquetas = (("bombas", "Bomba"), ("paneles", "Panel"), ("controladores", "Controlador"),
                 ("conduccion", "Tubería"), ("aspersores", "Aspersor"), ("goteo", "Goteo"),
                 ("estructura", "Estructura"))
    filas, vistos = [], set()
    for z in zonas:
        for clave_esc in escenarios:
            cumplen = (((z["resultados"].get(clave_esc) or {}).get("propuesta") or {})
                       .get("cumplen") or {})
            for clave, etiqueta in etiquetas:
                for prod in list(cumplen.get(clave) or [])[:MAX_ALTERNATIVAS]:
                    nombre = f"{prod.get('marca') or ''} {prod.get('modelo') or ''}".strip()
                    for e in prod.get("enlaces") or []:
                        if not e.get("activo", True):
                            continue
                        donde = e.get("url") or e.get("telefono") or "Preguntar en tienda"
                        llave = (etiqueta, nombre, donde)
                        if llave in vistos:
                            continue
                        vistos.add(llave)
                        tienda = e.get("tienda") or "Sin tienda"
                        if e.get("plaza"):
                            tienda = f"{tienda}, {e['plaza']}"
                        # El descuento, solo si sigue vigente: uno vencido
                        # anunciado como oferta es una promesa incumplida.
                        if e.get("descuento_vigente") and e.get("descuento_pct"):
                            tienda = f"{tienda}, oferta {e['descuento_pct']:.0f} %"
                        filas.append([etiqueta, nombre, _mxn(e.get("precio_mxn")),
                                      _fecha_corta(e.get("precio_verificado_en")
                                                   or e.get("precio_observado_en")),
                                      f"{tienda}: {donde}"])
    return filas


# ── Capítulos ───────────────────────────────────────────────────────────

def _cap_parcela(cap, proyecto, zonas, resumenes, principal, con_rotulo,
                 zona_numero, zonas_totales) -> list:
    parcela = proyecto.parcela
    h = [cap.capitulo("Tu parcela")]
    h.append(_p(
        "SIMDES dimensiona y propone; no vende, no instala y no da seguimiento "
        "en operación. Este documento sirve para que usted arme su propio "
        "sistema o lo lleve a un instalador. <b>No calcula el cableado</b> "
        "(calibre ni protecciones): eso lo define el instalador con la distancia "
        "real entre los paneles y la bomba. Los cálculos usan la climatología "
        "promedio del municipio (NASA POWER): un año seco o uno muy lluvioso se "
        "apartarán de estos números."))
    if zona_numero is not None:
        h.append(_p(
            f"Este documento es SOLO del pozo de la Zona {zona_numero}. La parcela "
            f"tiene {zonas_totales} pozos y cada uno lleva su propia bomba, sus "
            "paneles y su tubería: las cifras de aquí no son las de la parcela "
            "entera. El documento completo trae todas las zonas y la lista de "
            "compra de todas.", "aviso"))

    h.append(cap.seccion("Lo que se siembra y cómo se riega"))
    cultivos = {}
    for r in resumenes:
        for c in (r["escenarios"].get(principal) or {}).get("cultivos") or []:
            cultivos[c.get("nombre")] = cultivos.get(c.get("nombre"), 0) + float(c.get("area_ha") or 0)
    area_total = sum(float(z.get("area_ha") or 0) for z in zonas)
    metodos = sorted({m for z in zonas for m in _metodos(z["resultados"].get(principal) or {})})
    filas = [["Concepto", "Valor"],
             ["Parcela", parcela.nombre if parcela else "Sin dato"],
             ["Municipio", (parcela.municipio.nomgeo if parcela is not None
                            and getattr(parcela, "municipio", None) else "Sin dato")],
             ["Superficie sembrada", _num(area_total, 2, " ha")],
             ["Cultivos", ", ".join(f"{n} ({a:,.2f} ha)" for n, a in cultivos.items() if n)
              or "Sin dato"],
             ["Riego", " y ".join({"aspersion": "aspersión", "goteo": "goteo"}.get(m, m)
                                  for m in metodos) or "Sin dato"]]
    if con_rotulo:
        filas.append(["Pozos en la parcela", str(zonas_totales)])
    h.append(_tabla(filas, [5, 11]))

    if con_rotulo:
        h.append(cap.seccion("Los pozos y lo que riega cada uno"))
        h.append(_p(
            f"La parcela tiene {zonas_totales} pozos. Cada uno es un sistema "
            "aparte, con su bomba, sus paneles y su tubería, y riega sus propios "
            "mecates: a eso se le llama zona. No se juntan en un sistema, así que "
            "no hay una bomba de la parcela: hay una por zona."))
        if zona_numero is None and parcela is not None:
            croquis = _croquis_de_zonas(parcela, ANCHO_UTIL)
            if croquis is not None:
                h.append(_figura("Dónde está cada pozo", croquis,
                                 "Cada color es una zona: su pozo y los mecates que "
                                 "riega; la línea oscura es su tubería. Es un croquis "
                                 "para ubicarse, no "
                                 "un plano de obra: las medidas buenas son las de las "
                                 "tablas."))
        filas = [["Zona", "Superficie", "Cultivos", "Riego", "Pozo"]]
        for z, r in zip(zonas, resumenes):
            s = r["escenarios"].get(principal) or {}
            filas.append([
                f"Zona {z['numero']}", _num(z.get("area_ha"), 2, " ha"),
                ", ".join(c.get("nombre") or "" for c in s.get("cultivos") or []) or "Sin dato",
                {"aspersion": "Aspersión", "goteo": "Goteo"}.get(s.get("tipo_riego"),
                                                                 s.get("tipo_riego") or "Sin dato"),
                f"{_num(s.get('profundidad_pozo_m'), 1, ' m')}, "
                f"{_ORIGEN_PROFUNDIDAD.get(s.get('origen_profundidad'), 'origen sin determinar').lower()}"])
        h.append(_tabla(filas, [2.2, 2.4, 4.2, 2.4, 5.8], {1: "RIGHT"}))
        faltan = zonas_totales - len(zonas) if zona_numero is None else 0
        if faltan > 0:
            h.append(_p(f"{faltan} de los pozos todavía no se pueden calcular: les "
                        "falta sembrar mecates o decir con qué se riega.", "aviso"))

    if len({k for z in zonas for k in z["resultados"]}) > 1:
        h.append(cap.seccion("Dos juegos de supuestos"))
        h.append(_p(_EXPLICA_ESCENARIO))
    else:
        # El documento se pidió con UN escenario: se dice cuál y qué supone.
        h.append(cap.seccion("Los supuestos de este documento"))
        h.append(_p(_EXPLICA_UN_ESCENARIO.get(principal, f"Supuestos {principal}.")))
    return h


def _linea_de_compra(linea, mat_resumen) -> str:
    """"una bomba que dé al menos 1.59 m³/h a 35.6 m, 0.851 kWp de paneles…"."""
    partes = [f"una bomba que dé al menos {_num(linea.get('bomba_caudal_min_m3h'), 2, ' m³/h')} "
              f"a {_num(linea.get('bomba_carga_min_m'), 1, ' m')} y su controlador",
              f"{_num(linea.get('potencia_fv_kwp'), 3, ' kWp')} de paneles"]
    if linea.get("tuberia_m"):
        partes.append(f"{_num(linea['tuberia_m'], 0, ' m')} de tubería de "
                      f"{_num(linea.get('tuberia_diametro_mm'), 1, ' mm')}")
    riego = _riego_en_palabras(mat_resumen)
    if riego != "Sin dato":
        partes.append(riego)
    if linea.get("riel_m"):
        partes.append(f"{_num(linea['riel_m'], 1, ' m')} de riel")
    return ", ".join(partes[:-1]) + " y " + partes[-1] if len(partes) > 1 else partes[0]


def _cap_compra(cap, zonas, resumenes, escenarios, con_rotulo) -> list:
    from app.calculos.por_zona import compra_consolidada

    h = [PageBreak(), cap.capitulo("Resumen y lista de compra", "Lista de compra")]
    h.append(_p(
        "Lo que hay que comprar, con los dos juegos de supuestos. "
        + ("Cada zona es un sistema completo y se compra por separado; los "
           "totales dicen cuánto suman, no describen un sistema más grande."
           if con_rotulo else
           "El capítulo siguiente explica de dónde sale cada cifra.")
        + " El costo es el <b>precio de en medio</b> de los equipos que cumplen: "
          "la mitad cuesta menos y la otra mitad más."))

    compras = {}
    for clave in escenarios:
        compra = compra_consolidada(resumenes, clave)
        if not compra:
            continue
        compras[clave] = compra
        tot = compra["totales"]
        h.append(cap.seccion(f"Con supuestos {_NOMBRE_ESCENARIO.get(clave, clave).lower()}s"))

        cab = ["Bomba: al menos", "Paneles", "Tubería", "Riego", "Turnos", "Riel", "Costo"]
        anchos = [3.2, 1.9, 2.6, 2.7, 1.5, 1.4, 2.4]
        if con_rotulo:
            cab, anchos = ["Zona"] + cab, [1.5] + anchos
        filas = [cab]
        for linea in compra["zonas"]:
            r = next(x for x in resumenes if x["numero"] == linea["numero"])
            mat = (r["escenarios"].get(clave) or {}).get("materiales") or {}
            fila = [f"{_num(linea.get('bomba_caudal_min_m3h'), 2, ' m³/h')} a "
                    f"{_num(linea.get('bomba_carga_min_m'), 1, ' m')}",
                    _num(linea.get("potencia_fv_kwp"), 3, " kWp"),
                    f"{_num(linea.get('tuberia_m'), 0, ' m')} de "
                    f"{_num(linea.get('tuberia_diametro_mm'), 1, ' mm')}",
                    _riego_en_palabras(mat, corto=True),
                    _num(linea.get("turnos"), 0),
                    _num(linea.get("riel_m"), 1, " m"),
                    _mxn(linea.get("costo_total_mxn"))]
            filas.append([f"Zona {linea['numero']}"] + fila if con_rotulo else fila)
        alinea = {i: "RIGHT" for i in range(len(cab)) if cab[i] in ("Paneles", "Turnos", "Riel", "Costo")}
        fuertes = ()
        # Totales solo si hay algo que sumar: el documento separado de una
        # zona lleva su rótulo, pero "1 bombas en total" no dice nada.
        varias = len(compra["zonas"]) > 1
        if varias:
            filas.append(["Total", f"{tot['bombas']} bombas y {tot['controladores']} controladores",
                          _num(tot.get("potencia_fv_kwp"), 3, " kWp"),
                          _num(tot.get("tuberia_m"), 0, " m"),
                          _riego_en_palabras({"aspersores": tot.get("aspersores"),
                                              "cinta_m": tot.get("cinta_m")}, corto=True),
                          "Por zona", _num(tot.get("riel_m"), 1, " m"),
                          _mxn(tot.get("costo_total_mxn"))])
            fuertes = (len(filas) - 1,)
        h.append(_tabla(filas, anchos, alinea, filas_fuertes=fuertes))
        h.append(Spacer(1, 8))

        # La lista dicha con palabras, que es como se lleva a la tienda.
        for linea in compra["zonas"]:
            r = next(x for x in resumenes if x["numero"] == linea["numero"])
            mat = (r["escenarios"].get(clave) or {}).get("materiales") or {}
            quien = f"<b>Para la zona {linea['numero']}:</b> " if con_rotulo else "<b>Hace falta:</b> "
            h.append(_p(quien + escape(_linea_de_compra(linea, mat)) + ".", "lista"))
        bajo, alto = tot.get("costo_rango_bajo_mxn"), tot.get("costo_rango_alto_mxn")
        cierre = (f"En total se requerirán {tot['bombas']} bombas, {tot['controladores']} "
                  f"controladores y {_num(tot.get('potencia_fv_kwp'), 3, ' kWp')} de paneles, "
                  if varias else "")
        h.append(_p(
            f"{cierre}{'y el' if varias else 'El'} precio estimado es de "
            f"<b>{_mxn(tot.get('costo_total_mxn'))}</b>"
            + (f", y lo razonable es esperar entre <b>{_mxn(bajo)}</b> y "
               f"<b>{_mxn(alto)}</b>, según lo que se compre en cada parte."
               if bajo is not None and alto is not None else ".")))
        faltan = sorted({str(f).lower() for r in resumenes
                         for f in (r["escenarios"].get(clave) or {}).get("categorias_sin_datos") or []})
        if tot.get("incompleto") or faltan:
            h.append(_p("Ojo: en el catálogo no hay nada que cumpla para "
                        + (", ".join(faltan) or "alguna parte")
                        + ". Ese gasto existe y no está sumado, así que el total se "
                          "queda corto.", "aviso"))

    if len(compras) > 1:
        h.append(cap.seccion("Prudente u optimista"))
        filas = [["Supuestos", "Paneles", "Costo estimado", "Rango razonable"]]
        for clave, compra in compras.items():
            tot = compra["totales"]
            filas.append([_NOMBRE_ESCENARIO.get(clave, clave),
                          _num(tot.get("potencia_fv_kwp"), 3, " kWp"),
                          _mxn(tot.get("costo_total_mxn")),
                          f"{_mxn(tot.get('costo_rango_bajo_mxn'))} a "
                          f"{_mxn(tot.get('costo_rango_alto_mxn'))}"])
        h.append(_tabla(filas, [3, 3, 3.5, 6], {1: "RIGHT", 2: "RIGHT"}))
        h.append(Spacer(1, 6))
        h.append(_p(
            "La diferencia es el margen que se compra. Con los prudentes el "
            "sistema aguanta un año seco y paneles sucios; con los optimistas "
            "cuesta menos, pero en un año malo puede quedarse corto en los meses "
            "de más calor."))

    h.append(_p(
        "<b>Sí incluye</b> la bomba, los paneles, el controlador, la tubería, los "
        "emisores de riego y el riel que sostiene los paneles"
        + (" de cada zona" if con_rotulo else "")
        + ". <b>No incluye</b> la mano de obra, perforar o limpiar el pozo, el "
          "cableado eléctrico, el cercado ni el flete. Los precios de tienda "
          "cambian: confírmelos antes de comprar.", "nota"))
    return h


def _no_incluye() -> list:
    """El recuadro "Este presupuesto no incluye", con la lista editable del
    panel (`calculos.nota_presupuesto`). A la vista y no en letra chica: un
    instalador suma esas partidas, y sin decirlo el total se lee como el
    precio de la obra entera."""
    from app.calculos.modelos_parametro import notas_presupuesto

    notas = notas_presupuesto()
    if not notas:
        return []
    filas = [[_p("<b>Este presupuesto no incluye</b>", "aviso")]]
    filas += [[_p(f"•&nbsp;&nbsp;{escape(n)}", "cuerpo")] for n in notas]
    tabla = Table(filas, colWidths=[ANCHO_UTIL])
    tabla.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), _transparente(NARANJA, 0.08)),
        ("BOX", (0, 0), (-1, -1), 0.8, NARANJA),
        ("LEFTPADDING", (0, 0), (-1, -1), 9), ("RIGHTPADDING", (0, 0), (-1, -1), 9),
        ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ("TOPPADDING", (0, 0), (-1, 0), 7), ("BOTTOMPADDING", (0, -1), (-1, -1), 7),
    ]))
    return [Spacer(1, 6), KeepTogether([tabla]), Spacer(1, 8)]


def _tabla_costo(costo_estimado, costo_tipico, sin_bomba) -> list:
    """El precio de en medio de cada parte, el total, el total a precio
    normal y, si no se marcó el pozo, qué parte del costo depende de eso."""
    h = []
    filas = [["Parte", "Equipos que cumplen", "Precio de en medio"]]
    for c in costo_estimado.get("categorias") or []:
        if c.get("n"):
            cuantos = ("Solo uno" if c.get("unico")
                       else f"{c['n']}, de {_mxn(c.get('minimo_mxn'))} a {_mxn(c.get('maximo_mxn'))}")
            monto = _mxn(c.get("mediana_mxn"))
        elif c.get("no_aplica"):
            cuantos, monto = "No se riega así en esta zona", "No aplica"
        else:
            cuantos, monto = "Ninguno en el catálogo", "Sin dato"
        filas.append([c.get("etiqueta") or "", cuantos, monto])
    filas.append(["Total estimado", "", _mxn(costo_estimado.get("total_mxn"))])
    h.append(_tabla(filas, [4.4, 7.0, 3.8], {2: "RIGHT"}, filas_fuertes=[len(filas) - 1]))
    h.append(Spacer(1, 6))
    # No el promedio: una bomba de gama alta de seis veces el precio lo
    # arrastra detrás de ella y el presupuesto saldría casi del doble.
    texto = ("Se usa el precio de en medio y no el promedio: en el catálogo hay "
             "equipos de gama alta que cuestan varias veces lo normal, y el "
             "promedio se va detrás de ellos. ")
    bajo, alto = costo_estimado.get("rango_bajo_mxn"), costo_estimado.get("rango_alto_mxn")
    if bajo is not None and alto is not None:
        texto += (f"Contando que unas partes salgan más baratas y otras más caras, "
                  f"lo razonable es esperar entre <b>{_mxn(bajo)}</b> y <b>{_mxn(alto)}</b>. ")
    tipico = (costo_tipico or {}).get("total_mxn")
    total = costo_estimado.get("total_mxn")
    if tipico is not None and total is not None and round(float(tipico)) != round(float(total)):
        # La tabla usa la tienda MÁS BARATA de cada equipo: es un piso.
        texto += (f"Esa cifra supone la tienda más barata de cada equipo; a precio "
                  f"normal el total sería <b>{_mxn(tipico)}</b>.")
    h.append(_p(texto))
    h.extend(_no_incluye())
    if sin_bomba and sin_bomba.get("costo_total_mxn") is not None and total is not None:
        h.append(_p("Qué parte de este costo depende del pozo", "rotulo"))
        h.append(_p(escape(sin_bomba.get("porque") or "")))
        h.append(_tabla([
            ["Lectura", "Costo estimado"],
            ["Con una distancia estándar de tubería, con bomba", _mxn(total)],
            ["Sin bomba: solo lo que no depende del pozo", _mxn(sin_bomba["costo_total_mxn"])],
            ["Lo que descansa en ese supuesto", _mxn(float(total) - float(sin_bomba["costo_total_mxn"]))],
        ], [11, 5.5], {1: "RIGHT"}))
    return h


def _cap_zona(cap, zona, principal, otro, con_rotulo, primera, parcela=None) -> list:
    res = zona["resultados"].get(principal) or {}
    agro = res.get("agronomia") or {}
    hid = res.get("hidraulica") or {}
    ing = res.get("ingenieria") or {}
    prop = res.get("propuesta") or {}
    req = prop.get("requisitos") or {}
    presion = hid.get("desglose_presion") or {}
    perdidas = hid.get("perdidas") or {}
    from app.calculos.por_zona import materiales_de
    mat = materiales_de(res)
    critico = agro.get("mes_critico") or {}
    mes_c = int(critico.get("mes") or 0)
    titulo = f"Zona {zona['numero']}" if con_rotulo else "Tu sistema"
    h = [PageBreak(), cap.capitulo(titulo)]
    h.append(_p(
        (f"La zona {zona['numero']} riega {_num(zona.get('area_ha'), 2, ' ha')} con su propio "
         "pozo. Todo lo de este capítulo es de ella sola, " if con_rotulo else
         f"El sistema riega {_num(zona.get('area_ha'), 2, ' ha')}. Todo lo de este capítulo ")
        + (f"con supuestos {_NOMBRE_ESCENARIO[principal].lower()}s; la última sección dice qué "
           "cambia con los otros." if otro else "con los supuestos del cálculo.")))

    # ── El agua ────────────────────────────────────────────────────────
    meses = agro.get("desglose_mensual") or []
    h.append(cap.seccion("El agua que pide, mes a mes"))
    h.append(_p(
        "El cálculo corre los doce meses con la climatología del municipio y se "
        "queda con el que más agua pide"
        + (f", que aquí es <b>{NOMBRE_MES[mes_c - 1]}</b>" if 0 < mes_c < 13 else "")
        + ". Todo el equipo se dimensiona para ese mes: si aguanta el peor, "
          "aguanta el resto del año."))
    # Con qué temporada de siembra (ver `brain`, `TemporadaSiembra`).
    temporada = agro.get("temporada_siembra")
    if not temporada or not temporada.get("aplica"):
        h.append(_p(
            ("Se eligió la temporada «" + temporada["nombre"] + "», pero los cultivos no tienen "
             "registradas sus etapas de crecimiento, así que se calculó" if temporada
             else "No se dijo cuándo se siembra, así que se calculó")
            + " para <b>todo el año</b>: la planta ya crecida y bebiendo al máximo en el mes "
              "más seco. Es el caso más exigente y el más seguro.", "nota"))
    else:
        mm, dd = (int(x) for x in temporada["peor_fecha"].split("-"))
        h.append(_p(
            f"Calculado para la temporada <b>«{temporada['nombre']}»</b>: se probaron "
            f"{temporada['fechas_probadas']} fechas de siembra dentro de ella y se usó la que más "
            f"agua pide, sembrar el <b>{dd} de {NOMBRE_MES[mm - 1]}</b>. Sembrar fuera de esa "
            "temporada puede dejar el sistema corto.", "nota"))
    por_mes = {int(m.get("mes")): m for m in meses if m.get("mes")}
    h.append(_figura("Agua que hay que dar cada día (m³)",
                     _grafica_barras([(por_mes.get(i) or {}).get("demanda_m3_dia") for i in range(1, 13)],
                                     MESES, ANCHO_UTIL, 120,
                                     destacar=mes_c - 1 if mes_c else None)))
    filas = [["Mes", "ET0\nmm/día", "Lluvia\nmm/mes", "Déficit\nmm/día", "Agua\nm³/día",
              "Sol pico\nh", "Energía que pide\nkWh/día", "Energía que hay\nkWh/día"]]
    for i in range(1, 13):
        m = por_mes.get(i) or {}
        filas.append([NOMBRE_MES[i - 1].capitalize(), _num(m.get("et0_mm_dia")),
                      _num(m.get("precipitacion_mm_mes"), 1), _num(m.get("deficit_mm_dia")),
                      _num(m.get("demanda_m3_dia")), _num(m.get("hsp")),
                      _num(m.get("energia_requerida_kwh")), _num(m.get("energia_disponible_kwh"))])
    h.append(_tabla(filas, [2.2, 1.6, 1.7, 1.7, 1.7, 1.6, 2.4, 2.4],
                    {i: "RIGHT" for i in range(1, 8)},
                    filas_fuertes=(mes_c,) if mes_c else ()))
    h.append(_p("En negrita, el mes que dimensiona. La energía que hay sale del arreglo "
                "propuesto; lo que sobra es sol que no hace falta para regar.", "nota"))

    # ── La carga ───────────────────────────────────────────────────────
    h.append(cap.seccion("Contra qué empuja la bomba"))
    h.append(_p(
        "La bomba tiene que subir el agua desde el nivel del pozo y dejarla con "
        "presión suficiente para el riego, venciendo el roce de la tubería. La "
        "suma es la carga dinámica total (CDT), la altura con la que se elige la "
        "bomba."))
    h.append(_tabla([
        ["Término", "De dónde sale", "Metros"],
        ["Profundidad del agua", _ORIGEN_PROFUNDIDAD.get(hid.get("origen_profundidad"),
                                                         _origen(hid.get("origen_profundidad"))),
         _num(hid.get("profundidad_estimada_m"), 2)],
        ["Abatimiento", "Cuánto baja el nivel mientras se bombea", _num(hid.get("abatimiento_m"), 2)],
        ["Presión del riego",
         f"Emisor {_num(presion.get('emisor_m'), 1)}"
         + (f" (de la ficha: {', '.join(presion.get('emisores') or [])})"
            if presion.get("origen_emisor") == "catalogo" and presion.get("emisores")
            else " (valor típico del método)" if presion.get("origen_emisor") == "metodo" else "")
         + f", filtrado {_num(presion.get('filtrado_m'), 1)} y distribución "
         f"{_num(presion.get('distribucion_m'), 1)}",
         _num(hid.get("presion_riego_m"), 2)],
        ["Roce en la tubería", f"Tubería {_num(perdidas.get('friccion_m'), 3)} y accesorios "
                               f"{_num(perdidas.get('accesorios_m'), 3)}",
         _num(perdidas.get("total_m"), 2)],
        ["Carga dinámica total", "La suma de los cuatro", _num(hid.get("cdt_calculada_m"), 2)],
    ], [4.2, 9, 2.4], {2: "RIGHT"}, filas_fuertes=(5,)))
    if hid.get("origen_profundidad") != "medido":
        h.append(_p("<b>Mida su pozo antes de comprar.</b> La profundidad es una "
                    "estimación y de ella depende la carga. Si el pozo resulta bastante "
                    "más hondo, la bomba de esta propuesta se queda corta.", "aviso"))
    h.append(_p("Con el agua a pocos metros puede bastar una bomba de superficie, más "
                "fácil de sacar para darle servicio; a partir de unos siete u ocho "
                "metros ya no succiona y hace falta una sumergible.", "nota"))

    # ── Bomba y paneles ────────────────────────────────────────────────
    h.append(cap.seccion("La bomba y los paneles"))
    # De dónde sale el caudal: repartir el agua en las horas de sol, o el
    # piso que pone el aspersor (no riega con menos). Decir lo primero
    # cuando es lo segundo explicaría mal por qué la bomba es de ese tamaño.
    if hid.get("origen_caudal_diseno") == "aspersor":
        frase_caudal = (
            f"al día. Un aspersor no riega con menos de "
            f"{_num(hid.get('caudal_diseno_m3h'), 2, ' m³/h')}, así que la bomba trabaja a ese "
            f"caudal y completa el agua en {_num(hid.get('horas_bombeo_dia'), 1, ' h')}")
    else:
        frase_caudal = (
            f"al día. Repartidos en las horas de sol, son "
            f"{_num(hid.get('caudal_diseno_m3h'), 2, ' m³/h')}")
    h.append(_p(
        f"En el mes que dimensiona hay que mover {_num(critico.get('demanda_m3_dia'), 2, ' m³')} "
        f"{frase_caudal} "
        f"contra {_num(hid.get('cdt_calculada_m'), 1, ' m')} de carga, y para eso la bomba "
        f"necesita {_num(ing.get('potencia_hidraulica_w'), 0, ' W')}. Los paneles tienen que "
        f"sumar al menos {_num(ing.get('potencia_fv_kwp'), 3, ' kWp')}."))
    if req:
        h.append(_tabla([
            ["Qué", "Cuánto hace falta", "Hasta cuánto sirve"],
            ["Altura que vence la bomba", _num(req.get("carga_min_m"), 1, " m"),
             _num(req.get("carga_max_m"), 1, " m")],
            ["Agua que mueve la bomba", _num(req.get("caudal_min_m3h"), 2, " m³/h"),
             _num(req.get("caudal_max_m3h"), 2, " m³/h")],
            ["Potencia de los paneles, sumada", _num(req.get("potencia_fv_kwp"), 3, " kWp"),
             "Sin tope"],
        ], [6.0, 4.6, 4.5], {1: "RIGHT", 2: "RIGHT"}))
        h.append(_p(
            f"El tope existe porque un equipo muy sobrado no es mejor: trabaja lejos de "
            f"su punto de mejor rendimiento, gasta más energía por litro y le cuesta "
            f"arrancar con poco sol. Está en {_num(req.get('holgura_maxima'), 1, ' veces')} "
            "lo necesario.", "nota"))
    h.append(_figura("Cómo se conecta", _diagrama_sistema(hid.get("profundidad_estimada_m"),
                                                          mat, ANCHO_UTIL)))

    # ── Tubería y riego ────────────────────────────────────────────────
    h.append(cap.seccion("Tubería y riego"))
    filas = [["Material", "Cuánto", "Cómo se calculó"]]
    if mat.get("tuberia_m"):
        origen = _ORIGEN_TUBERIA.get(hid.get("origen_longitud_conduccion"), "medida")
        filas.append(["Tubería (PVC)",
                      f"{_num(mat['tuberia_m'], 0, ' m')} ({_num(mat.get('tuberia_tramos'), 0)} tramos)",
                      f"Del pozo a la orilla de cada bloque de mecates ({origen}), "
                      f"{_num(mat.get('tuberia_diametro_mm'), 1, ' mm')} por dentro para que el agua "
                      "no vaya demasiado rápido. Dentro de los mecates sigue la manguera"])
    if mat.get("aspersores"):
        rango = (f" (de {_num(mat.get('marco_min_m'), 1)} a {_num(mat.get('marco_max_m'), 1, ' m')} "
                 "según el aspersor)" if mat.get("marco_min_m") and mat.get("marco_max_m") else "")
        # El alcance es la MEDIANA de los aspersores del catálogo que
        # cumplen, no el de uno: con varios, se dice.
        n_asp = mat.get("aspersores_compatibles") or 0
        de_donde = (f" (la mediana de los {int(n_asp)} aspersores del catálogo que cumplen)"
                    if n_asp > 1 else " (el del aspersor del catálogo que cumple)" if n_asp == 1 else "")
        alcance = (f"; cada uno moja {_num(mat.get('alcance_m'), 1, ' m')} alrededor{de_donde}"
                   if mat.get("alcance_m") else "")
        encimado = (f" y se enciman un {_num((mat.get('traslape') or 0) * 100, 0, ' %')}"
                    if mat.get("traslape") else "")
        filas.append(["Aspersores", f"{int(mat['aspersores'])} piezas",
                      f"Uno cada {_num(mat.get('marco_m'), 1, ' m')} en cuadro{rango}{alcance}"
                      f"{encimado}, para que no queden secos"])
    if mat.get("cinta_m"):
        rollos = f" ({int(mat['cinta_rollos'])} rollos)" if mat.get("cinta_rollos") else ""
        # De dónde sale la separación de goteros: la que se eligió al
        # trazar o la medida en campo. Sin decirlo, "cada 50 cm" se leía
        # como un dato del catálogo de la cinta.
        origen_got = {"preset": (f", la que elegiste al trazar («{mat['nombre_separacion_goteros']}»)"
                                 if mat.get("nombre_separacion_goteros") else ", la que elegiste al trazar"),
                      "medida": ", la que mediste en campo"}.get(mat.get("origen_separacion_goteros"), "")
        goteros = (f", con un gotero cada {_num((mat.get('separacion_goteros_m') or 0) * 100, 0, ' cm')}"
                   f"{origen_got} (unos {_num(mat.get('goteros'), 0)} goteros)" if mat.get("goteros") else "")
        caudal = (f"; da {_num(mat.get('caudal_cinta_lph_m'), 2, ' L/h')} por metro"
                  if mat.get("caudal_cinta_lph_m") else "")
        filas.append(["Cinta de goteo", f"{_num(mat['cinta_m'], 0, ' m')}{rollos}",
                      f"Una línea cada {_num(mat.get('separacion_cintas_m'), 2, ' m')} sobre lo "
                      f"sembrado{goteros}{caudal}"])
    tendido = prop.get("laterales") or {}
    if tendido.get("metros_necesarios"):
        # Dentro de los mecates el agua va por manguera: los laterales de
        # aspersión y el tramo de la red entre mecates del mismo bloque
        # (`trazado.partir_red`). La tubería solo llega a la orilla.
        asp_m = tendido.get("metros_laterales_aspersion",
                            tendido["metros_necesarios"] if tendido.get("filas") else 0) or 0
        red_m = tendido.get("metros_manguera_red") or 0
        desglose = "; ".join(x for x in (
            (f"{_num(asp_m, 0, ' m')} de laterales, una por fila de aspersores "
             f"({int(tendido.get('filas') or 0)} filas) hasta la red") if asp_m else "",
            f"{_num(red_m, 0, ' m')} entre mecates del mismo bloque, repartiendo el agua" if red_m else "",
        ) if x)
        filas.append(["Manguera dentro de los mecates", _num(tendido["metros_necesarios"], 0, " m"),
                      (desglose or "Lo que reparte el agua dentro de la siembra")
                      + (f", de {_num(tendido.get('diametro_nominal_pulg'), 2)}\" por el agua "
                         "que lleva a la entrada (en campo se puede reducir hacia el final)"
                         if tendido.get("diametro_nominal_pulg") else "")
                      + (". Los laterales son el tendido del plano de abajo" if asp_m else "")])
    if mat.get("turnos"):
        por_turno = (f", {int(mat['aspersores_por_turno'])} aspersores por turno"
                     if mat.get("aspersores_por_turno") else "")
        filas.append(["Turnos de riego", f"{int(mat['turnos'])} turnos",
                      f"La bomba no da para abrir todo a la vez, así que se riega por "
                      f"partes{por_turno}"])
    if mat.get("riel_m"):
        filas.append(["Riel de montaje", _num(mat["riel_m"], 1, " m"),
                      "Dos rieles por fila a lo ancho de cada panel; varía algo según el modelo"])
    if len(filas) > 1:
        h.append(_tabla(filas, [3.6, 3.0, 8.9]))
    if hid.get("origen_longitud_conduccion") == "respaldo":
        h.append(_p("<b>La distancia de la tubería no se confirmó</b>: nadie marcó el "
                    "pozo en el mapa ni la midió. Se usó un valor de referencia para no "
                    "quedarse corto de presión, pero no es la medida real. Verifíquela "
                    "en campo antes de comprar la bomba.", "aviso"))
    # El plano de instalación de la aspersión, como el de un instalador.
    plano = _plano_aspersores(res.get("trazado"), parcela, zona.get("numero"), ANCHO_UTIL)
    if plano is not None:
        h.append(_figura("Distribución de los aspersores", plano[0], plano[1]))
    if primera:
        # Una sola vez en el documento: es genérico, sin un dato de la zona.
        h.append(_figura("Aspersión y goteo, a la misma escala", _diagrama_riego(ANCHO_UTIL),
                         "De esta diferencia sale cuánta agua hay que mover, y de ahí el "
                         "tamaño de la bomba."))

    avisos = _avisos_de(res, zona)
    if avisos:
        h.append(cap.seccion("Avisos"))
        for n, a in enumerate(avisos, start=1):
            h.append(_p(f"{n}.&nbsp;&nbsp;{escape(a)}", "lista"))

    # ── Equipo ─────────────────────────────────────────────────────────
    h.append(cap.seccion("Equipo del catálogo que cumple"))
    h.append(_p(
        "<b>Esta no es una recomendación de compra.</b> Todo lo que aparece aquí "
        "cumple con los requisitos de arriba, y aparece por eso y por nada más. "
        "No hay uno señalado, y el orden es el del costo del conjunto. Cuál "
        "comprar lo decide usted, con su técnico y con lo que consiga en su zona. "
        "Con los números de arriba cualquiera puede comprobar si un equipo que no "
        "está aquí también sirve."))
    tablas = _filas_equipo(prop.get("cumplen"))
    metodos = _metodos(res)
    for clave, (nombre, cab, anchos, alinea) in _TABLAS_EQUIPO.items():
        if clave == "aspersores" and "aspersion" not in metodos:
            continue
        if clave == "goteo" and "goteo" not in metodos:
            continue
        bloque = [_p(nombre, "rotulo")]
        if tablas[clave]:
            bloque.append(_tabla([cab] + tablas[clave], anchos, alinea))
        else:
            bloque.append(_p("Nada del catálogo cumple. Los requisitos de arriba siguen "
                             "valiendo: llévelos a un proveedor y pregunte por un equipo "
                             "que los cubra.", "nota"))
        bloque.append(Spacer(1, 4))
        h.append(KeepTogether(bloque))

    h.append(cap.seccion("Cuánto cuesta"))
    if prop.get("costo_estimado"):
        h.extend(_tabla_costo(prop["costo_estimado"], prop.get("costo_tipico"),
                              prop.get("sin_bomba")))
    else:
        h.append(_p("El cálculo guardado no trae el costo de esta zona.", "aviso"))

    # ── El otro escenario ──────────────────────────────────────────────
    res_o = zona["resultados"].get(otro) if otro else None
    if res_o:
        from app.calculos.por_zona import resumen_de_resultado
        a, b = resumen_de_resultado(res), resumen_de_resultado(res_o)
        ma, mb = a.get("materiales") or {}, b.get("materiales") or {}
        n_a, n_b = _NOMBRE_ESCENARIO[principal], _NOMBRE_ESCENARIO.get(otro, otro)
        h.append(cap.seccion(f"Con supuestos {n_b.lower()}s"))
        ini = len(h)
        h.append(_p(
            "Los mismos mecates y el mismo pozo, con más lluvia aprovechable y "
            "paneles limpios. Lo que cambia es el tamaño del equipo y el costo:"))
        h.append(_tabla([
            ["Concepto", n_a, n_b],
            ["Agua del peor mes", _num(a.get("deficit_m3_dia"), 2, " m³/día"), _num(b.get("deficit_m3_dia"), 2, " m³/día")],
            ["Carga de la bomba", _num(a.get("cdt_m"), 1, " m"), _num(b.get("cdt_m"), 1, " m")],
            ["Agua que mueve la bomba", _num(a.get("caudal_m3h"), 2, " m³/h"), _num(b.get("caudal_m3h"), 2, " m³/h")],
            ["Potencia de la bomba", _num(a.get("potencia_hidraulica_w"), 0, " W"), _num(b.get("potencia_hidraulica_w"), 0, " W")],
            ["Paneles", _num(a.get("potencia_fv_kwp"), 3, " kWp"), _num(b.get("potencia_fv_kwp"), 3, " kWp")],
            ["Tubería", _num(ma.get("tuberia_m"), 0, " m"), _num(mb.get("tuberia_m"), 0, " m")],
            ["Riego", _riego_en_palabras(ma, True), _riego_en_palabras(mb, True)],
            ["Turnos", _num(ma.get("turnos"), 0), _num(mb.get("turnos"), 0)],
            ["Costo estimado", _mxn(a.get("costo_total_mxn")), _mxn(b.get("costo_total_mxn"))],
            ["Rango razonable", f"{_mxn(a.get('costo_rango_bajo_mxn'))} a {_mxn(a.get('costo_rango_alto_mxn'))}",
             f"{_mxn(b.get('costo_rango_bajo_mxn'))} a {_mxn(b.get('costo_rango_alto_mxn'))}"],
        ], [5, 5.25, 5.25], {1: "RIGHT", 2: "RIGHT"}))
        h.append(_p("El equipo que cumple con estos supuestos está en la pantalla de la "
                    "propuesta, y sus tiendas en las referencias al final.", "nota"))
        # Tabla y explicación juntas: partida, la tabla sin su encabezado de
        # columnas no dice cuál es cuál.
        h[ini:] = [KeepTogether(h[ini:])]
    return h


def _diagrama_sol(sol, ancho, h0, h1, alto=120):
    """La irradiancia del día claro típico del mes (W/m²) y su franja de sol
    fuerte. Es el sol de la PARCELA: el mismo para todas sus zonas."""
    from reportlab.graphics.shapes import Drawing, Line, PolyLine, Rect

    d = Drawing(ancho, alto)
    izq, der, inf, sup = 44, 6, 16, 14
    ux, uy = ancho - izq - der, alto - inf - sup
    tope = max([1000.0] + [float(c.get("irradiancia_w_m2") or 0) for c in sol.get("curva") or []]) * 1.08

    def X(h):
        return izq + (h - h0) / (h1 - h0) * ux

    def Y(v):
        return inf + min(v, tope) / tope * uy

    for valor in (0, 500, 1000):
        d.add(Line(izq, Y(valor), izq + ux, Y(valor), strokeColor=FILO, strokeWidth=0.3))
        _texto(d, izq - 4, Y(valor) - 3, f"{valor:,.0f} W/m²", tam=6.5, color=GRIS, ancla="end")
    _eje_de_horas(d, X, h0, h1, inf, uy)
    desde, hasta = _hora(sol.get("pico_desde")), _hora(sol.get("pico_hasta"))
    if desde is not None and hasta is not None:
        d.add(Rect(X(desde), inf, X(hasta) - X(desde), uy, rx=3, ry=3,
                   fillColor=_transparente(ORO, 0.16), strokeColor=None))
        _texto(d, (X(desde) + X(hasta)) / 2, alto - 10,
               f"Sol fuerte de {sol['pico_desde']} a {sol['pico_hasta']}",
               tam=7, fuente=NEGRITA, color=NARANJA, ancla="middle")
    puntos = [v for c in sol.get("curva") or []
              for v in (X(c["hora"]), Y(float(c.get("irradiancia_w_m2") or 0)))]
    if len(puntos) >= 4:
        from reportlab.graphics.shapes import Polygon

        # El área bajo la curva, tintada: el día se lee como una masa de luz.
        d.add(Polygon([puntos[0], inf] + puntos + [puntos[-2], inf],
                      fillColor=_transparente(ORO, 0.24), strokeColor=None))
        d.add(PolyLine(puntos, strokeColor=NARANJA, strokeWidth=1.8, strokeLineCap=1, strokeLineJoin=1))
        # El sol en lo más alto de la curva.
        from reportlab.graphics.shapes import Circle
        cima = max(range(1, len(puntos), 2), key=lambda k: puntos[k])
        d.add(Circle(puntos[cima - 1], puntos[cima], 7, fillColor=_transparente(ORO, 0.25), strokeColor=None))
        d.add(Circle(puntos[cima - 1], puntos[cima], 3.6, fillColor=ORO, strokeColor=colors.white, strokeWidth=1))
    for clave, rotulo in (("salida_sol", "Sale"), ("puesta_sol", "Se pone")):
        h = _hora(sol.get(clave))
        if h is not None:
            _texto(d, X(h), inf + 4, f"{rotulo} {sol[clave]}", tam=6.5, color=GRIS, ancla="middle")
    return d


def _meses_de_referencia(res) -> tuple[int, int | None]:
    """El mes que dimensiona y el de más lluvia (distinto del primero)."""
    agro = res.get("agronomia") or {}
    critico = int((agro.get("mes_critico") or {}).get("mes") or 1)
    lluvioso = max((m for m in agro.get("desglose_mensual") or [] if int(m.get("mes") or 0) != critico),
                   key=lambda m: float(m.get("precipitacion_mm_mes") or 0), default=None)
    return critico, (int(lluvioso["mes"]) if lluvioso else None)


def _bloque_horario(zona, principal, cap, varias) -> tuple[list, dict | None]:
    """Cuándo prender y apagar la bomba de UNA zona, con su nombre en cada
    título, gráfica y tabla: sin él, tres horarios seguidos parecían cifras
    sueltas sin saber de qué bomba eran."""
    from app.calculos.horario_riego import horario_de_riego

    res = zona["resultados"].get(principal) or {}
    horario = horario_de_riego(res)
    n = zona["numero"]
    de = f" de la Zona {n}" if varias else ""
    rot = f"Zona {n} · " if varias else ""
    h = [cap.seccion(f"Zona {n}: cuándo prender y apagar" if varias else "Cuándo prender y apagar la bomba")]
    if not horario:
        h.append(_p("No se puede calcular el horario: al cálculo guardado le falta la "
                    "ubicación o la potencia del equipo. Vuelva a dimensionar la parcela.",
                    "aviso"))
        return h, None

    meses = horario["meses"]
    critico, lluvioso = _meses_de_referencia(res)
    elegidos = [meses[critico - 1]] + ([meses[lluvioso - 1]] if lluvioso else [])
    h0 = min(_hora(m["salida_sol"]) for m in elegidos) // 1
    h1 = -(-max(_hora(m["puesta_sol"]) for m in elegidos) // 1)
    sup = horario["supuestos"]
    p_max = max([float(sup.get("potencia_bomba_w") or 0)]
                + [float(m.get("potencia_pico_w") or 0) for m in elegidos]) * 1.1 or 1
    mc = meses[critico - 1]
    metodo = "aspersión" if horario["metodo"] == "aspersion" else "goteo"

    if mc.get("sin_riego"):
        h.append(_p(f"En {mc['nombre']} la lluvia cubre lo que pide el cultivo{de}: no hace falta prender la bomba."))
    else:
        texto = (f"La bomba{de} riega por {metodo}. En <b>{mc['nombre']}</b>, el mes que más pide, "
                 f"se prende a las <b>{mc.get('arranque')}</b> y se apaga a las "
                 # La HORA es la instrucción; los m³ son el motivo, no una
                 # orden ("apágala al completar 6.7 m³" pedía un contador
                 # que nadie tiene en el pozo). Mismo criterio que la
                 # pantalla de "Cuándo regar" (HorarioRiego.jsx).
                 f"<b>{mc.get('apagado') or 'puesta del sol'}</b>, que es cuando ya juntó "
                 f"{_num(mc.get('demanda_m3_dia'), 1, ' m³')}")
        if mc.get("horas_bombeo"):
            texto += f": son {_num(mc['horas_bombeo'], 1, ' horas')}"
            if (mc.get("turnos") or 1) > 1:
                texto += f" repartidas en {mc['turnos']} turnos"
        texto += "."
        if mc.get("desde_primera_agua"):
            texto += (" Ese mes hace falta todo el sol del día, así que se prende en cuanto la bomba "
                      "saca agua; lo primero sale con poca fuerza.")
        h.append(_p(texto))

    for m, que in zip(elegidos, ("el mes que dimensiona", "el mes de más lluvia")):
        pie = ("Este mes no hace falta regar." if m.get("sin_riego") else
               f"Prender a las {m.get('arranque')}, apagar a las {m.get('apagado') or 'puesta del sol'}. ")
        if not m.get("sin_riego") and m.get("agua_sin_presion_m3") and not m.get("desde_primera_agua"):
            pie += (f"Antes de prender, la bomba ya podría sacar {_num(m['agua_sin_presion_m3'], 2, ' m³')} "
                    "sin fuerza: si hay tanque, se llena en ese rato.")
        h.append(_figura(f"{rot}{m['nombre'].capitalize()}, {que}: sus paneles y su bomba",
                         _diagrama_horas_pico(m, sup, ANCHO_UTIL, h0, h1, p_max), pie))

    h.append(_figura(f"{rot}Agua del día y hora de apagar",
                     _diagrama_apagado(list(zip(elegidos, (AZUL, GRIS))), ANCHO_UTIL, h0, h1),
                     "El agua se va juntando durante el día. Donde toca lo que pide el cultivo, "
                     "se apaga aunque siga habiendo sol: regar de más encharca y lava el suelo."))

    turnos = mc.get("horario_turnos") or []
    if len(turnos) > 1:
        h.append(_p(f"{rot}Turnos en {mc['nombre']}", "rotulo"))
        filas = [["Turno", "Abre", "Cierra", "Dura", "Agua"]]
        for t in turnos:
            filas.append([str(t["turno"]), t["desde"], t["hasta"], f"{t['minutos']} min",
                          _num(t["m3"], 2, " m³")])
        h.append(_tabla(filas, [2, 2.5, 2.5, 2.5, 2.5], {i: "RIGHT" for i in range(1, 5)}))
        h.append(_p("Los primeros turnos duran más porque a esa hora el sol da menos.", "nota"))

    if not mc.get("sin_riego"):
        lluvia = (f"<b>Si llueve{f' en la Zona {n}' if varias else ''}.</b> Si en las últimas 24 horas cayeron "
                  f"<b>{_num(mc.get('no_regar_si_llueve_mm'), 1, ' mm')}</b> o más, ese día no se prende la "
                  f"bomba. Un milímetro es un litro de agua sobre cada metro cuadrado")
        if mc.get("lluvia_pone_m3"):
            lluvia += (f": sobre lo sembrado{de} esa lluvia deja unos "
                       f"{_num(mc['lluvia_pone_m3'], 1, ' m³')}")
        lluvia += "."
        if mc.get("apagado_si_llovio_media"):
            lluvia += (f" Si cayó la mitad ({_num(mc.get('lluvia_media_mm'), 1, ' mm')}), se riega la mitad: "
                       f"se apaga a las <b>{mc['apagado_si_llovio_media']}</b> en vez de las "
                       f"{mc.get('apagado') or 'puesta del sol'}. Para medirla basta un vaso recto de boca "
                       "ancha al descubierto: los milímetros de agua en el fondo son los de la lluvia.")
        h.append(_p(lluvia))

    h.append(_p(f"{rot}El horario, mes a mes", "rotulo"))
    filas = [["Mes", "Prender", "Apagar", "Horas", "Turnos", "No regar si llovió",
              "Si llovió la mitad, apagar"]]
    for m in meses:
        if m.get("sin_riego"):
            filas.append([m["nombre"].capitalize(), "No se riega", "", "", "", "", ""])
            continue
        filas.append([m["nombre"].capitalize(), m.get("arranque") or "Sin dato",
                      m.get("apagado") or "Al ponerse el sol", _num(m.get("horas_bombeo"), 1, vacio=""),
                      _num(m.get("turnos"), 0, vacio=""),
                      _num(m.get("no_regar_si_llueve_mm"), 1, " mm"),
                      m.get("apagado_si_llovio_media") or ""])
    h.append(_tabla(filas, [2.4, 1.8, 2.3, 1.3, 1.4, 2.6, 2.8],
                    {i: "RIGHT" for i in range(1, 7)}, filas_fuertes=(critico,)))
    return h, horario


def _cap_horario(cap, zonas, principal, con_rotulo) -> list:
    from app.calculos.horario_riego import sol_de_la_parcela

    h = [PageBreak(), cap.capitulo("Cuándo regar")]
    h.append(_p(
        "Una bomba solar no se prende con un interruptor a una hora fija: trabaja "
        "cuando hay sol. Este capítulo dice a qué hora prender y apagar "
        + ("la bomba de cada zona, " if con_rotulo else "la bomba, ")
        + "cuánto dura cada turno y qué hacer si llovió, mes por mes, con el equipo que "
        f"dimensionan los supuestos {_NOMBRE_ESCENARIO[principal].lower()}s."))

    # El SOL, una sola vez: es el de la parcela y vale para todas las zonas.
    primera = next(((z["resultados"].get(principal) or {}) for z in zonas
                    if z["resultados"].get(principal)), {})
    sol = sol_de_la_parcela(primera)
    if sol:
        critico, lluvioso = _meses_de_referencia(primera)
        elegidos = [sol[critico - 1]] + ([sol[lluvioso - 1]] if lluvioso else [])
        h0 = min(_hora(m["salida_sol"]) for m in elegidos) // 1
        h1 = -(-max(_hora(m["puesta_sol"]) for m in elegidos) // 1)
        h.append(cap.seccion("Las horas de sol de la parcela"))
        h.append(_p(
            "Los paneles no dan lo mismo todo el día: la potencia sube desde que sale el sol, "
            "llega a su pico a mediodía y baja hasta que se pone. "
            + ("Este sol es el mismo para todas las zonas; lo que cambia de una a otra es su "
               "bomba, sus paneles y el agua que pide su cultivo. " if con_rotulo else "")
            + "Es un día claro típico, no un pronóstico: nublado, todo se corre más tarde."))
        for m, que in zip(elegidos, ("el mes que dimensiona", "el mes de más lluvia")):
            h.append(_figura(f"{m['nombre'].capitalize()}, {que}",
                             _diagrama_sol(m, ANCHO_UTIL, h0, h1),
                             f"Sale a las {m['salida_sol']} y se pone a las {m['puesta_sol']}; "
                             f"{_num(m['hsp'], 1)} horas de sol pleno contadas juntas."))

    horarios = []
    for i, z in enumerate(zonas):
        if i and con_rotulo:
            h.append(PageBreak())
        bloque, horario = _bloque_horario(z, principal, cap, varias=con_rotulo)
        h.extend(bloque)
        if horario:
            horarios.append((z["numero"], horario))

    if con_rotulo and len(horarios) > 1:
        h.append(cap.seccion("Toda la parcela: cuándo queda todo apagado"))
        filas = [["Mes", "Primera en prender", "Última en apagarse"]]
        for mes in range(1, 13):
            prenden = [(hz["meses"][mes - 1]["arranque"], n) for n, hz in horarios
                       if hz["meses"][mes - 1].get("arranque")]
            apagan = [(hz["meses"][mes - 1]["apagado"], n) for n, hz in horarios
                      if hz["meses"][mes - 1].get("apagado")]
            nombre = horarios[0][1]["meses"][mes - 1]["nombre"].capitalize()
            if not prenden:
                filas.append([nombre, "Ninguna zona riega", ""])
                continue
            filas.append([nombre, f"{min(prenden)[0]} (Zona {min(prenden)[1]})",
                          f"{max(apagan)[0]} (Zona {max(apagan)[1]})" if apagan else "Al ponerse el sol"])
        h.append(_tabla(filas, [3, 5, 5], {1: "RIGHT", 2: "RIGHT"}))
        h.append(_p("Cada zona tiene su bomba y su horario. Después de la hora de la última columna "
                    "no queda ninguna prendida.", "nota"))

    if horarios:
        h.append(cap.seccion("Consejos"))
        for n, c in enumerate(horarios[0][1].get("consejos") or [], start=1):
            h.append(_p(f"{n}.&nbsp;&nbsp;{escape(c)}", "lista"))
    # Sin "El plus ecológico" (kWh de sol, m³ y CO₂ frente a la red): se
    # retiró con el bloque `ecologico` de calculos/horario_riego.py — ver
    # el comentario largo ahí. Pedido: "esto sobra".
    return h


def _memoria_de_calculo(detalle: dict, cap, secciones) -> list:
    """El cálculo entero, paso a paso, tal como lo ve la pantalla. No duplica
    la lógica: la arma `calculos/memoria.py` y aquí solo se dibuja; un
    documento que reconstruyera los pasos por su cuenta acabaría explicando
    un cálculo distinto del que la aplicación enseña."""
    from app.calculos.memoria import construir

    h = []
    for seccion in construir(detalle)["secciones"]:
        titulo = re.sub(r"^\d+\.\s*", "", seccion["titulo"])
        h.append(cap.seccion(titulo) if secciones else _p(titulo, "rotulo"))
        if seccion.get("descripcion"):
            h.append(_p(escape(_sin_rayas(seccion["descripcion"]))))
        tabla = seccion.get("tabla")
        if tabla:
            unidades = tabla.get("unidades") or [""] * len(tabla["cabecera"])
            cab = [f"{c}\n{u}" if u else c for c, u in zip(tabla["cabecera"], unidades)]
            destacar = tabla.get("destacar")
            h.append(_tabla([cab] + [[_sin_rayas(v) for v in f] for f in tabla["filas"]],
                            [2.2] + [1.5] * (len(cab) - 1),
                            {i: "RIGHT" for i in range(1, len(cab))},
                            filas_fuertes=(destacar + 1,) if isinstance(destacar, int)
                            and destacar >= 0 else ()))
            h.append(Spacer(1, 8))
        pasos = seccion.get("pasos") or []
        if pasos:
            filas = [["Paso", "Fórmula", "Con los valores", "Resultado"]]
            for p in pasos:
                resultado = _sin_rayas(p["resultado"])
                if p.get("unidad"):
                    resultado = f"{resultado} {p['unidad']}"
                filas.append([p["concepto"], _sin_rayas(p["formula"]),
                              _sin_rayas(p["sustitucion"]), resultado])
            h.append(_tabla(filas, [22, 26, 32, 20], {3: "RIGHT"}))
            for p in pasos:
                if p.get("nota"):
                    h.append(_p(escape(_sin_rayas(p["nota"])), "nota"))
            h.append(Spacer(1, 6))

    hid = detalle.get("hidraulica") or {}
    sup = detalle.get("supuestos") or {}
    filas = [["Dato", "De dónde salió"]]
    for etiqueta, valor in (
            ("Parámetros del cálculo", _origen(sup.get("origen_parametros"))),
            ("Profundidad del pozo", _origen(hid.get("origen_profundidad"))),
            ("Longitud de conducción", _origen(hid.get("origen_longitud_conduccion"))),
            ("Longitud hidráulica", _origen(hid.get("origen_longitud_friccion"))),
            ("Eficiencia de riego", _origen(sup.get("origen_eficiencia_riego"))),
            ("Tipo de suelo declarado", sup.get("suelo")),
            ("Fracción de suelo mojada", _origen(sup.get("origen_fraccion_mojada"))
             if sup.get("fraccion_mojada") is not None else None)):
        if valor:
            filas.append([etiqueta, _sin_rayas(valor)])
    h.append(_p("De dónde salió cada dato", "rotulo"))
    h.append(_tabla(filas, [6, 10]))
    return h


def _cap_memoria(cap, zonas, principal, con_rotulo) -> list:
    h = [PageBreak(), cap.capitulo("Memoria de cálculo", "Memoria de cálculo")]
    h.append(_p(
        "El camino completo desde los datos de la parcela hasta los paneles, con "
        f"supuestos {_NOMBRE_ESCENARIO[principal].lower()}s. Cada fórmula va con los "
        "valores que de verdad entraron en ella: con una calculadora se llega al "
        "mismo número o se encuentra dónde no se llega, y eso es un error que hay "
        "que reportar."))
    for i, z in enumerate(zonas):
        if i:
            h.append(PageBreak())
        if con_rotulo:
            h.append(cap.seccion(f"Zona {z['numero']}"))
        detalle = z["resultados"].get(principal)
        if detalle:
            h.extend(_memoria_de_calculo(detalle, cap, secciones=not con_rotulo))
        else:
            h.append(_p("Esta zona no guardó el detalle de su cálculo.", "aviso"))
    return h


def _cap_precios(cap, zonas, escenarios) -> list:
    h = [PageBreak(), cap.capitulo("Precios y avisos")]
    referencias = _referencias(zonas, escenarios)
    h.append(cap.seccion("De dónde salieron los precios"))
    if referencias:
        h.append(_p(
            "Cada precio de este documento viene de una tienda, en la fecha que dice "
            "la tabla, y es el que había cuando se hizo el cálculo. No hay acuerdo con "
            "ninguna ni se gana nada porque usted compre ahí: se listan para que pueda "
            "comprobar de dónde sale cada número y sepa que el equipo existe y se "
            "consigue."))
        h.append(_tabla([["Pieza", "Equipo", "Precio", "Consultado", "Dónde"]] + referencias,
                        [1.9, 4.0, 2.0, 1.9, 6.4], {2: "RIGHT"}))
        h.append(Spacer(1, 4))
        h.append(_p("Donde dice Sin dato, esa tienda no publica el precio en línea y hay "
                    "que preguntarlo. Los precios y las existencias cambian: confírmelos "
                    "antes de ir.", "nota"))
    else:
        h.append(_p("Ningún equipo listado trae tiendas registradas.", "nota"))

    h.append(cap.seccion("Antes de comprar, lea esto"))
    h.append(_p("<b>Este documento no le dice qué comprar.</b> Le dice qué tiene que ser "
                "capaz de hacer su sistema y qué equipos del catálogo cumplen con eso. No "
                "hay ninguno recomendado ni preferido, y no hay acuerdo con ningún "
                "fabricante ni tienda."))
    h.append(_p("<b>Los datos de los equipos los publican sus fabricantes y "
                "vendedores.</b> Se recogen de forma automática y no se verifican uno por "
                "uno, así que puede haber errores en una ficha o un precio que ya cambió. "
                "Antes de comprar, confirme con el proveedor que el equipo hace lo que "
                "dice la tabla."))
    h.append(_p("<b>Instalar hay que instalarlo bien.</b> La instalación eléctrica la "
                "pide la norma NOM-001-SEDE hecha y firmada por un profesional con cédula. "
                "Búsquelo antes de montar nada."))
    h.append(_p("Si encuentra un dato equivocado, repórtelo: se corrige en el catálogo y "
                "deja de salir mal para todos.", "nota"))
    return h


# ── El documento ────────────────────────────────────────────────────────

def construir_pdf(proyecto, zonas: list, tipo: str = "propuesta",
                  zona_numero: int | None = None,
                  zonas_totales: int | None = None,
                  paleta: str | None = None) -> bytes:
    """Arma el documento en memoria y devuelve los bytes.

    `paleta`: la que el usuario tiene elegida en la app ('default', 'selva' o
    'deep', ver `_PALETAS`); `None` es la de siempre.

    `zonas` con la forma de `por_zona.calculo_de_proyecto(...)["zonas"]`
    (solo las que tienen resultados): `[{"numero", "area_ha", "sin_pozo",
    "mecates_sin_tuberia", "resultados": {"neutro": res, "estudio": res}}]`.
    Todo lo demás (equipo, costos, lista de compra, horario, memoria) se lee
    de ahí.

    `zona_numero`/`zonas_totales`: el documento SEPARADO de una zona de una
    parcela con varios pozos. Se rotula como tal en la portada y en el
    primer capítulo, para que impreso junto al de otra zona no se confundan.

    `tipo='tecnico'` añade la memoria de cálculo de cada zona. El agricultor
    no necesita Darcy-Weisbach para decidir una compra; quien revisa, sí.

    En memoria y no a disco para calcular el hash del contenido antes de
    escribirlo: así el archivo y la fila de la base nunca discrepan.
    """
    if not zonas:
        raise ValueError("No hay ninguna zona calculada que documentar.")
    usar_paleta(paleta)
    from app.calculos.por_zona import resumen_de_resultado

    zonas_totales = zonas_totales or len(zonas)
    con_rotulo = zonas_totales > 1
    escenarios = [k for k in ("neutro", "estudio")
                  if any(k in z["resultados"] for z in zonas)]
    escenarios += sorted({k for z in zonas for k in z["resultados"]} - set(escenarios))
    principal = escenarios[0]
    otro = escenarios[1] if len(escenarios) > 1 else None
    _NOMBRE_ESCENARIO.setdefault(principal, principal)
    resumenes = [{"numero": z["numero"], "area_ha": z.get("area_ha"),
                  "escenarios": {k: resumen_de_resultado(v) for k, v in z["resultados"].items()}}
                 for z in zonas]

    nombre = proyecto.nombre_proyecto or f"Proyecto {proyecto.id}"
    hoy = datetime.now(timezone.utc).astimezone().strftime("%d/%m/%Y")
    calculado = getattr(proyecto, "updated_at", None) or getattr(proyecto, "created_at", None)
    buffer = io.BytesIO()
    doc = _Documento(
        buffer, f"Proyecto {proyecto.id}",
        # Con la zona en los metadatos: es lo que ve el visor en su pestaña.
        title=(f"Propuesta de riego solar"
               + (f", zona {zona_numero}" if zona_numero is not None else "")
               + f": {nombre}"),
        author="SIMDES")

    cap = _Capitulos()
    h = [
        Spacer(1, 150),
        _p("Propuesta de riego solar", "portada_titulo"),
        _p("Qué necesita su parcela, qué equipo lo cubre, cuánto cuesta y cuándo regar"
           + (", con la memoria de cálculo" if tipo == "tecnico" else ""), "portada_sub"),
        _p(f"<b>{escape(proyecto.parcela.nombre if proyecto.parcela else nombre)}</b>",
           "portada_dato"),
    ]
    if not proyecto.parcela or nombre != proyecto.parcela.nombre:
        h.append(_p(escape(nombre), "portada_dato"))
    if zona_numero is not None:
        h.append(_p(f"<b>Zona {zona_numero} de {zonas_totales}</b>", "portada_dato"))
    h += [
        _p("Supuestos " + " y ".join(_NOMBRE_ESCENARIO.get(k, k).lower() for k in escenarios),
           "portada_dato"),
        Spacer(1, 18),
        _p(f"Generado el {hoy}"
           + (f". Cálculo y precios del {calculado.astimezone().strftime('%d/%m/%Y')}"
              if calculado else ""), "nota"),
        NextPageTemplate("interior"),
        PageBreak(),
    ]
    h.append(cap.capitulo("Contenido", "Contenido", numerado=False))
    h.append(_Indice())

    h += [PageBreak()] + _cap_parcela(cap, proyecto, zonas, resumenes, principal, con_rotulo,
                                      zona_numero, zonas_totales)
    h += _cap_compra(cap, zonas, resumenes, escenarios, con_rotulo)
    for i, z in enumerate(zonas):
        h += _cap_zona(cap, z, principal, otro, con_rotulo, primera=(i == 0),
                       parcela=proyecto.parcela)
    h += _cap_horario(cap, zonas, principal, con_rotulo)
    if tipo == "tecnico":
        h += _cap_memoria(cap, zonas, principal, con_rotulo)
    h += _cap_precios(cap, zonas, escenarios)

    doc.multiBuild(h)
    return buffer.getvalue()


def escribir(proyecto, contenido: bytes, zona: int | None = None) -> tuple[Path, str]:
    """Guarda el PDF y devuelve (ruta, sha256).

    El nombre lleva el UUID del proyecto y la marca de tiempo: dos
    generaciones no se pisan y queda el histórico. `zona` marca el archivo
    de una sola zona (`...-zona2-...pdf`)."""
    DIRECTORIO.mkdir(parents=True, exist_ok=True)
    sello = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    sufijo = f"-zona{zona}" if zona is not None else ""
    ruta = DIRECTORIO / f"propuesta{sufijo}-{proyecto.uuid}-{sello}.pdf"
    ruta.write_bytes(contenido)
    return ruta, hashlib.sha256(contenido).hexdigest()
