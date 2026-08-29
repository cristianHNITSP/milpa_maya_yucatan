"""Dónde va cada cinta y cada aspersor — SIMDES.

El motor ya dice CUÁNTOS emisores hacen falta y en cuántos sectores hay
que regar. Esto dice DÓNDE, sobre los mecates que se pintaron.

── Por qué en el backend y no en el mapa ───────────────────────────────

Tres razones, en orden de peso:

  · La geometría de las celdas ya está en PostGIS. Recalcularla en el
    navegador sería una segunda fuente del mismo dato — el error que ya
    costó caro con el Kc ponderado.
  · La sectorización es hidráulica: depende del caudal de la bomba
    elegida, que solo el motor conoce.
  · Así el trazado se guarda con el proyecto en vez de rehacerse en cada
    render, y dos personas mirando la misma propuesta ven lo mismo.

── La dirección de las líneas ──────────────────────────────────────────

Las cintas van paralelas al eje de la rejilla, no en diagonal. La rejilla
se ancla en el primer vértice del trazo (`rejillaMecates.js`) y sus
celdas son ejes-alineadas en una proyección local plana, así que
«paralelo a los mecates» es «latitud constante». Una cinta en diagonal
cruzaría los mecates por la esquina y sería imposible de tender.

── El paso, en metros y no en grados ───────────────────────────────────

La separación se mide con cinta métrica, así que se convierte a grados
con la latitud del sitio. Un grado de latitud son ~111 km en todas
partes; uno de longitud depende del coseno de la latitud, y en Yucatán
(20-21° N) son ~104 km. Usar el mismo número para los dos daría cintas
más juntas de lo pedido en un eje.
"""
from __future__ import annotations

import math

from shapely.geometry import LineString, MultiPolygon, Point, box, mapping
from shapely.ops import unary_union

from app import db


def metros_por_grado(lat: float) -> tuple[float, float]:
    """(metros por grado de latitud, de longitud) en este paralelo.

    Serie de WGS84, la misma que usa `rejillaMecates.js` en el frontend —
    tienen que coincidir o las cintas no caerían sobre los mecates.
    """
    r = math.radians(lat)
    m_lat = 111132.92 - 559.82 * math.cos(2 * r) + 1.175 * math.cos(4 * r)
    m_lng = 111412.84 * math.cos(r) - 93.5 * math.cos(3 * r)
    return m_lat, m_lng


def _union_por_cultivo(parcela_id: int) -> dict[int, object]:
    """La superficie continua de cada cultivo, uniendo sus mecates.

    Se unen para que las cintas no se corten en cada frontera de mecate:
    una cinta atraviesa varios seguidos, y si se recortara celda por celda
    saldrían tramos sueltos que no existen en el campo.
    """
    from sqlalchemy import text
    from shapely import wkb

    filas = db.session.execute(text("""
        SELECT cultivo_id, ST_AsBinary(ST_Union(geom)) AS geom
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p AND cultivo_id IS NOT NULL
         GROUP BY cultivo_id
    """), {"p": parcela_id}).all()
    return {f.cultivo_id: wkb.loads(bytes(f.geom)) for f in filas if f.geom}


def _lineas_de_cinta(superficie, separacion_m: float, lat: float) -> list:
    """Cintas paralelas cada `separacion_m`, recortadas a la superficie."""
    m_lat, _ = metros_por_grado(lat)
    paso = separacion_m / m_lat
    minx, miny, maxx, maxy = superficie.bounds
    if paso <= 0 or maxy <= miny:
        return []

    lineas = []
    # Se arranca media separación dentro del borde: una cinta pegada al
    # límite regaría medio ancho fuera de la parcela.
    y = miny + paso / 2.0
    while y < maxy:
        corte = LineString([(minx - paso, y), (maxx + paso, y)]).intersection(superficie)
        if not corte.is_empty:
            lineas.append(corte)
        y += paso
    return lineas


def _puntos_de_aspersor(superficie, marco_m: float, lat: float) -> list:
    """Aspersores en marco cuadrado, solo los que caen dentro."""
    m_lat, m_lng = metros_por_grado(lat)
    paso_y, paso_x = marco_m / m_lat, marco_m / m_lng
    minx, miny, maxx, maxy = superficie.bounds
    if paso_x <= 0 or paso_y <= 0:
        return []

    puntos = []
    y = miny + paso_y / 2.0
    while y < maxy:
        x = minx + paso_x / 2.0
        while x < maxx:
            p = Point(x, y)
            if superficie.contains(p):
                puntos.append(p)
            x += paso_x
        y += paso_y
    return puntos


def _repartir_en_sectores(piezas: list, caudal_pieza_m3h: float,
                          caudal_bomba_m3h: float | None) -> list[int]:
    """A qué sector le toca cada emisor.

    La bomba no puede alimentar todos a la vez, así que se riega por
    turnos. El corte es hidráulico —cuántos caben en el caudal— y el
    orden es el de recorrido de la parcela, que deja cada sector junto en
    vez de salpicado: nadie va a abrir seis llaves repartidas por el
    terreno.
    """
    if not caudal_bomba_m3h or caudal_bomba_m3h <= 0 or caudal_pieza_m3h <= 0:
        return [1] * len(piezas)
    por_sector = max(1, int(caudal_bomba_m3h // caudal_pieza_m3h))
    return [i // por_sector + 1 for i in range(len(piezas))]


def trazado_riego(parcela, reparto, metodo_clave: str, distribucion: dict | None,
                  separacion_parcela_m: float | None = None) -> dict | None:
    """GeoJSON con dónde va cada emisor y a qué sector pertenece.

    Devuelve None si no hay mecates pintados o si el método no tiene
    trazado que dibujar — sin celdas no hay superficie sobre la que
    colocar nada.
    """
    if not reparto or not distribucion:
        return None
    superficies = _union_por_cultivo(parcela.id)
    if not superficies:
        return None

    lat = None
    if parcela.centroide is not None:
        from sqlalchemy import text
        fila = db.session.execute(text(
            "SELECT ST_Y(centroide::geometry) FROM parcelas.parcela WHERE id = :i"),
            {"i": parcela.id}).first()
        lat = float(fila[0]) if fila and fila[0] is not None else None
    if lat is None:
        return None

    nombres = {c.cultivo_id: c.nombre for c in reparto}
    overrides = {c.cultivo_id: c.separacion_cintas_m for c in reparto}
    piezas: list[tuple] = []           # (cultivo_id, geometría)

    if metodo_clave == "goteo":
        for cultivo_id, superficie in superficies.items():
            sep = overrides.get(cultivo_id) or separacion_parcela_m
            if not sep:
                continue
            for linea in _lineas_de_cinta(superficie, float(sep), lat):
                piezas.append((cultivo_id, linea))
        # Cada cinta entrega su caudal por metro; el sector se corta por
        # longitud, no por número de líneas.
        caudal_m = float(distribucion.get("caudal_cinta_lph_m") or 0) / 1000.0
        caudal_pieza = caudal_m * 20.0     # una cinta típica de 20 m de mecate
    elif metodo_clave == "aspersion":
        marco = float(distribucion.get("marco_m") or 0)
        for cultivo_id, superficie in superficies.items():
            for punto in _puntos_de_aspersor(superficie, marco, lat):
                piezas.append((cultivo_id, punto))
        caudal_pieza = float(distribucion.get("caudal_emisor_lph") or 0) / 1000.0
    else:
        return None

    if not piezas:
        return None

    sectores = _repartir_en_sectores(
        piezas, caudal_pieza, distribucion.get("caudal_bomba_m3h"))

    features = []
    for (cultivo_id, geom), sector in zip(piezas, sectores):
        features.append({
            "type": "Feature",
            "geometry": mapping(geom),
            "properties": {
                "tipo": "cinta" if metodo_clave == "goteo" else "aspersor",
                "cultivo_id": cultivo_id,
                "cultivo": nombres.get(cultivo_id),
                "sector": sector,
            },
        })

    return {
        "type": "FeatureCollection",
        "features": features,
        # Fuera de `features` porque no son geometría: son lo que la
        # leyenda necesita sin recorrer todo el arreglo.
        "resumen": {
            "metodo": metodo_clave,
            "piezas": len(features),
            # Lo que se COTIZÓ, que sale de dividir superficie entre marco.
            # El trazado coloca sobre la geometría real y respeta el borde,
            # así que los dos números no tienen por qué coincidir: en una
            # parcela irregular caben menos emisores de los que la división
            # promete. Se enseñan los dos en vez de esconder la diferencia
            # — si el trazado pone MÁS que lo cotizado, falta presupuesto.
            "piezas_cotizadas": distribucion.get("piezas")
                                or distribucion.get("rollos"),
            "sectores": max(sectores) if sectores else 0,
            "sectores_cotizados": distribucion.get("sectores"),
            "por_cultivo": {
                nombres.get(cid, str(cid)): sum(1 for c, _ in piezas if c == cid)
                for cid in superficies
            },
        },
    }


def sprites_equipo(parcela, seleccion: dict, num_paneles: int | None,
                   panel: dict | None) -> dict | None:
    """Bomba, controlador, arreglo y estructura, plantados en el pozo.

    Devuelve None si la parcela no ha marcado dónde va el equipo. Es un
    hueco declarado y no un supuesto: colocar una bomba en el centroide
    porque «algún lado tenía que ser» pondría el pozo donde no está y
    nadie lo notaría al mirar el mapa.

    Los paneles se reparten en una fila junto al controlador, separados
    por el ancho del módulo — es como se montan de verdad, uno junto a
    otro sobre el mismo riel.
    """
    if parcela.punto_equipo is None:
        return None
    # Se lee con SQL y no con `to_shape` sobre el atributo: recién
    # asignado todavía es la cadena EWKT y no una geometría, y ahí
    # `to_shape` revienta. Postgres siempre devuelve el punto.
    from sqlalchemy import text
    fila = db.session.execute(text(
        "SELECT ST_X(punto_equipo::geometry), ST_Y(punto_equipo::geometry) "
        "  FROM parcelas.parcela WHERE id = :i"), {"i": parcela.id}).first()
    if not fila or fila[0] is None:
        return None
    lng0, lat0 = float(fila[0]), float(fila[1])
    _, m_lng = metros_por_grado(lat0)

    features = [
        {"type": "Feature",
         "geometry": {"type": "Point", "coordinates": [lng0, lat0]},
         "properties": {"tipo": "bomba",
                        "etiqueta": (seleccion.get("bomba") or {}).get("modelo")}},
    ]

    # Un metro y medio al este: lo justo para que los dos sprites no se
    # tapen a la escala a la que se ven, sin inventar una distancia real.
    def al_este(metros):
        return [lng0 + metros / m_lng, lat0]

    ctrl = seleccion.get("controlador") or {}
    features.append({
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": al_este(1.5)},
        "properties": {"tipo": "controlador", "etiqueta": ctrl.get("modelo")},
    })

    ancho_m = float((panel or {}).get("ancho_mm") or 1100) / 1000.0
    for i in range(int(num_paneles or 0)):
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point",
                         "coordinates": al_este(3.5 + i * ancho_m)},
            "properties": {
                "tipo": "panel",
                "etiqueta": f"{(panel or {}).get('marca', '')} "
                            f"{(panel or {}).get('potencia_w', '')} W".strip(),
            },
        })

    if num_paneles:
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point",
                         "coordinates": al_este(3.5 + (num_paneles - 1) * ancho_m / 2)},
            "properties": {"tipo": "estructura",
                           "etiqueta": (seleccion.get("estructura") or {})
                           .get("perfil", {}).get("modelo")},
        })

    return {"type": "FeatureCollection", "features": features}
