"""
Generación del documento de propuesta — SIMDES.

Produce el PDF que el agricultor se lleva: qué necesita su parcela, qué
equipo lo cubre y cuánto cuesta.

Dos orígenes distintos, y la diferencia importa:

  · Los NÚMEROS DEL DIMENSIONAMIENTO (déficit, CDT, potencia, los doce
    meses) se leen del `ProyectoDimensionamiento` guardado, sin recalcular.
    El documento debe decir exactamente lo que decía la pantalla cuando se
    guardó; recalcular haría que el PDF de un proyecto viejo no coincidiera
    con el proyecto.
  · La LISTA DE EQUIPO se resuelve contra el catálogo del momento en que se
    genera, porque el proyecto solo guarda el equipo elegido, no todos los
    que cumplían. Eso es lo deseable —los precios y la disponibilidad
    cambian— pero obliga a que el documento diga de cuándo son esos
    precios, y por eso lleva la fecha de generación en la portada.

Sobre el equipo: se listan TODAS las opciones que cumplen, con sus precios,
no una recomendación única. Es una decisión del proyecto, no técnica —
señalar un solo producto convertiría la propuesta en una recomendación
comercial, y ni el proyecto ni quien lo firma están en condiciones de
responder por eso. El documento da los criterios y los candidatos; quien
elige es el usuario.
"""
from __future__ import annotations

import hashlib
from html import escape
import io
import os
from datetime import datetime, timezone
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    Flowable,
    Image,
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

# Dónde se guardan los PDF. Volumen con nombre y NO `scripts/data/`: ese
# directorio pertenece al host (uid 1000) y los contenedores corren como
# `appuser` (uid 1001) — escribir ahí falla con Permission denied, que es
# exactamente lo que ya nos pasó con la carga del DENUE.
DIRECTORIO = Path(os.getenv("REPORTES_DIR", "/var/lib/simdes/reportes"))

# Márgenes del documento, en un solo sitio: los usa `SimpleDocTemplate` y
# también el reparto de columnas de las tablas. Tenerlos duplicados era lo que
# permitía que una tabla se pasara del marco sin que nada lo notara.
# El logo institucional, junto al generador y no leído del frontend: esto corre
# en el worker de Celery, que no monta ese directorio. Es una copia consciente;
# si cambia la identidad hay que reemplazar el archivo aquí también.
LOGO = Path(__file__).resolve().parent / "recursos" / "logo-cicy.png"

MARGEN = 2 * cm
ANCHO_UTIL = letter[0] - 2 * MARGEN

MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun",
         "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]

# ── Paleta ──────────────────────────────────────────────────────────────────
# Los mismos tokens que la app (frontend/src/theme/variables.css), no unos
# inventados para el PDF. Antes el documento iba en un verde #2D6A4F y grises
# de otra familia: al lado de la pantalla parecían dos productos distintos.
#
# Se copian como literales y no se leen del CSS porque este proceso corre en el
# worker de Celery, sin acceso al frontend. Si cambia la identidad, hay que
# tocar los dos sitios — por eso van con el nombre del token al lado.
AZUL = colors.HexColor("#235C74")        # --ion-color-primary
TINTA = colors.HexColor("#121A1C")       # --text-strong
GRIS = colors.HexColor("#6E7372")        # --text-muted
GRIS_SUAVE = colors.HexColor("#FAFBF6")  # --surface-raised
MILPA = colors.HexColor("#637F45")       # --ion-color-milpa, el verde de la hoja
NARANJA = colors.HexColor("#9A5B12")     # --ion-color-warning, aviso de dato no confirmado
FILO = colors.HexColor("#D2D4D0")        # --border

# Nombre anterior, conservado para no tocar cada uso: el color es lo que
# cambió, no el papel que cumple.
VERDE = AZUL


def _estilos():
    hojas = getSampleStyleSheet()
    return {
        # Alineado a la IZQUIERDA, no centrado: ahora comparte línea con el
        # logo, y un título centrado junto a una imagen a la izquierda deja el
        # membrete descuadrado.
        "titulo": ParagraphStyle("t", parent=hojas["Title"], fontSize=19,
                                 textColor=AZUL, alignment=TA_LEFT, spaceAfter=2),
        "subtitulo": ParagraphStyle("s", parent=hojas["Normal"], fontSize=10,
                                    textColor=GRIS, alignment=TA_LEFT,
                                    spaceAfter=16),
        "seccion": ParagraphStyle("h", parent=hojas["Heading2"], fontSize=13,
                                  textColor=VERDE, spaceBefore=14, spaceAfter=6),
        "cuerpo": ParagraphStyle("p", parent=hojas["Normal"], fontSize=9.5,
                                 leading=13),
        "nota": ParagraphStyle("n", parent=hojas["Normal"], fontSize=8,
                               textColor=GRIS, leading=11),
        # Dato no confirmado usado igual en el cálculo (para no dejar la
        # CDT peligrosamente baja) — pero el documento tiene que decirlo
        # en el mismo tono con el que se leería un resultado a medias, no
        # como una nota de pie de página más.
        "aviso": ParagraphStyle("av", parent=hojas["Normal"], fontSize=9,
                                textColor=NARANJA, leading=12, spaceBefore=4),
    }


def _mxn(valor) -> str:
    """Formato de moneda. Dice "Sin dato" en vez de '$0.00' cuando no lo hay:
    un precio ausente y un precio de cero no son lo mismo, y en una propuesta
    de compra confundirlos es caro.

    Con PALABRAS y no con un guion: este documento lo lee alguien que quizá
    nunca ha visto una tabla donde el guion signifique "vacío", y en una
    propuesta de compra el hueco es justo lo que hay que entender."""
    if valor is None:
        return "Sin dato"
    return f"${float(valor):,.2f}"


def _num(valor, decimales=2, sufijo="", vacio="Sin dato") -> str:
    """Un número con formato, o `vacio` si no lo hay.

    `vacio` es un parámetro porque no todos los huecos significan lo mismo.
    En la tabla de RESULTADOS, "Sin dato" está bien: ahí cada fila es algo
    que el sistema calculó, y que falte es una anomalía que hay que ver.

    En las fichas del CATÁLOGO no: que una bomba no traiga sus caballos de
    potencia no es un fallo del cálculo —esa cifra no se usa para nada, se
    elige por caudal y carga— es un campo que el fabricante no publica.
    Ahí "Sin dato" se lee como si faltara algo esencial y hace dudar de
    todo el documento; un guion se lee como lo que es: no consta.
    """
    if valor is None:
        return vacio
    return f"{float(valor):,.{decimales}f}{sufijo}"


# Estilos de celda. Existen porque una celda de tabla en ReportLab NO ajusta
# el texto si recibe una cadena suelta: la escribe en una línea y la deja salir
# por el borde. Solo un `Paragraph` sabe partirse. Es la causa de que los textos
# largos se desbordaran de la tabla.
_CELDA = ParagraphStyle("celda", fontName="Helvetica", fontSize=8, leading=10,
                        textColor=TINTA)
_CELDA_DER = ParagraphStyle("celda-der", parent=_CELDA, alignment=TA_RIGHT)
# La fila del equipo ELEGIDO. Peso, no símbolo — ver `_tabla`.
_CELDA_FUERTE = ParagraphStyle("celda-fuerte", parent=_CELDA,
                               fontName="Helvetica-Bold")
_CELDA_DER_FUERTE = ParagraphStyle("celda-der-fuerte", parent=_CELDA_FUERTE,
                                   alignment=TA_RIGHT)
_CELDA_CAB = ParagraphStyle("celda-cab", parent=_CELDA, fontName="Helvetica-Bold",
                            textColor=colors.white)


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


def _celda(valor, estilo):
    """Envuelve para que el texto salte de línea. Los `Paragraph` que ya
    vengan armados se dejan pasar tal cual."""
    if isinstance(valor, Paragraph):
        return valor
    # `escape` porque el contenido viene de la base (nombres de producto,
    # observaciones) y `Paragraph` interpreta marcado: un `&` o un `<` en el
    # nombre de una bomba reventaría el documento entero.
    return Paragraph(escape(str(valor if valor is not None else "")), estilo)


def _tabla(datos, anchos, alineaciones=None, filas_fuertes=()):
    """Tabla del documento. `filas_fuertes` son índices (1 = primera de
    datos) que van en negrita.

    ── Por qué negrita y no un símbolo ─────────────────────────────────

    Para marcar el equipo elegido se probó un «►» delante del nombre, y
    estaba mal por dos motivos, uno de forma y otro de fondo:

      · La fuente base de ReportLab es Latin-1 y no tiene ese glifo: salía
        un cuadrado de reemplazo, que parece un fallo de codificación.
      · Y el de fondo: el sistema de diseño lo prohíbe
        (docs/SISTEMA-DE-DISENO-REFERENCIA.md §3.1). Para contrastar
        información se usa FORMATO NATIVO —peso, color, espacio— no
        caracteres decorativos que hay que aprender a leer.

    La negrita se ve igual impresa en blanco y negro, no depende de
    ningún glifo y no hay nada que interpretar.
    """
    # Los anchos llegan en proporciones y se reparten sobre el ancho REAL del
    # marco. Antes iban en centímetros fijos: una tabla de 16.6 cm cabía por
    # poco, y en cuanto se tocaba un margen o se añadía una columna se salía de
    # la página sin que nada avisara.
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
    estilo = [
        ("BACKGROUND", (0, 0), (-1, 0), VERDE),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("GRID", (0, 0), (-1, -1), 0.4, FILO),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, GRIS_SUAVE]),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]
    t.setStyle(TableStyle(estilo))
    return t


def _diagrama_sistema(proyecto, materiales, ancho, alto=118):
    """El sistema dibujado, con SUS cantidades.

    ── Por qué un dibujo y no otra tabla ───────────────────────────────

    La sección 5.1 ya dice "24 m de tubería" y "uno cada 12.96 m", pero
    leer eso no es lo mismo que verlo: hace falta imaginar dónde está el
    pozo, por dónde va el tubo y a qué distancia queda un aspersor del
    siguiente. Para quien nunca ha montado un riego, ese salto es el
    difícil.

    Es el mismo recurso que la app usa en el alta de parcela
    (components/DiagramaSistema.jsx) y por el mismo motivo: tres piezas y
    una flecha explican en un vistazo lo que tres párrafos no.

    La diferencia con aquel es que este lleva las cifras de ESTA parcela.
    Un dibujo genérico decora; uno con los 24 m y los 2 paneles reales se
    puede llevar al campo y comprobar.

    Sobre `Drawing` y no una imagen: mismo criterio que `_grafica_barras`
    — matplotlib son ~60 MB para algo que aquí son diez primitivas.
    """
    from reportlab.graphics.shapes import Circle, Drawing, Line, Polygon, Rect, String

    d = Drawing(ancho, alto)
    suelo = 46
    tinta = colors.HexColor("#4a4a4a")

    # El suelo, que es la referencia de todo lo demás.
    d.add(Line(0, suelo, ancho, suelo, strokeColor=FILO, strokeWidth=1.2))

    # ── El arreglo de paneles, inclinado ────────────────────────────────
    # Un panel en el dibujo, siempre. Antes se pintaban tantos como
    # `num_paneles`, pero ese número dependía del módulo elegido y ya no se
    # elige ninguno. El dibujo enseña CÓMO se conectan las piezas —sol,
    # panel, controlador, bomba, parcela—, no cuántas hay de cada una; para
    # eso está la tabla.
    n_paneles = 1
    panel_x = 26
    d.add(Line(panel_x + 14, suelo, panel_x + 14, suelo + 18,
               strokeColor=tinta, strokeWidth=1.4))
    d.add(Polygon([panel_x, suelo + 22, panel_x + 30, suelo + 34,
                   panel_x + 34, suelo + 27, panel_x + 4, suelo + 15],
                  fillColor=colors.HexColor("#3d6b8f"), strokeColor=tinta,
                  strokeWidth=0.7))
    d.add(String(panel_x - 4, suelo + 40,
                 f"{n_paneles} panel{'es' if n_paneles != 1 else ''}",
                 fontName="Helvetica-Bold", fontSize=7.5, fillColor=VERDE))

    # ── El pozo y la bomba ──────────────────────────────────────────────
    pozo_x = panel_x + 78
    prof = getattr(proyecto, "profundidad_pozo_m", None)
    d.add(Rect(pozo_x, suelo - 34, 15, 34, fillColor=colors.HexColor("#dfe6ea"),
               strokeColor=FILO, strokeWidth=0.6))
    d.add(Rect(pozo_x + 3, suelo - 26, 9, 15,
               fillColor=colors.HexColor("#2f2f2f"), strokeColor=None))
    if prof is not None:
        # La profundidad, con su flecha: es el dato del que cuelga la
        # bomba entera y el que hay que ir a comprobar al pozo.
        d.add(Line(pozo_x - 9, suelo, pozo_x - 9, suelo - 34,
                   strokeColor=tinta, strokeWidth=0.6))
        d.add(String(pozo_x - 42, suelo - 20, f"{float(prof):.1f} m",
                     fontName="Helvetica", fontSize=7, fillColor=tinta))

    # ── La conducción, del pozo a la parcela ────────────────────────────
    cond = (materiales or {}).get("conduccion") or {}
    tubo_ini = pozo_x + 15
    tubo_fin = ancho - 16
    d.add(Line(tubo_ini, suelo + 9, tubo_fin, suelo + 9,
               strokeColor=colors.HexColor("#3f83a3"), strokeWidth=2.4))
    if cond.get("metros"):
        d.add(String((tubo_ini + tubo_fin) / 2 - 22, suelo + 14,
                     f"{float(cond['metros']):.0f} m de tubería",
                     fontName="Helvetica", fontSize=7, fillColor=tinta))

    # ── Los emisores, con su separación ─────────────────────────────────
    riego = (materiales or {}).get("riego") or []
    paso = 26
    x = tubo_ini + 22
    etiqueta_emisor = None
    for r_ in riego:
        if r_.get("marco_m"):
            # "cada 12 m" se lee como una medida tomada, y el marco no lo
            # es: cada aspersor pide el suyo según lo que alcanza. Cuando
            # los que cumplen no coinciden, se dice el rango.
            etiqueta_emisor = f"un aspersor cada {float(r_['marco_m']):.1f} m"
            if r_.get("marco_min_m") and r_.get("marco_max_m"):
                etiqueta_emisor = (
                    f"un aspersor cada {float(r_['marco_m']):.1f} m "
                    f"aprox. (de {float(r_['marco_min_m']):.1f} a "
                    f"{float(r_['marco_max_m']):.1f} según cuál se monte)")
        elif r_.get("separacion_m"):
            etiqueta_emisor = f"una línea cada {float(r_['separacion_m']):.2f} m"
        break
    while x < tubo_fin - 6:
        d.add(Line(x, suelo + 9, x, suelo + 2, strokeColor=tinta, strokeWidth=0.7))
        d.add(Circle(x, suelo, 2.2, fillColor=colors.HexColor("#7aa5bd"),
                     strokeColor=None))
        x += paso
    if etiqueta_emisor:
        d.add(String(tubo_ini + 16, suelo - 12, etiqueta_emisor,
                     fontName="Helvetica", fontSize=7, fillColor=tinta))

    return d


def _diagrama_riego(ancho, alto=104):
    """Aspersión y goteo, uno al lado del otro y a la misma escala.

    El equivalente impreso de `frontend/src/components/DiagramaRiego.jsx`, y
    por el mismo motivo: la diferencia entre los dos métodos es geométrica
    —uno moja el cuadro entero y el otro deja seco entre franjas— y eso se ve
    en un dibujo, no se lee en un párrafo. De esa diferencia sale cuánta agua
    hay que mover, y de ahí el tamaño de la bomba y el costo del sistema.

    Los dos cuadros miden EXACTAMENTE lo mismo. Es lo único que hace que se
    puedan comparar: dos dibujos de tamaños distintos no dicen nada uno del
    otro.
    """
    from reportlab.graphics.shapes import Circle, Drawing, Line, Rect, String

    d = Drawing(ancho, alto)
    lado = 74
    base = 16
    hueco = 44
    x_asp = max(10, (ancho - lado * 2 - hueco) / 2)
    x_got = x_asp + lado + hueco
    tierra = colors.HexColor("#E9E6DF")
    agua = colors.HexColor("#3D9BD6")

    for x0, titulo in ((x_asp, "ASPERSIÓN"), (x_got, "GOTEO")):
        d.add(Rect(x0, base, lado, lado, fillColor=tierra,
                   strokeColor=FILO, strokeWidth=0.8))
        d.add(String(x0, base + lado + 8, titulo, fontName="Helvetica-Bold",
                     fontSize=7.5, fillColor=TINTA))

    # ── Aspersión: cuatro círculos que se encinan ───────────────────────
    #
    # Se dibujan translúcidos para que se vea el solape, que es justo la
    # razón de que el marco sea MENOR que el alcance del aspersor: sin
    # encimarse quedarían las esquinas secas.
    paso = lado / 2
    radio = paso * 0.72
    for fila in (0, 1):
        for col in (0, 1):
            cx = x_asp + paso * (col + 0.5)
            cy = base + paso * (fila + 0.5)
            d.add(Circle(cx, cy, radio, fillColor=colors.Color(
                agua.red, agua.green, agua.blue, 0.28), strokeColor=None))
            d.add(Circle(cx, cy, 1.8, fillColor=TINTA, strokeColor=None))

    # ── Goteo: franjas mojadas con seco en medio ────────────────────────
    n = 5
    paso_g = lado / n
    franja = paso_g * 0.42
    for i in range(n):
        y = base + paso_g * (i + 0.5)
        d.add(Rect(x_got, y - franja / 2, lado, franja,
                   fillColor=colors.Color(agua.red, agua.green, agua.blue, 0.42),
                   strokeColor=None))
        d.add(Line(x_got, y, x_got + lado, y, strokeColor=TINTA,
                   strokeWidth=0.5))
        for t in (0.16, 0.38, 0.6, 0.82):
            d.add(Circle(x_got + lado * t, y, 1.1, fillColor=TINTA,
                         strokeColor=None))

    d.add(String(x_asp, 5, "Moja toda la tierra", fontName="Helvetica",
                 fontSize=6.5, fillColor=GRIS))
    d.add(String(x_got, 5, "Moja franjas, en medio queda seco",
                 fontName="Helvetica", fontSize=6.5, fillColor=GRIS))
    return d


# Los colores de las zonas en el croquis, en orden. Salen de la paleta que
# ya está arriba: no se inventa ninguno (§ del sistema de diseño: cero hex
# suelto). Con más zonas que colores se repiten, que es mejor que generar
# tonos al azar — el rótulo "Zona N" sigue diciendo cuál es cuál.
COLORES_ZONA = (AZUL, NARANJA, GRIS)


class _MarcaZona(Flowable):
    """Cero alto y cero ancho: solo apunta en qué zona va el documento, para
    que el pie de página lo pueda rotular.

    Hace falta porque ReportLab dibuja el pie al EMPEZAR cada página —antes
    de su contenido—, así que el pie no puede leer los flowables de su
    propia página. Se coloca justo antes del salto de página de cada zona:
    se dibuja al final de la página anterior y deja el número puesto para
    la que viene.
    """

    def __init__(self, holder, numero):
        super().__init__()
        self.width = self.height = 0
        self._holder = holder
        self._numero = numero

    def draw(self):
        self._holder["actual"] = self._numero

    def wrap(self, *_):
        return (0, 0)


def _croquis_de_zonas(parcela, zonas, ancho):
    """El trazo de la parcela con los N pozos, sus tuberías y los mecates de
    cada zona, coloreados por zona.

    Es lo único del documento que enseña de un golpe QUÉ riega cada bomba.
    Los datos ya estaban —`punto_equipo` y `red_conduccion` de cada zona, y
    el `zona_numero` de cada mecate— y se descartaban: el PDF de una
    parcela de dos pozos no llevaba ni un dibujo que los distinguiera.

    `Drawing` de ReportLab, como las otras tres figuras del documento: nada
    de matplotlib (~60 MB y un backend que hay que forzar dentro del
    contenedor) para cuatro polígonos y dos líneas.

    Devuelve `None` si no hay geometría que dibujar — sin trazo, sin
    mecates o sin ningún pozo no hay croquis, y quien llama se lo salta.
    """
    from reportlab.graphics.shapes import Circle, Drawing, Line, Polygon, String

    from app import db

    # Los mecates con su zona, y el trazo de la parcela. En una consulta:
    # es un dibujo, no vale un viaje por celda.
    from sqlalchemy import text as _sql
    filas = db.session.execute(_sql("""
        SELECT clave_celda, zona_numero,
               ST_AsText(ST_ExteriorRing(geom::geometry)) AS anillo
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p
    """), {"p": parcela.id}).all()
    if not filas:
        return None

    def _puntos(wkt):
        """`LINESTRING(x y, ...)` → [(x, y), ...]. Sin shapely: es para
        dibujar, no para calcular."""
        try:
            dentro = wkt[wkt.index("(") + 1:wkt.rindex(")")]
            salida = []
            for par in dentro.split(","):
                x, y = par.strip().split()[:2]
                salida.append((float(x), float(y)))
            return salida
        except (ValueError, AttributeError):
            return []

    celdas = [(f.zona_numero or 1, _puntos(f.anillo)) for f in filas]
    celdas = [(z, p) for z, p in celdas if len(p) >= 3]
    if not celdas:
        return None

    # Los pozos y las tuberías de cada zona, por su `ZonaVista`.
    pozos, tuberias = {}, {}
    for zv in parcela.todas_las_zonas():
        punto = zv.punto_equipo_lnglat()
        if punto is not None:
            pozos[zv.numero] = (float(punto[0]), float(punto[1]))
        for tramo in ((zv.red_conduccion or {}).get("tramos") or []):
            if len(tramo) >= 2:
                tuberias.setdefault(zv.numero, []).append(tramo)
    if not pozos:
        return None

    # Encuadre: todo lo que hay que dibujar, con un margen para que el
    # rótulo del pozo no se salga del lienzo.
    todos = [p for _, ps in celdas for p in ps] + list(pozos.values())
    for tramos in tuberias.values():
        for tramo in tramos:
            todos.extend((float(x), float(y)) for x, y in tramo)
    xs = [p[0] for p in todos]
    ys = [p[1] for p in todos]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    if x1 - x0 <= 0 or y1 - y0 <= 0:
        return None

    # Alto proporcional al terreno, con tope: una parcela muy alargada no
    # puede empujar el croquis fuera de la página. Y los grados de longitud
    # miden menos que los de latitud, así que se corrige por el coseno o
    # una parcela cuadrada saldría estirada a lo ancho.
    import math
    coseno = max(math.cos(math.radians((y0 + y1) / 2)), 0.2)
    ancho_real = (x1 - x0) * coseno
    alto = min(max(ancho * (y1 - y0) / ancho_real, 90), 260)
    MARGEN_C = 22
    escala_x = (ancho - 2 * MARGEN_C) / (x1 - x0)
    escala_y = (alto - 2 * MARGEN_C) / (y1 - y0)
    escala = min(escala_x, escala_y)
    # Centrado: con la escala común (para no deformar), sobra sitio en uno
    # de los dos ejes.
    despl_x = MARGEN_C + ((ancho - 2 * MARGEN_C) - (x1 - x0) * escala) / 2
    despl_y = MARGEN_C + ((alto - 2 * MARGEN_C) - (y1 - y0) * escala) / 2

    def px(x, y):
        return (despl_x + (x - x0) * escala, despl_y + (y - y0) * escala)

    def color_de(numero):
        return COLORES_ZONA[(numero - 1) % len(COLORES_ZONA)]

    d = Drawing(ancho, alto)
    # Los mecates primero, al fondo: relleno suave de su zona.
    for numero, puntos in celdas:
        plano = []
        for x, y in puntos:
            plano.extend(px(x, y))
        col = color_de(numero)
        d.add(Polygon(plano, fillColor=col, strokeColor=col,
                      strokeWidth=0.3, fillOpacity=0.18))
    # Las tuberías encima.
    for numero, tramos in tuberias.items():
        col = color_de(numero)
        for tramo in tramos:
            for (ax, ay), (bx, by) in zip(tramo, tramo[1:]):
                x_a, y_a = px(float(ax), float(ay))
                x_b, y_b = px(float(bx), float(by))
                d.add(Line(x_a, y_a, x_b, y_b, strokeColor=col, strokeWidth=1.1))
    # Y los pozos al final, para que ningún relleno los tape.
    for numero, (x, y) in sorted(pozos.items()):
        cx, cy = px(x, y)
        col = color_de(numero)
        d.add(Circle(cx, cy, 4.2, fillColor=col, strokeColor=colors.white,
                     strokeWidth=1.2))
        d.add(String(cx + 7, cy - 3, f"Zona {numero}", fontName="Helvetica-Bold",
                     fontSize=7.5, fillColor=col))
    return d


def _grafica_barras(valores, etiquetas, ancho, alto, titulo, color=VERDE):
    """Barras dibujadas a mano sobre un Drawing.

    Se usa el módulo de gráficas mínimo de ReportLab en vez de generar una
    imagen con matplotlib: matplotlib son ~60 MB y un backend gráfico que
    hay que forzar a 'Agg' dentro del contenedor. Para doce barras no
    compensa.
    """
    from reportlab.graphics.shapes import Drawing, Line, Rect, String

    d = Drawing(ancho, alto)
    margen_izq, margen_inf, margen_sup = 34, 22, 16
    util_ancho = ancho - margen_izq - 6
    util_alto = alto - margen_inf - margen_sup

    d.add(String(0, alto - 10, titulo, fontName="Helvetica-Bold",
                 fontSize=8.5, fillColor=VERDE))

    maximo = max([v for v in valores if v is not None] or [0])
    if maximo <= 0:
        # Sin datos no se dibuja un eje vacío que parezca una gráfica rota: se
        # dice que no hay datos. Y el dibujo se ENCOGE al alto del aviso, en vez
        # de seguir reservando el de una gráfica completa — eso dejaba un hueco
        # en blanco de más de media página entre el título y la tabla de abajo,
        # que se leía como si faltara contenido.
        vacio = Drawing(ancho, 30)
        vacio.add(String(0, 20, titulo, fontName="Helvetica-Bold",
                         fontSize=8.5, fillColor=AZUL))
        vacio.add(String(0, 6, "Sin datos mensuales registrados",
                         fontName="Helvetica-Oblique", fontSize=8, fillColor=GRIS))
        return vacio

    # Eje y con tres marcas: suficiente para leer magnitudes sin convertir
    # la gráfica en una tabla.
    for i in range(4):
        y = margen_inf + util_alto * i / 3
        d.add(Line(margen_izq, y, ancho - 6, y,
                   strokeColor=colors.HexColor("#E5E7EB"), strokeWidth=0.4))
        d.add(String(0, y - 3, f"{maximo * i / 3:,.0f}",
                     fontName="Helvetica", fontSize=6, fillColor=GRIS))

    paso = util_ancho / len(valores)
    for i, v in enumerate(valores):
        if v is None:
            continue
        h = util_alto * (v / maximo)
        x = margen_izq + i * paso
        d.add(Rect(x + paso * 0.15, margen_inf, paso * 0.7, h,
                   fillColor=color, strokeColor=None))
        d.add(String(x + paso * 0.5, margen_inf - 9, etiquetas[i],
                     fontName="Helvetica", fontSize=6, fillColor=GRIS,
                     textAnchor="middle"))
    return d


# Cómo se llama cada juego de supuestos para quien no lo calculó, y qué
# supone. 'neutro' y 'estudio' son los nombres internos y no dicen nada.
# Cómo se dice de dónde salió la profundidad, sin jerga.
# Qué es cada renglón del costo, dicho para quien no lo calculó. El orden
# es el de la tabla.
_ORIGEN_PROFUNDIDAD = {
    "medido": "Medido en este pozo",
    "interpolado": "Estimado de pozos cercanos (CONAGUA)",
    "respaldo": "Valor de respaldo, sin pozos cerca",
}

_NOMBRE_ESCENARIO = {
    "neutro": "Prudente",
    "estudio": "Optimista",
}

_EXPLICA_ESCENARIO = {
    "neutro": "El prudente supone poca lluvia aprovechable y paneles con "
              "polvo: pide un sistema con margen. El optimista usa los "
              "supuestos del estudio de Valladolid. Sale más barato y deja "
              "menos margen si el año viene malo.",
    "estudio": "El optimista usa los supuestos del estudio de Valladolid "
               "(más lluvia útil, paneles limpios). El prudente supone poca "
               "lluvia aprovechable y paneles con polvo: cuesta más y "
               "aguanta un año malo.",
}


# Cómo se lee el origen de un dato en el anexo. Son las mismas palabras
# que usa el motor (`_origen`, `supuestos`, `origen_*`), traducidas a algo
# que se pueda leer sin conocer el código.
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
    # Los que publica `calculos/parametros.py` y `brain.py` con sus claves
    # internas. Sin traducir, el anexo enseñaba "bd" y "metodo_riego".
    # Los de la fracción mojada (`desde_parcela._fraccion_mojada_con_origen`).
    # Sin estas entradas el anexo imprimía la clave cruda.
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


def _detalle_del_calculo(proyecto, escenario: str | None) -> dict | None:
    """El dict completo del motor para el escenario de ESTE documento.

    Se lee de lo GUARDADO y no se recalcula. Recalcular daría otro
    resultado si el catálogo o la climatología cambiaron desde que se
    generó la propuesta, y entonces el anexo estaría explicando un
    documento distinto del que se entregó — que es peor que no tener
    anexo.
    """
    resolver = getattr(proyecto, "detalle_guardado", None)
    if callable(resolver):
        # Una sola regla para elegir escenario guardado, compartida con el
        # reporte y con la pantalla. Ver calculos/models.py.
        return resolver(escenario)[0]
    # Un objeto que no es el modelo (una prueba, un contexto armado a mano).
    guardados = getattr(proyecto, "escenarios_calculados", None) or {}
    if not isinstance(guardados, dict):
        return None
    detalle = guardados.get(escenario or "neutro")
    return detalle if isinstance(detalle, dict) else None


def _anexo_tecnico(resultados: dict, est) -> list:
    """El detalle del cálculo: fórmula, valores sustituidos y resultado.

    ── Por qué va con los NÚMEROS SUSTITUIDOS ──────────────────────────

    Una fórmula suelta no es auditable: para comprobarla hay que volver a
    juntar los insumos, y ahí es donde se cuelan los errores que este
    proyecto ya pagó (un factor 30 en un sitio y un ÷30 en otro, un
    paréntesis mal puesto en Churchill que multiplicaba la fricción por
    5.8). Con la sustitución escrita, cualquiera con una calculadora
    encuentra el mismo número o encuentra el error.
    """
    hidr = resultados.get("hidraulica") or {}
    agro = resultados.get("agronomia") or {}
    ing = resultados.get("ingenieria") or {}
    sup = resultados.get("supuestos") or {}
    critico = agro.get("mes_critico") or {}
    perdidas = hidr.get("perdidas") or {}
    presion = hidr.get("desglose_presion") or {}

    bloques = [
        Paragraph("Anexo técnico: cómo salieron los números", est["seccion"]),
        Paragraph(
            "Cada fórmula con los valores que de verdad entraron en ella. "
            "Todo lo de aquí es reproducible con una calculadora: si algún "
            "número no cuadra, es un error y hay que reportarlo.",
            est["cuerpo"]),
        Spacer(1, 8),
    ]

    # ── A. El mes crítico ───────────────────────────────────────────────
    meses = ("", "enero", "febrero", "marzo", "abril", "mayo", "junio",
             "julio", "agosto", "septiembre", "octubre", "noviembre",
             "diciembre")
    mes_n = critico.get("mes") or 0
    bloques += [
        Paragraph("A. El mes que dimensiona el sistema", est["seccion"]),
        Paragraph(
            f"De los doce meses, el que más agua pide es "
            f"<b>{meses[mes_n] if 0 < mes_n < 13 else 'sin dato'}</b>. "
            "Todo el equipo se dimensiona para ese mes: si aguanta el peor, "
            "aguanta el resto del año.",
            est["cuerpo"]),
        Spacer(1, 4),
        _tabla([
            ["Paso", "Fórmula", "Con los valores", "Resultado"],
            ["Evapotranspiración del cultivo",
             "ETc = ET0 × Kc",
             f"{_num(critico.get('et0_mm_dia'), 3)} × {_num(critico.get('kc_mes'), 2)}",
             f"{_num(critico.get('etc_mm_dia'), 3)} mm/día"],
            ["Déficit a cubrir",
             "D = ETc − (P × lluvia efectiva)",
             f"{_num(critico.get('etc_mm_dia'), 3)} − "
             f"({_num(critico.get('precipitacion_mm_dia'), 3)} × "
             f"{_num(sup.get('lluvia_efectiva'), 2)})",
             f"{_num(critico.get('deficit_mm_dia'), 3)} mm/día"],
            ["Volumen diario",
             "V = D × área × 10 / eficiencia",
             f"{_num(critico.get('deficit_mm_dia'), 3)} × "
             f"{_num((sup.get('area') or {}).get('efectiva_ha') if isinstance(sup.get('area'), dict) else None, 4)} ha "
             f"× 10 ÷ {_num(sup.get('eficiencia_riego'), 2)}",
             f"{_num(critico.get('demanda_m3_dia'), 3)} m³/día"],
            ["Caudal de diseño",
             "Q = V / horas de sol",
             f"{_num(critico.get('demanda_m3_dia'), 3)} ÷ "
             f"{_num(critico.get('hsp'), 2)} h",
             f"{_num(hidr.get('caudal_diseno_m3h'), 3)} m³/h"],
        ], [26, 26, 28, 20], {3: "RIGHT"}),
        Paragraph(
            "El volumen del día se reparte entre las HORAS DE SOL, no entre "
            "las 24 del día: la bomba es solar y solo trabaja mientras hay "
            "sol que la mueva.",
            est["nota"]),
        Paragraph(
            (f"<b>Cuánto se puede creer este número.</b> El volumen queda "
             f"entre {_num(agro.get('banda_demanda', {}).get('min'), 2)} y "
             f"{_num(agro.get('banda_demanda', {}).get('max'), 2)} m³/día "
             f"(±{_num(agro.get('banda_demanda', {}).get('banda_pct'), 0)} %). "
             "No es un intervalo estadístico: es lo que se deduce del ORIGEN "
             "de cada dato que entró. Un dato medido en el terreno estrecha "
             "la banda; uno estimado del catálogo la ensancha.")
            if agro.get("banda_demanda") else
            "", est["nota"]),

        Spacer(1, 10),
    ]

    # ── B. La carga dinámica total ──────────────────────────────────────
    bloques += [
        Paragraph("B. Contra qué tiene que empujar la bomba", est["seccion"]),
        _tabla([
            ["Término", "Qué es", "Metros"],
            ["Profundidad del pozo",
             _origen(hidr.get("origen_profundidad")),
             _num(hidr.get("profundidad_estimada_m"), 2)],
            ["Abatimiento",
             "Cuánto baja el nivel mientras se bombea",
             _num(hidr.get("abatimiento_m"), 2)],
            ["Presión del riego",
             f"Emisor {_num(presion.get('emisor_m'), 2)} + "
             f"filtrado {_num(presion.get('filtrado_m'), 2)} + "
             f"distribución {_num(presion.get('distribucion_m'), 2)}",
             _num(hidr.get("presion_riego_m"), 2)],
            ["Pérdida por fricción",
             f"Tubería {_num(perdidas.get('friccion_m'), 3)} + "
             f"accesorios {_num(perdidas.get('accesorios_m'), 3)}",
             _num(perdidas.get("total_m"), 3)],
            ["CDT total", "La suma de los cuatro",
             _num(hidr.get("cdt_calculada_m"), 2)],
        ], [24, 52, 14], {2: "RIGHT"}, filas_fuertes=(5,)),
        Spacer(1, 10),
    ]

    # ── C. Darcy-Weisbach ───────────────────────────────────────────────
    bloques += [
        Paragraph("C. La pérdida por fricción, término a término", est["seccion"]),
        _tabla([
            ["Magnitud", "Valor"],
            ["Longitud que se COMPRA (toda la red)",
             f"{_num(hidr.get('longitud_conduccion_m'), 2)} m "
             f"({_origen(hidr.get('origen_longitud_conduccion'))})"],
            ["Longitud que ROZA (camino del agua)",
             f"{_num(hidr.get('longitud_friccion_m'), 2)} m "
             f"({_origen(hidr.get('origen_longitud_friccion'))})"],
            ["Velocidad del agua", f"{_num(perdidas.get('velocidad_ms'), 3)} m/s"],
            ["Número de Reynolds", _num(perdidas.get("reynolds"), 0)],
            ["Factor de fricción (Churchill)",
             _num(perdidas.get("factor_friccion"), 4)],
            ["Pérdida en la tubería", f"{_num(perdidas.get('friccion_m'), 3)} m"],
            ["Pérdida en los accesorios",
             f"{_num(perdidas.get('accesorios_m'), 3)} m"],
        ], [50, 40], {1: "RIGHT"}),
        Paragraph(
            "La red entera se compra, pero el agua no la recorre seguida: "
            "la fricción se calcula sobre el camino más largo desde la bomba "
            "hasta el punto de riego más lejano, a caudal completo. Es una "
            "cota superior, no una simulación de turnos.",
            est["nota"]),
        Spacer(1, 10),
    ]

    # ── D. Energía y paneles ────────────────────────────────────────────
    bloques += [
        Paragraph("D. De los metros de agua a los paneles", est["seccion"]),
        _tabla([
            ["Paso", "Fórmula", "Con los valores", "Resultado"],
            ["Potencia hidráulica",
             "Ph = ρ·g·Q·H / (η bomba × η transporte)",
             f"Q = {_num(hidr.get('caudal_diseno_m3h'), 3)} m³/h, "
             f"H = {_num(hidr.get('cdt_calculada_m'), 2)} m, "
             f"η = {_num(sup.get('eta_bomba'), 2)} × "
             f"{_num(sup.get('eta_transporte'), 2)}",
             f"{_num(ing.get('potencia_hidraulica_w'), 2)} W"],
            ["Rendimiento del arreglo",
             "η FV = 1 − pérdidas por suciedad y temperatura",
             f"suciedad {_num(sup.get('perdida_suciedad'), 2)}",
             _num(ing.get("eficiencia_panel"), 4)],
            ["Potencia fotovoltaica",
             "Pfv = E requerida / (HSP × η FV)",
             f"E = {_num(critico.get('energia_requerida_kwh'), 3)} kWh, "
             f"HSP = {_num(critico.get('hsp'), 2)} h",
             f"{_num(ing.get('potencia_fv_kwp'), 3)} kWp"],
        ], [22, 30, 28, 20], {3: "RIGHT"}),
        Spacer(1, 10),
    ]

    # ── E. De dónde salió cada dato ─────────────────────────────────────
    origenes = resultados.get("_origen") or {}
    filas_origen = [["Dato", "De dónde salió"]]
    for etiqueta, valor in (
        ("Escenario de supuestos", _origen(sup.get("escenario"))),
        ("Parámetros del cálculo", _origen(sup.get("origen_parametros"))),
        ("Profundidad del pozo", _origen(hidr.get("origen_profundidad"))),
        ("Longitud de conducción", _origen(hidr.get("origen_longitud_conduccion"))),
        ("Longitud hidráulica", _origen(hidr.get("origen_longitud_friccion"))),
        ("Eficiencia de riego", _origen(sup.get("origen_eficiencia_riego"))),
        ("Tipo de suelo declarado", sup.get("suelo")),
        ("Fracción de suelo mojada",
         (f"{_num(sup.get('fraccion_mojada'), 4)} — "
          f"{_origen(sup.get('origen_fraccion_mojada'))}")
         if sup.get("fraccion_mojada") is not None else None),
        ("Coeficiente de cultivo (Kc)", sup.get("kc")),
        ("Cultivo dominante", origenes.get("cultivo_dominante")),
        ("Criterio de riego", origenes.get("criterio_riego")),
    ):
        if valor:
            filas_origen.append([etiqueta, str(valor)])

    bloques += [
        Paragraph("E. De dónde salió cada dato", est["seccion"]),
        Paragraph(
            "Un dato medido y uno estimado no valen lo mismo. Esta tabla "
            "dice cuál es cuál, para que quien revise el cálculo sepa dónde "
            "mirar primero.",
            est["cuerpo"]),
        Spacer(1, 4),
        _tabla(filas_origen, [40, 50]),
    ]

    return bloques


def _memoria_de_calculo(detalle: dict, est) -> list:
    """El cálculo entero, paso a paso, tal y como lo ve la pantalla.

    No duplica la lógica: la arma `calculos/memoria.py` y aquí solo se
    dibuja. Un documento que reconstruyera los pasos por su cuenta
    acabaría, tarde o temprano, explicando un cálculo distinto del que la
    aplicación enseña.
    """
    from app.calculos.memoria import construir

    memoria = construir(detalle)
    if not memoria["secciones"]:
        return []

    bloques = [
        Paragraph("Memoria de cálculo, paso a paso", est["seccion"]),
        Paragraph(
            "El camino completo, desde los datos de la parcela hasta los "
            "paneles. Cada fórmula va con los valores que de verdad entraron "
            "en ella: con una calculadora se llega al mismo número, o se "
            "encuentra dónde no se llega.",
            est["cuerpo"]),
        Spacer(1, 8),
    ]

    for seccion in memoria["secciones"]:
        bloques.append(Paragraph(seccion["titulo"], est["seccion"]))
        if seccion.get("descripcion"):
            bloques.append(Paragraph(seccion["descripcion"], est["cuerpo"]))
            bloques.append(Spacer(1, 4))

        tabla = seccion.get("tabla")
        if tabla:
            cabecera = [
                f"{c}{chr(10)}{u}" if u else c
                for c, u in zip(tabla["cabecera"],
                                tabla.get("unidades") or [""] * len(tabla["cabecera"]))
            ]
            filas = [cabecera] + tabla["filas"]
            # El mes crítico en negrita: es el que decide todo el equipo y
            # tiene que poder encontrarse de un vistazo en doce renglones.
            destacar = tabla.get("destacar")
            fuertes = (destacar + 1,) if isinstance(destacar, int) and destacar >= 0 else ()
            anchos = [14] + [10] * (len(tabla["cabecera"]) - 1)
            alineado = {i: "RIGHT" for i in range(1, len(tabla["cabecera"]))}
            bloques.append(_tabla(filas, anchos, alineado, filas_fuertes=fuertes))
            bloques.append(Spacer(1, 8))

        pasos = seccion.get("pasos") or []
        if pasos:
            filas = [["Paso", "Fórmula", "Con los valores", "Resultado"]]
            for p in pasos:
                resultado = p["resultado"]
                if p.get("unidad"):
                    resultado = f"{resultado} {p['unidad']}"
                filas.append([p["concepto"], p["formula"], p["sustitucion"], resultado])
            bloques.append(_tabla(filas, [22, 26, 32, 20], {3: "RIGHT"}))
            for p in pasos:
                if p.get("nota"):
                    bloques.append(Paragraph(p["nota"], est["nota"]))
            bloques.append(Spacer(1, 10))

    return bloques


def _seccion_referencias(referencias, est) -> list:
    """"4.9 De dónde salieron los precios", como lista de flowables.

    Extraída de `_secciones_del_sistema` para poder sacarla del bucle de
    zonas: los precios congelados se guardan por PROYECTO, no por zona
    (ver `calculos/models.py`), así que esta tabla respalda TODO el
    documento. Colgando de la última zona se leía como si fuera solo de
    ella, respaldando equipo de las zonas anteriores que no aparece
    listado ahí.
    """
    if not referencias:
        return []
    hist = []
    hist.append(KeepTogether([
        Paragraph("4.9 De dónde salieron los precios", est["seccion"]),
        Paragraph(
            "Cada precio de este documento viene de una tienda, en la "
            "fecha que dice la tabla. No hay acuerdo con ninguna ni se "
            "gana nada porque usted compre ahí: se listan para que "
            "pueda comprobar de dónde sale cada número, y para que "
            "sepa que el equipo existe y se consigue.",
            est["cuerpo"]),
        Spacer(1, 4),
        _tabla([["Pieza", "Equipo", "Precio", "Consultado", "Dónde"]]
               + referencias,
               [1.9, 4.0, 2.2, 2.2, 6.2], {2: "RIGHT"}),
        Spacer(1, 6),
        Paragraph(
            "Donde dice Sin dato, esa tienda no publica el precio en "
            "línea y hay que preguntarlo. Los precios y las existencias "
            "cambian, y una tienda puede quedarse sin el equipo: "
            "confírmelo antes de ir.", est["nota"]),
    ]))
    return hist


def _secciones_del_sistema(proyecto, parcela, resultados, candidatos,
                           requisitos, costo_estimado, costo_tipico, est,
                           referencias=None, rotulo_zona=None,
                           primera_zona=True) -> list:
    """Las secciones 1 a 5 — todo lo que describe UN sistema (un pozo, una
    bomba, su tubería, su equipo, su costo) — para un `proyecto`-como-objeto
    (duck-typed: mismos nombres de atributo que `ProyectoDimensionamiento`
    o `ProyectoZona`, ver el truco ya usado en `tasks.py::_generar_reporte`
    con `SimpleNamespace` para el escenario alterno).

    Extraída de `construir_pdf` para poder llamarse UNA VEZ POR PARCELA (el
    caso de siempre, una sola zona) o UNA VEZ POR ZONA (parcela con varios
    pozos: "de hecho podían ponerse n mecates con n bombas") — ver el loop
    en `construir_pdf`. El contenido es EXACTAMENTE el que había siempre;
    solo se movió a una función para poder repetirlo.
    """
    hist = []
    # ── 1. La parcela ───────────────────────────────────────────────────
    #
    # `rotulo_zona` ("Zona 2 de 3") es lo que hace honesta esta tabla con
    # varios pozos: el encabezado dice "Parcela" y la fila "Superficie" es
    # la de la ZONA, no la de la parcela. Repetida N veces sin decir de cuál
    # es, se lee como si la parcela midiera lo que mide un pozo.
    hist.append(Paragraph(
        "1. Parcela" + (f" — {rotulo_zona}" if rotulo_zona else ""),
        est["seccion"]))
    hist.append(_tabla([
        ["Concepto", "Valor"],
        ["Parcela", parcela.nombre if parcela else "Sin dato"],
        [("Superficie de esta zona" if rotulo_zona else "Superficie"),
         _num(proyecto.area_ha, 2, " ha")],
        ["Método de demanda", proyecto.metodo_demanda or "Sin dato"],
        ["Estado del proyecto", (proyecto.estado_proyecto or "").capitalize()],
    ], [7, 9.5]))

    # ── 2. Lo que se calculó ────────────────────────────────────────────
    hist.append(Paragraph("2. Resultados del dimensionamiento", est["seccion"]))
    hist.append(_tabla([
        ["Parámetro", "Valor", "Qué significa"],
        ["Déficit hídrico", _num(proyecto.deficit_m3_dia, 2, " m³/día"),
         "Agua que hay que reponer con riego"],
        ["Carga dinámica total (CDT)", _num(proyecto.cdt_m, 2, " m"),
         "Altura efectiva contra la que trabaja la bomba"],
        ["Potencia hidráulica", _num(proyecto.potencia_hidraulica_w, 1, " W"),
         "Trabajo útil sobre el agua"],
        ["Potencia fotovoltaica", _num(proyecto.potencia_fv_kwp, 3, " kWp"),
         "Tamaño del arreglo solar"],
        # Aquí decía "Número de paneles". Ese número dependía del módulo
        # elegido, y ya no se elige ninguno: con paneles de 550 W hacen
        # falta menos que con los de 250 W. La potencia de la fila de
        # arriba es el dato firme; cuántas piezas son va en la tabla de
        # cada panel (sección 4.3).
        ["HSP promedio", _num(proyecto.hsp_promedio, 2, " h"),
         "Horas de sol pico del municipio"],
        # El calibre de cable se quitó de esta tabla.
        #
        # SIMDES no lo calcula —no hay nada en el motor que lo haga— así
        # que la fila salía siempre en «Sin dato», y una fila que nunca
        # tiene valor no informa: hace pensar que faltó un dato que en
        # realidad nunca se prometió. Se dice abajo, donde corresponde:
        # entre lo que hay que confirmar con el instalador.
    ], [5, 4, 7.5]))

    # ── Con qué supuestos, y qué daría el otro ──────────────────────────
    #
    # Un dimensionamiento no es un número: es un número BAJO UNOS
    # SUPUESTOS. Enseñarlo sin decir cuáles deja al lector sin poder
    # juzgarlo, y sin el contraste no hay forma de ver cuánto margen se
    # está comprando — que es justo la decisión que este documento
    # tendría que ayudar a tomar.
    if getattr(proyecto, "escenario", None):
        hist.append(Spacer(1, 8))
        # Se va la columna "Paneles": cuántos son depende del módulo que se
        # compre, así que comparar dos escenarios por su número de piezas
        # comparaba dos cifras que no están definidas. La potencia sí lo
        # está, y es lo que de verdad cambia entre supuestos.
        filas_esc = [["Supuestos", "Potencia", "Costo estimado"]]
        filas_esc.append([
            _NOMBRE_ESCENARIO.get(proyecto.escenario, proyecto.escenario),
            _num(proyecto.potencia_fv_kwp, 3, " kWp"),
            _mxn(proyecto.costo_total_mxn),
        ])
        # Cada escenario EXTRA que se guardó junto a este (`{clave:
        # resultado completo}` — ver calculos/models.py), uno por fila.
        # No asume que sea uno solo: si el día de mañana se guardan tres
        # escenarios para el mismo proyecto, los tres salen aquí.
        extra = getattr(proyecto, "escenarios_calculados", None) or {}
        for clave, datos in extra.items():
            # El escenario de ESTE documento ya salió arriba, en negrita.
            # Desde que también se guarda el 'neutro' completo (para que el
            # anexo técnico pueda existir), este mapa incluye al propio, y
            # sin esta guarda saldría dos veces.
            if clave == getattr(proyecto, "escenario", None):
                continue
            ingenieria_x = (datos or {}).get("ingenieria") or {}
            propuesta_x = (datos or {}).get("propuesta") or {}
            filas_esc.append([
                _NOMBRE_ESCENARIO.get(clave, clave),
                _num(ingenieria_x.get("potencia_fv_kwp"), 3, " kWp"),
                _mxn(propuesta_x.get("costo_total_mxn")),
            ])
        hist.append(_tabla(filas_esc, [7.5, 4.0, 5.0],
                           {1: "RIGHT", 2: "RIGHT"},
                           filas_fuertes=[1]))
        nota_esc = ("El renglón en negrita es el de este documento. "
                    + _EXPLICA_ESCENARIO.get(proyecto.escenario, ""))
        # Los proyectos anteriores a que se guardara el escenario propio
        # solo tienen el alterno, y de ahí salen los equipos y los metros
        # de las tablas de arriba. Se enseñan —es eso o un documento vacío
        # que echa la culpa al catálogo— pero el papel tiene que decir con
        # qué supuestos se calcularon, o estaría atribuyendo al escenario
        # de la portada unas cifras que no son suyas.
        de_donde = _detalle_del_calculo(proyecto, proyecto.escenario)
        guardados_ok = getattr(proyecto, "escenarios_calculados", None) or {}
        if de_donde is not None and not isinstance(
                guardados_ok.get(proyecto.escenario), dict):
            usada = next((k for k, v in guardados_ok.items()
                          if isinstance(v, dict)), None)
            nota_esc += (
                " Aviso: el equipo y los materiales de este documento se "
                "calcularon con los supuestos "
                f"{_NOMBRE_ESCENARIO.get(usada, usada)}, que son los únicos "
                "que quedaron guardados de esta propuesta. Vuelve a "
                "dimensionar para tenerlos con los de la portada.")
        hist.append(Paragraph(nota_esc, est["nota"]))

    # ── El pozo: de dónde sale la mitad de la CDT ───────────────────────
    #
    # Faltaba ENTERO, y era el hueco más grande del documento. La CDT
    # decide qué bomba se compra, y la CDT depende de lo hondo que esté el
    # agua — un número que casi nunca se mide: se interpola de los pozos
    # de CONAGUA cercanos.
    #
    # Sin esto, el documento enseñaba «CDT 36.52 m» y nadie podía saber
    # que 4.45 de esos son una ESTIMACIÓN. Si el pozo real tiene 25 m, la
    # bomba propuesta no sirve y no había forma de darse cuenta.
    if getattr(proyecto, "profundidad_pozo_m", None) is not None:
        hist.append(Spacer(1, 10))
        hist.append(Paragraph("2.1 El pozo", est["seccion"]))
        origen = getattr(proyecto, "origen_profundidad", None)
        hist.append(_tabla([
            ["Dato", "Valor", "De dónde sale"],
            ["Profundidad al agua",
             _num(proyecto.profundidad_pozo_m, 2, " m"),
             _ORIGEN_PROFUNDIDAD.get(origen, "Sin determinar")],
        ], [5, 4, 7.5]))
        hist.append(Spacer(1, 6))
        if origen != "medido":
            hist.append(Paragraph(
                "<b>Mida su pozo antes de comprar.</b> La profundidad de "
                "arriba es una estimación, y de ella depende la carga "
                "contra la que trabaja la bomba. Si su pozo resulta bastante "
                "más hondo, la bomba de esta propuesta se queda corta.",
                est["nota"]))
        hist.append(Spacer(1, 4))
        hist.append(Paragraph(
            "El tipo de bomba también depende de esto. Con el agua a pocos "
            "metros, una bomba de superficie puede bastar y suele ser más "
            "fácil de sacar para darle servicio; a partir de unos siete u "
            "ocho metros ya no puede succionar y hace falta una sumergible. "
            "La propuesta elige la más barata que cumple, sea del tipo que "
            "sea.", est["nota"]))

    # ── 3. Comportamiento a lo largo del año ────────────────────────────
    if resultados:
        hist.append(Paragraph("3. Comportamiento mensual", est["seccion"]))
        hist.append(Paragraph(
            "El sistema no trabaja igual todo el año. Estos son los doce meses "
            "según la climatología del municipio: el déficit manda en secas y "
            "la energía disponible manda en nublados.", est["cuerpo"]))
        hist.append(Spacer(1, 8))

        por_mes = {r.mes: r for r in resultados}
        deficit = [float(por_mes[m].deficit_hidrico_m3)
                   if m in por_mes and por_mes[m].deficit_hidrico_m3 is not None
                   else None for m in range(1, 13)]
        balance = [float(por_mes[m].balance_energetico)
                   if m in por_mes and por_mes[m].balance_energetico is not None
                   else None for m in range(1, 13)]

        hist.append(_grafica_barras(deficit, MESES, 16 * cm, 4.4 * cm,
                                    "Déficit hídrico mensual (m³)"))
        hist.append(Spacer(1, 12))
        hist.append(_grafica_barras(balance, MESES, 16 * cm, 4.4 * cm,
                                    "Balance energético mensual (kWh)",
                                    colors.HexColor("#B45309")))
        hist.append(Spacer(1, 10))

        filas = [["Mes", "ET0 (mm/d)", "Irradiancia", "Déficit (m³)",
                  "E. requerida", "E. disponible", "Balance"]]
        for m in range(1, 13):
            r = por_mes.get(m)
            filas.append([
                MESES[m - 1],
                _num(r.eto_mm_dia if r else None),
                _num(r.irradiancia_kwh_m2 if r else None),
                _num(r.deficit_hidrico_m3 if r else None),
                _num(r.energia_requerida_kwh if r else None),
                _num(r.energia_disponible_kwh if r else None),
                _num(r.balance_energetico if r else None),
            ])
        hist.append(_tabla(filas, [1.6] + [2.5] * 6,
                           {c: "RIGHT" for c in range(1, 7)}))

    hist.append(PageBreak())

    # ── 4. Equipo que cumple ────────────────────────────────────────────
    hist.append(Paragraph("4. Qué necesita su sistema", est["seccion"]))
    hist.append(Paragraph(
        "El cálculo de arriba dice lo que el equipo tiene que ser capaz de "
        "hacer. Con esos números en la mano, cualquiera puede comprobar si "
        "un equipo sirve, aunque no aparezca en las listas de más abajo.",
        est["cuerpo"]))
    hist.append(Spacer(1, 6))

    if requisitos:
        # El TOPE junto al mínimo, y no sólo el mínimo. Un equipo muy
        # sobrado trabaja lejos de su mejor rendimiento, gasta más energía
        # por litro y le cuesta arrancar en las horas flojas del día; por
        # eso las listas no lo incluyen. Sin publicar el tope, quien mire su
        # bomba de 150 m no puede saber por qué no aparece.
        holgura = requisitos.get("holgura_maxima")
        hist.append(_tabla([
            ["Qué", "Cuánto hace falta", "Hasta cuánto sirve"],
            ["Altura que vence la bomba",
             _num(requisitos.get("carga_min_m"), 1, " m"),
             _num(requisitos.get("carga_max_m"), 1, " m")],
            ["Agua que mueve la bomba",
             _num(requisitos.get("caudal_min_m3h"), 2, " m³/h"),
             _num(requisitos.get("caudal_max_m3h"), 2, " m³/h")],
            ["Potencia de los paneles, sumada",
             _num(requisitos.get("potencia_fv_kwp"), 3, " kWp"),
             "Sin tope"],
        ], [6.0, 4.6, 4.5], {1: "RIGHT", 2: "RIGHT"}))
        hist.append(Spacer(1, 4))
        hist.append(Paragraph(
            f"La columna de la derecha es el tope. Un equipo que da mucho "
            f"más de lo que hace falta no es mejor: trabaja fuera de su "
            f"punto de mejor rendimiento, gasta más energía por cada litro "
            f"que sube, y le cuesta arrancar cuando el sol está flojo. El "
            f"tope está en {_num(holgura, 1, ' veces')} lo necesario.",
            est["nota"]))
        hist.append(Spacer(1, 10))

    hist.append(Paragraph("4.1 Equipo del catálogo que cumple", est["seccion"]))
    hist.append(Paragraph(
        "<b>Esta no es una recomendación de compra.</b> Todo lo que aparece "
        "aquí cumple con los requisitos de arriba, y aparece por eso y por "
        "nada más. No hay uno señalado, ni el orden significa nada: van por "
        "orden alfabético de marca. Cuál comprar lo decide usted, con su "
        "técnico y con lo que consiga en su zona.",
        est["cuerpo"]))
    hist.append(Spacer(1, 8))

    etiquetas = {
        "bombas": ("Bombas", ["Marca", "Modelo", "Tipo", "Agua", "Altura", "Precio"],
                   [2.6, 4.2, 2.4, 2.2, 2.2, 2.9], {5: "RIGHT"}),
        "paneles": ("Paneles", ["Marca", "Modelo", "Potencia", "Celda", "Rendimiento", "Precio"],
                    [2.6, 4.2, 2.4, 2.2, 2.2, 2.9], {5: "RIGHT"}),
        # Voltaje de entrada y salida y no potencia/corriente: la potencia
        # solo la traen 6 de los 11 controladores del catálogo y la
        # corriente 4, así que esas dos columnas salían casi vacías. El
        # voltaje lo tienen los 11 — y además es lo que de verdad define a
        # un controlador solar: tiene que casar con el arreglo por un lado
        # y con la bomba por el otro.
        "controladores": ("Controladores",
                          ["Marca", "Modelo", "Tipo", "Entrada", "Salida", "Precio"],
                          [2.6, 4.2, 2.4, 2.2, 2.2, 2.9], {5: "RIGHT"}),
        "conduccion": ("Tubería del pozo a la parcela",
                       ["Marca", "Modelo", "Tramos", "Costo"],
                       [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
        "aspersores": ("Aspersores", ["Marca", "Modelo", "Piezas", "Costo"],
                       [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
        "goteo": ("Cinta de goteo", ["Marca", "Modelo", "Rollos", "Costo"],
                  [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
        "estructura": ("Estructura de montaje",
                       ["Marca", "Modelo", "Tramos", "Costo"],
                       [3.6, 6.0, 3.0, 3.9], {2: "RIGHT", 3: "RIGHT"}),
    }
    # Las siete categorías, no tres. El costo suma tubería, aspersores,
    # cinta y riel, y hasta ahora sólo se podían ver bombas, paneles y
    # controladores: el total incluía cuatro renglones que el documento no
    # enseñaba por ninguna parte.
    for n_, (clave, (titulo, cabecera, anchos, alineado)) in enumerate(
            etiquetas.items(), start=2):
        filas_datos = candidatos.get(clave) or []
        bloque = [Paragraph(f"4.{n_} {titulo}", est["seccion"])]
        if not filas_datos:
            bloque.append(Paragraph(
                "Nada del catálogo cumple con estos requisitos. Los números "
                "de arriba siguen valiendo: llévelos a un proveedor de su "
                "zona y pregunte por un equipo que los cubra.", est["nota"]))
        else:
            bloque.append(_tabla([cabecera] + filas_datos, anchos, alineado))
        hist.append(KeepTogether(bloque))

    # ── 4.9 Referencias ─────────────────────────────────────────────────
    #
    # Antes esta tabla se llamaba "Dónde comprarlo" y listaba las tiendas
    # del equipo elegido. Cambia lo que ES: no es una guía de compra —una
    # dependencia pública no puede mandar a nadie a una tienda concreta—
    # sino la FUENTE del dato. De aquí salió cada precio, este día. Es lo
    # que permite comprobar el cálculo en vez de creérselo.
    hist.extend(_seccion_referencias(referencias, est))

    # ── 5. Costo ────────────────────────────────────────────────────────
    hist.append(Paragraph("5. Cuánto puede costar", est["seccion"]))

    # ── Por qué un rango y no una cifra ─────────────────────────────────
    #
    # Antes había un equipo elegido y su precio ERA el presupuesto. Sin
    # equipo elegido no hay un precio: hay tantos como productos cumplan.
    # La cifra que se enseña es la del punto medio, y el rango dice cuánto
    # se mueve según qué se compre.
    #
    # El texto explica la mediana sin nombrarla. El agricultor no necesita
    # el término; necesita entender por qué el número no es un promedio, y
    # eso se entiende con el ejemplo.
    if costo_estimado:
        hist.append(Paragraph(
            "No hay un precio: hay tantos como equipos sirvan. Lo que sigue "
            "es el <b>precio de en medio</b> de cada parte, es decir, la "
            "mitad de los equipos que cumplen cuesta menos y la otra mitad "
            "cuesta más.", est["cuerpo"]))
        hist.append(Paragraph(
            "No se usa el promedio a propósito. En el catálogo hay bombas de "
            "gama alta que cuestan seis veces lo que la bomba corriente, y "
            "el promedio se va detrás de ellas: daría un presupuesto casi "
            "del doble de lo que de verdad hace falta gastar. El precio de "
            "en medio no se mueve por más caro que sea el equipo más caro.",
            est["cuerpo"]))
        hist.append(Spacer(1, 8))

        filas_costo = [["Parte", "Equipos que cumplen", "Precio de en medio"]]
        for c in costo_estimado.get("categorias") or []:
            if c.get("n"):
                cuantos = ("Sólo uno" if c.get("unico")
                           else f"{c['n']}, de {_mxn(c['minimo_mxn'])} "
                                f"a {_mxn(c['maximo_mxn'])}")
                monto = _mxn(c.get("mediana_mxn"))
            elif c.get("no_aplica"):
                # No es un hueco: esta parcela no riega así. Decir "ninguno
                # en el catálogo" mandaría a buscar fuera un equipo que no
                # hace falta comprar.
                cuantos = "No riega así en esta parcela"
                monto = "No aplica"
            else:
                cuantos = "Ninguno en el catálogo"
                monto = "Sin dato"
            filas_costo.append([c.get("etiqueta") or "", cuantos, monto])
        filas_costo.append(["Total estimado", "",
                            _mxn(costo_estimado.get("total_mxn"))])
        hist.append(_tabla(filas_costo, [4.4, 7.0, 3.8], {2: "RIGHT"},
                           filas_fuertes=[len(filas_costo) - 1]))
        hist.append(Spacer(1, 6))

        # ── El mismo total, a precio normal ─────────────────────────
        #
        # La tabla de arriba usa, de cada equipo, el precio de su tienda
        # MÁS BARATA. Eso es un piso, no lo que suele costar, y presentado
        # solo se lee como lo segundo: el documento prometía menos de lo
        # que va a pagar quien no se recorra todas las tiendas.
        #
        # Solo si difiere. Cuando ningún equipo tiene más de una tienda con
        # precio, los dos números son el mismo y repetirlo confunde.
        total_barato = costo_estimado.get("total_mxn")
        total_tipico = (costo_tipico or {}).get("total_mxn")
        if (total_tipico is not None and total_barato is not None
                and round(float(total_tipico)) != round(float(total_barato))):
            hist.append(Paragraph(
                f"Esa cifra supone comprar en la tienda más barata de cada "
                f"equipo. A precio normal el total sería "
                f"<b>{_mxn(total_tipico)}</b>. La diferencia no es un error "
                f"de la cuenta: es lo que se ahorra buscando, y depende de "
                f"cuánto tiempo tenga usted para hacerlo.",
                est["cuerpo"]))
            hist.append(Spacer(1, 6))

        bajo = costo_estimado.get("rango_bajo_mxn")
        alto = costo_estimado.get("rango_alto_mxn")
        if bajo is not None and alto is not None:
            hist.append(Paragraph(
                f"Contando que en unas partes se compre más barato y en "
                f"otras más caro, lo razonable es esperar entre "
                f"<b>{_mxn(bajo)}</b> y <b>{_mxn(alto)}</b>.",
                est["cuerpo"]))

        faltan = costo_estimado.get("categorias_sin_datos") or []
        if faltan:
            # Un total al que le falta una parte no es el costo del sistema.
            # Callarlo sería enseñar una cifra que se queda corta sin decir
            # en cuánto.
            hist.append(Paragraph(
                "Ojo: en el catálogo no hay nada que cumpla para "
                + ", ".join(str(f).lower() for f in faltan)
                + ". Ese gasto existe y no está sumado arriba, así que el "
                  "total se queda corto.", est["nota"]))

        # ── Las DOS lecturas, cuando no se marcó el pozo ────────────────
        #
        # Sin pozo marcado, los metros de tubería salen de un respaldo fijo
        # de 24 m que no es el terreno de nadie. Ese número entra en la
        # pérdida de carga y por tanto ELIGE LA BOMBA — y la bomba y lo que
        # cuelga de ella son la parte más cara del sistema.
        #
        # Se imprimen las dos y no una: la de arriba, completa, sirve para
        # hacerse una idea del gasto total; esta dice cuánto de ese gasto
        # descansa en un supuesto. Enseñar solo la primera haría pasar por
        # medido algo que no lo es; enseñar solo la segunda dejaría la
        # propuesta coja. Ver `sin_bomba` en calculos/selector.py.
        sin_bomba = (costo_estimado or {}).get("_sin_bomba")
        if sin_bomba and sin_bomba.get("costo_total_mxn") is not None:
            total_con = costo_estimado.get("total_mxn") or 0
            total_sin = sin_bomba["costo_total_mxn"]
            hist.append(Paragraph("Qué parte de este costo depende del pozo",
                                  est["subtitulo"]))
            hist.append(Paragraph(sin_bomba.get("porque", ""), est["cuerpo"]))
            hist.append(_tabla([
                ["Lectura", "Costo estimado"],
                ["Con una distancia estándar de tubería (24 m), con bomba",
                 _mxn(total_con)],
                ["Sin bomba: solo lo que no depende del pozo",
                 _mxn(total_sin)],
                ["Diferencia: lo que descansa en ese supuesto",
                 _mxn(total_con - total_sin)],
            ], [11, 5.5], {1: "RIGHT"}))
            hist.append(Paragraph(
                "Al marcar el pozo en el mapa, la distancia se mide sobre el "
                "terreno y la bomba se elige con ese dato en vez de con el "
                "supuesto.", est["nota"]))
    else:
        hist.append(_tabla([
            ["Concepto", "Monto"],
            ["Costo total estimado del sistema", _mxn(proyecto.costo_total_mxn)],
        ], [11, 5.5], {1: "RIGHT"}))

    # ── De qué se compone cada partida ──────────────────────────────────
    #
    # El desglose decía "Emisores de riego $4,720" sin decir CUÁNTOS
    # aspersores ni a qué distancia, y "Estructura $2,800" sin decir cuánto
    # riel. Un monto sin la cantidad que lo produce no se puede comprobar
    # ni comprar: al llegar a la tienda hace falta saber que son 5
    # aspersores y 1,067 m de cinta.
    mat = getattr(proyecto, "materiales", None) or {}
    if mat:
        filas_mat = [["Material", "Cuánto", "Cómo se calculó"]]

        # Ya no dice "N paneles": ese número depende de cuál se compre.
        # Con módulos de 550 W hacen falta menos que con los de 250 W, así
        # que lo que se fija es la potencia y las piezas van en la tabla de
        # cada panel (sección 4.3).
        if proyecto.potencia_fv_kwp:
            filas_mat.append([
                "Paneles solares",
                _num(proyecto.potencia_fv_kwp, 3, " kWp"),
                "Los que hagan falta para juntar esa potencia. Cuántos son "
                "depende del modelo: mire la columna de piezas en la "
                "sección 4.3",
            ])

        estr = mat.get("estructura") or {}
        if estr.get("metros"):
            filas_mat.append([
                "Riel de montaje",
                _num(estr["metros"], 1, " m"),
                "Dos rieles por fila a lo ancho de cada panel. Varía algo "
                "según el modelo que se monte",
            ])

        cond = mat.get("conduccion") or {}
        if cond.get("metros"):
            # De dónde salió la distancia, con las mismas palabras que ya
            # usa la app (el chip de MecateDetalleModal.jsx dice "Toca para
            # marcarlo" / "Mover el equipo"): "marcado" es el pozo puesto en
            # el mapa, "medido" es la que se tecleó a mano. La distancia es
            # OPCIONAL (`guardar_proyecto` ya no lo exige): sin ninguno de
            # los dos, "respaldo" es el valor de referencia — el aviso en
            # grande de más abajo es lo que de verdad avisa de esto; aquí
            # solo se nombra sin alarmar dos veces la misma fila.
            origen_cond = {
                "marcado": "medida desde donde se marcó el pozo en el mapa",
                "medido": "medida a mano",
                "respaldo": "de referencia, sin confirmar",
            }.get(cond.get("origen"), "medida")
            filas_mat.append([
                "Tubería de conducción",
                _num(cond["metros"], 1, " m"),
                f"Del pozo a la parcela ({origen_cond}), diámetro "
                f"{_num(cond.get('diametro_mm'), 1, ' mm')} para que el agua "
                f"no vaya demasiado rápido",
            ])

        for r_ in mat.get("riego") or []:
            if r_.get("piezas"):
                filas_mat.append([
                    f"Aspersores",
                    f"{r_['piezas']} piezas",
                    # Un decimal en el rango, no dos: dar centímetros en una
                    # cifra que justamente se está declarando aproximada
                    # sería volver a aparentar precisión.
                    (f"Uno cada {_num(r_.get('marco_m'), 1, ' m')} en cuadro "
                     f"aproximadamente, de "
                     f"{_num(r_.get('marco_min_m'), 1, ' m')} a "
                     f"{_num(r_.get('marco_max_m'), 1, ' m')} según el "
                     f"aspersor que se monte. Se encima a propósito, para "
                     f"que no queden secos"
                     if r_.get("marco_min_m") and r_.get("marco_max_m") else
                     f"Uno cada {_num(r_.get('marco_m'), 2, ' m')} en cuadro, "
                     f"para que los círculos se encimen y no queden secos"),
                ])
            if r_.get("metros"):
                filas_mat.append([
                    "Cinta de goteo",
                    _num(r_["metros"], 0, " m"),
                    f"Una línea cada {_num(r_.get('separacion_m'), 2, ' m')} "
                    f"sobre lo sembrado",
                ])

        if mat.get("sectores"):
            filas_mat.append([
                "Sectores de riego",
                f"{mat['sectores']} turnos",
                "La bomba no da para abrir todo a la vez, así que se riega "
                "por partes",
            ])

        if len(filas_mat) > 1:
            hist.append(Spacer(1, 10))
            hist.append(KeepTogether([
                Paragraph("5.1 De qué se compone", est["seccion"]),
                # Antes del desglose: la tabla habla de aspersores y de cinta
                # como si se supiera qué hace cada uno, y de esa diferencia
                # sale cuánta agua hay que mover. Verlo primero es lo que hace
                # que los números de abajo signifiquen algo.
                #
                # Solo en la PRIMERA zona: este dibujo es genérico (aspersión
                # frente a goteo, sin un solo dato de la parcela), así que
                # repetirlo idéntico bajo cada pozo es material didáctico
                # duplicado que además hace pensar que dice algo de ESA zona.
                *([] if rotulo_zona and not primera_zona
                  else [_diagrama_riego(ANCHO_UTIL)]),
                Spacer(1, 8),
                # El dibujo ANTES de la tabla: enseña cómo encajan las
                # piezas, y con eso la tabla de cantidades ya se lee sabiendo
                # de qué habla. Al revés hay que leer los números a ciegas y
                # después buscarles sitio.
                _diagrama_sistema(proyecto, mat, ANCHO_UTIL),
                Spacer(1, 6),
                _tabla(filas_mat, [3.6, 2.6, 8.9]),
                *([Paragraph(
                    "<b>La distancia de la tubería de conducción no se "
                    "confirmó</b> (nadie marcó el pozo en el mapa ni la "
                    "midió a mano): se usó un valor de referencia para que "
                    "el cálculo no se quedara corto de presión, pero es "
                    "representativo, no la medida real. Verifíquela en "
                    "campo antes de comprar la bomba.", est["aviso"],
                )] if (mat.get("conduccion") or {}).get("representativo") else []),
            ]))

    hist.append(Spacer(1, 6))
    # En singular, y ese singular importa: con varios pozos este párrafo se
    # repetía tal cual bajo cada zona ("bomba, paneles, controlador…") y se
    # leía como si fuera el costo del proyecto entero cada vez.
    hist.append(Paragraph(
        ("<b>Sí incluye</b> todos los materiales de arriba"
         + (f" —los de esta zona, no los de toda la parcela—: su bomba, sus "
            "paneles, su controlador, su tubería, sus emisores de riego y el "
            "riel que sostiene sus paneles." if rotulo_zona else
            ": bomba, paneles, controlador, tubería, emisores de riego y el "
            "riel que sostiene los paneles.")
         + " <b>No incluye</b> la mano de obra, perforar o limpiar el "
           "pozo, el cableado eléctrico, el cercado ni el flete. Los precios "
           "de tienda cambian: confírmelos antes de comprar."), est["nota"]))
    return hist



def construir_pdf(proyecto, resultados, candidatos: dict,
                  requisitos: dict | None = None,
                  costo_estimado: dict | None = None,
                  costo_tipico: dict | None = None,
                  referencias: list | None = None,
                  tipo: str = "propuesta",
                  zonas: list | None = None,
                  zona_numero: int | None = None,
                  zonas_totales: int | None = None,
                  sin_desglose_de_zonas: bool = False,
                  escenarios: list | None = None) -> bytes:
    """Arma el documento en memoria y devuelve los bytes.

    `zonas` — parcela con varios pozos ("zonas de riego"): una lista de
    `{"numero", "proyecto", "resultados", "candidatos", "requisitos",
    "costo_estimado", "costo_tipico"}`, un elemento por zona (la 1
    incluida), en vez de las secciones 1-5 de siempre para toda la
    parcela. `None` (por omisión) es EXACTAMENTE el documento de antes,
    byte a byte — ver `_secciones_del_sistema`.

    `zona_numero`/`zonas_totales` son para el documento SEPARADO de una
    sola zona (`zonas=None`, un sistema, el formato clásico): sirven para
    ROTULARLO. Sin ellos, el PDF de la zona 2 no decía "Zona 2" en ninguna
    página —solo el nombre del archivo y el título de la lista—, así que
    impreso y sobre una mesa junto al de la zona 1 era indistinguible.

    `escenarios` — un documento con LOS DOS juegos de supuestos dentro:
    una lista de `{"clave", "proyecto", "resultados", "candidatos",
    "requisitos", "costo_estimado", "costo_tipico", "zonas"}`, una entrada
    por escenario, y cada una sale como su propia parte. `None` o con una
    sola entrada es el documento de siempre, byte a byte. Elegir escenario
    dejó de ser una pregunta del flujo: antes salía un archivo por
    escenario y había que pedir cada uno.

    `sin_desglose_de_zonas` — la parcela TIENE varios pozos pero este
    documento no los desglosa (solo el escenario prudente se persiste por
    zona). Lo dice en la portada: presentar sumas como si fueran un solo
    sistema, en silencio, es un documento que engaña sin querer.

    Con `tipo='tecnico'` se añade un anexo con las fórmulas aplicadas y
    sus valores sustituidos. El de siempre (`'propuesta'`) NO cambia: el
    agricultor no necesita ver Darcy-Weisbach para decidir una compra.

    En memoria y no a disco directamente para poder calcular el hash del
    contenido ANTES de escribirlo: así el archivo y la fila de la base
    nunca discrepan (si el hash se calculara releyendo el archivo, un fallo
    entre escribir y leer dejaría una fila apuntando a algo distinto).
    """
    est = _estilos()
    # En qué zona va el documento ahora mismo, para el pie. Lo mueven las
    # `_MarcaZona` que se intercalan entre las secciones; `None` mientras
    # no se ha entrado en ninguna (portada y tabla comparativa).
    _zona_en_curso = {"actual": None}
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=letter,
        leftMargin=MARGEN, rightMargin=MARGEN,
        topMargin=1.8 * cm, bottomMargin=1.8 * cm,
        # Con la zona en los metadatos: es el nombre que ve el visor de PDF
        # en su barra de título y el que propone al imprimir. Con dos
        # documentos abiertos, es lo único que los distingue en las
        # pestañas.
        title=("Propuesta de dimensionamiento"
               + (f", zona {zona_numero}" if zona_numero is not None else "")
               + f": {proyecto.nombre_proyecto or proyecto.id}"),
        author="SIMDES",
    )
    hist = []

    parcela = proyecto.parcela
    # Membrete con el logo. Va en una tabla de una fila y no como imagen suelta
    # para que el logo y el título compartan línea base y el bloque se mueva
    # como una pieza si algún día cambia el margen.
    # ── La marca SIMDES, junto a la del CICY ────────────────────────────
    #
    # Faltaba: el documento llevaba el logo institucional y ninguna marca
    # propia, así que no se veía de dónde salía. Va TIPOGRÁFICA y no como
    # imagen porque así es la marca en la aplicación (ver
    # components/MarcaSimdes.jsx): "SIM" en tinta y "DES" en el azul de la
    # aplicación, el mismo `--ion-color-primary` que ya está aquí arriba
    # como `AZUL`. Una sola definición del color en vez de un PNG que se
    # quedaría desactualizado si la paleta cambia.
    #
    # A tamaño grande, a la altura del logo del CICY: es la marca del
    # documento, no un pie de página.
    # La HOJA de la marca, el mismo glifo que el favicon y "Acerca de"
    # (Ionicons `leaf-outline`, viewBox 0 0 512 512). Se dibuja con el
    # trazo original en vez de incrustar un PNG: así no hay un archivo más
    # que mantener y escala sin pixelarse a cualquier tamaño.
    class _Hoja(Flowable):
        """La hojita de SIMDES, dibujada a escala."""

        def __init__(self, lado):
            super().__init__()
            self.width = self.height = lado

        def draw(self):
            c = self.canv
            c.saveState()
            # El path viene en un lienzo de 512 con el eje Y hacia abajo;
            # ReportLab lo tiene hacia arriba. Se escala y se voltea.
            k = self.height / 512.0
            c.translate(0, self.height)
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

    hoja = _Hoja(1.2 * cm)
    marca_simdes = Paragraph(
        f'<font size="22" color="#{TINTA.hexval()[2:]}"><b>SIM</b></font>'
        f'<font size="22" color="#{AZUL.hexval()[2:]}"><b>DES</b></font>',
        est["titulo"])
    titulo_doc = Paragraph("Propuesta de sistema de riego solar", est["titulo"])
    if LOGO.exists():
        marca = Image(str(LOGO), width=2.2 * cm, height=2.2 * cm, kind="proportional")
        hist.append(Table(
            [[marca, hoja, marca_simdes, titulo_doc]],
            colWidths=[2.2 * cm, 1.3 * cm, 3.6 * cm, ANCHO_UTIL - 7.1 * cm],
            style=TableStyle([
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (0, 0), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
            ]),
        ))
    else:
        hist.append(Table(
            [[hoja, marca_simdes, titulo_doc]],
            colWidths=[1.3 * cm, 3.6 * cm, ANCHO_UTIL - 4.9 * cm],
            style=TableStyle([
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (0, 0), 0),
            ]),
        ))
    # ── DE QUÉ ESCENARIO ES ESTE DOCUMENTO ──────────────────────────────
    #
    # Se puede pedir el documento del escenario prudente y el del optimista
    # a la vez, y salen dos PDF que se parecen mucho: mismo nombre de
    # parcela, mismo formato, cifras distintas. Sin decirlo en la PRIMERA
    # línea, la única forma de distinguirlos era llegar a la sección de
    # supuestos, y en la lista de documentos ni eso — se veían como "v1" y
    # "v2". Reportado tal cual: "no sale en el doc cuál es cuál".
    #
    # Va en el subtítulo, junto al nombre y la fecha, porque es lo primero
    # que hay que saber para no comparar peras con manzanas: un sistema
    # dimensionado con supuestos optimistas al lado de uno prudente NO es
    # el mismo sistema más barato, es otra apuesta.
    escenario = _NOMBRE_ESCENARIO.get(proyecto.escenario, proyecto.escenario)
    hist.append(Paragraph(
        f"{proyecto.nombre_proyecto or 'Proyecto ' + str(proyecto.id)}, "
        f"generada el {datetime.now(timezone.utc).astimezone().strftime('%d/%m/%Y')}"
        # La ZONA, en la portada y en negrita, cuando este documento es de
        # una sola. Es lo primero que hay que saber: sin esto, el PDF
        # separado de la zona 2 no decía "Zona 2" en ninguna página y era
        # indistinguible del de la zona 1 salvo comparando cifras.
        + (f" · <b>Zona {zona_numero}"
           + (f" de {zonas_totales}" if zonas_totales else "")
           + "</b>" if zona_numero is not None else "")
        + (f" · Supuestos: <b>{escenario}</b>" if escenario else ""),
        est["subtitulo"]))
    if sin_desglose_de_zonas:
        hist.append(Paragraph(
            "Esta parcela tiene VARIOS POZOS, y este documento no los "
            "separa: las cifras de aquí son del conjunto —la demanda y el "
            "costo son la suma de todas las zonas, y la carga es la mayor "
            "de ellas—, así que no corresponden a ninguna bomba concreta "
            "que se pueda comprar. Para ver el equipo de cada pozo, genere "
            "la propuesta con los supuestos prudentes: ese documento sí "
            "trae una sección por zona.", est["aviso"]))
    if zona_numero is not None:
        hist.append(Paragraph(
            f"Este documento es SOLO del pozo de la Zona {zona_numero}. La "
            "parcela tiene más de uno, y cada uno lleva su propia bomba, sus "
            "paneles y su tubería: las cifras de aquí no son las del "
            "proyecto completo. Para verlo entero, el documento combinado "
            "trae todas las zonas y el total.", est["aviso"]))

    # ── Qué es esto, antes de leerlo ────────────────────────────────────
    #
    # Estaba al FINAL, como sección 6. Y ahí llegaba tarde por dos motivos:
    #
    #   · Quien lee ya se formó su idea de qué tiene entre manos. Decirle
    #     entonces que esto no incluye instalación ni seguimiento es
    #     corregir una expectativa que se pudo evitar.
    #   · Y ocupaba una página entera para cuatro líneas, porque nunca
    #     cabía en la anterior.
    #
    # Al principio hace de encabezado: qué es, qué no es, y de dónde salen
    # los números. Eso es lo que hay que saber ANTES.
    hist.append(Paragraph(
        "SIMDES dimensiona y propone; no vende, no instala y no da "
        "seguimiento en operación. Este documento sirve para que usted arme "
        "su propio sistema o lo lleve a un instalador. <b>No calcula el "
        "cableado</b> (calibre ni protecciones): eso lo define el instalador "
        "con la distancia real entre el arreglo y la bomba. Los cálculos usan "
        "datos climatológicos promedio del municipio (NASA POWER): un año "
        "seco o uno muy lluvioso se apartarán de estos números.",
        est["nota"]))
    hist.append(Spacer(1, 10))

    # ── 1-5: una vez por PARCELA, o una vez por cada ZONA ───────────────
    #
    # Con una sola zona (el caso de siempre) es exactamente lo de antes:
    # una llamada, mismo resultado byte a byte. Con varias, cada pozo se
    # documenta por separado —su propia superficie, su propia tubería, su
    # propio equipo— detrás de una tabla comparativa que resume las N
    # zonas antes de entrar en el detalle de cada una. "de hecho deberíamos
    # haber una opción de no generar docs separados si no todo en un solo"
    # — este es ese documento único; `escribir`/`_generar_reporte`
    # deciden aparte si además se separa uno por zona.
    # ── UN documento, LOS DOS escenarios ────────────────────────────────
    #
    # Elegir entre "prudente" y "optimista" dejó de ser una pregunta del
    # flujo: el cálculo guarda los dos y el documento los trae los dos, cada
    # uno como su propia parte. Antes se generaba un archivo por escenario y
    # había que pedir cada uno; el resultado eran dos PDF casi idénticos que
    # solo se distinguían comparando cifras.
    #
    # Con `escenarios` de un solo elemento —o sin él— esto es EXACTAMENTE el
    # documento de antes, byte a byte: una parte, sin encabezado de parte.
    _partes = list(escenarios) if (escenarios and len(escenarios) > 1) else [None]
    for _i_esc, _esc in enumerate(_partes):
        if _esc is None:
            _pr, _res, _cand = proyecto, resultados, candidatos
            _req, _ce, _ct, _zn = requisitos, costo_estimado, costo_tipico, zonas
        else:
            _pr = _esc["proyecto"]
            _res = _esc.get("resultados") or []
            _cand = _esc.get("candidatos") or {}
            _req = _esc.get("requisitos")
            _ce = _esc.get("costo_estimado")
            _ct = _esc.get("costo_tipico")
            # El desglose por pozo solo se persiste de un escenario, así que
            # va con el que lo tenga y no se inventa para el otro.
            _zn = _esc.get("zonas")
            _nombre = _NOMBRE_ESCENARIO.get(_esc["clave"], _esc["clave"])
            if _i_esc > 0:
                hist.append(PageBreak())
            hist.append(Paragraph(
                f"Parte {_i_esc + 1} de {len(_partes)}: supuestos {_nombre}",
                est["titulo"]))
            hist.append(Paragraph(
                _EXPLICA_ESCENARIO.get(_esc["clave"], ""), est["cuerpo"]))
            hist.append(Spacer(1, 8))

        if not _zn:
            hist.extend(_secciones_del_sistema(
                _pr, parcela, _res, _cand, _req,
                _ce, _ct, est, referencias=referencias))
        else:
            # Cuántos pozos tiene la PARCELA, no cuántos se pudieron calcular:
            # una zona sin mecates sembrados no produce fila y el documento
            # declaraba menos pozos de los que hay en el terreno.
            pozos_reales = len(getattr(parcela, "zonas_extra", []) or []) + 1
            sin_calcular = pozos_reales - len(_zn)
            hist.append(Paragraph(
                f"Esta parcela tiene {pozos_reales} pozos, cada uno con su propia "
                "bomba y su propia tubería. Lo que sigue es el sistema completo "
                "de cada zona, con un resumen para comparar los pozos entre "
                "sí antes del detalle."
                + (f" {sin_calcular} de ellos todavía no se puede calcular: le "
                   "falta sembrar mecates o decir con qué se riega."
                   if sin_calcular > 0 else ""), est["cuerpo"]))
            hist.append(Spacer(1, 8))
            filas_cmp = [["Zona", "Superficie", "Déficit", "CDT", "Costo estimado"]]
            for z in _zn:
                zp = z["proyecto"]
                filas_cmp.append([
                    f"Zona {z['numero']}",
                    _num(getattr(zp, "area_ha", None), 2, " ha"),
                    _num(getattr(zp, "deficit_m3_dia", None), 2, " m³/día"),
                    _num(getattr(zp, "cdt_m", None), 2, " m"),
                    _mxn(getattr(zp, "costo_total_mxn", None)),
                ])
            # ── El TOTAL de la parcela ──────────────────────────────────────
            #
            # Faltaba por completo: quien abría un documento de dos zonas no
            # encontraba en ninguna página lo que cuesta su proyecto, ni la
            # superficie ni el déficit totales — tenía que sumar a mano las
            # celdas de esta tabla. Y el último "Total estimado" de la última
            # zona se lee como si lo fuera, que es peor que faltar.
            #
            # Los números salen del propio `proyecto`, que YA los trae: las
            # columnas del proyecto son el agregado de las zonas (suma de
            # demanda/costo, máximo de CDT — ver `guardar_proyecto`). No se
            # vuelven a sumar aquí para que el papel y la base no puedan
            # discrepar.
            #
            # La CDT no se suma —dos bombas no cargan una sobre la otra— así
            # que la celda dice de cuál es la que se publica.
            _cdt = [getattr(z["proyecto"], "cdt_m", None) for z in _zn]
            _cdt = [c for c in _cdt if c is not None]
            filas_cmp.append([
                "Total de la parcela",
                _num(getattr(_pr, "area_ha", None), 2, " ha"),
                _num(getattr(_pr, "deficit_m3_dia", None), 2, " m³/día"),
                (f"{max(_cdt):.2f} m (la mayor)" if _cdt else "Sin dato"),
                _mxn(getattr(_pr, "costo_total_mxn", None)),
            ])
            hist.append(_tabla(filas_cmp, [3.6, 3.3, 3.3, 3.0, 3.9],
                               {1: "RIGHT", 2: "RIGHT", 3: "RIGHT", 4: "RIGHT"},
                               filas_fuertes=[len(filas_cmp) - 1]))
            hist.append(Paragraph(
                "El total es la suma de las _zn, salvo la CDT: cada bomba "
                "vence su propia carga, así que ahí se publica la mayor de las "
                "dos, no el resultado de sumarlas.", est["nota"]))
            # El croquis: los pozos y sus tuberías sobre el trazo, coloreados
            # por zona. Es lo único del documento que enseña de un golpe QUÉ
            # riega cada bomba; los datos ya estaban y se descartaban.
            hist.append(Spacer(1, 10))
            croquis = _croquis_de_zonas(parcela, _zn, ANCHO_UTIL)
            if croquis is not None:
                hist.append(Paragraph("Dónde está cada pozo", est["seccion"]))
                hist.append(croquis)
                hist.append(Paragraph(
                    "Cada color es una zona: su pozo, su tubería y los mecates "
                    "que riega. Es un croquis para ubicarse, no un plano de "
                    "obra — las medidas buenas son las de las tablas.",
                    est["nota"]))
            for i, z in enumerate(_zn):
                # La marca va ANTES del salto para que el pie de la página que
                # se abre ya sepa de qué zona es: ReportLab dibuja el pie al
                # EMPEZAR la página, o sea antes de su contenido, así que una
                # marca puesta después del salto llegaría un pie tarde.
                hist.append(_MarcaZona(_zona_en_curso, z["numero"]))
                if i > 0:
                    hist.append(PageBreak())
                hist.append(Paragraph(
                    f"Zona {z['numero']} de {pozos_reales}", est["titulo"]))
                hist.append(Spacer(1, 6))
                # `referencias` NUNCA por zona: el precio congelado
                # (`precios_referencia`) se guarda por PROYECTO, no por zona
                # —ver `calculos/models.py`—, así que repetirlo bajo cada una
                # mostraría la misma tabla de precios para equipo distinto.
                #
                # Antes se colgaba de la ÚLTIMA zona, y ahí se leía como si
                # fuera solo de ella: una tabla de fuentes de precios dentro de
                # la sección "Zona 3" respaldando las bombas de las zonas 1 y 2,
                # que no aparecen listadas en ella. Ahora sale una vez, después
                # de todas, a nivel de parcela — que es lo que es.
                hist.extend(_secciones_del_sistema(
                    z["proyecto"], parcela, z["resultados"], z["candidatos"],
                    z.get("requisitos"), z.get("costo_estimado"),
                    z.get("costo_tipico"), est, referencias=None,
                    rotulo_zona=f"Zona {z['numero']} de {pozos_reales}",
                    primera_zona=(i == 0)))
        if referencias:
            hist.append(_MarcaZona(_zona_en_curso, None))
            hist.append(PageBreak())
            hist.extend(_seccion_referencias(referencias, est))


    # ── 6. Lo que este documento es, y lo que no ────────────────────────
    #
    # No es letra pequeña de trámite: son las tres cosas que un agricultor
    # tiene que saber antes de gastar su dinero, y las tres que protegen a
    # la dependencia. Van al final, completas, y en el mismo tono que el
    # resto — un aviso escrito para no entenderse no avisa de nada.
    hist.append(Spacer(1, 14))
    hist.append(KeepTogether([
        Paragraph("6. Antes de comprar, lea esto", est["seccion"]),
        Paragraph(
            "<b>Este documento no le dice qué comprar.</b> Le dice qué tiene "
            "que ser capaz de hacer su sistema, y qué equipos del catálogo "
            "cumplen con eso. No hay ninguno recomendado ni preferido, y no "
            "hay acuerdo con ningún fabricante ni con ninguna tienda.",
            est["cuerpo"]),
        Paragraph(
            "<b>Los datos de los equipos los publican sus fabricantes y "
            "vendedores.</b> Se recogen de forma automática y no se "
            "verifican uno por uno, así que puede haber errores en una "
            "ficha o un precio que ya cambió. Antes de comprar, confirme "
            "con el proveedor que el equipo hace lo que dice la tabla.",
            est["cuerpo"]),
        Paragraph(
            "<b>Instalar hay que instalarlo bien.</b> Este cálculo sirve "
            "para saber qué buscar y cuánto puede costar. La instalación "
            "eléctrica es otra cosa: la norma NOM-001-SEDE pide que la "
            "haga y la firme un profesional con cédula. Búsquelo antes de "
            "montar nada.",
            est["cuerpo"]),
        Spacer(1, 4),
        Paragraph(
            "Si encuentra un dato equivocado en este documento, repórtelo. "
            "Se corrige en el catálogo y deja de salir mal para todos.",
            est["nota"]),
    ]))

    # ── Anexo técnico ───────────────────────────────────────────────────
    #
    # Solo en el documento técnico. Hace que cada propuesta sea auditable
    # POR SÍ SOLA: las fórmulas con sus valores sustituidos, la cadena del
    # mes crítico y el ORIGEN de cada dato. Reconstruir esto a mano cuesta
    # días — se hizo una vez, para contrastar contra el estudio del CICY, y
    # esa es exactamente la razón de que ahora salga impreso.
    if tipo == "tecnico":
        cual_escenario = getattr(proyecto, "escenario", None) or "neutro"
        # ── El anexo, POR ZONA ──────────────────────────────────────────
        #
        # Estaba fuera del bucle de zonas y con el `proyecto` de parcela, o
        # sea el AGREGADO: con dos bombas el documento técnico enseñaba UN
        # solo cálculo, y no era el de ninguna de las dos — un déficit que
        # es la suma, una CDT que es el máximo, una potencia FV de una
        # bomba que no se puede comprar. Y el anexo se presenta como
        # reproducible con una calculadora, así que no cuadraba con nada.
        #
        # `_detalle_del_calculo` sobre el proxy de cada zona resuelve por su
        # `escenarios_calculados` (ver `tasks.py::_datos_de_zona`), que es
        # el detalle de ESA zona.
        if zonas:
            for z in zonas:
                hist.append(_MarcaZona(_zona_en_curso, z["numero"]))
                hist.append(PageBreak())
                hist.append(Paragraph(
                    f"Zona {z['numero']}: cómo salieron los números",
                    est["titulo"]))
                hist.append(Spacer(1, 6))
                detalle_z = _detalle_del_calculo(z["proyecto"], cual_escenario)
                if detalle_z:
                    hist.extend(_anexo_tecnico(detalle_z, est))
                    hist.append(PageBreak())
                    hist.extend(_memoria_de_calculo(detalle_z, est))
                else:
                    hist.append(Paragraph(
                        "Esta zona no guardó el detalle de su cálculo, así "
                        "que su anexo no se puede reconstruir sin volver a "
                        "dimensionar la parcela.", est["cuerpo"]))
            # Y nada de anexo "de la parcela": el agregado no es un sistema
            # que se pueda auditar paso a paso.
            detalle = None
        else:
            detalle = _detalle_del_calculo(proyecto, cual_escenario)
            hist.append(PageBreak())
        if detalle:
            hist.extend(_anexo_tecnico(detalle, est))
            # La memoria completa: las doce iteraciones y cada fórmula con
            # sus valores sustituidos. Sale del MISMO módulo que alimenta
            # la pantalla de detalle (`calculos/memoria.py`), para que el
            # papel y la aplicación no puedan decir cosas distintas del
            # mismo cálculo.
            hist.append(PageBreak())
            hist.extend(_memoria_de_calculo(detalle, est))
        elif not zonas:
            # Propuestas anteriores a que se guardara el dict completo. Se
            # dice en el documento en vez de inventar el anexo con números
            # recalculados hoy, que no serían los de este documento.
            hist.append(Paragraph(
                "Anexo técnico: cómo salieron los números", est["seccion"]))
            hist.append(Paragraph(
                "Esta propuesta se calculó antes de que el sistema guardara "
                "el detalle del cálculo, así que el anexo no se puede "
                "reconstruir sin recalcularla — y recalcularla hoy daría "
                "otros números, no los de este documento. Vuelva a "
                "dimensionar la parcela para obtener una propuesta con "
                "anexo técnico.",
                est["cuerpo"]))

    def _pie(canvas, documento):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(GRIS)
        canvas.drawString(2 * cm, 1.1 * cm,
                          f"SIMDES     Proyecto {proyecto.id}     {proyecto.uuid}")
        # ── Qué zona es esta página ─────────────────────────────────────
        #
        # En un documento de tres zonas, cada una con unas seis páginas,
        # una hoja suelta era imposible de ubicar: los encabezados 1-6 se
        # reinician en cada zona y el pie no decía nada. Con esto, una
        # página impresa y caída de la carpeta se vuelve a su sitio.
        #
        # `zona_numero` es el documento SEPARADO (una zona, constante);
        # `_zona_en_curso` es el combinado, que va cambiando.
        cual = zona_numero if zona_numero is not None else _zona_en_curso["actual"]
        if cual is not None:
            total = zonas_totales or (len(zonas) if zonas else None)
            canvas.drawCentredString(
                letter[0] / 2, 1.1 * cm,
                f"Zona {cual}" + (f" de {total}" if total else ""))
        canvas.drawRightString(letter[0] - 2 * cm, 1.1 * cm,
                               f"Página {documento.page}")
        canvas.restoreState()

    doc.build(hist, onFirstPage=_pie, onLaterPages=_pie)
    return buffer.getvalue()


def escribir(proyecto, contenido: bytes, zona: int | None = None) -> tuple[Path, str]:
    """Guarda el PDF y devuelve (ruta, sha256).

    El nombre lleva el UUID del proyecto y la marca de tiempo: así dos
    generaciones del mismo proyecto no se pisan y queda el histórico. Un
    nombre fijo por proyecto haría que regenerar destruyera el documento
    que quizá ya se le entregó a alguien.

    `zona` — "separar por zona" (ver `tasks.py::_generar_reporte`): este
    archivo es de UNA sola zona, y el nombre lo dice (`...-zona2-...pdf`).
    `None` (por omisión) es el documento de siempre: toda la parcela, o el
    combinado con todas las zonas adentro.
    """
    DIRECTORIO.mkdir(parents=True, exist_ok=True)
    sello = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    # Con QUÉ SUPUESTOS, en el propio nombre del archivo. Se puede pedir el
    # documento prudente y el optimista de la misma parcela, y descargados
    # los dos quedaban como `propuesta-<uuid>-<fecha>.pdf` y
    # `propuesta-<uuid>-<otra fecha>.pdf`: dos archivos que solo se
    # distinguen por la hora. Hay que abrirlos para saber cuál es cuál, y en
    # una carpeta de descargas eso no se hace.
    #
    # En palabras y no con la clave interna ('neutro'/'estudio'), que no
    # dicen nada fuera del código.
    cual = {"neutro": "prudente", "estudio": "optimista"}.get(
        getattr(proyecto, "escenario", None) or "neutro", "")
    sufijo = f"-{cual}" if cual else ""
    sufijo += f"-zona{zona}" if zona is not None else ""
    ruta = DIRECTORIO / f"propuesta{sufijo}-{proyecto.uuid}-{sello}.pdf"
    ruta.write_bytes(contenido)
    return ruta, hashlib.sha256(contenido).hexdigest()
