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

from app.scraping.diccionario import CATEGORIAS, campo_de, grupos_de_etiquetas, medir, medir_rango, unidades_aprendidas
from app.scraping.dimensiones_tubo import diametro_interior_mm, normalizar_clase
from app.scraping import unidades as u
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


# ── Valores ambiguos ─────────────────────────────────────────────────────
# En los campos nuevos, si el texto trae dos o más valores DISTINTOS que la misma regla aceptaría («Policristalino
# 60 Celdas, Policristalino 72 celdas»), no se devuelve el campo: es preferible nada a un valor adivinado. El mismo
# valor repetido cuenta como uno.

def _distintos(t: str, rx: str, magnitud: str, destino: str, rango="max", valido=lambda v: v > 0, decimales=3,
               sin_digitos=False, extra=None) -> set:
    """Los valores distintos que sigue a la etiqueta `rx`: se lee desde cada aparición de la etiqueta, porque
    `medida` solo da el primero del texto."""
    valores = set()
    for m in re.finditer(rx, t):
        v = medida(t[m.start():m.start() + 110], rx, magnitud, destino, rango=rango, solo_sin_digitos=sin_digitos,
                   valido=valido, decimales=decimales, extra=extra)
        if v is not None:
            valores.add(v)
    return valores


def _unico(valores: set):
    """El valor si hay uno solo; None si no hay o hay varios distintos."""
    return next(iter(valores)) if len(valores) == 1 else None


def _medir_unico(t: str, tipo: str, campo: str, aprendidas=None) -> float | None:
    """Como `medir`, pero ambiguo (dos valores distintos bajo las etiquetas del mismo grupo) da None. Los grupos
    siguen en su orden de prioridad: el primero que da algo decide."""
    d = campo_de(tipo, campo)
    t = limpiar(t)
    valido = lambda v: (d["maximo"] is None or v <= d["maximo"]) and (v >= d["minimo"] if d["minimo"] else v > 0)  # noqa: E731
    extra = unidades_aprendidas(tipo, campo, aprendidas) or None
    for rx in grupos_de_etiquetas(tipo, campo, aprendidas):
        valores = _distintos(t, rx, d["magnitud"], d["unidad"], d["rango"], valido, d["decimales"], d["sin_digitos"], extra)
        if valores:
            return _unico(valores)
    return None


def _todos_los_que_aparezcan(texto: str, opciones: dict[str, list[str]]) -> list[str]:
    """Como `_primero_que_aparezca`, pero todos los valores cuyas palabras aparecen."""
    t = limpiar(texto)
    halladas = []
    for valor, señas in opciones.items():
        for sena in señas:
            f = limpiar(sena)
            if not f.strip():
                continue
            previo = r"(?<![a-z0-9])" if f[0].isascii() and f[0].isalnum() else ""
            cierre = r"(?![a-z0-9])" if f[-1].isascii() and f[-1].isalnum() else ""
            if re.search(previo + re.escape(f) + cierre, t):
                halladas.append(valor)
                break
    return halladas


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
    m = re.search(rf"{_NUM_V}\s*(?:v|volts?)?\s*(?:dc|ac|cd|ca|cc)?\s*(?:/|\sy\s|\so\s)\s*{_NUM_V}\s*(?:v|volts?|voltios?)\s*(dc|ac|cd|ca|cc)\b", texto, re.I)
    if m:  # «Voltaje doble: 12VCC / 24 VCC»
        return f"{m.group(1)}/{m.group(2)} V{_CORRIENTE[m.group(3).lower()]}"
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


# ── Garantía, en años ────────────────────────────────────────────────────

_ANIOS = r"(anos?|years?|yrs?|meses|mes|months?)(?![a-z])"
_GARANTIA_ANTES = re.compile(rf"(?:garantia|warranty|garantie)(?P<medio>[^\d\n.;]{{0,30}}?)(?P<n>\d{{1,2}})[\s-]*{_ANIOS}")
_GARANTIA_DESPUES = re.compile(rf"(?P<n>\d{{1,2}})[\s-]*{_ANIOS}\s*(?:de\s+|of\s+|on\s+)?(?:garantia|warranty)")
# La garantía de rendimiento del panel («25 años de potencia lineal») no es la del producto.
_DE_RENDIMIENTO = re.compile(r"rendimiento|desempeno|performance|potencia|power|output|lineal|linear|degradacion|degradation")


def _garantia_anios(t: str) -> int | None:
    """«garantía de 2 años», «2 years warranty», «garantia: 24 meses» → años enteros. Sin cifra con unidad
    («garantía de satisfacción»), con meses que no son años enteros o de rendimiento, no hay dato."""
    halladas = set()
    for rx in (_GARANTIA_ANTES, _GARANTIA_DESPUES):
        for m in rx.finditer(t):
            cerca = (m.groupdict().get("medio") or "") + re.split(r"[\d,;.]|\b(?:y|and|e)\b", t[m.end():m.end() + 30])[0]
            if _DE_RENDIMIENTO.search(cerca):
                continue
            n = int(m.group("n"))
            anios = n / 12 if m.group(3 if rx is _GARANTIA_ANTES else 2).startswith(("mes", "month")) else n
            if anios == int(anios) and 1 <= anios <= 30:
                halladas.add(int(anios))
    return _unico(halladas)


def _con_garantia(specs: dict, t: str) -> dict:
    anios = _garantia_anios(t)
    if anios is not None:
        specs["garantia_anios"] = anios
    return specs


# ── Potencia fotovoltaica que pide una bomba, en kWp ─────────────────────

_FV_RANGO_CON_BARRA = re.compile(r"(?<=\d) / (?=\d)")
_CONFIGURACION_FV = re.compile(
    r"(\d{1,3})\s*(?:paneles?(?:\s+solares?)?\s+de|modulos?\s+de|placas?\s+de|paineis\s+de|panels?\s+of|modules?\s+of)"
    r"\s*(\d{2,4})\s*(?:wp|w|watts?)(?![a-z])")


def _configuraciones_fv(t: str, generica: str) -> set:
    """kWp de «4 paneles de 400 W» y de «4 × 400 W» (este solo junto a una etiqueta de potencia FV)."""
    ms = (*_CONFIGURACION_FV.finditer(t),
          *re.finditer(rf"(?:{generica}).{{0,30}}?(\d{{1,3}})\s*[x×*]\s*(\d{{2,4}})\s*(?:wp|w|watts?)(?![a-z])", t))
    kwps = {round(int(m.group(1)) * int(m.group(2)) / 1000, 2) for m in ms}
    return {v for v in kwps if 0.05 <= v <= 100}


_SOLAR = re.compile(r"panel|fotovolt|solar|\bfv\b|\bpv\b|ecosolar")


def _rango_potencia_de_entrada(t: str) -> tuple[set, set]:
    """«Potencia de entrada: 1700-5100 W» en una bomba SOLAR es el rango de paneles (en una bomba de motor
    eléctrico sería la potencia que toma de la red, por eso se pide que la página hable de paneles)."""
    if not _SOLAR.search(t):
        return set(), set()
    m = re.search(r"potencia\s+de\s+entrada\W{0,5}(\d{3,5})\s*(?:wp|w)?\s*[-–÷]\s*(\d{3,5})\s*(?:wp|w)(?![a-z])", t)
    if not m:
        return set(), set()
    lo, hi = int(m.group(1)) / 1000, int(m.group(2)) / 1000
    return ({lo}, {hi}) if 0.05 <= lo <= hi <= 100 else (set(), set())


def _paneles_por_potencia(t: str) -> set:
    """«Números de paneles: 5» por la potencia de cada uno («Modelo de panel sugerido: P40V-555W-UL» o «Potencia de
    entrada: 555 W»): 5 x 555 W = 2.775 kWp."""
    n = re.search(r"numeros?\s+de\s+paneles?\W{0,6}(\d{1,3})(?!\d)", t)
    w = re.search(r"modelo\s+de\s+panel\s+sugerido[^;\n]{0,40}?(\d{2,4})\s*w(?![a-z])", t) or \
        re.search(r"potencia\s+de\s+entrada\W{0,5}(\d{2,4})\s*w(?![a-z])(?!\s*[-–])", t)
    if not (n and w):
        return set()
    kwp = round(int(n.group(1)) * int(w.group(1)) / 1000, 3)
    return {kwp} if 0.05 <= kwp <= 100 else set()


_CLAUSULA_PANEL = re.compile(
    r"(?:recomienda|recomendado|funciona(?:\s+directamente)?\s+con|rendimiento\s+con|compatible\s+con|"
    r"se\s+alimenta\s+(?:con|de))\s[^\n]{0,80}")


def _paneles_recomendados(t: str) -> tuple[set, set]:
    """«funciona con un panel solar de 180W, 190W o 200W ... recomienda 1 panel solar de 200W»: la menor potencia
    nombrada es el mínimo y la mayor el máximo."""
    vatios = set()
    for m in re.finditer(rf"(?=({_CLAUSULA_PANEL.pattern}))", t):  # solapadas: cada «recomienda» abre su cláusula
        trozo = re.split(r"\.\s", m.group(1).replace("...", " "))[0]
        if not _SOLAR.search(trozo):
            continue
        vatios |= {int(v) for v in re.findall(r"(?<![\d.,])(\d{2,4})\s*w(?![a-z\d])", trozo) if 50 <= int(v) <= 1000}
    if not vatios:
        return set(), set()
    return {min(vatios) / 1000}, {max(vatios) / 1000}


def _fv_kwp(t: str) -> dict:
    """fv_min_kwp y fv_max_kwp. Un rango da los dos; un valor «recomendado» da el mismo en ambos; «mín» o «máx»
    dan solo el que dicen; «4 × 400 W» o «4 paneles de 400 W» se multiplican. Dos valores distintos bajo la misma
    etiqueta no dan nada."""
    t = _FV_RANGO_CON_BARRA.sub(" - ", t)
    kw = lambda rx, rango: _distintos(t, rx, "potencia", "kw", rango=rango, decimales=2,  # noqa: E731
                                      valido=lambda v: 0.05 <= v <= 100)
    g_min = grupos_de_etiquetas("bomba", "fv_min_kwp")
    g_max = grupos_de_etiquetas("bomba", "fv_max_kwp")
    generica = g_min[1]
    etapas = (
        lambda: (kw(g_min[0], "min"), kw(g_max[0], "max")),
        lambda: (kw(rf"(?:{generica}).{{0,30}}?(?<![a-z])min(?:imo|ima|imum)?(?![a-z])[\s:.=]*", "min"),
                 kw(rf"(?:{generica}).{{0,30}}?(?<![a-z])max(?:imo|ima|imum)?(?![a-z])[\s:.=]*", "max")),
        lambda: (lambda c: (c, c))(_configuraciones_fv(t, generica)),
        lambda: _rango_potencia_de_entrada(t),
        lambda: (lambda c: (c, c))(_paneles_por_potencia(t)),
        lambda: _paneles_recomendados(t),
        lambda: _panel_que_la_alimenta(t),
        lambda: (kw(generica, "min"), kw(generica, "max")),
    )
    lo = hi = set()
    for etapa in etapas:
        lo, hi = etapa()
        if lo or hi:
            break
    specs = {}
    if _unico(lo) is not None:
        specs["fv_min_kwp"] = _unico(lo)
    if _unico(hi) is not None:
        specs["fv_max_kwp"] = _unico(hi)
    return specs


_COMERCIALES_PULG = (0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8)


def _descarga_comercial(pulgadas: float) -> float | None:
    """Una descarga de «50 mm» (1.97") es la de 2": se ajusta a la medida comercial más cercana si queda a ±8 %.
    Lo que ya es una fracción de octavo de pulgada (3/8", 1.375") se respeta; lo demás se descarta."""
    if abs(pulgadas * 8 - round(pulgadas * 8)) <= 0.006 * pulgadas * 8:
        return pulgadas
    cercana = min(_COMERCIALES_PULG, key=lambda c: abs(c - pulgadas))
    return float(cercana) if abs(cercana - pulgadas) <= 0.08 * cercana else None


# Una carga o un caudal «recomendado», «promedio» o «diario» es un RANGO DE OPERACIÓN, no el máximo de la bomba
# («Carga dinámica recomendada 60-40 metros», «Caudal diario promedio (3.600 - 7.200 litros)»).
_NO_ES_CARGA_MAXIMA = re.compile(
    r"(?:carga\s+dinamica\s+recomendada|carga\s+recomendada|altura\s+(?:manometrica\s+)?recomendada|rango\s+de\s+operacion|"
    r"punto\s+de\s+trabajo|recommended\s+(?:total\s+)?(?:dynamic\s+)?head|operating\s+(?:range|point)|working\s+point|"
    r"duty\s+point|ponto\s+de\s+trabalho|altura\s+recomendada)[^\n)|]{0,40}")
_NO_ES_CAUDAL_MAXIMO = re.compile(
    r"(?:caudal\s+(?:recomendado|promedio|diario(?:\s+promedio)?|medio)|average\s+(?:daily\s+)?flow|daily\s+(?:average\s+)?flow|"
    r"recommended\s+flow|vazao\s+(?:recomendada|diaria|media))[^\n)|]{0,40}")


def _sin_rangos_de_operacion(t: str, campo: str) -> str:
    if campo == "carga_max_m":
        return _NO_ES_CARGA_MAXIMA.sub(" ", t)
    if campo == "caudal_max_m3h":
        return _NO_ES_CAUDAL_MAXIMO.sub(" ", t)
    return t


_UNI_PULG = r"(?:\"|pulg\w*|in\b|inch\w*)"
_FRAC = r"(\d+(?:\s+\d+/\d+)?|\d+/\d+|\d+[.,]\d+)"


def _descarga_extra(t: str) -> float | None:
    """«Succión / Descarga 1" x 1"» y «succión y descarga de 1x1 pulgada» (la descarga es la segunda medida),
    roscas «Rp 1 1/4» y «G2"», y «1" Female»."""
    valores = set()
    for m in re.finditer(rf"(?:succion|suction|aspiracion|entrada|inlet)\s*(?:y|/|-|x|and|&)\s*"
                         rf"(?:descarga|salida|discharge|outlet|impulsion)[^\d\n]{{0,25}}{_FRAC}\s*(?:{_UNI_PULG})?\s*[x×]\s*"
                         rf"{_FRAC}\s*{_UNI_PULG}", t):
        valores.add(u._valor(m.group(2)))
    for rx in (rf"(?<![a-z0-9])rp\s*{_FRAC}(?![\d.,/])", rf"(?<![a-z0-9])g\s*{_FRAC}\s*\"",
               rf"{_FRAC}\s*\"\s*(?:female|hembra|fnpt|npt|bsp|macho|male)"):
        valores |= {u._valor(m.group(1)) for m in re.finditer(rx, t)}
    valores = {v for v in valores if v is not None and 0.25 <= v <= 12}
    return _unico(valores)


def _profundidad_extra(t: str) -> float | None:
    """«Sumergible 13 metros máximo»."""
    m = re.search(r"sumergible\s+(\d+(?:[.,]\d+)?)\s*(?:m|metros)\s+max", t)
    return float(m.group(1).replace(",", ".")) if m else None


def _antes_de_etiqueta(t: str, etiquetas: str, magnitud: str, destino: str, decimales: int) -> float | None:
    """El valor que va ANTES de la etiqueta: «bombear hasta 20 m3/h de caudal máximo»."""
    valores = set()
    for m in re.finditer(etiquetas, t):
        v = primera_medida(t[max(0, m.start() - 30):m.start()], magnitud, destino, decimales=decimales)
        if v is not None:
            valores.add(v)
    return _unico(valores)


def _caudal_antes_de_etiqueta(t: str) -> float | None:
    return _antes_de_etiqueta(t, r"(?:de\s+)?(?:caudal|flujo)\s+maxim[oa]|max(?:imum)?\s+flow", "caudal", "m3/h", 3)


def _carga_antes_de_etiqueta(t: str) -> float | None:
    return _antes_de_etiqueta(t, r"(?:de\s+)?(?:altura|carga|elevacion)\s+maxim[oa]|max(?:imum)?\s+(?:head|lift)", "carga", "m", 3)

# ── Retroalimentación del técnico (29-nov-2026) ──────────────────────────

_UNID_LETRA = {"un": 1, "uno": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6, "siete": 7, "ocho": 8, "nueve": 9}
_ESP_LETRA = {"cero": 0, "diez": 10, "once": 11, "doce": 12, "trece": 13, "catorce": 14, "quince": 15, "dieciseis": 16,
              "diecisiete": 17, "dieciocho": 18, "diecinueve": 19, "veinte": 20, "veintiun": 21, "veintiuno": 21,
              "veintidos": 22, "veintitres": 23, "veinticuatro": 24, "veinticinco": 25, "veintiseis": 26,
              "veintisiete": 27, "veintiocho": 28, "veintinueve": 29}
_DEC_LETRA = {"treinta": 30, "cuarenta": 40, "cincuenta": 50, "sesenta": 60, "setenta": 70, "ochenta": 80, "noventa": 90}
_CEN_LETRA = {"cien": 100, "ciento": 100, "centenar": 100, "doscientos": 200, "trescientos": 300, "cuatrocientos": 400,
              "quinientos": 500, "seiscientos": 600, "setecientos": 700, "ochocientos": 800, "novecientos": 900}
_TODAS_LETRA = {**_UNID_LETRA, **_ESP_LETRA, **_DEC_LETRA, **_CEN_LETRA}
_PALABRA_NUM = "|".join(sorted(_TODAS_LETRA, key=len, reverse=True))
_CORRIDA_NUM = re.compile(rf"(?<![a-z0-9])((?:{_PALABRA_NUM})(?:\s+(?:y\s+|de\s+)?(?:{_PALABRA_NUM}))*)(?![a-z0-9])")


def _numeros_en_letra(t: str) -> str:
    """«Veinte», «treinta y tres», «un centenar de siete» (107) pasan a cifras, en celdas de altura o caudal.
    Una cifra suelta de 1 a 9 solo se pasa tras «)», «:» o «|» (el resto del texto, «tres fases», se deja)."""
    def cambia(m):
        palabras = [p for p in re.split(r"\s+", m.group(1)) if p not in ("y", "de")]
        if palabras[0] == "un" and len(palabras) > 1 and palabras[1] == "centenar":
            palabras = palabras[1:]
        valor = sum(_TODAS_LETRA[p] for p in palabras)
        previo = t[max(0, m.start() - 4):m.start()].rstrip()
        if valor < 10 and not previo.endswith((")", ":", "|")):
            return m.group(0)
        return str(valor)
    return _CORRIDA_NUM.sub(cambia, t)


_UNI_CAUDAL = r"(?:m3|l|lt|lts|litros?|gal\w*)\s*/\s*(?:h|hr|min|s)(?![a-z])"
_VELOCIDAD_ES_CAUDAL = re.compile(rf"(?:maxima\s+)?velocidad[^\d\n]{{0,60}}?(?=\d[\d.,]*\s*{_UNI_CAUDAL})")
_CAUDAL_PEGADO_A_MAX = re.compile(rf"(\d[\d.,]*)\s*({_UNI_CAUDAL})\s*\.?\s*max(?![a-z])")
_DESDE_HASTA = re.compile(r"desde\s+\d+(?:[.,]\d+)?\s*(?:m|mts?|metros)?\s+hasta\s+(\d+(?:[.,]\d+)?)\s*(?:mts?|metros|m)(?![a-z])")


def _caudal_pegado_a_max(t: str) -> float | None:
    """«4.500 Lts / hr.max»: la cifra con unidad de caudal seguida de «max» es el caudal máximo."""
    valores = set()
    for m in _CAUDAL_PEGADO_A_MAX.finditer(t):
        n = u._valor(m.group(1))
        v = None if n is None else u.convertir(n, re.sub(r"\s+", "", m.group(2)), "caudal", "m3/h")
        if v is not None and v > 0:
            valores.add(round(v, 3))
    return _unico(valores)


def _carga_desde_hasta(t: str) -> float | None:
    """«Desde 25 hasta 70 Mts» (rango de altura de trabajo): la carga máxima es el extremo mayor (criterio del
    técnico). Si lo precede la profundidad, un cable o la inmersión no es una altura."""
    valores = set()
    for m in _DESDE_HASTA.finditer(t):
        if re.search(r"profundidad|sumerg|inmersion|cable|longitud", t[max(0, m.start() - 40):m.start()]):
            continue
        valores.add(float(m.group(1).replace(",", ".")))
    return _unico(valores)


_MOTORES = (
    ("CD sin escobillas", r"sin\s+escobillas|brushless|bldc"),
    ("AC trifásico", r"trifasic\w*|(?:three|3)[\s-]?phase|(?<![\w/.])3f(?![a-z0-9])|(?<![\w/.])3\s*fases"),
    ("AC monofásico", r"monofasic\w*|mono[\s/-]*(?:y|and|e)?[\s/-]*tri|single[\s-]?phase|(?<![\w/.])1f(?![a-z0-9])"),
)


def _tipo_motor(t: str) -> str | None:
    """«1F»/«monofásica» → AC monofásico, «3F»/«trifásica» → AC trifásico, «sin escobillas» → CD sin escobillas.
    «Centrífuga» o «hidráulica» describen la bomba, no el motor. Dos tipos distintos («mono y trifásica») no dan nada."""
    halladas = [v for v, rx in _MOTORES if re.search(rx, t)]
    if "CD sin escobillas" in halladas:
        return "CD sin escobillas"
    return halladas[0] if len(halladas) == 1 else None


def _potencia_hp_por_voltios_y_amperes(t: str, alimentacion: str | None) -> float | None:
    """V × A cuando la página no publica W ni HP («Amperaje 4.0 máximo» con «24 VCC»): derivado, no leído."""
    m = re.match(r"(\d+(?:[.,]\d+)?) V", alimentacion or "")
    a = re.search(r"amperaje[^\d\n]{0,15}(\d+(?:[.,]\d+)?)", t) \
        or re.search(r"(?:corriente|current|amperes?)[^\d\n]{0,25}(\d+(?:[.,]\d+)?)\s*(?:a|amps?)(?![a-z])", t)
    if not (m and a):
        return None
    volts, amperes = float(m.group(1).replace(",", ".")), float(a.group(1).replace(",", "."))
    return round(volts * amperes / 745.7, 2) if 5 <= volts <= 600 and 0.1 <= amperes <= 100 else None


_CLAUSULA_ALIMENTA = re.compile(
    r"(?:energia|alimenta\w*|funciona\w*|opera\w*|energiza\w*|abastecid\w*|accionad\w*)[^\n.]{0,80}?"
    r"panel(?:es)?\s+solar(?:es)?\s+de\s+(\d{2,4})\s*(?:wp|w)(?![a-z])")


def _panel_que_la_alimenta(t: str) -> tuple[set, set]:
    """«directa con la energía producida por un panel solar de 200W» (sin «recomienda»): el panel que la mueve."""
    vatios = {int(m.group(1)) for m in _CLAUSULA_ALIMENTA.finditer(t) if 50 <= int(m.group(1)) <= 1000}
    return ({min(vatios) / 1000}, {max(vatios) / 1000}) if vatios else (set(), set())


def _specs_bomba(texto: str, aprendidas=None) -> dict:
    # Bilingüe a propósito (y ahora más idiomas): muchas fichas de
    # fabricante (Grundfos, Franklin, genéricos chinos) están en inglés —
    # comprobado en vivo con una ficha real de Grundfos que no traía NI UNA
    # palabra en español y antes se leía como "sin specs" por completo.
    specs = {}
    t = limpiar(texto)
    tipo_bomba = _primero_que_aparezca(texto, _TIPOS_BOMBA)
    if not tipo_bomba and re.search(r"cent\w{0,2}fug|horizontal", t) and not re.search(r"sumerg|submers|pozo|poco|well|bore", t):
        tipo_bomba = "superficie"  # una centrífuga (o «centífuga») sin pozo ni sumergible es de superficie
    if tipo_bomba:
        specs["tipo_bomba"] = tipo_bomba
    t = re.sub(r"\bmedia\s+pulgada", "1/2 pulgada", t)
    t = _VELOCIDAD_ES_CAUDAL.sub("caudal maximo ", _numeros_en_letra(t))  # «velocidad … 16 m3/h» es un flow rate mal traducido
    for campo in ("potencia_hp", "carga_max_m", "caudal_max_m3h", "profundidad_max_m", "diametro_descarga_pulg"):
        valor = _med(_sin_rangos_de_operacion(t, campo), "bomba", campo, aprendidas)
        if valor is not None:
            specs[campo] = valor
    # Voltaje: se busca en los DOS órdenes ("110 VDC" y "rated voltage dc:
    # 30-300 V") — una ficha de fabricante casi siempre pone la etiqueta
    # ANTES del número ("Rated voltage dc: 30-300 V"), justo al revés del
    # "110 VDC" que sí es común en una tienda. Sin el segundo orden, la
    # ficha de Grundfos (real, comprobada en vivo) no daba alimentación
    # aunque el dato SÍ estaba ahí.
    for campo, fn in (("diametro_descarga_pulg", _descarga_extra), ("profundidad_max_m", _profundidad_extra),
                      ("caudal_max_m3h", _caudal_antes_de_etiqueta), ("carga_max_m", _carga_antes_de_etiqueta),
                      ("caudal_max_m3h", _caudal_pegado_a_max), ("carga_max_m", _carga_desde_hasta)):
        if campo not in specs:
            valor = fn(t)
            if valor is not None:
                specs[campo] = valor
    if "diametro_descarga_pulg" in specs:
        comercial = _descarga_comercial(specs["diametro_descarga_pulg"])
        if comercial is None:
            del specs["diametro_descarga_pulg"]
        else:
            specs["diametro_descarga_pulg"] = comercial
    alimentacion = _alimentacion(texto)
    if alimentacion:
        specs["alimentacion"] = alimentacion
    if "potencia_hp" not in specs:
        hp = _potencia_hp_por_voltios_y_amperes(t, alimentacion)
        if hp is not None:
            specs["potencia_hp"] = hp
    motor = _tipo_motor(t)
    if motor:
        specs["tipo_motor"] = motor
    specs.update(_fv_kwp(t))
    return _con_garantia(specs, t)


_TIPOS_CELDA = CATEGORIAS[("panel_solar", "tipo_celda")]["valores"]
_RX_NUM_DIM = r"(\d+(?:[.,]\d+)?)"
_RX_UNI_DIM = r"(?:\s*(mm|cm|pulgadas|pulg|inches|inch|in|\")(?![a-z]))?"
_BASURA_DIM = r"(?:\s*\(?\s*±\s*[\d.,]+\s*\)?)?"  # tolerancia: «2333±2», «1134 (±2)»
_DIMENSIONES = re.compile(rf"{_RX_NUM_DIM}{_RX_UNI_DIM}\s*[x×*]\s*{_RX_NUM_DIM}{_RX_UNI_DIM}\s*[x×*]\s*{_RX_NUM_DIM}{_RX_UNI_DIM}(?![\d.,]*\s*[x×*]\s*\d)")


def _sin_tolerancias(t: str) -> str:
    """«2333±2mm×1134±2mm×30±1mm», «2382(±2)x1134(±2)x30/35mm», «-(0.5±0.05)%/℃», «28,6 кг±3%», «1.25KG/PCS»: se
    quitan las tolerancias, se toma la primera de dos medidas con barra y las unidades en cirílico (мм, кг) se pasan."""
    t = re.sub(r"\(\s*([\d.,]+)\s*±\s*[\d.,]+\s*\)", r"\1", t)
    t = re.sub(r"\s*\(?\s*±\s*[\d.,]+\s*\)?\s*(?=%)?", " ", t)
    t = re.sub(r"(\d)\s*/\s*\d{2}(?=\s*(?:mm|мм))", r"\1", t)
    t = re.sub(r"(?<=\d)\s*мм", " mm", t)
    t = re.sub(r"(?<=\d)\s*кг", " kg", t)
    return re.sub(r"(?<![a-z])(kgs?)\s*/\s*(?:pcs|pc|pza|pzas|unidad)\b", r"\1", t)
_DE_ENVIO = re.compile(r"caja|embalaje|empaque|paquete|package|packag|packing|shipping|envio|carton|pallet|paleta|tarima|palete|"
                       r"box|embalagem|caixa|container|contenedor")
_A_MM = {"mm": 1.0, "cm": 10.0, "pulgadas": 25.4, "pulg": 25.4, "inches": 25.4, "inch": 25.4, "in": 25.4, '"': 25.4}


_ETIQUETAS_DIM = {
    "largo_mm": r"largo|longitud|length|comprimento|height|altura",
    "ancho_mm": r"ancho|width|largura",
    "espesor_mm": r"espesor|grosor|thickness|espessura|profundidad|depth",
}
_ETIQUETA_DIM = re.compile(rf"(?<![a-z])({'|'.join(_ETIQUETAS_DIM.values())})(?P<medio>[^\d\n]{{0,14}}?){_RX_NUM_DIM}{_RX_UNI_DIM}")
_PAR_DIM = re.compile(rf"{_RX_NUM_DIM}{_RX_UNI_DIM}\s*[x×*]\s*{_RX_NUM_DIM}\s*(mm|cm|pulgadas|pulg|inches|inch|in|\")(?![a-z])(?!\s*[x×*]\s*\d)")
_LIMITES_DIM = {"largo_mm": (300, 3000), "ancho_mm": (200, 2000), "espesor_mm": (2, 60)}


def _dimensiones_panel(t: str) -> dict:  # noqa: C901
    """largo_mm, ancho_mm y espesor_mm: del triple «2278×1134×35 mm» (el mayor es el largo, el siguiente el ancho
    y el menor el espesor), de etiquetas sueltas («Largo: 2278 mm», «Width 1134 mm», «Espesor 35 mm») o del par
    «2278 × 1134 mm» (largo y ancho; el espesor solo con su etiqueta). Solo si parece un panel (largo 300-3000 mm,
    ancho 200-2000, espesor 5-60) y no es la caja de envío ni un cable."""
    from app.scraping.extractor import a_numero
    de_envio = lambda pos: bool(_DE_ENVIO.search(t[max(0, pos - 60):pos]))  # noqa: E731
    triples = set()
    for m in _DIMENSIONES.finditer(t):
        if de_envio(m.start()):
            continue
        unidades = [m.group(i) for i in (2, 4, 6) if m.group(i)]
        numeros = [a_numero(m.group(i), humano=True) for i in (1, 3, 5)]
        if None in numeros:
            continue
        if unidades:
            factor = _A_MM[unidades[-1]]
        elif max(numeros) >= 300:  # sin unidad y de este tamaño, son milímetros
            factor = 1.0
        else:
            continue
        largo, ancho, espesor = sorted((n * factor for n in numeros), reverse=True)
        if 300 <= largo <= 3000 and 200 <= ancho <= 2000 and 2 <= espesor <= 60:
            triples.add((round(largo, 1), round(ancho, 1), round(espesor, 1)))
    if triples:  # varios triples: vale cada medida en la que TODOS coinciden (el marco puede ser de 30, 35 o 40)
        campos = ("largo_mm", "ancho_mm", "espesor_mm")
        return {c: (round(v) if v >= 5 else v) for c, k in zip(campos, range(3))
                if len({tr[k] for tr in triples}) == 1 for v in [next(iter(triples))[k]]}
    candidatos: dict[str, set] = {"largo_mm": set(), "ancho_mm": set(), "espesor_mm": set()}
    for m in _PAR_DIM.finditer(t):
        if de_envio(m.start()):
            continue
        unidad = m.group(4) or m.group(2)
        numeros = [a_numero(m.group(i), humano=True) for i in (1, 3)]
        if None in numeros:
            continue
        largo, ancho = sorted((n * _A_MM[unidad] for n in numeros), reverse=True)
        if 300 <= largo <= 3000 and 200 <= ancho <= 2000:
            candidatos["largo_mm"].add(round(largo))
            candidatos["ancho_mm"].add(round(ancho))
    for m in _ETIQUETA_DIM.finditer(t):
        if de_envio(m.start()) or re.search(r"cable|conector|connector|cord|cabo", m.group("medio")) \
                or _DE_ENVIO.search(m.group("medio")):
            continue
        campo = next(c for c, rx in _ETIQUETAS_DIM.items() if re.fullmatch(rx, m.group(1)))
        valor = a_numero(m.group(3), humano=True)
        if valor is None:
            continue
        unidad = m.group(4) or next(iter(re.findall(r"\((mm|cm)\)", m.group("medio"))), None)
        if unidad is None:
            continue
        mm = valor * _A_MM[unidad]
        if _LIMITES_DIM[campo][0] <= mm <= _LIMITES_DIM[campo][1]:
            candidatos[campo].add(round(mm))
    dim = {c: _unico(v) for c, v in candidatos.items() if _unico(v) is not None}
    return dim


_CELDAS = r"(?:celdas|celulas|cells)"
_MEDIA = r"(?:half[\s-]?cut\s*|media\s*)?"
_NO_ES_CELDA = r"(?![\d.,]*\s*(?:w|wp|mm|cm|v|a|kg|%))"


_RX_CELDAS_ETIQUETA = (r"(?:celdas|celulas|cells?|комірок|ячеек|клітин)(?:\s*(?:no|count|number|quantity|orientation)|"
                       r"\s*\([^)]*\))?")


def _num_celdas(t: str) -> int | None:
    """«144 celdas», «6 × 24 celdas», «cells: 144 (6×24)», «half-cut 144», «número de células 72», «Cell Number | 110»,
    «72-CELL SERIES», «(144pcs)», «Cells 6x12», «Кількість комірок 144 (6×24)». Con dos cifras distintas
    («Policristalino 60 Celdas, Policristalino 72 celdas») no hay dato."""
    valores = {int(m.group(1)) * int(m.group(2)) for m in re.finditer(
        rf"(\d{{1,2}})\s*[x×]\s*(\d{{1,2}})\s*{_MEDIA}{_CELDAS}(?![a-z])", t)}
    # una disposición «6x12» o «6×10 pieces» justo tras la etiqueta
    valores |= {int(m.group(1)) * int(m.group(2)) for m in re.finditer(
        rf"{_RX_CELDAS_ETIQUETA}\W{{0,8}}(\d{{1,2}})\s*[x×]\s*(\d{{1,2}})(?!\d)", t)}
    for rx in (rf"(?<![x×\d.,])(?<![x×]\s)(\d{{2,3}})\s*{_MEDIA}(?:half[\s-]?)?{_CELDAS}(?![a-z])",
               rf"(?<![x×\d.,])(\d{{2,3}})\s*(?:half[\s-]?cut\s*|media\s*)?(?:half[\s-]?)?cell(?![a-z])",
               rf"(?<![x×\d.,])(\d{{2,3}})[\s-]*cell\b",
               rf"{_RX_CELDAS_ETIQUETA}\W{{0,12}}(\d{{2,3}}){_NO_ES_CELDA}(?!\s*[x×]\s*\d)",
               rf"(?:number\s+of\s+cells|numero\s+de\s+celdas|cantidad\s+de\s+celdas)(?:\s*\([^)]*\))?\W{{0,12}}(\d{{2,3}}){_NO_ES_CELDA}",
               rf"cell\s*count\W{{0,12}}(\d{{2,3}}){_NO_ES_CELDA}",
               rf"half[\s-]?cut\W{{0,6}}(\d{{2,3}}){_NO_ES_CELDA}",
               rf"cells?\b[^\n]{{0,40}}?\(\s*(\d{{2,3}})\s*(?:pcs|pieces|piezas|uds)\b",
               rf"cells?\W{{0,4}}(\d{{2,3}})\s*(?:pcs|pieces|piezas|uds)\b"):
        valores |= {int(m.group(1)) for m in re.finditer(rx, t)}
    valores = {n for n in valores if 20 <= n <= 300}
    return _unico(valores)


_PESO_DE_ENVIO = re.compile(r"(?:peso\s+bruto|gross\s+weight|peso\s+de\s+envio|shipping\s+weight|peso\s+con\s+embalaje|"
                            r"packing\s+weight|package\s+weight|peso\s+do\s+envio|peso\s+embalado)[^\n]{0,40}")


def _sin_peso_de_envio(t: str) -> str:
    return _PESO_DE_ENVIO.sub(" ", t)


_UNIDAD_COEF_SOLA = r"%\s*(?:/|per)?\s*[°º˚o]?\s*[ck]"
_UNIDAD_COEF = _UNIDAD_COEF_SOLA + r"(?![a-z])"
_NUM_COEF = rf"([-−–+]?\s*\d+(?:[.,]\d+)?)\s*{_UNIDAD_COEF}"
_ES_PMAX = r"(?:pmax|pmpp|pmp|p\s?max|maximum\s+power|(?<![a-z])pm(?![a-z]))"
_UNIDAD_ANTES = r"(?:\s*\(\s*%\s*(?:/|per)?\s*[°º˚o]?\s*[ck]\s*\))?"
_NUM_SIN_UNIDAD = r"([-−–+]?\s*\d+[.,]\d+)(?![\d.,]*\s*%)"
_COEF_ANTES = re.compile(rf"(?<![a-z])(?:coef\w*|temp\w*|γ|gamma|tc|tk)[^\n%]{{0,40}}?{_ES_PMAX}"
                         rf"{_UNIDAD_ANTES}[^\d\n%]{{0,20}}?{_NUM_COEF}")
_COEF_DESPUES = re.compile(r"pmax[^\n%]{0,30}?(?:temperature\s*coeff\w*|coeficiente\s*de\s*temperatura|coef\w*\.?\s*(?:de\s*)?temp\w*|"
                           rf"temp\w*\.?\s*coeff?\w*)[^\d\n%]{{0,20}}?{_NUM_COEF}")
# «Power Temperature Coefficient -0.408%/K»: el de la potencia es el de Pmax
_COEF_DE_POTENCIA = re.compile(rf"(?<![a-z])power\s+temp\w*\s+coeff\w*[^\d\n%]{{0,20}}?{_NUM_COEF}")
# «Temperature coefficient of Pmax (%/°C) | -0.34»: la unidad va en el paréntesis y el número sin unidad
_COEF_UNIDAD_ANTES = re.compile(
    rf"(?:coef\w*|temp\w*|γ|gamma)[^\n%]{{0,40}}?{_ES_PMAX}\s*\(\s*{_UNIDAD_COEF_SOLA}\s*\)[^\d\n%]{{0,10}}?{_NUM_SIN_UNIDAD}")


def _coef_temp_pmax(t: str) -> float | None:
    """«-0.35 %/°C» junto a «coeficiente de temperatura de Pmax», «γ(Pmax)», «γ_Pmp», «Power Temperature
    Coefficient»…: siempre negativo. El de Voc o Isc no. Dos valores distintos no dan nada."""
    valores = {float(re.sub(r"[^\d.,]", "", m.group(1)).replace(",", "."))
               for rx in (_COEF_ANTES, _COEF_DESPUES, _COEF_DE_POTENCIA, _COEF_UNIDAD_ANTES) for m in rx.finditer(t)}
    return -round(_unico(valores), 3) if _unico(valores) is not None and 0.05 <= _unico(valores) <= 1.5 else None


# ── Símbolos sin unidad: «Vmp 41,80», «Imp 13,04», «Voc 49,75» (la unidad la dice el símbolo) ──────────

_LIMITES_SIMBOLO = {"voltaje_mpp_v": (10, 100), "corriente_mpp_a": (1, 30), "voltaje_oc_v": (10, 120), "corriente_sc_a": (1, 30)}


def _simbolo_sin_unidad(t: str, campo: str) -> float | None:
    """La primera cifra DECIMAL tras la etiqueta del campo cuando no trae unidad. Las enteras («60», «545») no
    cuentan: son códigos de modelo. Dos cifras distintas no dan nada."""
    lo, hi = _LIMITES_SIMBOLO[campo]
    valores = set()
    for rx in grupos_de_etiquetas("panel_solar", campo):
        for m in re.finditer(rx, t):
            tras = t[m.end():m.end() + 40]
            n = re.search(r"(?<![\d.,\w])(\d{1,3}[.,]\d{1,3})(?![\d.,])", tras)
            if n:
                v = float(n.group(1).replace(",", "."))
                if lo <= v <= hi:
                    valores.add(v)
        if valores:
            break
    return _unico(valores)


_GARANTIA_DE_POTENCIA = re.compile(
    r"\d+(?:[.,]\d+)?\s*%\s*de\s*(?:la\s*)?potencia[^.\n]{0,50}?(?:anos|years)|garantia\s+lineal[^.\n]{0,60}|"
    r"potencia\s+garantizada[^.\n]{0,40}")


def _sin_garantia_de_potencia(t: str) -> str:
    """«87.40% de potencia hasta 30 años», «garantía lineal», «potencia garantizada» son GARANTÍA, nunca eficiencia."""
    return _GARANTIA_DE_POTENCIA.sub(" ", t)


def _specs_panel(texto: str, aprendidas=None) -> dict:
    specs = {}
    t = _sin_tolerancias(limpiar(texto))
    t = _sin_garantia_de_potencia(t)
    # Potencia: con etiqueta ("Pmax: 0.55 kW", "Maximum power 550 Wp") y, si
    # no, la primera cifra en W/Wp del texto ("Panel 550W").
    potencia = _med(t, "panel_solar", "potencia_w", aprendidas)
    if potencia is not None:
        specs["potencia_w"] = int(potencia)
    for campo in ("voltaje_mpp_v", "corriente_mpp_a", "voltaje_oc_v", "corriente_sc_a", "eficiencia_pct"):
        valor = _med(t, "panel_solar", campo, aprendidas)
        if valor is None and campo in _LIMITES_SIMBOLO:
            valor = _simbolo_sin_unidad(t, campo)
        if valor is not None:
            specs[campo] = valor
    tipos = set(_todos_los_que_aparezcan(texto, _TIPOS_CELDA))
    if any(t_.startswith("Monocristalino ") for t_ in tipos):  # «Monocristalino PERC» dice también «monocristalino»
        tipos.discard("Monocristalino")
    if len(tipos) == 1:
        specs["tipo_celda"] = tipos.pop()
    celdas = _num_celdas(t)
    if celdas:
        specs["num_celdas"] = celdas
    specs.update(_dimensiones_panel(t))
    peso = _medir_unico(_sin_peso_de_envio(t), "panel_solar", "peso_kg", aprendidas)
    if peso is not None:
        specs["peso_kg"] = peso
    coef = _coef_temp_pmax(t)
    if coef is not None:
        specs["coef_temp_pmax_pct"] = coef
    return _con_garantia(specs, t)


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
        r"salida|output\s*voltage|tens[aã]o\s*de\s*sa[ií]da|ac\s*output|(?:motor|rated\s*output|output\s*ac)\s*voltage"
        r"|tensi[oó]n\s*del\s*motor|voltaje\s*del\s*motor|tens[aã]o\s*do\s*motor",
        r"\d+(?:\.\d+)?\s*v\s*(?:ac|ca)(?:\s*3\s*[φf]|\s*trif[aá]sic\w*|\s*monof[aá]sic\w*|\s*3\s*phase|\s*single\s*phase)?",
        texto,
    )
    if salida:
        specs["voltaje_salida_v"] = salida
    else:
        # «Voltaje: 230 V» a secas (autosolar.es): en un controlador de bombeo
        # es el voltaje del MOTOR que mueve, o sea la salida. Nunca la entrada:
        # esa es la ventana CD de los paneles y el selector la cruza con su Voc.
        m = re.search(r"(?:voltaje|tension|voltage)\s*(?:nominal|de\s*salida|del\s*motor|do\s*motor|de\s*saida|ac)?\s*:?\s*(\d{3})\s*v(?:ac|ca)?(?![a-z0-9])", t) \
            or re.search(r"(?:voltaje|tension|voltage)\s+de\s+salida[^\d\n]{0,25}(\d{3})\s*v(?:ac|ca)?(?![a-z0-9])", t) \
            or re.search(r"(?:motor(?:es)?|bombas?)[^\n]{0,40}?(?:trifasic\w*|monofasic\w*)\s+de\s+(\d{3})\s*v(?:ac|ca)?(?![a-z0-9])", t)
        if m and int(m.group(1)) in _VOLTAJES_DE_MOTOR:
            specs["voltaje_salida_v"] = f"{m.group(1)} VAC"
    # Fases del motor, solo si la página nombra UNA («para bombas mono y
    # trifásicas» no dice cuál). Mismo formato que el catálogo: "1" o "3".
    fases = {f for f, p in (("3", r"trifasic|(?<![\d/.])3[\s-]*phase|three[\s-]*phase|(?<![\d/.])3\s*fases?\b|tres\s*fases|(?<![\d/.])3\s*ph\b|(?<![\d/.])3\s*[φ~]"),
                             ("1", r"monofasic|mono[\s/-]*(?:y|and|e)?[\s/-]*tri|monofase|mono\s*fase|single[\s-]*phase|(?<![\d/.])1[\s-]*phase|(?<![\d/.])1\s*fase\b|uma\s*fase|(?<![\d/.])1\s*ph\b|(?<![\d/.])1\s*[φ~]"))
             if re.search(p, t)}
    if len(fases) == 1:
        specs["fases"] = fases.pop()
    for campo in ("corriente_max_a", "eficiencia_pct"):
        valor = _medir_unico(t, "controlador", campo, aprendidas)
        if valor is not None:
            specs[campo] = valor
    ips = {m.group(1).upper() for m in re.finditer(r"(?<![a-z0-9])ip[\s-]?([0-6x][0-9x])(?![0-9a-z])", t)}
    if len(ips) == 1:
        specs["proteccion_ip"] = f"IP{ips.pop()}"
    return _con_garantia(specs, t)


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


# kg/cm2 que aguanta un tubo de PVC por RD (= SDR) a 23 °C, de la norma de PVC hidráulico (160 psi = RD 26 = 11.2).
# Solo PVC: la presión del PEAD depende de si es PE 80 o PE 100 y sin eso no se supone.
_PVC_KG_POR_RD = {"41": 7.0, "32.5": 8.8, "26": 11.2, "21": 14.1, "17": 17.6, "13.5": 22.1}
_PVC_CLASES_KG = {5, 7, 10, 14}  # «clase 7» en PVC métrico mexicano es 7 kg/cm2


def _presion_max_kg_cm2(t: str, material: str | None, emisor: bool) -> float | None:
    """Lo que AGUANTA el tubo: con etiqueta (bar, psi, kg/cm2...), «PN10» (bar), «clase 7» y RD/SDR del PVC, o un
    «160 psi» suelto en PVC, PEAD o poliducto. Un emisor solo la da si dice «máxima»: su «presión de trabajo» es
    la de operación, otro dato. Dos valores distintos de la misma fuente no dan nada."""
    grupos = grupos_de_etiquetas("tuberia", "presion_max_kg_cm2")
    for rx in grupos[:1] if emisor else grupos:
        valores = _distintos(t, rx, "presion", "kg/cm2", rango="max", sin_digitos=True, decimales=2,
                             valido=lambda v: 0.5 <= v <= 100)
        if valores:
            return _unico(valores)
    if emisor:
        return None
    pn = {round(float(m.group(1).replace(",", ".")) * 1.0197, 2)
          for m in re.finditer(r"(?<![a-z0-9])pn[\s-]?(\d+(?:[.,]\d+)?)(?![\d])", t)}
    if pn:
        v = _unico(pn)
        return v if v is not None and 0.5 <= v <= 100 else None
    if material == "pvc":
        kg = {float(m.group(1)) for m in re.finditer(r"(?<![a-z0-9])clase\s*(\d+)(?![\d.])", t) if int(m.group(1)) in _PVC_CLASES_KG}
        kg |= {_PVC_KG_POR_RD[m.group(1)] for m in re.finditer(r"(?<![a-z0-9])(?:s?dr|rd)[\s-]?(\d+(?:\.\d+)?)", t)
               if m.group(1) in _PVC_KG_POR_RD}
        if kg:
            return _unico(kg)
    if material in ("pvc", "pead", "poliducto"):
        psi = {primera_medida(t[max(0, m.start() - 12):m.end()], "presion", "kg/cm2", solo={"psi"}, decimales=2,
                              valido=lambda v: 3.5 <= v <= 100)
               for m in re.finditer(r"(?<![a-z])psi(?![a-z])", t)} - {None}
        return _unico(psi)
    return None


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
    if "alcance_m" not in specs:  # «diámetro de cobertura 24 m»: el alcance es la mitad
        diametro = _med(t, "tuberia", "alcance_diametro_m", aprendidas)
        if diametro is not None:
            specs["alcance_m"] = round(diametro / 2, 2)
    presion = _presion_max_kg_cm2(t, material, emisor)
    if presion is not None:
        specs["presion_max_kg_cm2"] = presion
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
    return _con_garantia(specs, t)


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
