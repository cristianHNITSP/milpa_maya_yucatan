"""Lee especificaciones NUMÉRICAS/categóricas del texto de una página o de
una ficha técnica — las que de verdad usa el motor de dimensionamiento
(app/calculos), no cualquier dato del producto. Un `producto_relacionado_id`
sin esto solo servía para sugerir un link; con esto llega con los campos
que el técnico va a ver YA rellenos en el formulario de revisión (ver
CandidatosPanel.jsx del frontend, que mezcla `specs_detectadas` sobre el
producto real).

Por qué regex y no una librería de NLP/extracción: las fichas no tienen un
formato común entre fabricantes — a veces es una tabla, a veces texto
corrido, a veces un PDF escaneado sin texto seleccionable (`pypdf` no saca
nada de esos, y aquí tampoco). Regex ANCLADO a la palabra que nombra el
dato (no "cualquier número seguido de m") es deliberadamente conservador:
es preferible NO extraer un campo a extraer el número equivocado — el
técnico revisa lo que SÍ se encontró, no puede revisar lo que no se buscó.

Nada de esto se aplica solo — todo llega a `ProductoCandidato.specs_detectadas`
como SUGERENCIA, y solo cuenta como dato de catálogo cuando el técnico lo
aprueba (ver app/catalogo/routes.py::aprobar_candidato).
"""
from __future__ import annotations

import re

from celery.exceptions import SoftTimeLimitExceeded

from app.scraping.diccionario import CATEGORIAS, campo_de, medir, medir_rango
from app.scraping.dimensiones_tubo import diametro_interior_mm, normalizar_clase
from app.scraping.unidades import limpiar, medida, primera_medida

# Ventana de caracteres entre la palabra-etiqueta y el número — bastante
# para "Carga dinámica total (CDT): 60 m" pero no tanto como para cruzar a
# otra oración y agarrar el número de otra especificación.
_VENTANA = 25


def _num(patron_etiqueta: str, patron_unidad: str, texto: str) -> float | None:
    # `(?:...)` alrededor de CADA pedazo — sin esto, un `|` dentro de
    # `patron_etiqueta` (p. ej. "potencia|hp") se escapaba de su propio
    # ancla y alteraba el patrón completo: "potencia|hp.{0,25}?(\d+)hp"
    # se leía como "(potencia) O (hp seguido de...)", no como "(potencia
    # O hp) seguido de...". Comprobado en vivo: por eso `carga_max_m` y
    # `potencia_hp` no se reconocían aunque el texto los tuviera.
    m = re.search(
        rf"(?:{patron_etiqueta}).{{0,{_VENTANA}}}?(\d+(?:[.,]\d+)?)\s*(?:{patron_unidad})",
        texto, re.I,
    )
    if not m:
        return None
    # "1.500 m" en una tienda española son mil quinientos metros, no 1.5:
    # la misma lectura de cifras que los precios.
    from app.scraping.extractor import a_numero
    return a_numero(m.group(1), humano=True)


def _texto(patron_etiqueta: str, patron_valor: str, texto: str) -> str | None:
    m = re.search(rf"(?:{patron_etiqueta}).{{0,{_VENTANA}}}?({patron_valor})", texto, re.I)
    return m.group(1).strip() if m else None


def _primero_que_aparezca(texto: str, opciones: dict[str, list[str]]) -> str | None:
    """De un diccionario {valor_de_catalogo: [palabras que lo delatan]},
    la primera que aparece en el texto — en el ORDEN del diccionario, no
    en el orden en que aparecen: así una etiqueta más específica
    ("centrífuga sumergible") puede ganarle a una más genérica si se
    declara primero. Sin acentos ni mayúsculas, en cualquier idioma."""
    t = limpiar(texto)
    for valor, señas in opciones.items():
        for s in señas:
            f = limpiar(s)
            if not f.strip():
                continue
            previo = r"(?<![a-z0-9])" if f[0].isascii() and f[0].isalnum() else ""
            cierre = r"(?![a-z0-9])" if f[-1].isascii() and f[-1].isalnum() else ""
            if re.search(previo + re.escape(f) + cierre, t):
                return valor
    return None


def _fraccion_a_float(texto: str) -> float | None:
    """'1 1/4' o '3/4' → 1.25 / 0.75. Así se anuncian los diámetros de
    tubería, casi nunca como decimal."""
    texto = texto.strip()
    m = re.fullmatch(r"(\d+)\s+(\d+)/(\d+)", texto)
    if m:
        entero, num, den = map(int, m.groups())
        return entero + num / den
    m = re.fullmatch(r"(\d+)/(\d+)", texto)
    if m:
        num, den = map(int, m.groups())
        return num / den
    try:
        return float(texto.replace(",", "."))
    except ValueError:
        return None


# Todo lo que se sabe leer de cada campo (magnitud, unidad, etiquetas en
# varios idiomas, límites) vive en `diccionario.py`; aquí solo se recorre.

def _med(t, tipo, campo, aprendidas, **kw):
    return medir(t, tipo, campo, aprendidas, **kw)


_TIPOS_BOMBA = CATEGORIAS[("bomba", "tipo_bomba")]["valores"]
_TIPOS_CONTROLADOR = CATEGORIAS[("controlador", "tipo")]["valores"]
_VOLTAJES_DE_MOTOR = {110, 115, 127, 220, 230, 380, 400, 440, 460}


# El tipo de corriente: CD, CC y DC son directa; CA y AC, alterna («VCD» de México, «V CC» de España).
_CORRIENTE = {"dc": "DC", "cd": "DC", "cc": "DC", "ac": "AC", "ca": "AC"}
_NUM_V = r"(\d+(?:[.,]\d+)?)"
# Palabras que dicen el tipo ANTES de la cifra. «corriente continua» NO está: en las fichas Lorentz en español
# traduce «max. continuous current» (corriente sostenida, en amperes), no que la bomba sea de corriente directa.
_TIPO_POR_PALABRA = (
    (r"corriente\s+directa|voltaje\s+cd|tension\s+cd|gleichstrom|直流\S*", "DC"),
    (r"corriente\s+alterna|voltaje\s+ca|wechselstrom|交流\S*", "AC"),
)


def _alimentacion(texto: str) -> str | None:
    """«110 VDC», «(60 - 380) VCD», «48 V CC», «Gleichstrom 24 V». Sin tipo de corriente no hay dato."""
    # Valores con rango («30-300 V DC»): vale el máximo, que es el que dimensiona el controlador.
    m = re.search(rf"{_NUM_V}\s*\)?\s*(?:v|volts?|voltios?)\s*(dc|ac|cd|ca|cc)\b", texto, re.I)
    if m:
        return f"{m.group(1)} V{_CORRIENTE[m.group(2).lower()]}"
    m = re.search(rf"(?:rated\s*)?voltage\s*(dc|ac)\s*:?\s*[\d.,]+\s*-?\s*{_NUM_V}\s*v\b", texto, re.I)
    if m:
        return f"{m.group(2)} V{m.group(1).upper()}"
    t = limpiar(texto)
    for palabra, tipo in _TIPO_POR_PALABRA:
        m = re.search(rf"(?:{palabra})[^\d]{{0,15}}(?:\d+(?:[.,]\d+)?\s*[-–]\s*)?{_NUM_V}\s*v\b", t) \
            or re.search(rf"(?:{palabra})[^\d]{{0,15}}(?:\d+(?:[.,]\d+)?\s*[-–]\s*)?{_NUM_V}\s*v\b", texto)
        if m:
            return f"{m.group(1)} V{tipo}"
    return None


def _specs_bomba(texto: str, aprendidas=None) -> dict:
    # Bilingüe a propósito (y ahora más idiomas): muchas fichas de
    # fabricante (Grundfos, Franklin, genéricos chinos) están en inglés —
    # comprobado en vivo con una ficha real de Grundfos que no traía NI UNA
    # palabra en español y antes se leía como "sin specs" por completo.
    specs = {}
    t = limpiar(texto)
    tipo_bomba = _primero_que_aparezca(texto, _TIPOS_BOMBA)
    if tipo_bomba:
        specs["tipo_bomba"] = tipo_bomba
    for campo in ("potencia_hp", "carga_max_m", "caudal_max_m3h", "profundidad_max_m", "diametro_descarga_pulg"):
        valor = _med(t, "bomba", campo, aprendidas)
        if valor is not None:
            specs[campo] = valor
    # Voltaje: se busca en los DOS órdenes ("110 VDC" y "rated voltage dc:
    # 30-300 V") — una ficha de fabricante casi siempre pone la etiqueta
    # ANTES del número ("Rated voltage dc: 30-300 V"), justo al revés del
    # "110 VDC" que sí es común en una tienda. Sin el segundo orden, la
    # ficha de Grundfos (real, comprobada en vivo) no daba alimentación
    # aunque el dato SÍ estaba ahí.
    alimentacion = _alimentacion(texto)
    if alimentacion:
        specs["alimentacion"] = alimentacion
    return specs


def _specs_panel(texto: str, aprendidas=None) -> dict:
    specs = {}
    t = limpiar(texto)
    # Potencia: con etiqueta ("Pmax: 0.55 kW", "Maximum power 550 Wp") y, si
    # no, la primera cifra en W/Wp del texto ("Panel 550W").
    potencia = _med(t, "panel_solar", "potencia_w", aprendidas)
    if potencia is not None:
        specs["potencia_w"] = int(potencia)
    for campo in ("voltaje_mpp_v", "corriente_mpp_a", "voltaje_oc_v", "corriente_sc_a", "eficiencia_pct"):
        valor = _med(t, "panel_solar", campo, aprendidas)
        if valor is not None:
            specs[campo] = valor
    return specs


def _specs_controlador(texto: str, aprendidas=None) -> dict:
    specs = {}
    t = limpiar(texto)
    tipo = _primero_que_aparezca(texto, _TIPOS_CONTROLADOR)
    if tipo:
        specs["tipo"] = tipo
    # Potencia máxima en W: con etiqueta o la primera cifra en W, kW, HP o CV.
    potencia = _med(t, "controlador", "potencia_max_w", aprendidas)
    if potencia is not None:
        specs["potencia_max_w"] = int(potencia)
    entrada = _texto(
        r"entrada|input\s*voltage|voltage\s*range\s*\(?input\)?|tens[aã]o\s*de\s*entrada|dc\s*input|pv\s*input",
        r"\d+(?:\.\d+)?\s*-\s*\d+\s*v\s*(?:dc|cd|cc)?|\d+(?:\.\d+)?\s*v\s*(?:dc|cd|cc)",
        texto,
    )
    if entrada:
        specs["voltaje_entrada_v"] = entrada
    else:  # la ventana MPPT con las palabras del glosario («MPPT voltage range», «MPPT-Bereich»…)
        rango = medir_rango(t, "controlador", "voltaje_entrada_v", aprendidas)
        if rango:
            specs["voltaje_entrada_v"] = f"{rango[0]:g}-{rango[1]:g} V" if rango[0] != rango[1] else f"{rango[1]:g} V"
    salida = _texto(
        r"salida|output\s*voltage|tens[aã]o\s*de\s*sa[ií]da|ac\s*output",
        r"\d+(?:\.\d+)?\s*v\s*(?:ac|ca)(?:\s*3\s*[φf]|\s*trif[aá]sic\w*|\s*monof[aá]sic\w*|\s*3\s*phase|\s*single\s*phase)?",
        texto,
    )
    if salida:
        specs["voltaje_salida_v"] = salida
    else:
        # «Voltaje: 230 V» a secas (autosolar.es): en un controlador de bombeo
        # es el voltaje del MOTOR que mueve, o sea la salida. Nunca la entrada:
        # esa es la ventana CD de los paneles y el selector la cruza con su Voc.
        m = re.search(r"(?:voltaje|tension|voltage)\s*(?:nominal)?\s*:?\s*(\d{3})\s*v(?:ac|ca)?(?![a-z0-9])", t)
        if m and int(m.group(1)) in _VOLTAJES_DE_MOTOR:
            specs["voltaje_salida_v"] = f"{m.group(1)} VAC"
    # Fases del motor, solo si la página nombra UNA («para bombas mono y
    # trifásicas» no dice cuál). Mismo formato que el catálogo: "1" o "3".
    fases = {f for f, p in (("3", r"trifasic|3\s*phase|three\s*phase"),
                             ("1", r"monofasic|single\s*phase"))
             if re.search(p, t)}
    if len(fases) == 1:
        specs["fases"] = fases.pop()
    return specs


_MATERIALES_TUBERIA = CATEGORIAS[("tuberia", "material")]["valores"]


# Cómo se anuncia el precio de una tubería/manguera/cinta — casi nunca
# como el producto ENTERO. `catalogo.tuberia.precio_mxn` es explícitamente
# "del tramo/rollo completo, no del metro" (ver CAMPOS_TUBERIA en el
# frontend y el comentario junto a `longitud_tramo_m` en el modelo) — pero
# una tienda de manguera/riego casi siempre publica "$X.XX/m" o "$X el
# metro", NUNCA el rollo completo. Confundir las dos unidades no es un
# error de redondeo: un rollo de 100 m a precio "por metro" sale ~100
# veces más barato de lo que de verdad cuesta, y ESE número terminaría
# siendo "el precio" del producto en todo el catálogo
# (`_sincronizar_precio` en catalogo/routes.py toma el mínimo de los
# enlaces tal cual, sin saber de esta unidad).
_FRASES_PRECIO_POR_METRO = (
    r"por\s*metro", r"/\s*m\b", r"\bel\s*metro\b", r"m\.?\s*l\.?\b",
    r"per\s*meter", r"/\s*meter\b", r"metro\s*lineal",
)


# Un rollo cuesta, como poco, unos centavos por metro. Un "precio" menor a
# esto por cada metro del rollo no es el rollo: es el metro. Es la seña para
# las tiendas que ponen "0,24 €" a secas y dicen "rollos de 500 metros" en
# otra parte de la página (agrogomasonline.com).
# ponytail: umbral fijo en la moneda de la tienda; afinar si aparece un rollo
# barato de verdad bajo ese piso.
_PRECIO_MINIMO_POR_METRO = 0.02


def _precio_es_por_metro(texto: str, precio: float | None, tramo: float | None = None) -> bool:
    """¿El precio que se leyó de la página está anunciado POR METRO, no
    por tramo/rollo? Dos señas: la frase cerca del número mismo (una
    ventana corta — la etiqueta "por metro" en cualquier otra parte de la
    página no dice nada de ESTE precio en particular) o, si se conoce el
    largo del rollo, un precio imposible de bajo para el rollo entero."""
    if precio is None:
        return False
    if tramo and precio < tramo * _PRECIO_MINIMO_POR_METRO:
        return True
    # El número como lo escriba la tienda: "0.24" o "0,24".
    for numero in {f"{precio:g}", f"{precio:g}".replace(".", ","),
                   f"{precio:.2f}", f"{precio:.2f}".replace(".", ",")}:
        for m in re.finditer(re.escape(numero), texto):
            alrededor = texto[max(0, m.start() - 15):m.end() + 15]
            if any(re.search(f, alrededor, re.I) for f in _FRASES_PRECIO_POR_METRO):
                return True
    return False


# ── Presión de operación de un emisor, de su ficha ───────────────────────
#
# Lo que la tarea de descubrimiento (`descubrir_productos_candidatos` →
# `extraer_specs`) tiene que sacar de la página de un gotero o aspersor
# para que el candidato llegue con el dato que fija la bomba. Sin esto un
# emisor aprobado desde un candidato nacía sin presión y el dimensionador
# lo apartaba.
#
# Se admite en psi, bar, kPa, MPa, atm, kg/cm2 o m.c.a. (ver
# `unidades.py`) y se devuelve en METROS de columna de agua. Con un RANGO
# ("30 a 90 psi", "0.7-1.0 bar") se toma el MÍNIMO: es el punto de operación
# válido de menor energía, el que conviene a una bomba solar, y el mismo
# criterio con que se cargaron los Truper (scripts/catalogo_investigacion.py).
# Si la ficha dice "nominal", manda esa. Fuera de 0.1 a 200 m.c.a. no es una
# presión de operación: es la máxima de una tubería o un número suelto.

def presion_operacion_de_texto(texto: str, aprendidas=None) -> float | None:
    return medir(texto, "tuberia", "presion_operacion_m", aprendidas)


_UNIDAD_METROS = r"m\b|mts?\b|metros?\b"
_CON_EMISOR = re.compile(r"gotero|goteo|emisor|drip|l\s*/\s*h|litros?\s*(?:/|por)\s*hora", re.I)
_SEP_CON_UNIDAD = re.compile(
    r"(?:\ba\b|cada|separaci[oó]n(?:\s+entre\s+(?:goteros|emisores))?|espaciad[oa]s?\s+a"
    r"|distancia\s+entre\s+(?:goteros|emisores)|spacing)[\s:]*(\d+(?:[.,]\d+)?)\s*(cm|m)(?![a-z])",
    re.I,
)
# "2,2 l/h a 75": el caudal del gotero y, tras la "a", la separación sin
# unidad. Hasta 4 se lee en metros ("a 1,00"), de 5 en adelante en cm.
_SEP_SIN_UNIDAD = re.compile(r"l\s*/\s*h\s+a\s+(\d+(?:[.,]\d+)?)(?![\d.,]|\s*(?:mm|cm|mts?|m\b|l\b|lts?|litros))", re.I)


def _separacion_emisores_m(texto: str) -> float | None:
    if not _CON_EMISOR.search(texto):
        return None
    m = _SEP_CON_UNIDAD.search(texto)
    if m:
        valor = float(m.group(1).replace(",", "."))
        metros = valor / 100 if m.group(2).lower() == "cm" else valor
    else:
        m = _SEP_SIN_UNIDAD.search(texto)
        if not m:
            return None
        valor = float(m.group(1).replace(",", "."))
        metros = valor / 100 if valor >= 5 else valor
    return round(metros, 3) if 0.05 <= metros <= 5 else None


# «Poliducto» en México es la manguera negra de riego, pero Truper vende «Poliducto rígido liso para instalaciones
# eléctricas» (naranja, para cableado): no es riego (NOTAS del glosario).
_ELECTRICO = re.compile(r"el[eé]ctric|conduit|naranja|corrugad|cableado|condumex", re.I)


def _material(texto: str) -> str | None:
    material = _primero_que_aparezca(texto, _MATERIALES_TUBERIA)
    if material == "poliducto" and _ELECTRICO.search(texto):
        return None
    return material


def material_de_tuberia(nombre: str | None) -> str | None:
    """El material que dice el NOMBRE del producto. Manda sobre el que se
    lee en la página entera, cuyos menús y "productos relacionados" hablan
    de aspersores aunque la ficha sea de una cinta."""
    return _material(nombre) if nombre else None


def _diametros(t: str, aprendidas=None) -> dict:
    """Diámetro nominal en pulgadas y en mm, de donde lo escriba la ficha:
    1 1/2", 1-1/2 in, 2 pulgadas, 16mm, Ø 16, ⌀20 mm, DN50, diámetro 1.6 cm."""
    specs = {}
    pulgadas = primera_medida(t, "pulgadas", "pulg", decimales=3)
    if pulgadas is not None:
        specs["diametro_nominal_pulg"] = pulgadas
    mm = _med(t, "tuberia", "diametro_nominal_mm", aprendidas)
    if mm is None:
        # Ø/DN sin unidad: "Ø 16", "DN50" son milímetros por definición.
        sin_unidad = re.search(r"(?:\u00f8|\u2300|\bdn)\s*[:=]?\s*(\d{1,3})(?![\d.,]|\s*(?:\"|pulg|in\b|cm))", t)
        mm = float(sin_unidad.group(1)) if sin_unidad else None
    if mm is None:
        # "16mm": entero y suelto; "0,20 mm" es un espesor.
        en_mm = re.search(r"(?<![\d.,])(\d{1,3})\s*mm\b", t)
        mm = float(en_mm.group(1)) if en_mm else None
    if mm is not None and 8 <= mm <= 400:
        specs["diametro_nominal_mm"] = mm
    return specs


def _interior_de_tabla(specs: dict, t: str, material: str | None, aprendidas=None) -> None:
    """`diametro_interior_mm`: el que la página escribe, y si no, el de la tabla oficial del fabricante
    (dimensiones_tubo.py) para PVC y PEAD con nominal y clase reconocibles. Sin clase no se supone ninguna."""
    explicito = _med(t, "tuberia", "diametro_interior_mm", aprendidas)
    if explicito is not None:
        specs["diametro_interior_mm"] = explicito
        specs["diametro_interior_origen"] = "la página del producto"
        return
    if material not in ("pvc", "pead") or not normalizar_clase(specs.get("clase_presion")):
        return
    for clave, simbolo in (("diametro_nominal_pulg", '"'), ("diametro_nominal_mm", " mm")):
        nominal = specs.get(clave)
        r = diametro_interior_mm(material, specs["clase_presion"], nominal) if nominal else None
        if r:
            specs["diametro_interior_mm"] = r["interior_mm"]
            specs["diametro_interior_origen"] = (
                f"tabla de {r['fabricante']}, {r['tabla']} {r['clase']}, nominal {nominal:g}{simbolo}"
                + (", espesor mínimo (aproximado)" if r["aproximado"] else "") + f". Fuente: {r['fuente']}")
            return


def _specs_tuberia(texto: str, aprendidas=None) -> dict:
    specs = {}
    t = limpiar(texto)
    material = _material(texto)
    if material:
        specs["material"] = material
    specs.update(_diametros(t, aprendidas))
    clase = re.search(r"\b((?:s?dr|rd)[\s-]?\d+(?:\.\d+)?|c[eé]dula\s*\d+|ced\.?\s*\d+|sch\s*\d+)\b", texto, re.I)
    if not clase and material == "pvc":  # la clase del sistema métrico de PVC: «Clase 7»
        clase = re.search(r"\b(clase\s*\d+(?:\.\d+)?)\b", texto, re.I)
    if clase:
        specs["clase_presion"] = clase.group(1).upper()
    _interior_de_tabla(specs, t, material, aprendidas)
    # El caudal de un EMISOR (gotero, aspersor, cañón) en l/h, venga en l/h,
    # l/min, gpm, m3/h... Una tubería lisa no tiene caudal propio: ahí solo
    # se acepta en l/h, como siempre.
    emisor = bool(_CON_EMISOR.search(t)) or material in ("cinta_goteo", "aspersor")
    caudal = _med(t, "tuberia", "caudal_lph", aprendidas, magnitud="caudal" if emisor else "caudal_lh")
    if caudal is None and emisor:
        # Sin etiqueta: "2,2 l/h" en el nombre del producto.
        caudal = primera_medida(t, "caudal", "l/h", decimales=2)
    if caudal is not None:
        specs["caudal_lph"] = caudal
    separacion = _separacion_emisores_m(texto)
    if separacion is None:  # «espaciamiento entre goteros: 30 cm», «Tropferabstand 0,3 m», en cualquier idioma del glosario
        separacion = _med(t, "tuberia", "separacion_emisores_m", aprendidas)
        separacion = separacion if separacion is not None and 0.05 <= separacion <= 5 else None
    if separacion is not None:
        specs["separacion_emisores_m"] = separacion
    for campo in ("alcance_m", "presion_operacion_m"):
        valor = _med(t, "tuberia", campo, aprendidas)
        if valor is not None:
            specs[campo] = valor
    # "rollo de 100 m" / "rollos completos de 500 metros" / "(500mts)" /
    # "bobina 330 ft" — el largo que sí completa el precio: sin esto el
    # técnico ve un precio y no tiene con qué dividirlo para saber si es
    # razonable.
    tramo = _med(t, "tuberia", "longitud_tramo_m", aprendidas)
    if tramo is None:
        entre_parentesis = re.search(r"\(\s*(\d{2,5})\s*(?:mts?|metros?|m)\s*\)", t)
        tramo = float(entre_parentesis.group(1)) if entre_parentesis else None
    if tramo is not None:
        specs["longitud_tramo_m"] = tramo
    return specs


# Cómo se nombra cada forma de perfil, para dejarlo en `modelo` (el
# catálogo de estructura no tiene una columna de "forma": el texto libre
# de `modelo`/`marca` ya alcanza para que un técnico sepa qué está
# comprando). No decide nada del cálculo — `estructura()` en
# `calculos/tuberia.py` solo usa el largo y el precio.
_FORMAS_PERFIL = CATEGORIAS[("estructura", "forma_perfil")]["valores"]


def _specs_estructura(texto: str, aprendidas=None) -> dict:
    specs = {}
    forma = _primero_que_aparezca(texto, _FORMAS_PERFIL)
    if forma:
        specs["forma_perfil"] = forma
    # Mismo patrón que `_specs_tuberia`: "tramo de 6 m" es el largo que
    # completa el precio, sin el cual un precio suelto no dice si es del
    # tramo entero o del metro.
    tramo = _med(limpiar(texto), "estructura", "longitud_tramo_m", aprendidas)
    if tramo is not None:
        specs["longitud_tramo_m"] = tramo
    return specs


_POR_TIPO = {
    "bomba": _specs_bomba,
    "panel_solar": _specs_panel,
    "controlador": _specs_controlador,
    "tuberia": _specs_tuberia,
    "estructura": _specs_estructura,
}


def extraer_specs(texto: str, tipo_producto: str, aprendidas: list[dict] | None = None) -> dict:
    """Lo que se pudo reconocer del texto para `tipo_producto` — puede
    (y con frecuencia va a) venir vacío: es mejor no sugerir nada que
    sugerir un dato mal leído. Nunca lanza — un texto raro da specs
    vacías, no tumba la búsqueda que lo llamó."""
    fn = _POR_TIPO.get(tipo_producto)
    if not fn or not texto:
        return {}
    # ponytail: una ficha de producto cabe de sobra en 200 mil caracteres; lo
    # que pase de ahí es un catálogo entero y leerlo cuesta segundos de CPU.
    texto = texto[:200_000]
    try:
        return fn(texto, aprendidas)
    except SoftTimeLimitExceeded:
        raise
    except Exception:  # noqa: BLE001 — mejor mano vacía que romper la corrida
        return {}
