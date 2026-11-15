"""La zona del equipo (bomba, controlador y paneles) se valida como el trazo.

Pedido: «también debe validarse como parte del área la zona de
infraestructura». El recinto del equipo ocupa terreno igual que los mecates:
no puede encimarse con otra parcela del mismo agricultor, ni caer sobre
calles, edificios, zona urbana o agua, y el pozo no va en agua.

El recinto es el MISMO que dibuja el asistente antes de calcular
(client/src/mapa/planPozo.js, `equipoGeo`): mismas medidas, misma dirección
(el rumbo elegido o «hacia fuera de la orilla más cercana»), misma fórmula de
metros por grado (client/src/mapa/mecates.js). Así la pantalla avisa de lo
mismo que aquí se rechaza. El del cálculo (`trazado.sprites_equipo`) sale
después, con los paneles reales, y es más chico: el previsto es el que manda
mientras se traza.

La regla que cuenta vive aquí: crear y editar la parcela (zona 1) y crear y
editar las zonas extra la aplican aunque el cliente falle o se salte.
"""
import math

from shapely.geometry import Point, Polygon

# Mismas medidas que client/src/mapa/planPozo.js.
DISTANCIA_ARREGLO_M = 20.0
ARREGLO_ANCHO_M, ARREGLO_FONDO_M = 6.0, 4.0
CONTROLADOR_ADELANTE_M, CONTROLADOR_LADO_M = 8.0, 6.0
MARGEN_RECINTO_M = 3.0


def _m_lat(lat):
    r = math.radians(lat)
    return 111132.92 - 559.82 * math.cos(2 * r) + 1.175 * math.cos(4 * r) - 0.0023 * math.cos(6 * r)


def _m_lng(lat):
    r = math.radians(lat)
    return 111412.84 * math.cos(r) - 93.5 * math.cos(3 * r) + 0.118 * math.cos(5 * r)


def _direccion(vertices, pozo, orientacion):
    """Vector unitario en metros (x al este, y al norte): `direccionEquipo`."""
    if orientacion is not None:
        r = math.radians(float(orientacion))
        return math.sin(r), math.cos(r)
    lng, lat = pozo
    m_lat, m_lng = _m_lat(lat), _m_lng(lat)
    mejor = None
    n = len(vertices)
    for i in range(n):
        ax, ay = (vertices[i][0] - lng) * m_lng, (vertices[i][1] - lat) * m_lat
        bx, by = (vertices[(i + 1) % n][0] - lng) * m_lng, (vertices[(i + 1) % n][1] - lat) * m_lat
        ex, ey = bx - ax, by - ay
        l2 = ex * ex + ey * ey
        if not l2:
            continue
        t = max(0.0, min(1.0, -(ax * ex + ay * ey) / l2))
        px, py = ax + ex * t, ay + ey * t
        d2 = px * px + py * py
        if mejor is None or d2 < mejor[0]:
            mejor = (d2, px, py)
    if mejor is None:
        return 0.0, 1.0
    largo = math.hypot(mejor[1], mejor[2])
    if largo < 0.01:
        return 0.0, 1.0
    # Dentro de la parcela, hacia la orilla más cercana; fuera, alejándose.
    dentro = Polygon(vertices).contains(Point(lng, lat))
    s = 1.0 if dentro else -1.0
    return s * mejor[1] / largo, s * mejor[2] / largo


def recinto_equipo(vertices, pozo, orientacion=None):
    """El recinto previsto del equipo, como polígono shapely en lon/lat."""
    ux, uy = _direccion(vertices, pozo, orientacion)
    lng, lat = pozo
    m_lat, m_lng = _m_lat(lat), _m_lng(lat)
    vx, vy = -uy, ux

    def en(a, l):
        return (lng + (ux * a + vx * l) / m_lng, lat + (uy * a + vy * l) / m_lat)

    plazas = [(0.0, 0.0), (CONTROLADOR_ADELANTE_M, CONTROLADOR_LADO_M),
              (DISTANCIA_ARREGLO_M - ARREGLO_FONDO_M / 2, -ARREGLO_ANCHO_M / 2),
              (DISTANCIA_ARREGLO_M + ARREGLO_FONDO_M / 2, ARREGLO_ANCHO_M / 2)]
    a0 = min(a for a, _ in plazas) - MARGEN_RECINTO_M
    a1 = max(a for a, _ in plazas) + MARGEN_RECINTO_M
    l0 = min(b for _, b in plazas) - MARGEN_RECINTO_M
    l1 = max(b for _, b in plazas) + MARGEN_RECINTO_M
    return Polygon([en(a0, l0), en(a1, l0), en(a1, l1), en(a0, l1)])


def vertices_de(geom):
    """Los vértices del trazo (sin repetir el primero), de un shapely."""
    if geom.geom_type == "MultiPolygon":
        geom = max(geom.geoms, key=lambda g: g.area)
    return [tuple(c[:2]) for c in list(geom.exterior.coords)[:-1]]


def conflicto_equipo(usuario_id, vertices, pozo, orientacion=None, excluir_id=None, numero=None):
    """El cuerpo del 409 si la zona del equipo no se puede poner ahí, o None.

    `numero` es la zona (para decir «de la Zona 2»); `excluir_id`, la parcela
    propia (su terreno sí puede tocar a su equipo).
    """
    from app.gis.sitio import pozo_en_agua
    from app.gis.suelo_urbano import conflicto_suelo
    from app.gis.traslape import traslape_con_otras

    recinto = recinto_equipo(vertices, pozo, orientacion)
    de = f" de la Zona {numero}" if numero and numero > 1 else ""
    remedio = "Gira el equipo con «Orientar el equipo» o mueve el pozo."
    base = {"numero": numero or 1, "recinto": {"type": "Polygon", "coordinates": [[list(c) for c in recinto.exterior.coords]]}}

    otra = traslape_con_otras(usuario_id, recinto.wkt, excluir_id=excluir_id)
    if otra:
        return {**base, "codigo": "equipo_traslape", "motivo": "traslape",
                "parcela_id": otra["id"], "parcela_nombre": otra["nombre"],
                "texto": f"se encima con tu parcela «{otra['nombre']}»",
                "error": f"La zona del equipo{de} se encima con tu parcela «{otra['nombre']}». {remedio}"}
    if pozo_en_agua(pozo[0], pozo[1]):
        return {**base, "codigo": "equipo_suelo", "motivo": "agua", "texto": "el pozo cae en agua o humedal",
                "error": f"El pozo{de} cae en agua o humedal: la bomba va en suelo firme. Mueve el pozo."}
    c = conflicto_suelo(recinto)
    if c:
        return {**base, "codigo": "equipo_suelo", "motivo": c["motivo"], "texto": c["texto"], "zonas": c["zonas"],
                "error": f"La zona del equipo{de} no puede ir ahí: {c['texto']}. {remedio}"}
    return None
