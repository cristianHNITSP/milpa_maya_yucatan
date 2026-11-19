"""
Las gráficas de datos del documento de propuesta (no las escenas: el pozo,
el riego y los planos viven en `escenas.py`).

Cada gráfica contesta UNA pregunta del agricultor y la respuesta va escrita
sobre la gráfica, no en una leyenda aparte:

- Barras del año: ¿cuánta agua pide cada mes y cuál decide el equipo?
- El sol del día: ¿a qué hora sale, se pone y pega fuerte?
- Paneles contra bomba: ¿a qué hora prendo y a qué hora apago?
- Agua del día: ¿a qué hora ya juntó lo que pide el cultivo?

Reglas de forma, iguales en todas (sistema de gráficas de la app):
ejes de números redondos (0, 5, 10, 15 y no 0, 4.9, 9.7, 14.6), la unidad
una sola vez arriba del eje, cuadrícula de filetes finos y lisos, líneas de
1.6 pt sin puntear, rellenos como lavado (10 a 30 %), el texto en tinta y
gris (el color lo lleva la marca, no la letra), las horas clave en negrita
SOBRE el eje de horas y los rótulos de cada línea de referencia al margen
derecho, sin encimarse. Las tres gráficas de horas comparten márgenes, así
que sus relojes caen alineados en la página.

Los colores se leen de `generador` al dibujar (no al importar): así siguen
a la paleta que eligió el usuario (`usar_paleta`). Todas se leen impresas en
blanco y negro: lo que importa se distingue por tono claro contra oscuro y
por su rótulo, nunca solo por el color.
"""
from __future__ import annotations

import math

from reportlab.graphics.shapes import Circle, Drawing, Line, Path, PolyLine, Polygon, String
from reportlab.pdfbase.pdfmetrics import stringWidth

from app.reportes import generador as g

TAM = 7.5            # números de los ejes y rótulos al margen
TAM_CLAVE = 8        # lo que hay que leer: horas de prender, apagar, el mes de diseño
MARGEN_DER = 78      # el canal de rótulos de las líneas de referencia
FILA = 10            # alto de un renglón de rótulos bajo el eje


# ── Piezas comunes ──────────────────────────────────────────────────────

def _t(d, x, y, cadena, tam=TAM, color=None, negrita=False, ancla="start"):
    d.add(String(x, y, cadena, fontName=g.NEGRITA if negrita else g.REGULAR,
                 fontSize=tam, fillColor=color or g.TINTA, textAnchor=ancla))


def _ancho(cadena, tam=TAM, negrita=False):
    return stringWidth(cadena, g.NEGRITA if negrita else g.REGULAR, tam)


def _claro(color, f):
    """El color mezclado con el papel, OPACO: un tono claro de barra que no
    deja ver la cuadrícula a través."""
    return g.colors.Color(*(1 - f + f * c for c in (color.red, color.green, color.blue)))


def _marcas(tope, cuantas=4):
    """Las marcas redondas del eje bajo `tope`: pasos de 1, 2 o 5 por
    potencia de diez (nada de 2.5, 5.0, 7.5: se leen como medidas)."""
    if tope <= 0:
        return [0.0]
    bruto = tope / cuantas
    mag = 10 ** math.floor(math.log10(bruto))
    paso = next(f * mag for f in (1, 2, 5, 10) if f * mag >= bruto - 1e-12)
    return [i * paso for i in range(int(tope / paso + 1e-9) + 1)]


def _cifra(v, marcas):
    """Formato es-MX (coma de miles, punto decimal); decimales solo si el
    paso del eje los tiene."""
    enteras = all(abs(m - round(m)) < 1e-9 for m in marcas)
    if v == 0:
        return "0"
    return f"{v:,.0f}" if enteras else f"{v:,.1f}"


def _izquierda(marcas):
    return max(_ancho(_cifra(m, marcas)) for m in marcas) + 7


def _cuadricula(d, marcas, Y, x0, x1, titulo=None, alto=None, evitar=()):
    """Filetes lisos y finos en las marcas, la base un poco más firme y el
    nombre del eje (con su unidad) una sola vez, arriba a la izquierda.

    Una marca a menos de 4 pt de una línea de referencia (`evitar`, en
    valores) se calla: pegadas, las dos se leían como una raya doble y el
    «10» junto a una raya de 9.8 hacía creer que pedía 10."""
    for i, m in enumerate(marcas):
        y = Y(m)
        if i and any(abs(y - Y(v)) < 4 for v in evitar):
            continue
        d.add(Line(x0, y, x1, y, strokeWidth=0.7 if i == 0 else 0.35,
                   strokeColor=g.GRIS if i == 0 else g.FILO,
                   strokeOpacity=0.75 if i == 0 else 1))
        _t(d, x0 - 5, y - 2.6, _cifra(m, marcas), color=g.GRIS, ancla="end")
    if titulo:
        _t(d, 0, alto - 8, titulo, color=g.GRIS)


def _suavizar(puntos, pasos=6):
    """Curva lisa por los puntos (cada media hora) SIN pasarse de los datos:
    interpolación cúbica monótona (Fritsch y Carlson). Una curva que se
    pasara dibujaría agua o sol que el cálculo no dice."""
    if len(puntos) < 3:
        return list(puntos)
    xs, ys = [p[0] for p in puntos], [p[1] for p in puntos]
    h = [xs[i + 1] - xs[i] for i in range(len(xs) - 1)]
    pend = [(ys[i + 1] - ys[i]) / h[i] if h[i] else 0.0 for i in range(len(h))]
    m = ([pend[0]] + [0.0 if pend[i - 1] * pend[i] <= 0 else (pend[i - 1] + pend[i]) / 2
                      for i in range(1, len(pend))] + [pend[-1]])
    for i, s in enumerate(pend):
        if s == 0:
            m[i] = m[i + 1] = 0.0
            continue
        a, b = m[i] / s, m[i + 1] / s
        if a * a + b * b > 9:
            k = 3 / math.hypot(a, b)
            m[i], m[i + 1] = k * a * s, k * b * s
    salida = []
    for i in range(len(h)):
        if not h[i]:
            continue
        for j in range(pasos):
            t = j / pasos
            t2, t3 = t * t, t * t * t
            salida.append((xs[i] + t * h[i],
                           (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i]
                           + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1]))
    salida.append(puntos[-1])
    return salida


def _hasta_la_puesta(puntos, puesta, al_final=None):
    """La curva viene cada media hora desde la salida, así que su último
    punto cae hasta media hora antes de la puesta. Se cierra en la puesta:
    con potencia cero (`al_final=0`) o con el agua que ya juntó (`None`)."""
    if puntos and puesta is not None and puesta > puntos[-1][0] + 0.01:
        return puntos + [(puesta, puntos[-1][1] if al_final is None else al_final)]
    return puntos


def _valor_en(puntos, x):
    """La curva en la hora `x` (interpolación lineal sobre la curva densa)."""
    if not puntos:
        return 0.0
    if x <= puntos[0][0]:
        return puntos[0][1]
    for (x0, y0), (x1, y1) in zip(puntos, puntos[1:]):
        if x0 <= x <= x1:
            return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return puntos[-1][1]


def _tramo(puntos, a, b):
    """El pedazo de la curva entre las horas `a` y `b`, con sus bordes."""
    a, b = max(a, puntos[0][0]), min(b, puntos[-1][0])
    if b <= a:
        return []
    return ([(a, _valor_en(puntos, a))] + [p for p in puntos if a < p[0] < b]
            + [(b, _valor_en(puntos, b))])


def _area(d, puntos, X, Y, color, alfa):
    if len(puntos) < 2:
        return
    base = Y(0)
    plano = [X(puntos[0][0]), base]
    for x, y in puntos:
        plano += [X(x), Y(y)]
    plano += [X(puntos[-1][0]), base]
    d.add(Polygon(plano, fillColor=g._transparente(color, alfa), strokeColor=None))


def _linea(d, puntos, X, Y, color, grueso=1.6):
    if len(puntos) >= 2:
        d.add(PolyLine([v for x, y in puntos for v in (X(x), Y(y))], strokeColor=color,
                       strokeWidth=grueso, strokeLineCap=1, strokeLineJoin=1))


def _punto(d, x, y, color):
    """Un punto con anillo del color del papel: se lee aunque cruce otra línea."""
    d.add(Circle(x, y, 3.3, fillColor=color, strokeColor=g.colors.white, strokeWidth=1.3))


def _colocar_claves(claves, X, x_min, x_max):
    """Las horas que importan (prender, apagar, sale el sol) van en negrita
    sobre el eje de horas. Si dos se tocan, la segunda baja un renglón.
    Devuelve [(x del rótulo, x de la hora, texto, renglón)]."""
    puestas = []
    for hora, texto in claves:
        w = _ancho(texto, TAM_CLAVE, True)
        cx = min(max(X(hora), x_min + w / 2), x_max - w / 2)
        fila = 0
        while any(f == fila and abs(cx - ox) < (w + ow) / 2 + 6 for ox, _, _, f, ow in puestas):
            fila += 1
        puestas.append((cx, X(hora), texto, fila, w))
    return puestas


def _eje_horas(d, X, h0, h1, y, puestas, x_min, x_max):
    """El reloj del día: cada dos horas en gris; las horas clave encima, en
    tinta y negrita. Una hora redonda que chocaría con una clave se calla."""
    for cx, xh, texto, fila, w in puestas:
        d.add(Line(xh, y, xh, y - 3, strokeColor=g.TINTA, strokeWidth=0.7))
        _t(d, cx, y - 11 - FILA * fila, texto, TAM_CLAVE, negrita=True, ancla="middle")
    for h in range(math.ceil(h0), math.floor(h1) + 1):
        if h % 2:
            continue
        x, texto = X(h), f"{h:02d}:00"
        w = _ancho(texto)
        if x - w / 2 < x_min - 4 or x + w / 2 > x_max + 4:
            continue
        if any(f == 0 and abs(x - cx) < (w + cw) / 2 + 5 for cx, _, _, f, cw in puestas):
            continue
        d.add(Line(x, y, x, y - 2.5, strokeColor=g.GRIS, strokeWidth=0.4))
        _t(d, x, y - 11, texto, color=g.GRIS, ancla="middle")


def _al_margen(d, x_linea, x, rotulos, y_min, y_max, separacion=19):
    """Los rótulos de las líneas de referencia, al margen derecho y a la
    altura de su línea. Si dos quedan encimados se separan lo justo y un
    filete corto los une a su línea.

    `rotulos`: [(y de la línea, título, detalle)]."""
    orden = sorted(rotulos, key=lambda r: r[0])
    ys = [r[0] for r in orden]
    for i in range(1, len(ys)):
        ys[i] = max(ys[i], ys[i - 1] + separacion)
    if ys and ys[-1] > y_max:
        corrimiento = ys[-1] - y_max
        ys = [v - corrimiento for v in ys]
    if ys and ys[0] < y_min:
        ys = [v + (y_min - ys[0]) for v in ys]
    for (y_linea, titulo, detalle), y in zip(orden, ys):
        if abs(y - y_linea) > 1:
            d.add(PolyLine([x_linea, y_linea, x_linea + 3, y_linea, x - 3, y + 1.5], strokeColor=g.GRIS,
                           strokeWidth=0.4))
        _t(d, x, y + 0.8, titulo, negrita=True)
        if detalle:
            _t(d, x, y - 8, detalle, color=g.GRIS)


# ── Barras del año ──────────────────────────────────────────────────────

def barras(valores, etiquetas, ancho, alto, destacar=None, unidad=""):
    """¿Cuánta agua pide cada mes y cuál decide el equipo? Una sola serie:
    el mes que dimensiona a todo color y con su cifra encima; los demás en
    un tono claro, leídos con el eje (la tabla de abajo trae cada número)."""
    maximo = max([v for v in valores if v is not None] or [0])
    if maximo <= 0:
        # Sin datos no se dibuja un eje vacío que parezca una gráfica rota.
        d = Drawing(ancho, 16)
        _t(d, 0, 4, "Sin datos mensuales registrados", 8, color=g.GRIS)
        return d
    d = Drawing(ancho, alto)
    marcas = _marcas(maximo, 5)
    tope = max(maximo * 1.16, marcas[-1])
    izq, inf, sup = _izquierda(marcas), 17, 4
    ux, uy = ancho - izq, alto - inf - sup

    def Y(v):
        return inf + v / tope * uy

    _cuadricula(d, marcas, Y, izq, ancho)
    if destacar is None:
        destacar = max(range(len(valores)), key=lambda i: valores[i] or 0)
        todas_fuertes = True
    else:
        todas_fuertes = False
    paso = ux / len(valores)
    grueso = min(paso * 0.56, 24)
    for i, v in enumerate(valores):
        cx = izq + (i + 0.5) * paso
        fuerte = todas_fuertes or i == destacar
        if v is not None and v > 0:
            # Esquinas redondas solo arriba: la barra nace de la base.
            alto_b = max(Y(v) - inf, 1.2)
            r = min(2.4, grueso / 2, alto_b)
            x0, x1, y0, y1 = cx - grueso / 2, cx + grueso / 2, inf, inf + alto_b
            p = Path(fillColor=g.AZUL if fuerte else _claro(g.AZUL, 0.32), strokeColor=None)
            p.moveTo(x0, y0)
            p.lineTo(x0, y1 - r)
            p.curveTo(x0, y1 - r * 0.45, x0 + r * 0.45, y1, x0 + r, y1)
            p.lineTo(x1 - r, y1)
            p.curveTo(x1 - r * 0.45, y1, x1, y1 - r * 0.45, x1, y1 - r)
            p.lineTo(x1, y0)
            p.closePath()
            d.add(p)
        if i == destacar and v:
            _t(d, cx, Y(v) + 4, f"{v:,.1f}{unidad}", TAM_CLAVE, negrita=True, ancla="middle")
        _t(d, cx, inf - 11, etiquetas[i], TAM_CLAVE if i == destacar and not todas_fuertes else TAM,
           color=g.TINTA if i == destacar and not todas_fuertes else g.GRIS,
           negrita=i == destacar and not todas_fuertes, ancla="middle")
    return d


# ── Las gráficas del día ────────────────────────────────────────────────

class _Dia:
    """El lienzo compartido de las gráficas de horas: mismo margen izquierdo,
    mismo canal de rótulos a la derecha, mismo reloj."""

    def __init__(self, ancho, alto, h0, h1, tope, claves, sup=18):
        self.izq = 34  # fijo, no según las cifras: así los relojes de la página coinciden
        self.ux = ancho - self.izq - MARGEN_DER
        self.h0, self.h1 = h0, h1
        self.puestas = _colocar_claves(claves, self.X, self.izq, self.izq + self.ux)
        filas = max([p[3] for p in self.puestas] + [0])
        self.inf = 17 + FILA * filas
        self.alto = alto + FILA * filas
        self.uy = self.alto - self.inf - sup
        self.tope = tope
        self.d = Drawing(ancho, self.alto)

    def X(self, h):
        return self.izq + (h - self.h0) / (self.h1 - self.h0) * self.ux

    def Y(self, v):
        return self.inf + min(max(v, 0), self.tope) / self.tope * self.uy

    def fondo(self, titulo, evitar=(), cuantas=4):
        """La cuadrícula y el reloj. Si las marcas redondas caen todas
        encima de las líneas de referencia, se prueba un paso más fino: un
        eje con solo el 0 no deja leer nada. Con una que quede basta: un
        paso más fino con huecos se lee peor."""
        evitar = [v for v in evitar if v > 0]

        def libres(marcas):
            return [m for m in marcas[1:] if all(abs(self.Y(m) - self.Y(v)) >= 4 for v in evitar)]

        marcas = _marcas(self.tope, cuantas)
        for mas in (cuantas + 1, cuantas + 2, cuantas + 4):
            if libres(marcas) or not evitar:
                break
            marcas = _marcas(self.tope, mas)
        _cuadricula(self.d, marcas, self.Y, self.izq, self.izq + self.ux, titulo, self.alto, evitar)
        _eje_horas(self.d, self.X, self.h0, self.h1, self.inf, self.puestas,
                   self.izq, self.izq + self.ux + MARGEN_DER - 6)

    def caida(self, h, v):
        """Un filete fino del punto al eje: lleva el ojo a la hora."""
        self.d.add(Line(self.X(h), self.inf, self.X(h), self.Y(v) - 3.3,
                        strokeColor=g.TINTA, strokeWidth=0.5, strokeOpacity=0.55))


def sol(sol, ancho, h0, h1, alto=124):
    """¿A qué hora sale el sol, a qué hora se pone y cuándo pega fuerte? La
    campana del día claro típico del mes; la franja de sol fuerte es la
    parte más oscura de la campana, con su horario escrito encima."""
    curva = [(float(c["hora"]), float(c.get("irradiancia_w_m2") or 0)) for c in sol.get("curva") or []]
    pico = max([v for _, v in curva] + [1000.0])
    salida, puesta = g._hora(sol.get("salida_sol")), g._hora(sol.get("puesta_sol"))
    curva = _hasta_la_puesta(curva, puesta, 0.0)
    claves = [(h, f"{r} {sol[k]}") for h, r, k in ((salida, "Sale", "salida_sol"),
                                                    (puesta, "Se pone", "puesta_sol")) if h is not None]
    L = _Dia(ancho, alto, h0, h1, pico * 1.02, claves, sup=30)
    d, X, Y = L.d, L.X, L.Y
    L.fondo("Fuerza del sol (W/m²)", cuantas=3)
    lisa = _suavizar(curva)
    if len(lisa) >= 2:
        _area(d, lisa, X, Y, g.ORO, 0.16)
        desde, hasta = g._hora(sol.get("pico_desde")), g._hora(sol.get("pico_hasta"))
        if desde is not None and hasta is not None and hasta > desde:
            _area(d, _tramo(lisa, desde, hasta), X, Y, g.ORO, 0.4)
            # Corchete sobre la franja, con su horario: la respuesta, escrita.
            y = Y(pico) + 7
            for x in (X(desde), X(hasta)):
                d.add(Line(x, y, x, y - 3.5, strokeColor=g.TINTA, strokeWidth=0.6))
            d.add(Line(X(desde), y, X(hasta), y, strokeColor=g.TINTA, strokeWidth=0.6))
            _t(d, (X(desde) + X(hasta)) / 2, y + 4.5,
               f"Sol fuerte de {sol['pico_desde']} a {sol['pico_hasta']}", TAM_CLAVE,
               negrita=True, ancla="middle")
        _linea(d, lisa, X, Y, g.NARANJA)
    for h, _ in claves:
        _punto(d, X(h), L.inf, g.NARANJA)
    return d


def horas_pico(mes, supuestos, ancho, h0, h1, p_max, alto=150):
    """¿A qué hora prendo la bomba y a qué hora la apago? La potencia de los
    paneles a lo largo del día contra dos rayas: lo que pide la bomba para
    ir a tope y lo que necesita para regar con presión. Lo oscuro bajo la
    curva es el rato que la bomba trabaja; sus dos bordes, las horas de
    prender y de apagar, se leen en negrita sobre el reloj."""
    curva = [(float(c["hora"]), float(c.get("potencia_w") or 0)) for c in mes.get("curva") or []]
    lisa = _suavizar(_hasta_la_puesta(curva, g._hora(mes.get("puesta_sol")), 0.0))
    pb = float(supuestos.get("potencia_bomba_w") or 0)
    umbral = float(mes.get("umbral_potencia_w") or 0)
    arranque, apagado = g._hora(mes.get("arranque")), g._hora(mes.get("apagado"))
    puesta = g._hora(mes.get("puesta_sol"))
    riega = not mes.get("sin_riego") and arranque is not None and len(lisa) >= 2
    fin = apagado if apagado is not None else (puesta or h1)
    claves = []
    if riega:
        claves.append((arranque, f"Prender a las {mes['arranque']}"))
        claves.append((fin, f"Apagar a las {mes['apagado']}" if apagado is not None
                       else "Apagar al ponerse el sol"))
    L = _Dia(ancho, alto, h0, h1, p_max, claves, sup=16)
    d, X, Y = L.d, L.X, L.Y
    L.fondo("Potencia de los paneles (W)", (pb, umbral))
    x_der = L.izq + L.ux

    if len(lisa) >= 2:
        _area(d, lisa, X, Y, g.AZUL, 0.08)
    if riega:
        _area(d, _tramo(lisa, arranque, fin), X, Y, g.AZUL, 0.3)
        horas = mes.get("horas_bombeo") or (fin - arranque)
        medio = (max(arranque, h0) + min(fin, h1)) / 2
        dura = f"{round(horas * 60)} min" if horas < 1 else f"{horas:,.1f} h".replace(".0 h", " h")
        _t(d, X(medio), L.inf + 6, f"Bombea {dura}", TAM_CLAVE, negrita=True, ancla="middle")
    rotulos = []
    for valor, color, rayas, titulo, detalle in (
            (pb, g.TINTA, None, "Bomba a tope", f"{pb:,.0f} W"),
            (umbral, g.NARANJA, [3, 2], "Riega con presión", f"desde {umbral:,.0f} W")):
        if 0 < valor <= p_max:
            d.add(Line(L.izq, Y(valor), x_der, Y(valor), strokeColor=color, strokeWidth=0.9,
                       strokeDashArray=rayas))
            rotulos.append((Y(valor), titulo, detalle))
    _linea(d, lisa, X, Y, g.AZUL)
    if riega:
        for h in (arranque, fin):
            v = _valor_en(lisa, h)
            L.caida(h, v)
            _punto(d, X(h), Y(v), g.AZUL)
    elif mes.get("sin_riego"):
        _t(d, (L.izq + x_der) / 2, L.inf + L.uy * 0.45, "Este mes no hace falta regar",
           TAM_CLAVE, negrita=True, ancla="middle")
    _al_margen(d, x_der, x_der + 7, rotulos, L.inf + 8, L.alto - 6)
    return d


def apagado(meses, ancho, h0, h1, alto=150):
    """¿A qué hora ya juntó la bomba el agua del día? El agua acumulada
    sube con el sol; donde toca la raya de lo que pide el cultivo, se apaga.
    El mes que dimensiona va a todo color; el de lluvia, en gris claro, de
    contexto. Cada raya lleva su mes y su cantidad al margen."""
    demandas = [float(m.get("demanda_m3_dia") or 0) for m, _ in meses]
    tope = max(demandas + [0.01]) * 1.08
    claves, trazos = [], []
    for (mes, color), demanda, fuerte in zip(meses, demandas, (True, False)):
        lisa = _suavizar(_hasta_la_puesta(
            [(float(c["hora"]), float(c.get("agua_m3") or 0)) for c in mes.get("curva") or []],
            g._hora(mes.get("puesta_sol"))))
        h_ap = g._hora(mes.get("apagado"))
        tono = color if fuerte else g._transparente(color, 0.5)
        if demanda > 0 and lisa:
            fin = h_ap if h_ap is not None else lisa[-1][0]
            claves.append((fin, f"Apagar a las {mes['apagado']}" if h_ap is not None
                           else "Apagar al ponerse el sol"))
        trazos.append((mes, demanda, lisa, h_ap, tono, fuerte, color))
    L = _Dia(ancho, alto, h0, h1, tope, claves, sup=16)
    d, X, Y = L.d, L.X, L.Y
    L.fondo("Agua juntada en el día (m³)", demandas)
    x_der = L.izq + L.ux
    rotulos = []
    # Primero el de contexto, encima el que dimensiona.
    for mes, demanda, lisa, h_ap, tono, fuerte, mes_color in reversed(trazos):
        if demanda <= 0:
            continue
        d.add(Line(L.izq, Y(demanda), x_der, Y(demanda), strokeWidth=0.7,
                   strokeColor=g._transparente(mes_color, 0.75 if fuerte else 0.4)))
        rotulos.append((Y(demanda), mes["nombre"].capitalize(), f"pide {demanda:,.1f} m³"))
        if not lisa:
            continue
        fin = h_ap if h_ap is not None else lisa[-1][0]
        # La curva termina donde se apaga: después la bomba ya no mueve agua.
        tramo = _tramo(lisa, lisa[0][0], fin)
        if fuerte:
            _area(d, tramo, X, Y, tono, 0.1)
        _linea(d, tramo, X, Y, tono, 1.8 if fuerte else 1.4)
        v = _valor_en(lisa, fin)
        L.caida(fin, v)
        _punto(d, X(fin), Y(v), tono if fuerte else g.GRIS)
    _al_margen(d, x_der, x_der + 7, rotulos, L.inf + 8, L.alto - 6)
    return d
