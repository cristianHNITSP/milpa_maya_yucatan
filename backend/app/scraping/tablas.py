"""Datos de fichas técnicas que vienen en TABLAS: una fila por modelo o una columna por modelo.

`texto_layout_de_pdf` (pdf.py) conserva la posición horizontal de cada texto; aquí se usa esa posición para
decir QUÉ celda pertenece a QUÉ columna, y se devuelve un texto sintético «Etiqueta: valor unidad» por dato, que
`extraer_specs` lee con las reglas de siempre. Mejor vacío que adivinado: una celda combinada (vacía en la fila del
modelo), dos celdas en la misma columna o un modelo que no aparece dan "" y NUNCA heredan lo de otra fila.

Dos formatos:
  · fila por modelo: encabezado con 3 o más etiquetas conocidas (HP, kW, Caudal, Descarga...) y una fila cuya
    celda es el código del modelo;
  · columna por modelo (paneles): una línea con los códigos («JAM72S30-545 | -550 | -555») y debajo una fila por
    especificación con un valor bajo cada código.
"""
from __future__ import annotations

import re

from app.scraping import unidades as u
from app.scraping.diccionario import CAMPOS, _frases

_TIPOS = {"panel": "panel_solar"}

# Encabezados que son una unidad: la etiqueta que se entrega y la unidad que se pega al valor.
_UNIDADES_COLUMNA = {
    "hp": ("Potencia", "HP"), "cv": ("Potencia", "CV"), "bhp": ("Potencia", "HP"), "kw": ("Potencia", "kW"),
    "w": ("Potencia", "W"), "wp": ("Potencia", "Wp"), "watts": ("Potencia", "W"), "watt": ("Potencia", "W"),
    "amp": ("Corriente", "A"), "amps": ("Corriente", "A"), "a": ("Corriente", "A"), "ampere": ("Corriente", "A"),
    "volts": ("Voltaje", "V"), "volt": ("Voltaje", "V"), "v": ("Voltaje", "V"), "vdc": ("Voltaje", "VDC"),
    "vac": ("Voltaje", "VAC"), "kg": ("Peso", "kg"),
}
# Palabras de encabezado que el diccionario no trae como etiqueta de campo.
_EXTRAS = {"codigo", "modelo", "model", "code", "referencia", "fases", "phase", "phases", "fase", "succion", "suction",
           "peso", "pesos", "weight", "peso liquido", "dimensiones", "dimensions", "dimensoes", "celdas", "cells",
           "celulas", "ip", "voc", "vmp", "isc", "imp", "pmax", "eficiencia", "efficiency", "caudal", "gasto", "flow",
           "carga", "altura", "head", "q", "h", "descarga", "salida", "potencia", "power", "voltaje", "tension",
           "voltage", "corriente", "current", "garantia", "warranty", "rpm", "hz", *_UNIDADES_COLUMNA}

_CELDA = re.compile(r"\S+(?: \S+)*")  # las celdas se separan con 2 o más espacios
_COMBO = re.compile(r"\s+[xX×]\s+")
_SEP_VALOR = re.compile(r"\s*[xX×]\s*")


def _normalizar_codigo(texto: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", texto.upper())


def _celdas(linea: str) -> list[tuple[int, int, str]]:
    return [(m.start(), m.end(), m.group()) for m in _CELDA.finditer(linea)]


def _clave(texto: str) -> str:
    return u.limpiar(texto).replace(".", "").strip()


def _sin_unidad(etiqueta: str) -> str:
    return " ".join(re.sub(r"[\(\[][^\)\]]*[\)\]]|[*:]", " ", etiqueta).split())


def _vocabulario(tipo: str) -> set[str]:
    palabras = set(_EXTRAS)
    for (t, _campo), d in CAMPOS.items():
        if t == tipo:
            for g in d["grupos"]:
                for frase in _frases(g):
                    palabras.add(frase.split()[0])
    return palabras


def _es_conocida(texto: str, vocab: set[str]) -> bool:
    """¿La etiqueta (o cada parte de «SUCCIÓN X DESCARGA») empieza con una palabra del diccionario?"""
    t = u.limpiar(_sin_unidad(texto)).replace(".", " ").strip()
    partes = [p.split() for p in _COMBO.split(t) if p.strip()]
    return bool(partes) and all(p and p[0] in vocab for p in partes)


def _unidad_de(etiqueta: str) -> str:
    """La unidad que dice el encabezado entre paréntesis: «(pulgadas)» → pulgadas, «(m/psi)» → m. «(Pmax)» no."""
    for dentro in re.findall(r"[\(\[]([^\)\]]*)[\)\]]", etiqueta):
        for candidato in (dentro, re.split(r"[/,;]", dentro)[0]):
            clave = u.limpiar_unidad(candidato)
            if clave and any(clave in tabla for tabla in u.MAGNITUDES.values()):
                return candidato.strip()
    return ""


def _etiqueta_y_unidad(etiqueta: str) -> tuple[str, str]:
    limpia = _sin_unidad(etiqueta)
    alias = _UNIDADES_COLUMNA.get(_clave(limpia))
    return alias if alias else (limpia, _unidad_de(etiqueta))


def _sin_parentesis_de_unidad(etiqueta: str) -> str:
    """Quita «(pulgadas)» o «[W]» pero deja «(Pmax)» o «(Voc)»: el símbolo ayuda a reconocer el dato."""
    def _quita(m):
        clave = u.limpiar_unidad(m.group(1))
        es_unidad = clave and any(clave in t for t in u.MAGNITUDES.values())
        return " " if es_unidad or re.fullmatch(r"[\d.,\s/]+", m.group(1)) else m.group()
    return " ".join(re.sub(r"[\(\[]([^\)\]]*)[\)\]]", _quita, etiqueta).replace("*", " ").split())


def _lineas_sinteticas(etiqueta: str, valor: str) -> list[str]:
    """«Etiqueta: valor unidad». «SUCCIÓN X DESCARGA (pulgadas)» con «1” x 1”» da una línea por parte."""
    nombres = [p for p in _COMBO.split(_sin_parentesis_de_unidad(etiqueta)) if p.strip()]
    valores = [v for v in _SEP_VALOR.split(valor.strip()) if v]
    unidad = _unidad_de(etiqueta)
    if len(nombres) > 1 and len(nombres) == len(valores):
        pares = list(zip(nombres, valores))
    else:
        pares = [(_sin_parentesis_de_unidad(etiqueta), valor.strip())]
    salida = []
    for nombre, v in pares:
        alias = _UNIDADES_COLUMNA.get(_clave(nombre))
        nombre, unidad_p = alias if alias else (nombre, unidad)
        con_unidad = v if (re.search(r"[A-Za-z\"”″'%°]", v) or not unidad_p) else f"{v} {unidad_p}"
        salida.append(f"{nombre}: {con_unidad}")
    return salida


# ── Fila por modelo ──────────────────────────────────────────────────────

def _es_encabezado(celdas, vocab) -> bool:
    return sum(_es_conocida(t, vocab) for _i, _f, t in celdas) >= 3


def _columnas(lineas: list[str], h: int, vocab: set[str]) -> list[dict]:
    """Las columnas del encabezado de la línea `h`, con el texto de las líneas contiguas (arriba y abajo) que
    caen en el mismo tramo: «SUCCIÓN X» / «DESCARGA» / «(pulgadas)» es una sola columna."""
    base = [(i, f, t) for i, f, t in _celdas(lineas[h])]
    centros = [(i + f) / 2 for i, f, _t in base]
    ancho_medio = sorted(b - a for a, b in zip(centros, centros[1:]))[len(centros) // 2 - 1] / 2 if len(centros) > 1 else 10
    cols = []
    for k, (i, f, t) in enumerate(base):
        izq = (centros[k - 1] + centros[k]) / 2 if k else centros[k] - max(ancho_medio, (f - i) / 2 + 2)
        der = (centros[k] + centros[k + 1]) / 2 if k + 1 < len(centros) else centros[k] + max(ancho_medio, (f - i) / 2 + 2)
        cols.append({"izq": izq, "der": der, "ini": i, "fin": f, "arriba": [], "centro": t, "abajo": []})

    def _col_de(i, f):
        c = (i + f) / 2
        return next((col for col in cols if col["izq"] <= c < col["der"]), None)

    arriba = [x for x in range(h - 1, max(-1, h - 3), -1)]
    for x in arriba:  # hasta 2 líneas arriba: solo celdas sin cifras
        if not lineas[x].strip():
            break
        for i, f, t in _celdas(lineas[x]):
            col = _col_de(i, f)
            if col and not re.search(r"\d", t):
                col["arriba"].insert(0, t)
    for x in range(h + 1, min(len(lineas), h + 4)):  # hasta 3 líneas abajo, mientras no empiece la tabla de datos
        celdas = _celdas(lineas[x])
        if not celdas or any(re.search(r"\d", t) and not re.fullmatch(r"[\(\[].*[\)\]]", t) for _i, _f, t in celdas
                             if not _es_conocida(t, vocab)):
            if celdas:
                break
            continue
        for i, f, t in celdas:
            col = _col_de(i, f)
            if col:
                col["abajo"].append(t)
    for col in cols:
        col["etiqueta"] = " ".join([*col["arriba"], col["centro"], *col["abajo"]])
    return cols


def _fila_por_modelo(lineas: list[str], modelo_n: str, vocab: set[str]) -> str:
    salida: list[str] = []
    for h, linea in enumerate(lineas):
        celdas = _celdas(linea)
        if not _es_encabezado(celdas, vocab):
            continue
        cols = _columnas(lineas, h, vocab)
        filas = []
        for x in range(h + 1, min(len(lineas), h + 60)):
            fila = _celdas(lineas[x])
            if x > h + 1 and _es_encabezado(fila, vocab):
                break
            if any(_normalizar_codigo(t) == modelo_n for _i, _f, t in fila):
                filas.append(fila)
        if len(filas) != 1:  # ninguna, o el modelo repetido: no se adivina
            continue
        asignadas: dict[int, list[str]] = {}
        huerfanas = []
        for i, f, t in filas[0]:
            if _normalizar_codigo(t) == modelo_n:
                continue
            c = (i + f) / 2
            k = next((n for n, col in enumerate(cols) if col["izq"] <= c < col["der"]), None)
            if k is None:
                huerfanas.append(t)
            else:
                asignadas.setdefault(k, []).append(t)
        for k, col in enumerate(cols):
            if not _es_conocida(col["etiqueta"], vocab) or not _es_conocida(col["centro"], vocab) or re.search(r"\d", col["centro"]):
                continue
            if _clave(col["centro"]) in ("a", "v", "w") and any(
                    len(re.findall(r"\bmm\b", lineas[x].lower())) >= 2 for x in range(max(0, h - 1), min(len(lineas), h + 4))):
                continue  # «A | mm | mm» de una tabla de dimensiones no es amperios
            valores = asignadas.get(k, [])
            if not valores and "pulg" in u.limpiar(_unidad_de(col["etiqueta"])):
                # Una celda combinada («1” x 1”») que pypdf pone fuera de su columna, en el extremo de la fila.
                valores = [v for t in huerfanas for v in _par_de_pulgadas(t)][:1]
            if len(valores) == 1:  # dos celdas en la misma columna o ninguna: sin dato, no se hereda de otra fila
                salida.extend(_lineas_sinteticas(col["etiqueta"], valores[0]))
        if salida:
            return "\n".join(salida)
    return ""


_PAR_PULGADAS = re.compile(r"(\d{1,2}(?:[.,]\d+)?|\d/\d)\s*[”\"″]\s*[xX×]\s*(\d{1,2}(?:[.,]\d+)?|\d/\d)\s*[”\"″]")


def _par_de_pulgadas(texto: str) -> list[str]:
    """«1” x 1”» dentro de una celda con basura pegada («81 X 1271” x 1”»): el primer par con medidas de tubería."""
    for i in range(len(texto)):
        m = _PAR_PULGADAS.match(texto, i)
        if m and all(0.25 <= u._valor(g) <= 12 for g in m.groups() if u._valor(g) is not None):
            return [f"{m.group(1)}” x {m.group(2)}”"]
    return []


# ── Columna por modelo (paneles) ─────────────────────────────────────────

def _encabezado_modelos(lineas: list[str], h: int) -> list[tuple[int, int, str]]:
    """(inicio, fin, código) de cada celda de la línea `h` que es un código de modelo, o código "" si no lo es.
    Un código partido en dos líneas («JAM72S30» y debajo «-560/LR») se une por posición; una serie con sufijos
    («JAM72S30-545 | -550 | -555») se completa con el prefijo del primero."""
    siguiente = _celdas(lineas[h + 1]) if h + 1 < len(lineas) else []
    base = None
    salida = []
    for i, f, t in _celdas(lineas[h]):
        t = t.strip()
        sufijo = next((tt for ii, ff, tt in siguiente if ii < f and ff > i and re.match(r"^[-/+]\s*\d", tt)), None)
        codigo = " " not in t and t[:1].isalnum() and re.search(r"\d", t) and re.search(r"[A-Za-z]", t)
        if t[:1] in "-/+" and base and re.match(r"^[-/+]\s*\d", t):
            salida.append((i, f, base + t.lstrip("-/+")))
        elif sufijo and codigo and len(t) >= 3:
            salida.append((i, f, t + sufijo))
        elif codigo and len(t) >= 5:
            salida.append((i, f, t))
            base = t[:t.rfind("-") + 1] if "-" in t else re.sub(r"\d+[A-Za-z/]*$", "", t)
        else:
            salida.append((i, f, ""))
    return salida


def _coincide(candidato: str, modelo_n: str) -> bool:
    c = _normalizar_codigo(candidato)
    if not c:
        return False
    return c == modelo_n or (min(len(c), len(modelo_n)) >= 6 and (c.startswith(modelo_n) or modelo_n.startswith(c)))


def _columna_por_modelo(lineas: list[str], modelo_n: str, vocab: set[str]) -> str:
    for h in range(len(lineas)):
        encabezado = _encabezado_modelos(lineas, h)
        cod = [(i, f, c) for i, f, c in encabezado if c]
        if len(cod) < 2:
            continue
        hallados = [n for n, (_i, _f, c) in enumerate(cod) if _coincide(c, modelo_n)]
        if len(hallados) != 1:
            continue
        pos = hallados[0]
        centros = [(i + f) / 2 for i, f, _c in cod]
        paso = (centros[-1] - centros[0]) / (len(centros) - 1)
        lim = [centros[0] - paso / 2, *[(a + b) / 2 for a, b in zip(centros, centros[1:])], centros[-1] + paso / 2]
        salida = []
        for x in range(h + 1, min(len(lineas), h + 70)):
            if sum(bool(c) for _i, _f, c in _encabezado_modelos(lineas, x)) >= 2:
                break  # otra tabla de modelos (NOCT, otra serie)
            fila = _celdas(lineas[x])
            izquierda = [(i, f, t) for i, f, t in fila if (i + f) / 2 < lim[0]]
            valores = [(i, f, t) for i, f, t in fila if (i + f) / 2 >= lim[0]]
            if not izquierda or not valores:
                continue
            etiqueta = " ".join(t for _i, _f, t in izquierda)
            if not _es_conocida(etiqueta, vocab):
                continue
            propios = []
            en_tabla = [t for i, f, t in valores if (i + f) / 2 <= lim[-1]]
            if len(cod) >= 3 and len(en_tabla) == 1:
                # Una sola celda en toda la fila de una tabla de 3 o más modelos es una celda combinada (la
                # tolerancia, el coeficiente de temperatura): pypdf la centra y ya no toca cada columna.
                salida.extend(_lineas_sinteticas(etiqueta, en_tabla[0]))
                continue
            for i, f, t in valores:
                cubre = [n for n, (a, b, _c) in enumerate(cod) if i < b and f > a]
                if len(cubre) >= 2:  # una celda combinada vale para todos los modelos que cubre
                    if pos in cubre:
                        propios.append(t)
                elif cubre == [pos] or (not cubre and lim[pos] <= (i + f) / 2 < lim[pos + 1]):
                    propios.append(t)
            if len(propios) == 1:
                salida.extend(_lineas_sinteticas(etiqueta, propios[0]))
        if salida:
            return "\n".join(salida)
    return ""


# ── Tabla de selección de bombas (modelo en filas, caudal en columnas) ─────

_NUM = re.compile(r"\d+(?:[.,]\d+)?")


def _numeros(celdas) -> list[float] | None:
    """Los valores de las celdas si TODAS son un número; None si alguna no lo es (una cifra mal leída no se cuela)."""
    if not celdas or not all(_NUM.fullmatch(t) for _i, _f, t in celdas):
        return None
    return [float(t.replace(",", ".")) for _i, _f, t in celdas]


def _encabezado_de_caudal(lineas: list[str], r: int) -> int | None:
    """Cuántas columnas de caudal tiene la tabla cuya fila de modelo es `r`: la línea más cercana arriba (hasta 8)
    con 5 o más cifras que empiezan en 0 y crecen (l/min o m³/h); el caudal 0 es lo que da la altura máxima."""
    for x in range(r - 1, max(-1, r - 9), -1):
        cifras = [(i, f, t) for i, f, t in _celdas(lineas[x]) if _NUM.fullmatch(t)]
        v = _numeros(cifras)
        if v and len(v) >= 5 and v[0] == 0 and v == sorted(v):
            return len(v)
    return None


def _curva_por_modelo(lineas: list[str], modelo_n: str) -> str:
    """«Carga máxima: 98 m» y «Potencia: 7,5 CV» de la fila del modelo en una tabla de selección de bombas: las
    últimas N cifras de la fila son la altura en m a cada caudal (N = columnas del encabezado) y, si el encabezado
    nombra CV/HP/kW, las cifras que van antes son la potencia en ese orden. Fila repetida, cifra ilegible o
    alturas que no bajan al subir el caudal: vacío."""
    hallados = []
    for r, linea in enumerate(lineas):
        celdas = _celdas(linea)
        if not celdas or _normalizar_codigo(celdas[0][2]) != modelo_n:
            continue
        n = _encabezado_de_caudal(lineas, r)
        if n is None:
            continue
        cifras = [c for c in celdas[1:] if _NUM.fullmatch(c[2])]
        alturas = _numeros(cifras[-n:])
        if alturas is None or len(cifras) < n or alturas != sorted(alturas, reverse=True):
            return ""
        hallados.append((r, cifras[:-n], alturas))
    if len(hallados) != 1:
        return ""
    r, antes, alturas = hallados[0]
    salida = [f"Carga máxima: {alturas[0]:g} m"]
    if len(antes) == 2 and antes[0][2] != antes[1][2]:  # CV y kW (1 CV = 0,7355 kW) aunque el OCR perdió el encabezado
        cv, kw = (float(c[2].replace(",", ".")) for c in antes)
        if cv > 0 and abs(kw / cv - 0.7355) < 0.03:
            return "\n".join([*salida, f"Potencia: {antes[0][2]} CV"])
    for x in range(r - 1, max(-1, r - 12), -1):
        unidades = [(i, t.lower()) for i, _f, t in _celdas(lineas[x]) if t.lower() in ("cv", "hp", "kw")]
        if unidades:
            if len(unidades) == len(antes) and unidades[0][1] in ("cv", "hp"):
                salida.append(f"Potencia: {antes[0][2]} {unidades[0][1].upper()}")
            break
    return "\n".join(salida)


def fila_del_modelo(texto_layout: str, modelo: str, tipo: str) -> str:
    """Texto sintético «Etiqueta: valor unidad» con los datos de `modelo` leídos de una tabla de la ficha
    (`texto_layout`: la salida de `texto_layout_de_pdf`), o "" si el modelo no aparece o la tabla es dudosa."""
    modelo_n = _normalizar_codigo(modelo or "")
    if not texto_layout or len(modelo_n) < 3:
        return ""
    tipo = _TIPOS.get(tipo, tipo)
    vocab = _vocabulario(tipo)
    lineas = re.sub(r"[\u00a0\u2007\u2009\u202f]", " ", texto_layout).splitlines()  # espacios duros: parte de la celda
    return (_fila_por_modelo(lineas, modelo_n, vocab) or _columna_por_modelo(lineas, modelo_n, vocab)
            or _curva_por_modelo(lineas, modelo_n))
