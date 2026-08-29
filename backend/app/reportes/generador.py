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
    n_paneles = proyecto.num_paneles or 1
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
            etiqueta_emisor = f"un aspersor cada {float(r_['marco_m']):.1f} m"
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
_CONCEPTOS_COSTO = [
    ("bomba_mxn", "Bomba", "La que sube el agua del pozo"),
    ("paneles_mxn", "Paneles solares", "Todos los del arreglo, no uno"),
    ("controlador_mxn", "Controlador", "Gobierna la bomba con la luz que hay"),
    ("tuberia_mxn", "Tubería de conducción",
     "Del pozo hasta la parcela"),
    ("distribucion_mxn", "Emisores de riego",
     "Aspersores o cinta de goteo, y lo que los reparte"),
    ("montaje_mxn", "Estructura de los paneles",
     "El riel que los sostiene, para que no queden en el suelo"),
]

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


def construir_pdf(proyecto, resultados, candidatos: dict, marcados: dict | None = None,
                  donde_comprar: list | None = None) -> bytes:
    """Arma el documento en memoria y devuelve los bytes.

    En memoria y no a disco directamente para poder calcular el hash del
    contenido ANTES de escribirlo: así el archivo y la fila de la base
    nunca discrepan (si el hash se calculara releyendo el archivo, un fallo
    entre escribir y leer dejaría una fila apuntando a algo distinto).
    """
    est = _estilos()
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=letter,
        leftMargin=MARGEN, rightMargin=MARGEN,
        topMargin=1.8 * cm, bottomMargin=1.8 * cm,
        title=f"Propuesta de dimensionamiento: {proyecto.nombre_proyecto or proyecto.id}",
        author="SIMDES",
    )
    hist = []

    parcela = proyecto.parcela
    # Membrete con el logo. Va en una tabla de una fila y no como imagen suelta
    # para que el logo y el título compartan línea base y el bloque se mueva
    # como una pieza si algún día cambia el margen.
    if LOGO.exists():
        marca = Image(str(LOGO), width=2.2 * cm, height=2.2 * cm, kind="proportional")
        hist.append(Table(
            [[marca, Paragraph("Propuesta de sistema de riego solar", est["titulo"])]],
            colWidths=[2.6 * cm, ANCHO_UTIL - 2.6 * cm],
            style=TableStyle([
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (0, 0), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
            ]),
        ))
    else:
        hist.append(Paragraph("Propuesta de sistema de riego solar", est["titulo"]))
    hist.append(Paragraph(
        f"{proyecto.nombre_proyecto or 'Proyecto ' + str(proyecto.id)}, "
        f"generada el {datetime.now(timezone.utc).astimezone().strftime('%d/%m/%Y')}",
        est["subtitulo"]))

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

    # ── 1. La parcela ───────────────────────────────────────────────────
    hist.append(Paragraph("1. Parcela", est["seccion"]))
    hist.append(_tabla([
        ["Concepto", "Valor"],
        ["Parcela", parcela.nombre if parcela else "Sin dato"],
        ["Superficie", _num(proyecto.area_ha, 2, " ha")],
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
        ["Número de paneles", str(proyecto.num_paneles or "Sin dato"),
         "Con el panel de referencia del catálogo"],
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
        filas_esc = [["Supuestos", "Potencia", "Paneles", "Costo"]]
        filas_esc.append([
            _NOMBRE_ESCENARIO.get(proyecto.escenario, proyecto.escenario),
            _num(proyecto.potencia_fv_kwp, 3, " kWp"),
            str(proyecto.num_paneles or "No sale"),
            _mxn(proyecto.costo_total_mxn),
        ])
        comp = getattr(proyecto, "comparacion", None) or {}
        if comp.get("escenario"):
            filas_esc.append([
                _NOMBRE_ESCENARIO.get(comp["escenario"], comp["escenario"]),
                _num(comp.get("potencia_fv_kwp"), 3, " kWp"),
                str(comp.get("num_paneles") or "No sale"),
                _mxn(comp.get("costo_total_mxn")),
            ])
        hist.append(_tabla(filas_esc, [6.5, 3.4, 2.6, 4.0],
                           {1: "RIGHT", 2: "RIGHT", 3: "RIGHT"},
                           filas_fuertes=[1]))
        hist.append(Paragraph(
            "El renglón en negrita es el de este documento. "
            + _EXPLICA_ESCENARIO.get(proyecto.escenario, ""), est["nota"]))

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
    hist.append(Paragraph("4. Equipo que cumple los requisitos", est["seccion"]))
    hist.append(Paragraph(
        "<b>Esto es una lista de opciones, no una recomendación de compra.</b> "
        "Todo el equipo listado cumple con lo que la parcela necesita según el "
        "cálculo anterior. El que lleva <b>►</b> es el que usa el costo de la "
        "sección 5: el más barato que cumple. Los demás son alternativas. Su "
        "precio NO es el de su sistema, es lo que costaría cambiarlo por ese. "
        "El precio y la disponibilidad cambian, y la elección depende de a qué "
        "proveedor tenga acceso cada quien.", est["cuerpo"]))
    hist.append(Spacer(1, 8))

    etiquetas = {
        "bombas": ("4.1 Bombas", ["Marca", "Modelo", "Tipo", "Caudal máx.", "Carga máx.", "Precio"]),
        "paneles": ("4.2 Paneles", ["Marca", "Modelo", "Potencia", "Celda", "Eficiencia", "Precio"]),
        # Voltaje de entrada y salida y no potencia/corriente: la potencia
        # solo la traen 6 de los 11 controladores del catálogo y la
        # corriente 4, así que esas dos columnas salían casi vacías. El
        # voltaje lo tienen los 11 — y además es lo que de verdad define a
        # un controlador solar: tiene que casar con el arreglo por un lado
        # y con la bomba por el otro.
        "controladores": ("4.3 Controladores", ["Marca", "Modelo", "Tipo", "Entrada", "Salida", "Precio"]),
    }
    for clave, (titulo, cabecera) in etiquetas.items():
        filas_datos = candidatos.get(clave) or []
        bloque = [Paragraph(titulo, est["seccion"])]
        if not filas_datos:
            bloque.append(Paragraph(
                "No hay equipo en el catálogo que cumpla con estos requisitos. "
                "Consulte con el técnico antes de comprar.", est["nota"]))
        else:
            bloque.append(_tabla([cabecera] + filas_datos,
                                 [2.6, 4.2, 2.4, 2.2, 2.2, 2.9],
                                 {5: "RIGHT"},
                                 filas_fuertes=(marcados or {}).get(clave, ())))
        hist.append(KeepTogether(bloque))

    # ── 4.4 Dónde comprarlo ─────────────────────────────────────────────
    #
    # El documento decía QUÉ comprar y CUÁNTO cuesta, y no DÓNDE. Con eso
    # el agricultor se queda con una cifra y ningún siguiente paso, que es
    # justo lo que este documento existe para darle.
    if donde_comprar:
        hist.append(KeepTogether([
            Paragraph("4.4 Dónde comprarlo", est["seccion"]),
            Paragraph(
                "Tiendas donde consta que se consigue cada pieza de las "
                "elegidas. No son recomendaciones ni hay acuerdo con "
                "ninguna: es dónde se encontró el equipo al armar el "
                "catálogo, para que usted no tenga que buscarlo.",
                est["cuerpo"]),
            Spacer(1, 4),
            _tabla([["Pieza", "Tienda", "Precio en tienda", "Cómo llegar"]]
                   + donde_comprar,
                   [2.6, 3.4, 2.4, 8.1], {2: "RIGHT"}),
            Spacer(1, 6),
            # La distinción que faltaba, y que hacía dudar del cálculo
            # entero: «si esta tienda no tiene precio, ¿de dónde salieron
            # los $4,500 del controlador?».
            Paragraph(
                "<b>El precio de esta tabla es el de la tienda; el del costo "
                "de arriba es el del catálogo.</b> Donde dice Sin dato es que "
                "esa tienda no lo publica en línea y hay que preguntarlo, no "
                "que el equipo no tenga precio: el que se usó para calcular "
                "está en la sección 4, junto a cada equipo. Precios y "
                "existencias del día del cálculo: cambian, y una tienda puede "
                "quedarse sin el equipo. Confírmelo antes de ir.",
                est["nota"]),
        ]))

    # ── 5. Costo ────────────────────────────────────────────────────────
    hist.append(Paragraph("5. Costo estimado", est["seccion"]))

    # ── El DESGLOSE, no solo el total ───────────────────────────────────
    #
    # Enseñaba una cifra sola —"Costo total estimado $21,033.94"— y debajo
    # una nota que decía que ese monto NO incluía tubería ni estructura de
    # montaje. Era FALSO: los $21,033.94 llevan dentro $720.60 de
    # conducción, $4,720 de aspersores y cinta, y $2,800 de riel. El
    # documento se contradecía a sí mismo y hacía pensar que faltaban
    # miles por gastar.
    #
    # Con el desglose delante, cada renglón se puede contrastar con la
    # sección 4 y la suma deja de ser un acto de fe.
    costos = getattr(proyecto, "costos", None) or {}
    if costos:
        filas_costo = [["Concepto", "Qué es", "Monto"]]
        for clave, etiqueta, explica in _CONCEPTOS_COSTO:
            if costos.get(clave) is None:
                continue
            filas_costo.append([etiqueta, explica, _mxn(costos[clave])])
        filas_costo.append(["Total estimado del sistema", "",
                            _mxn(costos.get("total_mxn", proyecto.costo_total_mxn))])
        hist.append(_tabla(filas_costo, [4.2, 8.0, 3.0], {2: "RIGHT"},
                           filas_fuertes=[len(filas_costo) - 1]))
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

        if proyecto.num_paneles:
            filas_mat.append([
                "Paneles solares",
                f"{proyecto.num_paneles} piezas",
                f"Los que hacen falta para juntar "
                f"{_num(proyecto.potencia_fv_kwp, 3, ' kWp')} con el modelo elegido",
            ])

        estr = mat.get("estructura") or {}
        if estr.get("metros"):
            filas_mat.append([
                "Riel de montaje",
                _num(estr["metros"], 1, " m"),
                f"Dos rieles por fila a lo ancho de cada panel"
                + (f", {_num(estr.get('area_m2'), 2, ' m²')} de arreglo"
                   if estr.get("area_m2") else ""),
            ])

        cond = mat.get("conduccion") or {}
        if cond.get("metros"):
            filas_mat.append([
                "Tubería de conducción",
                _num(cond["metros"], 1, " m"),
                f"Del pozo a la parcela, diámetro "
                f"{_num(cond.get('diametro_mm'), 1, ' mm')} para que el agua "
                f"no vaya demasiado rápido",
            ])

        for r_ in mat.get("riego") or []:
            if r_.get("piezas"):
                filas_mat.append([
                    f"Aspersores",
                    f"{r_['piezas']} piezas",
                    f"Uno cada {_num(r_.get('marco_m'), 2, ' m')} en cuadro, "
                    f"para que los círculos se encimen y no queden secos",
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
                # El dibujo ANTES de la tabla: enseña cómo encajan las
                # piezas, y con eso la tabla de cantidades ya se lee sabiendo
                # de qué habla. Al revés hay que leer los números a ciegas y
                # después buscarles sitio.
                _diagrama_sistema(proyecto, mat, ANCHO_UTIL),
                Spacer(1, 6),
                _tabla(filas_mat, [3.6, 2.6, 8.9]),
            ]))

    hist.append(Spacer(1, 6))
    hist.append(Paragraph(
        "El monto sale de los precios registrados en el catálogo el día del "
        "cálculo. <b>Sí incluye</b> los materiales de arriba, incluidas la "
        "tubería de conducción, los emisores de riego y la estructura de los "
        "paneles. <b>No incluye</b> mano de obra, la perforación o limpieza "
        "del pozo, cableado eléctrico, cercado ni flete. Los precios de "
        "tienda cambian: confírmelos antes de comprar.", est["nota"]))

    def _pie(canvas, documento):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(GRIS)
        canvas.drawString(2 * cm, 1.1 * cm,
                          f"SIMDES     Proyecto {proyecto.id}     {proyecto.uuid}")
        canvas.drawRightString(letter[0] - 2 * cm, 1.1 * cm,
                               f"Página {documento.page}")
        canvas.restoreState()

    doc.build(hist, onFirstPage=_pie, onLaterPages=_pie)
    return buffer.getvalue()


def escribir(proyecto, contenido: bytes) -> tuple[Path, str]:
    """Guarda el PDF y devuelve (ruta, sha256).

    El nombre lleva el UUID del proyecto y la marca de tiempo: así dos
    generaciones del mismo proyecto no se pisan y queda el histórico. Un
    nombre fijo por proyecto haría que regenerar destruyera el documento
    que quizá ya se le entregó a alguien.
    """
    DIRECTORIO.mkdir(parents=True, exist_ok=True)
    sello = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    ruta = DIRECTORIO / f"propuesta-{proyecto.uuid}-{sello}.pdf"
    ruta.write_bytes(contenido)
    return ruta, hashlib.sha256(contenido).hexdigest()
