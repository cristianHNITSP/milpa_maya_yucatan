"""Unidades de medida: cada dato se escribe de mil formas ("m³/h", "m3/hr",
"metros cúbicos por hora") y en unidades distintas (l/min, gpm, pies, kW, CV,
kPa). Aquí vive UNA tabla por magnitud, con todas sus grafías y su factor a la
unidad base, y una sola función (`medida`) que lee «etiqueta + número (o
rango) + cualquier unidad de la magnitud» y lo devuelve en la unidad que usa
el catálogo.

Las grafías se comparan sin acentos, sin mayúsculas y tolerando espacios y
puntos entre letras ("m.c.a.", "H.P.", "m 3 / h"). La barra puede escribirse
"/", "por" o "per" ("litros por hora", "liters per hour").

Unidades base: caudal m3/h · largo y carga m · presión m.c.a. · potencia W ·
diámetro mm (y `pulgadas` aparte) · voltaje V · corriente A.
"""
from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

# ── Texto limpio ─────────────────────────────────────────────────────────

_A_MANO = str.maketrans({"″": '"', "”": '"', "“": '"', "′": "'", "ß": "ss", "ı": "i", "ł": "l", "đ": "d", "æ": "ae", "œ": "oe"})


def limpiar(texto: str) -> str:
    """Forma única para comparar: minúsculas (casefold), sin acentos ni
    diéresis (á→a, ü→u, ç→c, ş→s, ğ→g, ı→i, ß→ss), ³→3, anchos completos y
    compatibilidad Unicode (ＫＷ→kw, ㎥→m3), fracciones unicode y "1-1/2" →
    "1 1/2". Los ideogramas (zh, ja) se conservan tal cual. Idempotente."""
    t = (texto or "").translate(_A_MANO)
    for simbolo, fraccion in (("½", "1/2"), ("¼", "1/4"), ("¾", "3/4")):
        t = re.sub(rf"(\d)\s*{simbolo}", rf"\1 {fraccion}", t).replace(simbolo, fraccion)
    t = unicodedata.normalize("NFKC", t).casefold()
    # Sin acentos: se descomponen las letras latinas y se quitan las marcas.
    t = "".join(c for c in unicodedata.normalize("NFD", t) if not unicodedata.combining(c))
    t = unicodedata.normalize("NFC", t).replace("^", "")
    return re.sub(r"(\d)-(\d+/\d+)", r"\1 \2", t)


# ── Tablas por magnitud: UNA fuente de datos ─────────────────────────────
#
# Cada magnitud es una lista de grupos (descripción, factor a la unidad base,
# grafías, expresión de `pint`). Las grafías van ya limpias (minúsculas, sin
# acentos). La expresión de `pint` solo la usa la prueba que contrasta cada
# factor contra una librería de unidades; `diccionario_publico()` la omite.

def _grupos_de_caudal() -> list[tuple]:
    volumen = {  # clave: (descripción, m3 por unidad, grafías, pint)
        "m3": ("metros cúbicos", 1.0, ["m3"], "meter**3"),
        "l": ("litros", 0.001, ["l", "lt", "lts", "ltr", "litro", "litros", "liter", "liters", "litre", "litres"], "liter"),
        "gal": ("galones (EE. UU.)", 0.003785411784, ["gal", "gals", "galon", "galones", "gallon", "gallons", "usgal"],
                "gallon"),
    }
    tiempo = {  # clave: (descripción, horas, grafías, pint)
        "h": ("hora", 1.0, ["h", "hr", "hrs", "hora", "horas", "hour", "hours"], "hour"),
        "min": ("minuto", 1 / 60, ["min", "mins", "minuto", "minutos", "minute", "minutes"], "minute"),
        "s": ("segundo", 1 / 3600, ["s", "seg", "sec", "segundo", "segundos", "second", "seconds"], "second"),
    }
    alias = {("m3", "h"): ["m3h", "m3hr"], ("l", "h"): ["lph"], ("l", "min"): ["lpm", "l/m", "lt/m", "lts/m"], ("l", "s"): ["lps"],
             ("gal", "min"): ["gpm", "usgpm"], ("gal", "h"): ["gph"]}
    grupos = []
    for kv, (nv, fv, gv, pv) in volumen.items():
        for kt, (nt, ft, gt, pt) in tiempo.items():
            grafias = [f"{a}/{b}" for a in gv for b in gt] + alias.get((kv, kt), [])
            grupos.append((f"{nv} por {nt}", fv / ft, grafias, f"{pv}/{pt}"))
    return grupos


# magnitud → (nombre, unidad base, descripción, grupos)
_DEFINICION: dict[str, tuple] = {
    "caudal": ("Caudal", "m3/h", "Volumen de agua por tiempo. Se guarda en m3/h (bombas) o l/h (emisores).",
               _grupos_de_caudal()),
    # m3/día NO se divide entre 24: es el volumen diario de una curva solar (depende de la irradiación),
    # no un caudal. Por eso vive aparte y ningún campo de caudal lo lee.
    "caudal_diario": ("Caudal diario", "m3/d", "Volumen de agua por día en curvas solares. No se convierte a m3/h.", [
        ("metros cúbicos por día", 1.0, ["m3/d", "m3/dia", "m3/day", "m3/jour", "m3/tag", "m3/gun"], "meter**3/day"),
        ("litros por día", 0.001, ["l/d", "l/dia", "l/day"], "liter/day"),
    ]),
    "largo": ("Longitud", "m", "Largo, profundidad o alcance. Se guarda en metros.", [
        ("metros", 1.0, ["m", "mt", "mts", "metro", "metros", "meter", "meters", "metre", "metres"], "meter"),
        ("pies", 0.3048, ["ft", "feet", "foot", "pie", "pies", "'"], "foot"),
    ]),
    # Aparte de «largo»: «16 mm» no es una profundidad, pero sí la separación de un gotero.
    "separacion": ("Separación entre emisores", "m", "Distancia entre goteros. Se guarda en metros; se acepta cm, mm y pulgadas.", [
        ("metros", 1.0, ["m", "mt", "mts", "metro", "metros", "meter", "meters"], "meter"),
        ("centímetros", 0.01, ["cm", "centimetro", "centimetros"], "centimeter"),
        ("milímetros", 0.001, ["mm", "milimetro", "milimetros"], "millimeter"),
        ("pulgadas", 0.0254, ['"', "in", "inch", "inches", "pulg", "pulgada", "pulgadas"], "inch"),
    ]),
    "presion": ("Presión", "mca", "Se guarda en metros de columna de agua (m.c.a.).", [
        ("metros de columna de agua", 1.0, ["mca", "mh2o", "mwc", "mce", "mcda"], None),
        ("psi (libras por pulgada cuadrada)", 0.7031, ["psi", "lb/in2", "lbf/in2", "lb/pulg2", "lb/pul2"], "psi"),
        ("bar", 10.197, ["bar"], "bar"),
        ("milibar", 0.010197, ["mbar"], "millibar"),
        ("atmósferas", 10.332, ["atm"], "atmosphere"),
        ("kilogramos fuerza por cm2", 10.0, ["kg/cm2", "kgf/cm2", "kp/cm2"], "kilogram_force/centimeter**2"),
        ("kilopascales", 0.10197, ["kpa"], "kilopascal"),
        ("megapascales", 101.97, ["mpa"], "megapascal"),
    ]),
    "potencia": ("Potencia", "w", "Se guarda en HP (bombas) o W (paneles y controladores).", [
        ("watts", 1.0, ["w", "watt", "watts", "vatio", "vatios", "wp"], "watt"),
        ("kilowatts", 1000.0, ["kw", "kwp", "kilowatt", "kilowatts", "kilovatio", "kilovatios"], "kilowatt"),
        ("caballos de fuerza (HP)", 745.7, ["hp", "bhp", "horsepower"], "horsepower"),
        ("caballos de vapor (CV)", 735.4988, ["cv", "caballo", "caballos", "cavalo", "cavalos"], "metric_horsepower"),
    ]),
    "diametro_mm": ("Diámetro en milímetros", "mm", "Diámetro exterior o nominal métrico (16 mm, DN50).", [
        ("milímetros", 1.0, ["mm", "milimetro", "milimetros"], "millimeter"),
        ("centímetros", 10.0, ["cm"], "centimeter"),
    ]),
    "pulgadas": ("Diámetro en pulgadas", "pulg", "Diámetro nominal de tubos y conexiones (1 1/2\").", [
        ("pulgadas", 1.0, ['"', "pulg", "pulgada", "pulgadas", "in", "inch", "inches", "pol", "polegada", "polegadas"],
         "inch"),
    ]),
    "voltaje": ("Voltaje", "v", "Se guarda en volts.", [
        ("volts", 1.0, ["v", "vdc", "vcd", "vcc", "vac", "vca", "volt", "volts", "voltio", "voltios"], "volt"),
        ("milivolts", 0.001, ["mv"], "millivolt"),
        ("kilovolts", 1000.0, ["kv"], "kilovolt"),
    ]),
    "corriente": ("Corriente", "a", "Se guarda en amperes.", [
        ("amperes", 1.0, ["a", "amp", "amps", "ampere", "amperes", "amperio", "amperios", "adc", "aac",
                                  "ein"], "ampere"),
        ("miliamperes", 0.001, ["ma"], "milliampere"),
    ]),
    # Peso de un panel o un equipo. «g» no entra: una letra suelta se confunde con demasiado.
    "masa": ("Masa", "kg", "Peso. Se guarda en kilogramos; se acepta lb.", [
        ("kilogramos", 1.0, ["kg", "kgs", "kilo", "kilos", "kilogramo", "kilogramos", "kilogram", "kilograms",
                             "quilograma", "quilogramas"], "kilogram"),
        ("libras", 0.45359237, ["lb", "lbs", "libra", "libras", "pound", "pounds"], "pound"),
    ]),
    "porcentaje": ("Porcentaje", "%", "Eficiencias.", [("por ciento", 1.0, ["%"], None)]),
}

MAGNITUDES: dict[str, dict[str, float]] = {}
BASE: dict[str, str] = {}
CAUDAL: dict[str, float] = {}
# Las que admiten fracciones ("1/2 HP", "1 1/2\"").
_CON_FRACCIONES = {"potencia", "pulgadas", "diametro"}


def _reconstruir() -> None:
    """Recalcula las tablas derivadas (en el mismo diccionario, para que quien
    ya lo importó lo vea). Se llama al cargar el módulo y tras registrar
    unidades nuevas."""
    base = {c: {u: f for _d, f, grafias, _p in d[3] for u in map(limpiar_unidad, grafias)}
            for c, d in _DEFINICION.items()}
    MAGNITUDES.clear()
    MAGNITUDES.update(base)
    CAUDAL.clear()
    CAUDAL.update(base["caudal"])
    MAGNITUDES["caudal_lh"] = {k: v for k, v in CAUDAL.items() if abs(v - 0.001) < 1e-12}  # solo l/h
    MAGNITUDES["diametro"] = {**base["diametro_mm"], **{k: 25.4 * v for k, v in base["pulgadas"].items()}}
    MAGNITUDES["carga"] = {**base["largo"], **base["presion"]}  # una carga también se da en bar o kg/cm2
    BASE.clear()
    BASE.update({c: d[1] for c, d in _DEFINICION.items()})
    BASE.update({"caudal_lh": "m3/h", "diametro": "mm", "carga": "m"})


def limpiar_unidad(grafia: str) -> str:
    """"M.C.A." → "mca": la forma en que se guardan y se buscan las grafías."""
    return re.sub(r"[\s.]+", "", limpiar(grafia))


def registrar_unidades(magnitud: str, descripcion: str, factor: float, grafias: list[str]) -> list[str]:
    """Suma un grupo de grafías a una magnitud (factor a su unidad base).
    Una grafía que ya existe con OTRO factor se omite (la ambigüedad
    peligrosa no se resuelve sola): devuelve los motivos de lo omitido."""
    if magnitud not in _DEFINICION or not factor or factor <= 0:
        return [f"{magnitud}: magnitud o factor inválidos"]
    omitidas, nuevas = [], []
    for g in grafias:
        clave = limpiar_unidad(g)
        previo = MAGNITUDES[magnitud].get(clave)
        if not clave:
            continue
        if previo is None:
            nuevas.append(g)
        elif abs(previo - factor) > 1e-3 * abs(previo):  # 10.197 y 10.19716 son el mismo factor
            omitidas.append(f"{magnitud}: «{g}» ya existe con otro factor ({previo} contra {factor})")
    if nuevas:
        nombre, base, desc, grupos = _DEFINICION[magnitud]
        _DEFINICION[magnitud] = (nombre, base, desc, [*grupos, (descripcion, factor, nuevas, None)])
        _reconstruir()
    return omitidas


_reconstruir()


def clave_de_unidad(texto: str) -> str:
    """"M.C.A." → "mca", "litros por hora" → "litros/hora"."""
    s = limpiar_unidad(texto)
    if any(s in t for t in MAGNITUDES.values()):  # "amperios" tiene un "per" que no es una barra
        return s
    return s.replace("por", "/").replace("per", "/")


def convertir(valor: float, unidad: str, magnitud: str, destino: str,
              extra: dict[str, float] | None = None) -> float | None:
    """`valor` en `unidad` → `destino`, ambas dentro de la misma magnitud.
    None si alguna no se conoce. `extra`: grafías aprendidas {grafía: factor
    a la unidad base de la magnitud}."""
    tabla = {**MAGNITUDES[magnitud], **(extra or {})}
    f = tabla.get(clave_de_unidad(unidad))
    d = tabla.get(clave_de_unidad(destino))
    if f is None or not d:
        return None
    return valor * f / d


# ── Lectura de «etiqueta + número + unidad» ──────────────────────────────
#
# No es una regex gigante con todas las grafías (era lenta en páginas largas):
# se buscan solo las ETIQUETAS con regex y, junto a cada una, se lee el número
# y se resuelve la unidad contra la tabla, probando de la más larga a la más
# corta ("m.c.a." antes que "m").

_NUM = r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?"
_NUM_FR = rf"\d+\s+\d+/\d+|\d+/\d+|{_NUM}"
_RX_NUM = {False: re.compile(rf"(?<![\w.,/])(?:{_NUM})"), True: re.compile(rf"(?<![\w.,/])(?:{_NUM_FR})")}
_RX_SEP = re.compile(r"\s*(?:-|–|—|~|÷|\.\.|a\b|to\b|hasta\b|ate\b)\s*")
_VENTANA = 25
_MAX_UNIDAD = 26


def _valor(texto: str) -> float | None:
    from app.scraping.extractor import a_numero
    s = texto.strip()
    m = re.fullmatch(r"(?:(\d+)\s+)?(\d+)/(\d+)", s)
    if m:
        entero, num, den = m.groups()
        return (int(entero or 0) + int(num) / int(den)) if int(den) else None
    # "1.500 m" en una tienda española son mil quinientos metros: la misma
    # lectura de cifras que los precios.
    return a_numero(s, humano=True)


def _unidad_en(t: str, pos: int, magnitud: str, extra=None) -> tuple[str, int] | None:
    """(grafía, posición donde acaba) de la unidad de `magnitud` que empieza
    en `pos` (se salta los espacios), o None."""
    tabla = {**MAGNITUDES[magnitud], **extra} if extra else MAGNITUDES[magnitud]
    while pos < len(t) and t[pos] in " \t":
        pos += 1
    if pos >= len(t) or not (t[pos].isalpha() or t[pos] in "'\"%"):
        return None
    cand = t[pos:pos + _MAX_UNIDAD]
    for largo in range(len(cand), 0, -1):
        corte = cand[:largo]
        if not (corte[-1].isalnum() or corte[-1] in "'\"%"):
            continue
        siguiente = t[pos + largo] if pos + largo < len(t) else " "
        # Frontera solo entre caracteres ASCII: "6米" o "6m扬程" no la necesitan.
        if corte[-1].isascii() and siguiente.isascii() and (siguiente.isalnum() or siguiente == "/"):
            continue
        clave = re.sub(r"[\s.]+", "", corte)
        if clave not in tabla:
            clave = clave.replace("por", "/").replace("per", "/")
            if clave not in tabla:
                continue
        # "a" de amperes no es el "a" de "30 a 90" (rango en español).
        if clave == "a" and re.match(r"\s*\d", t[pos + largo:pos + largo + 4]):
            continue
        return clave, pos + largo
    return None


def _extremos(t: str, fin_n1: int, n1: str, magnitud: str, con_fracciones: bool, extra=None):
    """Desde un número ya leído: [(valor, unidad), ...] de un valor o de un
    rango ("30-300 V", "30 psi a 90 psi"), o None si no lleva unidad."""
    u1 = _unidad_en(t, fin_n1, magnitud, extra)
    despues = u1[1] if u1 else fin_n1
    sep = _RX_SEP.match(t, despues)
    if sep:
        n2 = _RX_NUM[con_fracciones].match(t, sep.end())
        if n2:
            u2 = _unidad_en(t, n2.end(), magnitud, extra)
            if u2:
                return [(n1, (u1 or u2)[0]), (n2.group(), u2[0])]
    return [(n1, u1[0])] if u1 else None


def _a_destino(extremos, magnitud: str, destino: str, rango: str, decimales: int, extra=None):
    valores = []
    for n, u in extremos:
        numero = _valor(n)
        v = None if numero is None else convertir(numero, u, magnitud, destino, extra)
        if v is not None:
            valores.append(v)
    if not valores:
        return None
    return round({"max": max, "min": min}.get(rango, lambda v: v[0])(valores), decimales)


def medida(texto: str, etiqueta: str, magnitud: str, destino: str, rango: str = "max",
           solo_sin_digitos: bool = False, valido=lambda v: v > 0, decimales: int = 3,
           extra: dict[str, float] | None = None) -> float | None:
    """El primer valor de `magnitud` que sigue a la `etiqueta` (regex en
    minúsculas y sin acentos), convertido a `destino`.

    Con un RANGO ("30-300 V", "20 a 60 m") devuelve el máximo (`rango="max"`),
    el mínimo (`"min"`) o el primer extremo (`"primero"`). Sin unidad no hay
    medida: "caudal 6" no dice nada. `valido` descarta lo absurdo (ceros).
    `solo_sin_digitos`: entre la etiqueta y el número no puede haber otro
    número (así un "PN 10" intermedio no se toma por el dato)."""
    t = limpiar(texto)
    fr = magnitud in _CON_FRACCIONES
    for ml in _etiqueta(etiqueta).finditer(t):
        zona_ini = ml.end()
        zona = t[zona_ini:zona_ini + _VENTANA + 40]
        # "Caudal (m3/h): 6": la unidad entre paréntesis y el número después.
        entre = re.match(r"[^\n]{0,15}?[(\[]\s*", zona)
        if entre:
            u = _unidad_en(t, zona_ini + entre.end(), magnitud, extra)
            cierre = re.compile(r"\s*[)\]][\s:=\-|]*").match(t, u[1]) if u else None
            n = _RX_NUM[fr].match(t, cierre.end()) if cierre else None
            if n:
                n2 = None
                sep = _RX_SEP.match(t, n.end())
                if sep:
                    n2 = _RX_NUM[fr].match(t, sep.end())
                ext = [(n.group(), u[0])] + ([(n2.group(), u[0])] if n2 else [])
                v = _a_destino(ext, magnitud, destino, rango, decimales, extra)
                if v is not None and valido(v):
                    return v
        for mn in _RX_NUM[fr].finditer(t, zona_ini, zona_ini + _VENTANA + 40):
            if mn.start() - zona_ini > _VENTANA:
                break
            ext = _extremos(t, mn.end(), mn.group(), magnitud, fr, extra)
            if ext:
                v = _a_destino(ext, magnitud, destino, rango, decimales, extra)
                if v is not None and valido(v):
                    return v
            if solo_sin_digitos:
                break
    return None


def primera_medida(texto: str, magnitud: str, destino: str, solo: set[str] | None = None,
                   valido=lambda v: v > 0, decimales: int = 3, extra=None) -> float | None:
    """La primera cifra con unidad de `magnitud` en cualquier parte del
    texto (para títulos como "Bomba solar 1/2 HP"). `solo` limita las
    unidades aceptadas (grafías ya limpias: {"hp", "cv"})."""
    t = limpiar(texto)
    fr = magnitud in _CON_FRACCIONES
    for mn in _RX_NUM[fr].finditer(t):
        u = _unidad_en(t, mn.end(), magnitud, extra)
        if not u or (solo and u[0] not in solo):
            continue
        v = _a_destino([(mn.group(), u[0])], magnitud, destino, "primero", decimales, extra)
        if v is not None and valido(v):
            return v
    return None


@lru_cache(maxsize=512)
def _etiqueta(patron: str):
    return re.compile(rf"(?:{patron})")
