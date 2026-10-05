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
    try:
        return float(m.group(1).replace(",", "."))
    except ValueError:
        return None


def _texto(patron_etiqueta: str, patron_valor: str, texto: str) -> str | None:
    m = re.search(rf"(?:{patron_etiqueta}).{{0,{_VENTANA}}}?({patron_valor})", texto, re.I)
    return m.group(1).strip() if m else None


def _primero_que_aparezca(texto: str, opciones: dict[str, list[str]]) -> str | None:
    """De un diccionario {valor_de_catalogo: [palabras que lo delatan]},
    la primera que aparece en el texto — en el ORDEN del diccionario, no
    en el orden en que aparecen: así una etiqueta más específica
    ("centrífuga sumergible") puede ganarle a una más genérica si se
    declara primero."""
    bajo = texto.lower()
    for valor, señas in opciones.items():
        if any(re.search(rf"\b{re.escape(s)}\b", bajo) for s in señas):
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


def _specs_bomba(texto: str) -> dict:
    # Bilingüe a propósito: muchas fichas de fabricante (Grundfos,
    # Franklin, genéricos chinos) están en inglés — comprobado en vivo con
    # una ficha real de Grundfos que no traía NI UNA palabra en español y
    # antes se leía como "sin specs" por completo.
    specs = {}
    tipo_bomba = _primero_que_aparezca(texto, {
        "sumergible": ["sumergible", "sumergida", "submersible", "submerged"],
        "superficie": ["de superficie", "periférica", "perifer", "centrífuga de superficie",
                       "surface pump", "centrifugal surface", "booster pump"],
    })
    if tipo_bomba:
        specs["tipo_bomba"] = tipo_bomba

    # Potencia en HP directo, o en kW/W convertido (1 kW = 1.34102 HP) —
    # la ficha de Grundfos la da como "Power input - P1: 1.4 kW", nunca en
    # HP.
    potencia_hp = _num(r"potencia|hp\b", r"hp\b", texto)
    if potencia_hp is None:
        potencia_kw = _num(r"power\s*input|rated\s*power|potencia|input\s*power|p1\b", r"kw\b", texto)
        if potencia_kw is not None:
            potencia_hp = round(potencia_kw * 1.34102, 2)
    if potencia_hp is not None:
        specs["potencia_hp"] = potencia_hp

    for campo, etiqueta, unidad in (
        ("carga_max_m", r"carga\s*(?:m[aá]xima|din[aá]mica)?|cdt|total\s*head|max(?:imum)?\s*head|discharge\s*head|\bhead\b",
         r"m\b"),
        ("caudal_max_m3h", r"caudal|flow\s*rate|\bflow\b|capacity", r"m3\s*/?\s*h|m³\s*/?\s*h"),
        ("profundidad_max_m", r"profundidad|installation\s*depth|max(?:imum)?\s*depth|borehole\s*depth|\bdepth\b",
         r"m\b"),
    ):
        valor = _num(etiqueta, unidad, texto)
        if valor is not None:
            specs[campo] = valor

    # Voltaje: se busca en los DOS órdenes ("110 VDC" y "rated voltage dc:
    # 30-300 V") — una ficha de fabricante casi siempre pone la etiqueta
    # ANTES del número ("Rated voltage dc: 30-300 V"), justo al revés del
    # "110 VDC" que sí es común en una tienda. Sin el segundo orden, la
    # ficha de Grundfos (real, comprobada en vivo) no daba alimentación
    # aunque el dato SÍ estaba ahí.
    numero_luego_v = re.search(r"(\d+(?:[.,]\d+)?)\s*v\s*(dc|ac|cd|ca)\b", texto, re.I)
    etiqueta_luego_numero = re.search(
        r"(?:rated\s*)?voltage\s*(dc|ac)\s*:?\s*[\d.,]+\s*-?\s*(\d+(?:[.,]\d+)?)\s*v\b",
        texto, re.I,
    )
    if numero_luego_v:
        specs["alimentacion"] = f"{numero_luego_v.group(1)} V{numero_luego_v.group(2).upper()}"
    elif etiqueta_luego_numero:
        specs["alimentacion"] = f"{etiqueta_luego_numero.group(2)} V{etiqueta_luego_numero.group(1).upper()}"
    return specs


def _specs_panel(texto: str) -> dict:
    specs = {}
    potencia = re.search(r"(\d{2,4}(?:[.,]\d+)?)\s*w(?:att)?s?\b", texto, re.I)
    if potencia:
        try:
            specs["potencia_w"] = int(float(potencia.group(1).replace(",", ".")))
        except ValueError:
            pass
    for campo, etiqueta, unidad in (
        ("voltaje_mpp_v", r"vmp{1,2}|voltaje\s*mpp", r"v\b"),
        ("corriente_mpp_a", r"imp{1,2}|corriente\s*mpp", r"a\b"),
        ("voltaje_oc_v", r"voc|voltaje\s*(?:de\s*)?circuito\s*abierto|open\s*circuit\s*voltage", r"v\b"),
        ("corriente_sc_a", r"isc|corriente\s*(?:de\s*)?corto|short\s*circuit\s*current", r"a\b"),
        ("eficiencia_pct", r"eficiencia|efficiency", r"%"),
    ):
        valor = _num(etiqueta, unidad, texto)
        if valor is not None:
            specs[campo] = valor
    return specs


def _specs_controlador(texto: str) -> dict:
    specs = {}
    tipo = _primero_que_aparezca(texto, {
        "vfd": ["vfd", "variador de frecuencia", "variable frequency drive", "frequency inverter"],
        "mppt": ["mppt"],
        "directo_dc": ["directo dc", "dc directo", "acople directo", "direct dc", "direct coupling"],
        "inversor": ["inversor", "inverter"],
    })
    if tipo:
        specs["tipo"] = tipo
    potencia = re.search(r"(\d+(?:[.,]\d+)?)\s*(k?w)\b", texto, re.I)
    if potencia:
        try:
            valor = float(potencia.group(1).replace(",", "."))
            if potencia.group(2).lower().startswith("k"):
                valor *= 1000
            specs["potencia_max_w"] = int(valor)
        except ValueError:
            pass
    entrada = _texto(
        r"entrada|input\s*voltage|voltage\s*range\s*\(?input\)?",
        r"\d+(?:\.\d+)?\s*-\s*\d+\s*v\s*(?:dc|cd)?|\d+(?:\.\d+)?\s*v\s*(?:dc|cd)",
        texto,
    )
    if entrada:
        specs["voltaje_entrada_v"] = entrada
    salida = _texto(
        r"salida|output\s*voltage",
        r"\d+(?:\.\d+)?\s*v\s*(?:ac|ca)(?:\s*3\s*[φf]|\s*trif[aá]sic\w*|\s*monof[aá]sic\w*|\s*3\s*phase|\s*single\s*phase)?",
        texto,
    )
    if salida:
        specs["voltaje_salida_v"] = salida
    return specs


_MATERIALES_TUBERIA = {
    # PRIMERO: el anuncio de un cañón o aspersor casi siempre menciona la
    # manguera o el PVC al que se conecta ("conexión manguera 2 pulg"), y
    # con esas antes salía clasificado como tubería.
    "aspersor": ["aspersor", "cañón de riego", "cañon de riego", "cañón aspersor",
                 "cañon aspersor", "mini cañón", "mini cañon", "big gun", "rain gun"],
    # Antes que "manguera": la manguera CON gotero integrado es el emisor
    # del goteo (el cálculo la trata como la cinta), y con "manguera" primero
    # se guardaba como manguera lisa, que el cálculo no usa.
    "cinta_goteo": ["cinta de goteo", "cinta goteo", "manguera de goteo", "manguera goteo",
                    "manguera con gotero", "gotero integrado", "goteo", "drip tape",
                    "drip line", "drip irrigation"],
    "pvc": ["pvc"],
    "pead": ["pead", "polietileno de alta densidad", "hdpe", "high density polyethylene"],
    "poliducto": ["poliducto", "poly pipe", "polytube"],
    "manguera": ["manguera", "hose"],
}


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


def _precio_es_por_metro(texto: str, precio: float | None) -> bool:
    """¿El precio que se leyó de la página está anunciado POR METRO, no
    por tramo/rollo? Se busca la frase cerca del número mismo (una
    ventana corta) — la etiqueta "por metro" en cualquier otra parte de
    la página no dice nada de ESTE precio en particular."""
    if precio is None:
        return False
    for m in re.finditer(re.escape(f"{precio:g}"), texto):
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
# Se admite en psi, bar, kg/cm² o m.c.a. y se devuelve en METROS de columna
# de agua. Con un RANGO ("30 a 90 psi", "0.7-1.0 bar") se toma el MÍNIMO:
# es el punto de operación válido de menor energía, el que conviene a una
# bomba solar, y el mismo criterio con que se cargaron los Truper
# (scripts/catalogo_investigacion.py). Si la ficha dice "nominal", manda
# esa.
_A_METROS = {"psi": 0.7031, "bar": 10.197, "kg/cm2": 10.0, "kg/cm²": 10.0, "kgf/cm2": 10.0,
             "mca": 1.0, "m.c.a.": 1.0, "m.c.a": 1.0}
_UNIDAD = r"(psi|bar|kgf?/cm[2²]|m\.?c\.?a\.?)"


def presion_operacion_de_texto(texto: str) -> float | None:
    t = texto.lower()
    # 1) "presión nominal 1.0 bar": manda.
    m = re.search(rf"presi[oó]n\s+nominal[^\d]{{0,25}}(\d+(?:[.,]\d+)?)\s*{_UNIDAD}", t)
    if m:
        return _a_mca(m.group(1), m.group(2))
    # 2) rango de trabajo: "presión de trabajo 30 a 90 psi", "0.7-1.0 bar".
    m = re.search(rf"presi[oó]n\s+(?:de\s+)?(?:trabajo|operaci[oó]n|servicio|recomendada)[^\d]{{0,25}}"
                  rf"(\d+(?:[.,]\d+)?)\s*(?:{_UNIDAD})?\s*(?:a|-|–|hasta)\s*(\d+(?:[.,]\d+)?)\s*{_UNIDAD}", t)
    if m:
        return _a_mca(m.group(1), m.group(4))
    # 3) un solo valor: "presión de trabajo 1 bar".
    m = re.search(rf"presi[oó]n\s+(?:de\s+)?(?:trabajo|operaci[oó]n|servicio|recomendada)[^\d]{{0,25}}(\d+(?:[.,]\d+)?)\s*{_UNIDAD}", t)
    if m:
        return _a_mca(m.group(1), m.group(2))
    return None


def _a_mca(valor: str, unidad: str) -> float | None:
    v = float(valor.replace(",", "."))
    u = unidad.replace(" ", "")
    factor = _A_METROS.get(u) or (0.7031 if u == "psi" else 10.197 if u == "bar" else 10.0 if u.startswith("kg") else 1.0)
    metros = round(v * factor, 2)
    # Fuera de lo que un emisor de riego trabaja (0.1–200 m.c.a.) no es una
    # presión de operación: es la máxima de una tubería o un número suelto.
    return metros if 0.1 <= metros <= 200 else None


def _specs_tuberia(texto: str) -> dict:
    specs = {}
    material = _primero_que_aparezca(texto, _MATERIALES_TUBERIA)
    if material:
        specs["material"] = material
    diametro = re.search(
        r'(\d+\s\d+/\d+|\d+/\d+|\d+(?:\.\d+)?)\s*(?:"|pulg(?:adas)?\b|in\b)',
        texto, re.I,
    )
    if diametro:
        valor = _fraccion_a_float(diametro.group(1))
        if valor is not None:
            specs["diametro_nominal_pulg"] = valor
    clase = re.search(r"\b(rd-?\d+|c[eé]dula\s*\d+|sch\s*\d+)\b", texto, re.I)
    if clase:
        specs["clase_presion"] = clase.group(1).upper()
    caudal = _num(r"caudal", r"l\s*/\s*h\b", texto)
    if caudal is not None:
        specs["caudal_lph"] = caudal
    alcance = _num(r"alcance", r"m\b", texto)
    if alcance is not None:
        specs["alcance_m"] = alcance
    presion = presion_operacion_de_texto(texto)
    if presion is not None:
        specs["presion_operacion_m"] = presion
    # "rollo de 100 m" / "roll of 100 m" — el largo que sí completa el
    # precio: sin esto el técnico ve un precio y no tiene con qué
    # dividirlo para saber si es razonable.
    tramo = _num(r"rollo(?:\s*de)?|roll(?:\s*of)?|tramo", r"m\b", texto)
    if tramo is not None:
        specs["longitud_tramo_m"] = tramo
    return specs


# Cómo se nombra cada forma de perfil, para dejarlo en `modelo` (el
# catálogo de estructura no tiene una columna de "forma": el texto libre
# de `modelo`/`marca` ya alcanza para que un técnico sepa qué está
# comprando). No decide nada del cálculo — `estructura()` en
# `calculos/tuberia.py` solo usa el largo y el precio.
_FORMAS_PERFIL = {
    "ptr": ["ptr", "tubo cuadrado", "tubo rectangular"],
    "angulo": ["ángulo", "angulo"],
    "canal": ["canal c", "canal estructural", "canal "],
    "solera": ["solera"],
}


def _specs_estructura(texto: str) -> dict:
    specs = {}
    forma = _primero_que_aparezca(texto, _FORMAS_PERFIL)
    if forma:
        specs["forma_perfil"] = forma
    # Mismo patrón que `_specs_tuberia`: "tramo de 6 m" es el largo que
    # completa el precio, sin el cual un precio suelto no dice si es del
    # tramo entero o del metro.
    tramo = _num(r"tramo(?:\s*de)?|tira(?:\s*de)?|pieza(?:\s*de)?", r"m\b", texto)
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


def extraer_specs(texto: str, tipo_producto: str) -> dict:
    """Lo que se pudo reconocer del texto para `tipo_producto` — puede
    (y con frecuencia va a) venir vacío: es mejor no sugerir nada que
    sugerir un dato mal leído. Nunca lanza — un texto raro da specs
    vacías, no tumba la búsqueda que lo llamó."""
    fn = _POR_TIPO.get(tipo_producto)
    if not fn or not texto:
        return {}
    try:
        return fn(texto)
    except Exception:  # noqa: BLE001 — mejor mano vacía que romper la corrida
        return {}
