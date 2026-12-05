"""Las ilustraciones de COSAS del PDF de propuesta: el sistema armado, el
riego, el croquis de zonas y el plano de aspersores.

Separado de `generador.py` porque aquí vive el oficio del dibujo
(proyección oblicua, luz por caras, texturas de suelo, rótulos con fondo) y
allá el documento. Los colores se leen de `generador` A LA HORA DE DIBUJAR:
`usar_paleta` reasigna sus globales y así el dibujo sigue a la paleta.

Convenciones de las escenas en perspectiva (proyección oblicua «de gabinete»,
la de los bloques diagrama de geología): x a la derecha, y hacia el fondo
(sube a 30° y se acorta a la mitad), z hacia arriba, con z = 0 en el suelo.
La cara del frente queda sin deformar, así que las profundidades se acotan
de verdad sobre ella. La luz viene de arriba a la izquierda: arriba claro,
frente medio, costado oscuro.
"""
from __future__ import annotations

import math
import random

from reportlab.graphics.shapes import (Circle, Drawing, Ellipse, Group, Line,
                                       Polygon, PolyLine, Rect, String)
from reportlab.lib import colors
from reportlab.pdfbase.pdfmetrics import stringWidth

from app.reportes import generador as g

BLANCO = colors.white


# ── Color ───────────────────────────────────────────────────────────────

def mezcla(a, b, t):
    """`a` llevado hacia `b` en una fracción `t`: tintes y sombras opacos
    (imprimen igual en cualquier impresora, a diferencia de la transparencia)."""
    return colors.Color(a.red + (b.red - a.red) * t, a.green + (b.green - a.green) * t,
                        a.blue + (b.blue - a.blue) * t)


def claro(c, t):
    return mezcla(c, BLANCO, t)


def oscuro(c, t):
    return mezcla(c, g.TINTA, t)


def alfa(c, a):
    return colors.Color(c.red, c.green, c.blue, a)


# ── Trazos ──────────────────────────────────────────────────────────────

def _plano(pts):
    return [v for p in pts for v in p]


def poli(d, pts, relleno=None, filo=None, grosor=0.5):
    d.add(Polygon(_plano(pts), fillColor=relleno, strokeColor=filo,
                  strokeWidth=grosor, strokeLineJoin=1))


def linea(d, a, b, color, grosor=0.6, guiones=None, punta=1):
    d.add(Line(a[0], a[1], b[0], b[1], strokeColor=color, strokeWidth=grosor,
               strokeLineCap=punta, strokeDashArray=guiones))


def trazo(d, pts, color, grosor=0.6, guiones=None, punta=1):
    d.add(PolyLine(_plano(pts), strokeColor=color, strokeWidth=grosor,
                   strokeLineCap=punta, strokeLineJoin=1, strokeDashArray=guiones))


def tubo(d, pts, color, filo, grosor):
    """Un tubo con volumen: filo oscuro, cuerpo y un brillo fino arriba."""
    trazo(d, pts, filo, grosor + 1.3)
    trazo(d, pts, color, grosor)
    trazo(d, [(x - 0.2, y + grosor * 0.22) for x, y in pts], claro(color, 0.55), grosor * 0.28)


def flecha(d, x, y, ang, color, tam=3.2):
    """Una punta de flecha en (x, y) apuntando a `ang` (radianes)."""
    c, s = math.cos(ang), math.sin(ang)
    poli(d, [(x + c * tam, y + s * tam),
             (x - c * tam * 0.6 - s * tam * 0.62, y - s * tam * 0.6 + c * tam * 0.62),
             (x - c * tam * 0.6 + s * tam * 0.62, y - s * tam * 0.6 - c * tam * 0.62)], color)


def ancho_de(texto, tam, fuente=None):
    return stringWidth(texto, fuente or g.REGULAR, tam)


def rotulo(d, x, y, texto, tam=6.8, color=None, fuente=None, ancla="start", fondo=None):
    """Texto con un fondo opcional (el papel de la escena) para que se lea
    sobre texturas y líneas sin encimarse."""
    fuente = fuente or g.REGULAR
    if fondo is not None:
        w = ancho_de(texto, tam, fuente)
        x0 = x - (w if ancla == "end" else w / 2 if ancla == "middle" else 0)
        d.add(Rect(x0 - 1.8, y - tam * 0.28, w + 3.6, tam * 1.18, rx=1.6, ry=1.6,
                   fillColor=fondo, strokeColor=None))
    d.add(String(x, y, texto, fontName=fuente, fontSize=tam,
                 fillColor=color or g.TINTA, textAnchor=ancla))


def guia(d, a, b, color=None):
    """Una línea de llamada: del objeto (punto) al rótulo."""
    color = color or g.TINTA
    linea(d, a, b, color, 0.45)
    d.add(Circle(a[0], a[1], 0.9, fillColor=color, strokeColor=None))


def cota(d, a, b, texto, lado=1, tam=6.6, color=None, fondo=BLANCO, sep=4):
    """Cota de plano: línea de medida con topes oblicuos (como en arquitectura)
    y la cifra al lado o encima. Sirve en cualquier dirección."""
    color = color or g.TINTA
    ax, ay = a
    bx, by = b
    linea(d, a, b, color, 0.5)
    for x, y in (a, b):
        linea(d, (x - 2, y - 2), (x + 2, y + 2), color, 0.7)
    vertical = abs(bx - ax) < abs(by - ay)
    mx, my = (ax + bx) / 2, (ay + by) / 2
    if vertical:
        rotulo(d, mx + sep * lado, my - tam * 0.35, texto, tam, color,
               ancla="start" if lado > 0 else "end", fondo=fondo)
    else:
        rotulo(d, mx, my + (2.4 if lado > 0 else -tam - 2), texto, tam, color,
               ancla="middle", fondo=fondo)


def nivel_agua(d, x, y, color, tam=3.4):
    """El símbolo de nivel freático de los planos: triángulo invertido con dos
    rayitas debajo."""
    poli(d, [(x - tam, y + tam * 1.5), (x + tam, y + tam * 1.5), (x, y)], BLANCO, color, 0.6)
    linea(d, (x - tam * 0.75, y - 1.4), (x + tam * 0.75, y - 1.4), color, 0.6)
    linea(d, (x - tam * 0.4, y - 2.8), (x + tam * 0.4, y - 2.8), color, 0.6)


# ── Proyección oblicua ──────────────────────────────────────────────────

class Vista:
    """De metros-dibujo (x, y, z) al papel. `kx, ky`: cuánto avanza un punto
    en el papel por cada unidad hacia el fondo (30°, acortado a 0.48)."""

    def __init__(self, ox, oy, kx=0.416, ky=0.24):
        self.ox, self.oy, self.kx, self.ky = ox, oy, kx, ky

    def __call__(self, x, y, z=0.0):
        return (self.ox + x + y * self.kx, self.oy + z + y * self.ky)

    def caja(self, d, x0, y0, z0, x1, y1, z1, color, filo=None, grosor=0.4):
        """Un prisma con luz por caras: arriba claro, frente medio, costado
        derecho oscuro."""
        P = self
        filo = filo or oscuro(color, 0.55)
        poli(d, [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], color, filo, grosor)
        poli(d, [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)],
             oscuro(color, 0.22), filo, grosor)
        poli(d, [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)],
             claro(color, 0.35), filo, grosor)

    def circulo_suelo(self, cx, cy, r, z=0.0, n=40):
        return [self(cx + r * math.cos(t), cy + r * math.sin(t), z)
                for t in (2 * math.pi * k / n for k in range(n))]


# ── Texturas (con semilla fija: el mismo dibujo en cada documento) ─────

def textura_piedra(d, x0, y0, x1, y1, color, rng, densidad=0.010):
    """Laja de Yucatán: lajas sueltas y estratos cortados, sin salirse del
    rectángulo (el PDF no recorta formas sueltas)."""
    n = int((x1 - x0) * (y1 - y0) * densidad)
    for _ in range(n):
        w = rng.uniform(3, 9)
        h = rng.uniform(1.2, 2.6)
        x = rng.uniform(x0 + 1, x1 - w - 1)
        y = rng.uniform(y0 + 1, y1 - h - 1)
        sesgo = rng.uniform(-0.8, 0.8)
        poli(d, [(x, y), (x + w, y + sesgo), (x + w - 0.8, y + h + sesgo),
                 (x + 0.6, y + h)], None, color, 0.35)
    for _ in range(int((y1 - y0) / 9)):
        y = rng.uniform(y0 + 2, y1 - 2)
        x = rng.uniform(x0, x1 - 30)
        largo = rng.uniform(14, 40)
        trazo(d, [(x, y), (x + largo * 0.4, y + 0.6), (min(x + largo, x1 - 1), y - 0.3)], color, 0.35)


def textura_tierra(d, x0, y0, x1, y1, color, rng, densidad=0.06):
    """Kancab, la tierra roja: punteado fino."""
    for _ in range(int((x1 - x0) * (y1 - y0) * densidad)):
        d.add(Circle(rng.uniform(x0 + 0.6, x1 - 0.6), rng.uniform(y0 + 0.6, y1 - 0.6),
                     rng.uniform(0.25, 0.5), fillColor=color, strokeColor=None))


# ── Piezas ──────────────────────────────────────────────────────────────

def planta(d, x, y, alto, color):
    """Una mata de milpa vista de lado: tallo y cuatro hojas que se arquean."""
    linea(d, (x, y), (x, y + alto), color, 0.75)
    for k, (lado, h) in enumerate(((-1, 0.35), (1, 0.5), (-1, 0.68), (1, 0.82))):
        yb = y + alto * h
        trazo(d, [(x, yb), (x + lado * alto * 0.28, yb + alto * 0.16),
                  (x + lado * alto * 0.46, yb + alto * 0.02)], color, 0.6)


def panel_solar(d, P, x0, x1, y0, y1, z0, z1, filas=3, cols=6):
    """Un panel inclinado (de y0, z0 abajo a y1, z1 arriba) con sus celdas, su
    marco de aluminio y un reflejo del cielo."""
    vidrio = mezcla(g.TINTA, g.AGUA, 0.28)
    esquinas = [P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z1), P(x0, y1, z1)]
    poli(d, esquinas, vidrio, oscuro(vidrio, 0.4), 0.5)
    rejilla = claro(vidrio, 0.28)
    for i in range(1, cols):
        t = i / cols
        x = x0 + (x1 - x0) * t
        linea(d, P(x, y0, z0), P(x, y1, z1), rejilla, 0.3)
    for j in range(1, filas):
        t = j / filas
        linea(d, P(x0, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t),
              P(x1, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t), rejilla, 0.3)
    # El reflejo: una franja clara en diagonal sobre el vidrio.
    def en(u, v):
        return P(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v, z0 + (z1 - z0) * v)
    poli(d, [en(0.18, 0), en(0.34, 0), en(0.58, 1), en(0.42, 1)], alfa(BLANCO, 0.16))
    # Marco de aluminio: el canto de abajo, que da la luz.
    linea(d, P(x0, y0, z0), P(x1, y0, z0), claro(g.GRIS, 0.5), 1.1)


# ── El sistema armado ───────────────────────────────────────────────────

def sistema(profundidad_m, mat, ancho, alto=176, abatimiento_m=None, kwp=None,
            tipo_bomba=None, de_quien="las de esta propuesta"):
    """Bloque diagrama: un trozo de terreno cortado de frente. En el corte se
    ve el pozo atravesando la tierra roja y la laja hasta el agua, el cono que
    se forma al bombear y la bomba; arriba, los paneles con su estructura, el
    controlador junto al brocal, la tubería que sale hacia los mecates y los
    surcos con su cinta (o los aspersores) que se alejan. El agua es azul y
    gruesa; la energía, dorada y punteada: los dos caminos se distinguen solos.

    El dibujo no está a escala (100 m de tubería y 4 m de pozo no caben juntos):
    las medidas van en las cotas y en los rótulos, con los números de la zona.

    `tipo_bomba`: 'sumergible', 'superficie', 'ambas' (cumplen de los dos: se
    dibuja la sumergible y el rótulo lo dice) o None (sumergible, «Bomba»).
    `de_quien`: de dónde son las medidas («de un ejemplo» en la pantalla de
    bienvenida, que no es de ninguna parcela).
    """
    rng = random.Random(11)  # nosec B311
    d = Drawing(ancho, alto)
    TINTA, GRIS, AGUA, ORO = g.TINTA, g.GRIS, g.AGUA, g.ORO
    papel = BLANCO
    d.add(Rect(0.5, 0.5, ancho - 1, alto - 1, rx=9, ry=9, fillColor=g.GRIS_SUAVE,
               strokeColor=alfa(g.FILO, 0.9), strokeWidth=0.6))

    # ── Geometría del bloque ──
    prof = float(profundidad_m) if profundidad_m else None
    abat = float(abatimiento_m) if abatimiento_m else 0.0
    Db = 250.0                      # fondo del bloque
    Hs = max(alto - 114.0, 56.0)    # lo que se ve bajo tierra: el resto es cielo y terreno
    margen_izq = 40.0               # para las cotas fuera del bloque
    Wb = ancho - margen_izq - 16 - Db * 0.416
    P = Vista(margen_izq, 12 + Hs)

    # Escala de la profundidad: el agua al bombear a dos tercios del corte.
    hondo = (prof or 6.0) + abat
    k = (Hs * 0.6) / hondo
    z_est = -(prof or 6.0) * k
    z_din = -hondo * k

    xw, rw = 118.0, 6.5             # el pozo: en el frente, para que el corte lo parta
    suelo_top = claro(mezcla(g.SUELO, g.MILPA, 0.18), 0.1)
    kancab = claro(mezcla(g.NARANJA, g.ROJIZO, 0.4), 0.72)
    laja = claro(mezcla(g.SUELO, g.GRIS, 0.22), 0.25)
    agua_roca = mezcla(laja, AGUA, 0.38)
    z_tierra = -7.0

    # Cara de arriba (el terreno).
    poli(d, [P(0, 0), P(Wb, 0), P(Wb, Db), P(0, Db)], suelo_top, oscuro(suelo_top, 0.25), 0.5)
    # Costado derecho, con sus capas.
    def costado(z0, z1, color):
        poli(d, [P(Wb, 0, z0), P(Wb, Db, z0), P(Wb, Db, z1), P(Wb, 0, z1)], oscuro(color, 0.16))
    costado(z_tierra, 0, kancab)
    costado(z_est, z_tierra, laja)
    costado(-Hs, z_est, agua_roca)
    poli(d, [P(Wb, 0, -Hs), P(Wb, Db, -Hs), P(Wb, Db, 0), P(Wb, 0, 0)], None,
         oscuro(laja, 0.5), 0.5)

    # Cara del frente: tierra roja, laja y la laja con agua bajo el nivel.
    fx0, fy0 = P(0, 0, -Hs)
    fx1, _ = P(Wb, 0, 0)
    d.add(Rect(fx0, fy0, Wb, Hs, fillColor=laja, strokeColor=None))
    def z_agua(x):
        """El nivel del agua en el corte: plano lejos del pozo y hundido en
        cono junto a él (eso es el abatimiento)."""
        if abs(x - xw) <= rw:
            return z_din
        return z_est - (z_din - z_est) * -math.exp(-(abs(x - xw) - rw) / 22.0)
    curva = [(x, z_agua(x)) for x in [i * Wb / 120 for i in range(121)] + [xw - rw, xw + rw]]
    curva.sort()
    poli(d, [P(0, 0, -Hs)] + [P(x, 0, z) for x, z in curva] + [P(Wb, 0, -Hs)], agua_roca)
    textura_piedra(d, fx0, fy0, fx1, P(0, 0, z_tierra)[1], oscuro(laja, 0.22), rng)
    # Rayas de agua bajo el nivel, cortas y horizontales.
    for _ in range(int(Wb * Hs / 260)):
        x = rng.uniform(4, Wb - 10)
        z = rng.uniform(-Hs + 3, z_agua(x) - 4)
        if z < z_agua(x) - 3:
            a = P(x, 0, z)
            linea(d, a, (a[0] + rng.uniform(3, 6), a[1]), oscuro(agua_roca, 0.15), 0.4)
    d.add(Rect(fx0, P(0, 0, z_tierra)[1], Wb, -z_tierra, fillColor=kancab, strokeColor=None))
    textura_tierra(d, fx0, P(0, 0, z_tierra)[1], fx1, P(0, 0, 0)[1], oscuro(kancab, 0.3), rng)
    trazo(d, [P(x, 0, z) for x, z in curva], oscuro(AGUA, 0.25), 0.8)
    linea(d, P(0, 0, z_tierra), P(Wb, 0, z_tierra), oscuro(kancab, 0.25), 0.4)
    d.add(Rect(fx0, fy0, Wb, Hs, fillColor=None, strokeColor=oscuro(laja, 0.5), strokeWidth=0.6))

    # ── El pozo en corte ──
    sx0 = P(xw - rw, 0, 0)[0]
    fondo_pozo = -Hs + 5
    d.add(Rect(sx0, P(0, 0, fondo_pozo)[1], 2 * rw, -fondo_pozo, fillColor=oscuro(laja, 0.62),
               strokeColor=None))
    d.add(Rect(sx0, P(0, 0, fondo_pozo)[1], 2 * rw, z_din - fondo_pozo,
               fillColor=mezcla(AGUA, g.TINTA, 0.25), strokeColor=None))
    for x in (xw - rw, xw + rw):  # el ademe, de PVC
        linea(d, P(x, 0, fondo_pozo), P(x, 0, 6), g.PVC_FILO, 1.6, punta=0)
        linea(d, P(x, 0, fondo_pozo), P(x, 0, 6), g.PVC, 0.7, punta=0)
    # Brocal de concreto alrededor.
    for lado in (-1, 1):
        x = xw + lado * (rw + 3)
        poli(d, [P(x - 3, 0, 0), P(x + 3, 0, 0), P(x + 3, 0, 2.5), P(x - 3, 0, 2.5)],
             claro(g.GRIS, 0.55), oscuro(g.GRIS, 0.2), 0.4)
    poli(d, [P(xw - rw - 6, 0, 2.5), P(xw + rw + 6, 0, 2.5), P(xw + rw + 6, 12, 2.5),
             P(xw - rw - 6, 12, 2.5)], claro(g.GRIS, 0.7), oscuro(g.GRIS, 0.2), 0.4)

    # Bomba y tubo de bajada.
    sumergible = tipo_bomba != "superficie"
    z_bomba = z_din - (fondo_pozo - z_din) * -0.45  # bajo el agua, sin tocar el fondo
    z_bomba = max(z_bomba, fondo_pozo + 14)
    bx = P(xw, 0, 0)[0]
    sube_x = bx + 1.2
    cable_x = bx - 3.2
    if sumergible:
        top = P(0, 0, z_bomba)[1]
        bot = top - 18
        cuerpo = claro(g.GRIS, 0.15)
        d.add(Rect(bx - 3.6, bot, 7.2, 18, rx=1.6, ry=1.6, fillColor=cuerpo,
                   strokeColor=oscuro(cuerpo, 0.5), strokeWidth=0.5))
        d.add(Rect(bx - 2.6, bot + 0.8, 1.3, 16.4, fillColor=claro(cuerpo, 0.5), strokeColor=None))
        for yy in (bot + 7, bot + 8.5, bot + 10):
            linea(d, (bx - 3.6, yy), (bx + 3.6, yy), oscuro(cuerpo, 0.45), 0.35)
        tubo(d, [(sube_x, top), P(xw + 1.2, 0, 6)], g.PVC, g.PVC_FILO, 1.6)
        linea(d, (sube_x, top), P(xw + 1.2, 0, 6), AGUA, 0.6)
        linea(d, (cable_x, bot + 4), P(xw - 3.2, 0, 6), ORO, 0.8, guiones=[1.6, 1.1], punta=0)
        flecha(d, sube_x, (top + P(0, 0, z_est)[1]) / 2, math.pi / 2, oscuro(AGUA, 0.2), 2.6)
        punto_bomba = (bx + 3.6, (top + bot) / 2)
        nombre_bomba = "Bomba sumergible"
    else:
        # La de superficie chupa por un tubo con válvula de pie bajo el agua.
        pie = P(0, 0, max(z_din - 10, fondo_pozo + 6))[1]
        tubo(d, [(sube_x, pie), P(xw + 1.2, 0, 8)], g.PVC, g.PVC_FILO, 1.6)
        linea(d, (sube_x, pie), P(xw + 1.2, 0, 8), AGUA, 0.6)
        d.add(Rect(sube_x - 2.4, pie - 3, 4.8, 4, rx=1, ry=1, fillColor=g.GRIS,
                   strokeColor=None))
        flecha(d, sube_x, (pie + P(0, 0, z_est)[1]) / 2, math.pi / 2, oscuro(AGUA, 0.2), 2.6)
        punto_bomba = None
        nombre_bomba = "Bomba de superficie"
    if tipo_bomba is None:
        nombre_bomba = "Bomba"

    # ── Paneles: dos módulos en su estructura, viendo al sur (al frente) ──
    px0, px1 = 6.0, 74.0
    py0, py1, pz0, pz1 = 128.0, 172.0, 9.0, 28.0
    pata = oscuro(g.GRIS, 0.15)
    for x in (px0 + 4, px1 - 4):
        linea(d, P(x, py0 + 3, 0), P(x, py0 + 3, pz0 + 1.2), pata, 1.0)
        linea(d, P(x, py1 - 3, 0), P(x, py1 - 3, pz1 - 1.5), pata, 1.0)
        linea(d, P(x, py0 + 3, 2), P(x, py1 - 3, pz1 - 3), pata, 0.6)  # tirante
    sombra_p = [P(px0 + 6, py0 - 8), P(px1 + 6, py0 - 8), P(px1 + 14, py1 - 18), P(px0 + 14, py1 - 18)]
    poli(d, sombra_p, alfa(g.TINTA, 0.08))
    mitad = (px0 + px1) / 2
    panel_solar(d, P, px0, mitad - 1, py0, py1, pz0, pz1)
    panel_solar(d, P, mitad + 1, px1, py0, py1, pz0, pz1)

    # ── Controlador en su poste, junto al brocal ──
    cx0 = xw - 52
    linea(d, P(cx0 + 5, 14, 0), P(cx0 + 5, 14, 15), oscuro(g.GRIS, 0.2), 1.3)
    P.caja(d, cx0, 10, 15, cx0 + 11, 18, 31, claro(g.GRIS, 0.65))
    d.add(Circle(*P(cx0 + 3, 10, 26), 0.9, fillColor=g.MILPA, strokeColor=None))  # foco de encendido

    # Energía: de los paneles al controlador y del controlador a la bomba.
    e1 = P(mitad, py0 + 4, 0.5)
    e2 = P(cx0 + 5, 14, 0.5)
    energia = dict(color=oscuro(ORO, 0.12), grosor=1.0, guiones=[2.2, 1.4])
    trazo(d, [P(mitad, py0 + 4, pz0), e1, P(cx0 + 5, py0 + 4, 0.5), e2, P(cx0 + 5, 14, 15)],
          energia["color"], energia["grosor"], energia["guiones"])
    if sumergible:
        trazo(d, [P(cx0 + 11, 12, 22), P(xw - 3.2, 12, 22), P(xw - 3.2, 2, 6)],
              energia["color"], energia["grosor"], energia["guiones"])
    else:
        trazo(d, [P(cx0 + 11, 12, 22), P(xw + 14, 12, 22), P(xw + 14, 8, 8)],
              energia["color"], energia["grosor"], energia["guiones"])

    # ── Tubería al campo ──
    fx = xw + 64.0                   # la orilla de los mecates
    fy0, fy1 = 26.0, Db - 12.0
    salida = [P(xw + 1.2, 0, 6), P(xw + 1.2, 0, 9), P(xw + 1.2, 8, 9), P(xw + 1.2, 8, 1.5)]
    if not sumergible:
        # Chupa del pozo por un lado y empuja por el otro: los tubos entran y
        # salen de la bomba, que se dibuja encima.
        chupa = [P(xw + 1.2, 0, 8), P(xw + 1.2, 0, 10), P(xw + 10, 5, 4.5)]
        tubo(d, chupa, g.PVC, g.PVC_FILO, 2.0)
        trazo(d, chupa, AGUA, 0.7)
        salida = [P(xw + 20, 5, 4.5), P(xw + 26, 8, 1.5)]
    pvc = salida + [P(fx, 8, 1.5), P(fx, fy0, 1.5)]
    tubo(d, pvc, g.PVC, g.PVC_FILO, 2.6)
    trazo(d, pvc, AGUA, 0.9)  # el agua adentro: el mismo azul de la leyenda
    if not sumergible:
        P.caja(d, xw + 9, 2, 0, xw + 21, 9, 9, claro(g.GRIS, 0.2))
        P.caja(d, xw + 11, 3, 9, xw + 19, 8, 11, claro(g.GRIS, 0.4))  # el motor
    # Corte de tubo (dos rayas): lo que falta no se dibuja, se acota.
    mx = (xw + 22 + fx) / 2
    for dx in (-1.6, 1.6):
        a, b = P(mx + dx - 1.5, 8, -1.5), P(mx + dx + 1.5, 8, 4.5)
        linea(d, a, b, g.TINTA, 0.6)
    for xf_ in (xw + (14 if sumergible else 34), mx + 16):
        flecha(d, *P(xf_, 8, 1.5), 0.0, oscuro(AGUA, 0.3), 3.0)

    # ── El campo: surcos con cinta (o aspersores) que se alejan ──
    campo_x1 = Wb - 6
    hay_cinta = bool(mat.get("separacion_cintas_m") or mat.get("cinta_m"))
    hay_asp = bool(mat.get("aspersores") or mat.get("marco_m"))
    manguera = oscuro(AGUA, 0.08)
    # Aspersores: la separación y el alcance guardan SU proporción (de ahí
    # sale cuánto se enciman los círculos), aunque el campo no vaya a escala.
    alcance = float(mat.get("alcance_m") or 0) or None
    marco = float(mat.get("marco_m") or 0) or None
    sep = 50.0
    r_moja = min(sep * (alcance / marco) if (alcance and marco) else sep * 0.8, 46.0)
    x_asp = campo_x1 - r_moja - 2 if hay_asp else None
    ys_asp = [y for y in (fy0 + 30 + sep * i for i in range(5)) if y < fy1 - 8] if hay_asp else []
    x_fin_cinta = (x_asp - r_moja * 0.8) if (hay_asp and hay_cinta) else campo_x1
    paso = 13.0
    filas = []
    x = fx + 7
    while x < campo_x1 - 3:
        filas.append(x)
        x += paso
    cintas = [x for x in filas if hay_cinta and x < x_fin_cinta]
    # Sin cinta, los aspersores cubren todo el campo: un lateral cada
    # `sep`, como en la rejilla real, y no uno solo que dejaría seco el resto.
    xs_asp = [] if not hay_asp else [x_asp] if hay_cinta else \
        [x_asp - sep * i for i in range(6) if x_asp - sep * i - r_moja * 0.4 > fx]
    asp = [(x, y) for x in xs_asp for y in ys_asp]
    for x, y in sorted(asp, key=lambda p: -p[1]):  # lo mojado, en el suelo y debajo de todo
        poli(d, P.circulo_suelo(x, y, r_moja), alfa(AGUA, 0.13), alfa(oscuro(AGUA, 0.2), 0.5), 0.4)
    for x in filas:
        # Surco: el lomo de tierra de cada fila, un tono más oscuro.
        poli(d, [P(x - 3.5, fy0 + 2), P(x + 3.5, fy0 + 2), P(x + 3.5, fy1), P(x - 3.5, fy1)],
             alfa(oscuro(suelo_top, 0.3), 0.35))
    fin_cabezal = max(cintas[-1] if cintas else fx, x_asp or fx)
    tubo(d, [P(fx, fy0, 1.5), P(fin_cabezal, fy0, 1.5)], manguera, oscuro(manguera, 0.45), 1.5)
    for x in cintas:
        trazo(d, [P(x, fy0, 1.5), P(x, fy0 + 2, 0.4), P(x, fy1, 0.4)], oscuro(AGUA, 0.35), 0.7)
        yy = fy0 + 8
        while yy < fy1 - 2:
            d.add(Circle(*P(x, yy, 0.4), 0.55, fillColor=AGUA, strokeColor=None))
            yy += 9
    for x in xs_asp:
        tubo(d, [P(x, fy0, 1.5), P(x, ys_asp[-1], 1.5)], manguera, oscuro(manguera, 0.45), 1.3)
    # Las matas, de atrás hacia adelante, cada vez más tenues al fondo; los
    # aspersores van entre ellas, cada uno en su fila de profundidad.
    asp_pend = sorted(asp, key=lambda p: -p[1])
    for yy in [fy1 - 6 - 15 * j for j in range(int((fy1 - fy0 - 10) / 15))]:
        while asp_pend and asp_pend[0][1] > yy:
            _aspersor(d, P, *asp_pend.pop(0), r_moja)
        t = (yy - fy0) / (fy1 - fy0)
        tono = mezcla(g.MILPA, suelo_top, 0.55 * t)
        for x in filas:
            planta(d, *P(x + 1.6, yy), 9.5 - 2.5 * t, tono)
    for x, y in asp_pend:
        _aspersor(d, P, x, y, r_moja)
    if len(ys_asp) >= 2 and marco:
        a = P(x_asp + 5, ys_asp[0], 0)
        b = P(x_asp + 5, ys_asp[1], 0)
        cota(d, a, b, "", lado=1, fondo=None)
        m_ = P(x_asp + 9, (ys_asp[0] + ys_asp[1]) / 2, 0)
        rotulo(d, m_[0], m_[1] - 2.4, f"{g._num(marco, 1)} m", 6.6, g.TINTA, fondo=alfa(BLANCO, 0.85))
    # Cabezal (válvula) en la orilla.
    vx, vy = P(fx, fy0, 1.5)
    d.add(Rect(vx - 2.6, vy - 2.6, 5.2, 5.2, rx=1, ry=1, fillColor=g.TINTA, strokeColor=None))
    linea(d, (vx - 3.4, vy + 4), (vx + 3.4, vy + 4), g.TINTA, 1.0)
    linea(d, (vx, vy + 2.6), (vx, vy + 4), g.TINTA, 1.0)

    # ── Rótulos ──
    t = 6.8
    fondo = alfa(BLANCO, 0.88)
    # Profundidad, acotada fuera del bloque (el nivel es plano lejos del pozo).
    if prof is not None:
        xc = P(0, 0)[0] - 8
        cota(d, (xc, P(0, 0, 0)[1]), (xc, P(0, 0, z_est)[1]), "", lado=-1, fondo=None)
        ym = P(0, 0, z_est / 2)[1]
        rotulo(d, xc - 4, ym, f"{g._num(prof, 1)} m", 7.2, g.TINTA, g.NEGRITA, ancla="end")
        rotulo(d, xc - 4, ym - 8, "al agua", 6.2, GRIS, ancla="end")
    nivel_agua(d, *P(Wb - 26, 0, z_est), oscuro(AGUA, 0.35))
    rotulo(d, P(Wb - 32, 0, z_est)[0], P(0, 0, z_est)[1] + 2.5, "Nivel del agua", t, g.TINTA,
           ancla="end", fondo=fondo)
    if abat:
        xa = P(xw + rw + 10, 0)[0]
        cota(d, (xa, P(0, 0, z_est)[1]), (xa, P(0, 0, z_din)[1]), "", lado=1, fondo=None)
        rotulo(d, xa + 5, P(0, 0, (z_est + z_din) / 2)[1] - 2.4,
               f"baja {g._num(abat, 1)} m al bombear", 6.4, g.TINTA, fondo=fondo)
    if punto_bomba:
        a = punto_bomba
        b = (a[0] + 20, a[1])
        guia(d, a, b)
        rotulo(d, b[0] + 2, b[1] - 2.3, nombre_bomba, t, g.TINTA, g.NEGRITA, fondo=fondo)
        if tipo_bomba == "ambas":  # en el catálogo cumplen de los dos tipos
            rotulo(d, b[0] + 2, b[1] - 10.3, "o de superficie, según el equipo", 6.2, GRIS,
                   fondo=fondo)
    else:
        a = P(xw + 21, 9, 6)
        guia(d, a, (a[0] + 12, a[1] + 14))
        rotulo(d, a[0] + 14, a[1] + 12, nombre_bomba, t, g.TINTA, g.NEGRITA, fondo=fondo)
    # Paneles.
    a = P(px1 + 4, py1 - 4, pz1 - 4)
    rotulo(d, a[0], a[1] + 2, "Paneles", t, g.TINTA, g.NEGRITA, fondo=fondo)
    if kwp:
        rotulo(d, a[0], a[1] - 5.5, f"{g._num(kwp, 3)} kWp en total", 6.2, GRIS, fondo=fondo)
    # Controlador.
    a = P(cx0, 10, 24)
    rotulo(d, a[0] - 4, a[1] - 2.4, "Controlador", t, g.TINTA, g.NEGRITA, ancla="end", fondo=fondo)
    # Tubería.
    a = P(mx, 8, 1.5)
    if mat.get("tuberia_m"):
        rotulo(d, a[0], a[1] - 12, f"{g._num(mat['tuberia_m'], 0)} m de tubería", t, g.TINTA,
               g.NEGRITA, ancla="middle", fondo=fondo)
        diam = mat.get("tuberia_diametro_mm")
        rotulo(d, a[0], a[1] - 20, f"PVC de {g._num(diam, 1)} mm" if diam else "PVC",
               6.2, GRIS, ancla="middle", fondo=fondo)
    else:
        rotulo(d, a[0], a[1] - 12, "Tubería", t, g.TINTA, g.NEGRITA, ancla="middle", fondo=fondo)
    # Campo.
    a = P(fx, fy0, 1.5)
    rotulo(d, a[0] + 2, a[1] - 11, "Orilla de los mecates", 6.2, GRIS, fondo=fondo)
    # Leyenda: los dos caminos.
    ly = alto - 13
    tubo(d, [(12, ly + 2), (30, ly + 2)], g.PVC, g.PVC_FILO, 2.6)
    linea(d, (12, ly + 2), (30, ly + 2), AGUA, 0.9)
    flecha(d, 24, ly + 2, 0.0, oscuro(AGUA, 0.3), 3.0)
    rotulo(d, 34, ly, "Agua", t, g.TINTA)
    trazo(d, [(62, ly + 2), (80, ly + 2)], energia["color"], 1.0, energia["guiones"])
    rotulo(d, 84, ly, "Energía", t, g.TINTA)
    rotulo(d, 122, ly, f"Dibujo sin escala, las medidas son {de_quien}", 6.2, GRIS)

    # ── Detalle de la cinta, de cerca ──
    if cintas:
        # Abajo a la derecha, sobre el costado del bloque (pura laja): arriba
        # taparía los aspersores del fondo.
        _detalle_cinta(d, mat, ancho - 44, 46, 28, P(cintas[-1], fy0 + 46, 0.4))
    return d


def _aspersor(d, P, x, y, r):
    """Un aspersor sobre su elevador, por encima de las matas, con el chorro
    en cuatro parábolas de gotas que caen en la orilla de lo mojado."""
    alto = 17.0
    linea(d, P(x, y, 1.5), P(x, y, alto), oscuro(g.GRIS, 0.25), 1.0)
    cabeza = P(x, y, alto)
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        for s in range(2, 15):
            u = s / 14.0
            px_, py_ = P(x + dx * r * u, y + dy * r * u, alto + 12 * u - (alto + 12) * u * u)
            d.add(Circle(px_, py_, 0.5 + 0.25 * u, fillColor=oscuro(g.AGUA, 0.1), strokeColor=None))
    d.add(Circle(cabeza[0], cabeza[1], 1.5, fillColor=g.TINTA, strokeColor=None))


def _detalle_cinta(d, mat, cx, cy, r, ancla):
    """Una lupa sobre la cinta: dos líneas con sus goteros y las dos medidas
    que se confundían, la separación entre cintas y entre goteros."""
    linea(d, ancla, (cx - r * 0.72, cy - r * 0.72), g.TINTA, 0.45)
    d.add(Circle(ancla[0], ancla[1], 3, fillColor=None, strokeColor=g.TINTA, strokeWidth=0.5))
    d.add(Circle(cx, cy, r + 1.6, fillColor=BLANCO, strokeColor=g.TINTA, strokeWidth=0.7))
    d.add(Circle(cx, cy, r, fillColor=claro(g.SUELO, 0.2), strokeColor=None))
    sc = mat.get("separacion_cintas_m")
    sg = mat.get("separacion_goteros_m")
    ys = (cy + 9, cy - 9)
    for y in ys:
        mitad = math.sqrt(max(r * r - (y - cy) ** 2, 0)) - 1
        x = cx - mitad + 3
        while x < cx + mitad - 2:
            d.add(Ellipse(x, y, 3.2, 2.2, fillColor=alfa(g.AGUA, 0.25), strokeColor=None))
            x += 10
        linea(d, (cx - mitad, y), (cx + mitad, y), oscuro(g.AGUA, 0.35), 1.4, punta=0)
        x = cx - mitad + 3
        while x < cx + mitad - 2:
            d.add(Circle(x, y, 0.9, fillColor=g.TINTA, strokeColor=None))
            x += 10
    xs = cx - mitad + 3
    cota(d, (cx + 13, ys[1]), (cx + 13, ys[0]),
         f"{g._num(sc, 2)} m" if sc else "", lado=1, tam=6, fondo=BLANCO, sep=2.5)
    cota(d, (xs + 10, ys[1] - 7), (xs + 20, ys[1] - 7),
         f"{g._num(float(sg) * 100, 0)} cm" if sg else "30 cm", lado=-1, tam=6, fondo=None)
    rotulo(d, cx, cy + r + 6, "La cinta, de cerca", 6.4, g.TINTA, g.NEGRITA, ancla="middle")


# ── Aspersión y goteo ───────────────────────────────────────────────────

def _recortado(pts, x0, x1, y0, y1):
    """Los tramos de una curva cerrada que caen dentro del rectángulo (en
    coordenadas de terreno): el PDF no recorta, así que se parte a mano."""
    tramos, actual = [], []
    for p in pts + pts[:1]:
        if x0 <= p[0] <= x1 and y0 <= p[1] <= y1:
            actual.append(p)
        elif actual:
            tramos.append(actual)
            actual = []
    if actual:
        tramos.append(actual)
    return [t for t in tramos if len(t) >= 2]


def riego(ancho, alto=140, apilado=False):
    """Dos trozos iguales de terreno, cortados de frente, a la misma escala.
    Arriba se ve qué se moja; en el corte, hasta dónde baja el agua: con
    aspersión una capa pareja que cubre todo, con goteo un bulbo bajo cada
    cinta y tierra seca entre ellas. Esa diferencia es el agua que hay que
    mover, y de ahí el tamaño de la bomba. `apilado`: los dos trozos uno sobre
    otro, en una columna (el teléfono); `alto` es el de cada trozo."""
    rng = random.Random(5)  # nosec B311
    total = alto * 2 if apilado else alto
    d = Drawing(ancho, total)
    d.add(Rect(0.5, 0.5, ancho - 1, total - 1, rx=9, ry=9, fillColor=g.GRIS_SUAVE,
               strokeColor=alfa(g.FILO, 0.9), strokeWidth=0.6))
    Wb, Db, Hs = 158.0, 140.0, 38.0
    ancho_bloque = Wb + Db * 0.416
    hueco = 34.0
    x_ini = (ancho - ancho_bloque) / 2 if apilado else (ancho - 2 * ancho_bloque - hueco) / 2
    seco = claro(mezcla(g.SUELO, g.NARANJA, 0.18), 0.05)
    mojado = mezcla(seco, g.AGUA, 0.32)
    corte = claro(mezcla(g.NARANJA, g.ROJIZO, 0.4), 0.7)
    corte_mojado = mezcla(claro(g.AGUA, 0.35), corte, 0.25)
    corte_humedo = mezcla(claro(g.AGUA, 0.6), corte, 0.45)
    filas = [Wb * (i + 0.5) / 5 for i in range(5)]

    for n, (titulo, pie) in enumerate((("Aspersión", "Moja toda la tierra"),
                                        ("Goteo", "Moja franjas, entre ellas queda seco"))):
        dy = n * alto if apilado else 0
        P = Vista(x_ini + (0 if apilado else n * (ancho_bloque + hueco)), 18 + Hs + dy)
        es_asp = n == 0
        # Terreno y costado.
        poli(d, [P(0, 0), P(Wb, 0), P(Wb, Db), P(0, Db)], mojado if es_asp else seco,
             oscuro(seco, 0.3), 0.5)
        poli(d, [P(Wb, 0, -Hs), P(Wb, Db, -Hs), P(Wb, Db, 0), P(Wb, 0, 0)],
             oscuro(corte, 0.18), oscuro(corte, 0.45), 0.5)
        fx0, fy0 = P(0, 0, -Hs)
        d.add(Rect(fx0, fy0, Wb, Hs, fillColor=corte, strokeColor=None))
        textura_tierra(d, fx0, fy0, fx0 + Wb, fy0 + Hs, oscuro(corte, 0.25), rng, 0.05)
        if es_asp:
            # Una capa pareja, con el frente de humedad un poco ondulado.
            onda = [P(x, 0, -17 - 1.6 * math.sin(x / 11.0)) for x in [i * Wb / 40 for i in range(41)]]
            poli(d, [P(0, 0, 0)] + [P(x, 0, z - 4) for x, z in [(i * Wb / 40, -17 - 1.6 * math.sin(i * Wb / 40 / 11.0)) for i in range(41)]] + [P(Wb, 0, 0)], corte_humedo)
            poli(d, [P(0, 0, 0)] + onda + [P(Wb, 0, 0)], corte_mojado)
            poli(d, [P(Wb, 0, 0), P(Wb, 0, -17), P(Wb, Db, -17), P(Wb, Db, 0)], oscuro(corte_mojado, 0.18))
            trazo(d, onda, oscuro(g.AGUA, 0.3), 0.5, guiones=[1.5, 1.2])
        else:
            for x in filas:
                for r, tono in ((1.0, corte_humedo), (0.62, corte_mojado)):
                    bulbo = [P(x + 11 * r * math.cos(t), 0, -24 * r * math.sin(t))
                             for t in [math.pi * k / 24 for k in range(25)]]
                    poli(d, bulbo, tono)
                trazo(d, [P(x + 11 * math.cos(t), 0, -24 * math.sin(t))
                          for t in [math.pi * k / 24 for k in range(25)]],
                      oscuro(g.AGUA, 0.3), 0.5, guiones=[1.5, 1.2])
        d.add(Rect(fx0, fy0, Wb, Hs, fillColor=None, strokeColor=oscuro(corte, 0.45), strokeWidth=0.5))

        # Arriba.
        if es_asp:
            centros = [(Wb * 0.27, Db * 0.27), (Wb * 0.73, Db * 0.27),
                       (Wb * 0.27, Db * 0.73), (Wb * 0.73, Db * 0.73)]
            r = Wb * 0.46 * 0.82
            for cx, cy in centros:
                circ = [(cx + r * math.cos(t), cy + r * math.sin(t))
                        for t in [2 * math.pi * k / 72 for k in range(72)]]
                for tramo in _recortado(circ, 0, Wb, 0, Db):
                    trazo(d, [P(x, y) for x, y in tramo], alfa(oscuro(g.AGUA, 0.25), 0.7), 0.5)
        else:
            for x in filas:
                poli(d, [P(x - 8, 0), P(x + 8, 0), P(x + 8, Db), P(x - 8, Db)], mojado)
                trazo(d, [P(x, 0, 0.3), P(x, Db, 0.3)], oscuro(g.AGUA, 0.4), 0.8)
                yy = 5
                while yy < Db:
                    d.add(Circle(*P(x, yy, 0.3), 0.55, fillColor=g.AGUA, strokeColor=None))
                    yy += 10
        # Matas en las mismas filas en los dos: a la misma escala.
        aspersores = sorted(centros, key=lambda c: -c[1]) if es_asp else []
        for yy in [Db - 8 - 16 * j for j in range(int((Db - 6) / 16))]:
            while aspersores and aspersores[0][1] > yy:
                cx, cy = aspersores.pop(0)
                _aspersor(d, P, cx, cy, r * 0.7)
            t = yy / Db
            tono = mezcla(g.MILPA, seco, 0.45 * t)
            for x in filas:
                planta(d, *P(x + 1.6, yy), 9.0 - 2.0 * t, tono)
        for cx, cy in aspersores:
            _aspersor(d, P, cx, cy, r * 0.7)
        fondo = alfa(BLANCO, 0.85)
        if es_asp:
            rotulo(d, P(Wb / 2, 0, -9)[0], P(0, 0, -9)[1] - 2.4, "Tierra mojada", 6.4, g.TINTA,
                   ancla="middle", fondo=fondo)
            a_ = P(Wb * 0.27, Db * 0.27, 10)
            b_ = (a_[0] - 22, dy + alto - 34)
            guia(d, a_, b_)
            rotulo(d, b_[0] - 2, b_[1] - 2.2, "Aspersor", 6.4, g.TINTA, ancla="end")
        else:
            xm = (filas[1] + filas[2]) / 2
            rotulo(d, P(xm, 0)[0], P(0, 0, -16)[1], "Seco", 6.4, g.TINTA, ancla="middle", fondo=fondo)
            a_ = P(filas[3] + 3, 0, -9)
            b_ = (a_[0] + 12, P(0, 0, -31)[1])
            guia(d, a_, b_)
            rotulo(d, b_[0] + 2, b_[1] - 2.2, "Bulbo húmedo", 6.4, g.TINTA, fondo=fondo)
            a_ = P(filas[0], 18, 0.3)
            guia(d, a_, (a_[0] - 14, a_[1] + 18))
            rotulo(d, a_[0] - 16, a_[1] + 17, "Cinta", 6.4, g.TINTA, ancla="end")
        rotulo(d, P(0, 0)[0], dy + alto - 13, titulo, 8, g.TINTA, g.NEGRITA)
        rotulo(d, fx0, dy + 6, pie, 6.8, g.GRIS)
    return d


# ── Planos (vista en planta) ────────────────────────────────────────────

def rayado(d, pts, angulo, paso, color, grosor=0.4):
    """Trama de rayas paralelas recortada a un polígono cualquiera (pares de
    cruces por cada raya, regla par-impar). Con un ángulo distinto por zona
    se distinguen también impresas en blanco y negro."""
    c, s = math.cos(angulo), math.sin(angulo)
    # Se gira el polígono para que las rayas queden horizontales.
    rot = [(x * c + y * s, -x * s + y * c) for x, y in pts]
    v0 = min(p[1] for p in rot)
    v1 = max(p[1] for p in rot)
    v = v0 + paso / 2
    while v < v1:
        cruces = []
        for (ax, ay), (bx, by) in zip(rot, rot[1:] + rot[:1]):
            if (ay <= v < by) or (by <= v < ay):
                cruces.append(ax + (v - ay) * (bx - ax) / (by - ay))
        cruces.sort()
        for u0, u1 in zip(cruces[::2], cruces[1::2]):
            linea(d, (u0 * c - v * s, u0 * s + v * c), (u1 * c - v * s, u1 * s + v * c), color, grosor, punta=0)
        v += paso


def bordes_exteriores(celdas, tol=0.05):
    """Los lados que no comparte ninguna otra celda: el contorno del conjunto
    sin calcular uniones. Cada lado se parte en los vértices de otras celdas
    que caen sobre él (una celda grande junto a dos chicas), si no, el lado
    largo no encuentra pareja y sale una raya en medio de la zona.
    `tol` en las unidades de los puntos (metros).
    ponytail: O(lados × vértices); sobra para los cientos de mecates de una
    parcela, con miles habría que indexar los vértices."""
    def clave(p):
        return (round(p[0] / tol), round(p[1] / tol))

    vertices = {clave(p): p for pts in celdas for p in pts}
    cuenta = {}
    for pts in celdas:
        for a, b in zip(pts, pts[1:] + pts[:1]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            l2 = dx * dx + dy * dy
            if l2 <= tol * tol:
                continue
            cortes = [0.0, 1.0]
            for v in vertices.values():
                t = ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / l2
                if 1e-6 < t < 1 - 1e-6:
                    ex, ey = a[0] + t * dx - v[0], a[1] + t * dy - v[1]
                    if ex * ex + ey * ey <= tol * tol:
                        cortes.append(t)
            cortes.sort()
            for t0, t1 in zip(cortes, cortes[1:]):
                p0 = (a[0] + t0 * dx, a[1] + t0 * dy)
                p1 = (a[0] + t1 * dx, a[1] + t1 * dy)
                k = (min(clave(p0), clave(p1)), max(clave(p0), clave(p1)))
                cuenta.setdefault(k, [0, p0, p1])[0] += 1
    return [(p0, p1) for n, p0, p1 in cuenta.values() if n == 1]


def norte(d, x, y, dx=0.0, dy=1.0, tam=9):
    """La flecha del norte de los planos: media punta llena, media vacía, y la N."""
    largo = math.hypot(dx, dy) or 1.0
    ux, uy = dx / largo, dy / largo
    nx, ny = -uy, ux
    punta = (x + ux * tam, y + uy * tam)
    cola = (x - ux * tam * 0.7, y - uy * tam * 0.7)
    izq = (x + nx * tam * 0.42 - ux * tam * 0.95, y + ny * tam * 0.42 - uy * tam * 0.95)
    der = (x - nx * tam * 0.42 - ux * tam * 0.95, y - ny * tam * 0.42 - uy * tam * 0.95)
    poli(d, [punta, izq, cola], BLANCO, g.TINTA, 0.6)
    poli(d, [punta, der, cola], g.TINTA, g.TINTA, 0.6)
    rotulo(d, x + ux * (tam + 6), y + uy * (tam + 6) - 2.6, "N", 7.5, g.TINTA, g.NEGRITA, ancla="middle")


def _redondo(valor):
    """El número «de regla» más grande que no pasa de `valor`."""
    return max([n for n in (1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000) if n <= valor] or [1])


def escala_grafica(d, x, y, px_por_m, ancho_max):
    """Barra de escala con tramos alternos, como la de un plano impreso: se
    puede medir con una regla aunque se imprima a otro tamaño."""
    tramo = _redondo(ancho_max / 4 / px_por_m)
    w = tramo * px_por_m
    for i in range(4):
        d.add(Rect(x + i * w, y, w, 3.2, fillColor=g.TINTA if i % 2 == 0 else BLANCO,
                   strokeColor=g.TINTA, strokeWidth=0.5))
    for i in (0, 2, 4):
        rotulo(d, x + i * w, y + 6, f"{tramo * i:g}" + (" m" if i == 4 else ""), 6, g.TINTA,
               ancla="middle")
    return 4 * w


def pozo(d, x, y, color, r=4.6):
    """Símbolo del pozo: anillo con su cruz, sobre un halo para que se lea
    encima de la tubería y las tramas."""
    d.add(Circle(x, y, r + 3.2, fillColor=alfa(BLANCO, 0.85), strokeColor=None))
    d.add(Circle(x, y, r, fillColor=color, strokeColor=g.TINTA, strokeWidth=0.8))
    linea(d, (x - r * 0.6, y), (x + r * 0.6, y), BLANCO, 0.9)
    linea(d, (x, y - r * 0.6), (x, y + r * 0.6), BLANCO, 0.9)


def _cajas_de_tramos(tramos, holgura=2.0):
    """Cajas de cada segmento de unas líneas ya en el papel: lo que un rótulo
    no debe tapar."""
    return [(min(a[0], b[0]) - holgura, min(a[1], b[1]) - holgura,
             max(a[0], b[0]) + holgura, max(a[1], b[1]) + holgura)
            for t in tramos for a, b in zip(t, t[1:])]


def _caja_rotulo(x, y, texto, tam, fuente, ancla="start"):
    w = ancho_de(texto, tam, fuente)
    x0 = x - (w if ancla == "end" else w / 2 if ancla == "middle" else 0)
    return (x0 - 2, y - 2, x0 + w + 2, y + tam + 1)


def _se_enciman(a, b):
    return not (a[2] < b[0] or b[2] < a[0] or a[3] < b[1] or b[3] < a[1])


def colocar_rotulo(cx, cy, texto, tam, fuente, ocupadas, limites, evitar=(), sep=10):
    """Busca alrededor de (cx, cy) el sitio donde el rótulo no tapa a otro
    rótulo ni se sale del dibujo; de los que quedan, el que menos pisa
    `evitar` (cajas de lo dibujado). Devuelve (x, y, ancla, caja)."""
    mejor = None
    for k in range(16):
        ang = math.pi * 2 * k / 16
        for dist in (sep, sep * 1.8, sep * 2.8):
            x = cx + math.cos(ang) * dist
            y = cy + math.sin(ang) * dist - tam * 0.35
            ancla = "start" if math.cos(ang) > 0.3 else "end" if math.cos(ang) < -0.3 else "middle"
            caja = _caja_rotulo(x, y, texto, tam, fuente, ancla)
            fuera = (caja[0] < limites[0] or caja[1] < limites[1] or caja[2] > limites[2]
                     or caja[3] > limites[3])
            costo = (1000 if fuera else 0) + 500 * sum(_se_enciman(caja, o) for o in ocupadas) \
                + 60 * sum(_se_enciman(caja, o) for o in evitar) + dist * 0.2 + k * 0.01
            if mejor is None or costo < mejor[0]:
                mejor = (costo, x, y, ancla, caja)
    _, x, y, ancla, caja = mejor
    ocupadas.append(caja)
    return x, y, ancla, caja


def _anillos(filas):
    out = []
    for numero, wkt in filas:
        try:
            dentro = wkt[wkt.index("(") + 1:wkt.rindex(")")]
            pts = [tuple(float(v) for v in par.strip().split()[:2]) for par in dentro.split(",")]
        except (ValueError, AttributeError):
            continue
        if len(pts) >= 4 and pts[0] == pts[-1]:
            pts = pts[:-1]
        if len(pts) >= 3:
            out.append((numero, pts))
    return out


def croquis_de_zonas(parcela, ancho):
    """Planta de la parcela con cada zona en su tinte Y su trama (en blanco y
    negro también se distinguen), su contorno, su pozo, su tubería y su
    superficie; con norte, escala gráfica y las medidas de conjunto. `None`
    si no hay geometría."""
    from sqlalchemy import text as _sql

    from app import db

    filas = db.session.execute(_sql("""
        SELECT zona_numero, ST_AsText(ST_ExteriorRing(geom::geometry)) AS anillo
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p
    """), {"p": parcela.id}).all()
    celdas = _anillos([(f.zona_numero or 1, f.anillo) for f in filas])
    pozos, tuberias = {}, {}
    for zv in parcela.todas_las_zonas():
        punto = zv.punto_equipo_lnglat()
        if punto is not None:
            pozos[zv.numero] = (float(punto[0]), float(punto[1]))
        for tramo in ((zv.red_conduccion or {}).get("tramos") or []):
            if len(tramo) >= 2:
                tuberias.setdefault(zv.numero, []).append([(float(x), float(y)) for x, y in tramo])
    if not celdas or not pozos:
        return None

    # A metros, con el origen en la esquina: así el plano lleva escala.
    lng0 = min(p[0] for _, ps in celdas for p in ps)
    lat0 = min(p[1] for _, ps in celdas for p in ps)
    m_lat = 111_320.0
    m_lng = m_lat * max(math.cos(math.radians(lat0)), 0.2)

    def m(p):
        return ((p[0] - lng0) * m_lng, (p[1] - lat0) * m_lat)

    celdas = [(z, [m(p) for p in ps]) for z, ps in celdas]
    pozos = {z: m(p) for z, p in pozos.items()}
    tuberias = {z: [[m(p) for p in t] for t in ts] for z, ts in tuberias.items()}

    todos = [p for _, ps in celdas for p in ps] + list(pozos.values()) \
        + [p for ts in tuberias.values() for t in ts for p in t]
    x0, x1 = min(p[0] for p in todos), max(p[0] for p in todos)
    y0, y1 = min(p[1] for p in todos), max(p[1] for p in todos)
    if x1 - x0 <= 0 or y1 - y0 <= 0:
        return None
    pie_alto = 26.0                  # tira de abajo: leyenda y escala
    m_izq, m_der, m_arr = 34.0, 34.0, 16.0
    m_aba = pie_alto + 22
    util_w = ancho - m_izq - m_der
    alto = min(max(util_w * (y1 - y0) / (x1 - x0) + m_aba + m_arr, 150), 300)
    k = min(util_w / (x1 - x0), (alto - m_aba - m_arr) / (y1 - y0))
    ox = m_izq + (util_w - (x1 - x0) * k) / 2
    oy = m_aba + ((alto - m_aba - m_arr) - (y1 - y0) * k) / 2

    def px(p):
        return ox + (p[0] - x0) * k, oy + (p[1] - y0) * k

    def color_de(n):
        return g.COLORES_ZONA[(n - 1) % len(g.COLORES_ZONA)]

    angulos = (math.radians(45), math.radians(-45), 0.0, math.radians(90), math.radians(20))
    d = Drawing(ancho, alto)
    d.add(Rect(0.5, 0.5, ancho - 1, alto - 1, rx=9, ry=9, fillColor=BLANCO,
               strokeColor=alfa(g.FILO, 0.9), strokeWidth=0.6))
    zonas = sorted({z for z, _ in celdas})
    for z, ps in celdas:
        col = color_de(z)
        plano = [px(p) for p in ps]
        poli(d, plano, claro(col, 0.84))
        rayado(d, plano, angulos[(z - 1) % len(angulos)], 4.2, claro(col, 0.45), 0.45)
        poli(d, plano, None, BLANCO, 0.8)  # cada mecate, una baldosa
    for z in zonas:
        for a, b in bordes_exteriores([ps for zz, ps in celdas if zz == z]):
            linea(d, px(a), px(b), color_de(z), 1.4, punta=1)
    for a, b in bordes_exteriores([ps for _, ps in celdas]):
        linea(d, px(a), px(b), g.TINTA, 1.1, punta=1)
    for z, ts in tuberias.items():
        for t in ts:
            pl = [px(p) for p in t]
            trazo(d, pl, BLANCO, 4.2)
            trazo(d, pl, g.TINTA, 1.8)
    # Rótulos de cada zona junto a su pozo: «Zona n» y su superficie.
    ocupadas = []
    limites = (4, pie_alto + 4, ancho - 4, alto - 4)
    cajas_tub = []
    for ts in tuberias.values():
        for t in ts:
            for a, b in zip(t, t[1:]):
                (ax, ay), (bx, by) = px(a), px(b)
                cajas_tub.append((min(ax, bx) - 2, min(ay, by) - 2, max(ax, bx) + 2, max(ay, by) + 2))
    for a, b in bordes_exteriores([ps for _, ps in celdas]):
        (ax, ay), (bx, by) = px(a), px(b)
        cajas_tub.append((min(ax, bx) - 1.5, min(ay, by) - 1.5, max(ax, bx) + 1.5, max(ay, by) + 1.5))
    for z, p in sorted(pozos.items()):
        cx, cy = px(p)
        pozo(d, cx, cy, color_de(z))
        ocupadas.append((cx - 6, cy - 6, cx + 6, cy + 6))
    for z, p in sorted(pozos.items()):
        cx, cy = px(p)
        # Sin superficie: la de las celdas no es la sembrada (la de la tabla).
        texto = f"Pozo de la zona {z}"
        x, y, ancla, caja = colocar_rotulo(cx, cy, texto, 7, g.NEGRITA, ocupadas, limites,
                                           cajas_tub, sep=11)
        d.add(Rect(caja[0], caja[1], caja[2] - caja[0], caja[3] - caja[1], rx=2, ry=2,
                   fillColor=alfa(BLANCO, 0.92), strokeColor=None))
        rotulo(d, x, y, texto, 7, oscuro(color_de(z), 0.25), g.NEGRITA, ancla=ancla)
    # Medidas de conjunto: las de los mecates, no las del pozo de fuera.
    cx0, cy0 = px((min(p[0] for _, ps in celdas for p in ps), min(p[1] for _, ps in celdas for p in ps)))
    cx1, cy1 = px((max(p[0] for _, ps in celdas for p in ps), max(p[1] for _, ps in celdas for p in ps)))
    mx0, mx1 = (cx0 - ox) / k + x0, (cx1 - ox) / k + x0
    my0, my1 = (cy0 - oy) / k + y0, (cy1 - oy) / k + y0
    cota(d, (cx0, oy - 12), (cx1, oy - 12), f"{g._num(mx1 - mx0, 0)} m", lado=-1)
    xc = min(cx0, ox) - 18
    cota(d, (xc, cy0), (xc, cy1), f"{g._num(my1 - my0, 0)} m", lado=-1, fondo=None)
    # Pie: leyenda y escala.
    linea(d, (10, pie_alto), (ancho - 10, pie_alto), alfa(g.FILO, 0.9), 0.5)
    x = 14
    for z in zonas:
        col = color_de(z)
        caja = [(x, 9), (x + 14, 9), (x + 14, 18), (x, 18)]
        poli(d, caja, claro(col, 0.84))
        rayado(d, caja, angulos[(z - 1) % len(angulos)], 3.2, claro(col, 0.45), 0.45)
        poli(d, caja, None, col, 1.0)
        rotulo(d, x + 18, 11, f"Zona {z}", 6.8)
        x += 22 + ancho_de(f"Zona {z}", 6.8) + 8
    pozo(d, x + 5, 13.5, g.GRIS, r=3.6)
    rotulo(d, x + 13, 11, "Pozo", 6.8)
    x += 13 + ancho_de("Pozo", 6.8) + 12
    trazo(d, [(x, 13.5), (x + 16, 13.5)], g.TINTA, 1.8)
    rotulo(d, x + 20, 11, "Tubería", 6.8)
    tramo = _redondo(80 / 4 / k)
    escala_grafica(d, ancho - 16 - 4 * tramo * k, 9, k, 80)
    norte(d, ancho - 18, alto - 22)
    return d


def _area(pts):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))) / 2


def plano_aspersores(trazado, parcela, zona_numero, ancho):
    """El plano de instalación de la aspersión, como lo entrega un
    instalador: los mecates de la zona con su contorno, lo que moja cada
    aspersor (donde se enciman se ve más oscuro: ese traslape es el que evita
    esquinas secas), cada aspersor con su turno, los laterales y la tubería
    principal con su jerarquía de grosor, el pozo, las cotas para
    replantearlo en campo, norte y escala gráfica.

    `None` si la zona no riega con aspersores. Devuelve (dibujo, leyenda).
    Los laterales salen de `trazado.laterales_de_aspersores`, la MISMA
    cuenta que los cotiza: el dibujo y el presupuesto no pueden diferir.
    """
    from html import escape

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
        geo = f.get("geometry") or {}
        if tipo == "tuberia":
            tuberia += (geo.get("coordinates") or []) if geo.get("type") == "MultiLineString" \
                else [geo.get("coordinates") or []]
        elif tipo == "bomba" and geo.get("type") == "Point":
            bomba = geo["coordinates"]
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
    lng0, lat0 = sum(lngs) / len(lngs), sum(lats) / len(lats)
    a_plano, _ = marco_de_rejilla(lng0, lat0, angulo)

    anillos = []
    if parcela is not None:
        filas = db.session.execute(_sql("""
            SELECT ST_AsText(ST_ExteriorRing(geom::geometry)) AS anillo
              FROM parcelas.parcela_celda
             WHERE parcela_id = :p AND COALESCE(zona_numero, 1) = :z
        """), {"p": parcela.id, "z": zona_numero or 1}).all()
        anillos = [[a_plano(*p) for p in pts] for _, pts in _anillos([(1, f.anillo) for f in filas])]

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
    if alcance:  # que lo mojado quepa
        x0 = min(x0, min(p[0] for p in pts) - alcance)
        x1 = max(x1, max(p[0] for p in pts) + alcance)
        y0 = min(y0, min(p[1] for p in pts) - alcance)
        y1 = max(y1, max(p[1] for p in pts) + alcance)
    w, hgt = max(x1 - x0, 1.0), max(y1 - y0, 1.0)
    pie_alto = 26.0
    m_izq, m_der, m_aba, m_arr = 36.0, 36.0, pie_alto + 22, 18.0
    alto = min(max((ancho - m_izq - m_der) * hgt / w + m_aba + m_arr, 170), 340)
    k = min((ancho - m_izq - m_der) / w, (alto - m_aba - m_arr) / hgt)
    ox = m_izq + ((ancho - m_izq - m_der) - w * k) / 2
    oy = m_aba + ((alto - m_aba - m_arr) - hgt * k) / 2

    def px(p):
        return ox + (p[0] - x0) * k, oy + (p[1] - y0) * k

    def color_turno(t):
        return g.COLORES_ZONA[(int(t) - 1) % len(g.COLORES_ZONA)] if t is not None else g.TINTA

    d = Drawing(ancho, alto)
    d.add(Rect(0.5, 0.5, ancho - 1, alto - 1, rx=9, ry=9, fillColor=BLANCO,
               strokeColor=alfa(g.FILO, 0.9), strokeWidth=0.6))
    tierra = claro(g.MILPA, 0.86)
    for a in anillos:
        poli(d, [px(p) for p in a], tierra, BLANCO, 0.8)
    # Lo que moja cada aspersor, translúcido: el traslape se ve más oscuro.
    if alcance and len(pts) <= 160:
        for p in pts:
            cx, cy = px(p)
            d.add(Circle(cx, cy, alcance * k, fillColor=alfa(g.AGUA, 0.09),
                         strokeColor=alfa(oscuro(g.AGUA, 0.2), 0.45), strokeWidth=0.4))
    for a, b in bordes_exteriores(anillos):
        linea(d, px(a), px(b), g.TINTA, 1.1)
    for t in lat_pl:
        trazo(d, [px(p) for p in t], oscuro(g.AGUA, 0.25), 1.2)
    for t in tub:
        pl = [px(p) for p in t]
        trazo(d, pl, BLANCO, 4.4)
        trazo(d, pl, g.TINTA, 2.0)
    ocupadas = []
    if bomba_pl:
        bx, by = px(bomba_pl)
        pozo(d, bx, by, g.AZUL)
        ocupadas.append((bx - 7, by - 7, bx + 7, by + 7))

    # Un alcance acotado, en el aspersor de arriba a la izquierda.
    if alcance:
        mx, my = min(pts, key=lambda p: (-round(p[1], 1), p[0]))
        cx, cy = px((mx, my))
        r = alcance * k
        d.add(Circle(cx, cy, r, fillColor=None, strokeColor=oscuro(g.AGUA, 0.3), strokeWidth=0.8,
                     strokeDashArray=[2.5, 1.6]))
        # El radio hacia donde su rótulo no pisa otros aspersores ni el contorno.
        texto = f"moja {g._num(alcance, 0)} m"
        estorbos = [(px(p)[0] - 9, px(p)[1] - 4, px(p)[0] + 9, px(p)[1] + 9) for p in pts] \
            + _cajas_de_tramos([[px(p) for p in a] for a in anillos] + [[px(p) for p in t] for t in tub])
        mejor = None
        for grados in (200, 160, 240, 120, 290, 250, 45, 20):
            ang = math.radians(grados)
            fin = (cx + r * math.cos(ang), cy + r * math.sin(ang))
            mx_, my_ = (cx + fin[0]) / 2, (cy + fin[1]) / 2 + 2.5
            caja = _caja_rotulo(mx_, my_, texto, 6.4, g.NEGRITA, "middle")
            fuera = caja[0] < 4 or caja[2] > ancho - 4 or caja[1] < pie_alto + 4 or caja[3] > alto - 4
            costo = 1000 * fuera + sum(_se_enciman(caja, e) for e in estorbos)
            if mejor is None or costo < mejor[0]:
                mejor = (costo, ang, fin, mx_, my_)
        _, ang, fin, mx_, my_ = mejor
        linea(d, (cx, cy), fin, g.TINTA, 0.5)
        flecha(d, fin[0], fin[1], ang, g.TINTA, 2.6)
        rotulo(d, mx_, my_, texto, 6.4, g.TINTA, g.NEGRITA, ancla="middle", fondo=alfa(BLANCO, 0.85))

    rad = 2.4 if len(pts) <= 120 else 1.5
    con_numero = len(pts) <= 90
    for (x, y), t in zip(pts, turnos):
        cx, cy = px((x, y))
        col = color_turno(t)
        d.add(Circle(cx, cy, rad + 0.9, fillColor=BLANCO, strokeColor=None))
        d.add(Circle(cx, cy, rad, fillColor=col, strokeColor=g.TINTA, strokeWidth=0.4))
        if con_numero and t is not None:
            rotulo(d, cx + rad + 1.2, cy + rad, str(t), 5.8, g.TINTA, g.NEGRITA,
                   fondo=alfa(BLANCO, 0.75))
    if bomba_pl:
        bx, by = px(bomba_pl)
        x, y, ancla, caja = colocar_rotulo(bx, by, "Pozo y bomba", 6.8, g.NEGRITA, ocupadas,
                                           (4, pie_alto + 4, ancho - 4, alto - 4),
                                           [(px(p)[0] - 4, px(p)[1] - 4, px(p)[0] + 4, px(p)[1] + 4) for p in pts]
                                           + _cajas_de_tramos([[px(p) for p in t] for t in tub + lat_pl]),
                                           sep=10)
        rotulo(d, x, y, "Pozo y bomba", 6.8, g.TINTA, g.NEGRITA, ancla=ancla, fondo=alfa(BLANCO, 0.9))

    # Cotas: separación en la fila de arriba, entre las dos filas de arriba
    # y las medidas de lo regado.
    # Filas por cercanía (1 m), no por redondeo: con la rejilla girada dos
    # aspersores de la misma fila difieren unos centímetros y la cota salía
    # de «0.1 m» entre filas.
    filas_y = []
    for y in sorted((p[1] for p in pts), reverse=True):
        if not filas_y or filas_y[-1][-1] - y > 1.0:
            filas_y.append([y])
        else:
            filas_y[-1].append(y)
    arriba = sorted(p[0] for p in pts if p[1] >= min(filas_y[0]) - 1e-9)
    filas_y = [sum(f) / len(f) for f in filas_y]
    if len(arriba) >= 2:
        # Las dos ÚLTIMAS de la fila: la primera lleva el alcance acotado.
        xa, ya = px((arriba[-2], filas_y[0]))
        xb, _ = px((arriba[-1], filas_y[0]))
        cota(d, (xa, ya + 9), (xb, ya + 9), f"{g._num(arriba[-1] - arriba[-2], 1)} m",
             fondo=alfa(BLANCO, 0.85))
    if len(filas_y) >= 2:
        xd = px((max(p[0] for p in pts), 0))[0] + 12
        cota(d, (xd, px((0, filas_y[1]))[1]), (xd, px((0, filas_y[0]))[1]),
             f"{g._num(filas_y[0] - filas_y[1], 1)} m", fondo=alfa(BLANCO, 0.85))
    if anillos:
        ax0 = min(p[0] for a in anillos for p in a); ax1 = max(p[0] for a in anillos for p in a)
        ay0 = min(p[1] for a in anillos for p in a); ay1 = max(p[1] for a in anillos for p in a)
        yb = min(oy, px((0, ay0))[1]) - 12
        cota(d, (px((ax0, 0))[0], yb), (px((ax1, 0))[0], yb), f"{g._num(ax1 - ax0, 0)} m", lado=-1)
        xi = min(ox, px((ax0, 0))[0]) - 14
        cota(d, (xi, px((0, ay0))[1]), (xi, px((0, ay1))[1]), f"{g._num(ay1 - ay0, 0)} m",
             lado=-1, fondo=None)

    # Pie: leyenda dibujada, escala y norte (girado con la rejilla).
    linea(d, (10, pie_alto), (ancho - 10, pie_alto), alfa(g.FILO, 0.9), 0.5)
    x = 14
    d.add(Circle(x + 3, 13.5, 2.4, fillColor=color_turno(1), strokeColor=g.TINTA, strokeWidth=0.4))
    rotulo(d, x + 9, 11, "Aspersor, su color es el turno", 6.6)
    x += 9 + ancho_de("Aspersor, su color es el turno", 6.6) + 12
    d.add(Circle(x + 6, 13.5, 6, fillColor=alfa(g.AGUA, 0.12),
                 strokeColor=alfa(oscuro(g.AGUA, 0.2), 0.6), strokeWidth=0.4))
    rotulo(d, x + 15, 11, "Lo que moja", 6.6)
    x += 15 + ancho_de("Lo que moja", 6.6) + 12
    trazo(d, [(x, 13.5), (x + 16, 13.5)], oscuro(g.AGUA, 0.25), 1.2)
    rotulo(d, x + 20, 11, "Lateral", 6.6)
    x += 20 + ancho_de("Lateral", 6.6) + 12
    trazo(d, [(x, 13.5), (x + 16, 13.5)], g.TINTA, 2.0)
    rotulo(d, x + 20, 11, "Tubería principal", 6.6)
    tramo = _redondo(70 / 4 / k)
    escala_grafica(d, ancho - 16 - 4 * tramo * k, 9, k, 70)
    n0 = a_plano(lng0, lat0)
    n1 = a_plano(lng0, lat0 + 1e-4)
    norte(d, ancho - 18, alto - 22, n1[0] - n0[0], n1[1] - n0[1])

    n_turnos = len({t for t in turnos if t is not None})
    # En una zona MIXTA los turnos van seguidos y no se mezclan métodos: el
    # goteo riega primero y los aspersores empiezan después (p. ej. del 3 al
    # 8). Sin decirlo, un plano que empieza en el turno 3 parecía un error.
    con_turno = [int(t) for t in turnos if t is not None]
    primero = min(con_turno) if con_turno else 1
    antes = ("" if primero <= 1 else
             ("El turno 1 es del goteo de esta zona" if primero == 2
              else f"Los turnos 1 a {primero - 1} son del goteo de esta zona")
             + f": los aspersores van del {primero} al {max(con_turno)}. ")
    leyenda = (
        f"<b>Aspersores ({len(pts)})</b>: {escape(g._aspersor_sin_marca(props.get('modelos_texto')))}"
        + (f", a {g._num(marco, 1)} m como máximo entre sí: dentro de cada mecate se "
           "reparten parejos, así que la separación real es la de las cotas" if marco else "")
        + ". "
        + (f"El color y el número de cada uno son su <b>turno</b> ({n_turnos} de aspersores): "
           "los del mismo color se riegan juntos. " if con_numero and n_turnos else "")
        + antes
        + f"Laterales: {g._num(laterales['longitud_m'], 0)} m, una línea por fila hasta el cabezal. "
        "Donde los círculos se enciman se ve más oscuro: ese traslape es el que deja "
        "parejo el riego. Las cotas son de centro a centro.")
    return d, leyenda
