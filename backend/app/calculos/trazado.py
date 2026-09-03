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

from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, mapping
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


def _lineas_de_cinta(superficie, separacion_m: float, lat: float,
                     angulo: float = 0.0) -> list:
    """Cintas paralelas cada `separacion_m`, recortadas a la superficie.

    `angulo` (radianes) es el giro de la rejilla — "Rotar el trazo" en el
    frontend (ver utils/rejillaMecates.js::fabricarConversion). Con la
    rejilla girada, "paralelo a los mecates" deja de ser "latitud
    constante" — así que, en vez de reescribir el barrido, se rota la
    superficie al marco SIN GIRAR (mismo truco que el frontend: deshacer
    el giro al entrar, aplicarlo de vuelta a la salida), se barre exacto
    como siempre, y las líneas resultantes se rotan de vuelta al final.
    `angulo=0` (el caso de siempre) no rota nada.
    """
    m_lat, _ = metros_por_grado(lat)
    paso = separacion_m / m_lat
    pivote = superficie.centroid
    plano = (affinity.rotate(superficie, -angulo, origin=pivote, use_radians=True)
              if angulo else superficie)
    minx, miny, maxx, maxy = plano.bounds
    if paso <= 0 or maxy <= miny:
        return []

    lineas = []
    # Se arranca media separación dentro del borde: una cinta pegada al
    # límite regaría medio ancho fuera de la parcela.
    y = miny + paso / 2.0
    while y < maxy:
        corte = LineString([(minx - paso, y), (maxx + paso, y)]).intersection(plano)
        if not corte.is_empty:
            lineas.append(corte)
        y += paso
    if angulo:
        lineas = [affinity.rotate(l, angulo, origin=pivote, use_radians=True) for l in lineas]
    return lineas


def _puntos_de_aspersor(superficie, marco_m: float, lat: float,
                        angulo: float = 0.0) -> list:
    """Aspersores en marco cuadrado, pieza por pieza.

    `angulo` (radianes): mismo giro de rejilla y mismo truco de
    rotar-al-entrar/rotar-al-salir que `_lineas_de_cinta` — el marco
    cuadrado tiene que quedar alineado con los LADOS de cada mecate, no
    con la latitud, en cuanto la rejilla está girada. `angulo=0` no rota
    nada.

    ── Por qué cada PIEZA por separado ─────────────────────────────────

    La superficie que llega aquí es la unión de los mecates de un cultivo, y
    puede tener trozos inconexos: dos mecates del mismo cultivo en esquinas
    opuestas son un multipolígono con dos partes.

    La rejilla se anclaba al rectángulo que envuelve TODO el conjunto, así
    que en cada pieza caía donde tocara — pegada a un borde en una, ninguno
    en la otra— y con un mecate chico no caía ninguno. Desde fuera eso se ve
    como aspersores puestos en sitios cualesquiera, que es como se reportó.

    Anclando la rejilla al CENTRO de cada pieza, el reparto sale simétrico
    dentro de cada una y toda pieza regable recibe al menos uno — que es lo
    que pasa en el campo: los aspersores se reparten por la zona que riegan,
    no siguiendo una cuadrícula que viene de otro sitio.

    ── Cuántos salen ───────────────────────────────────────────────────

    Los que caben a `marco_m` de separación, que es la distancia a la que se
    solapan sus alcances. Una pieza más pequeña que el marco lleva UNO: el
    marco es la separación cuando hay sitio para varios, no un mínimo de
    terreno por debajo del cual no se riega.
    """
    m_lat, m_lng = metros_por_grado(lat)
    paso_y, paso_x = marco_m / m_lat, marco_m / m_lng
    if paso_x <= 0 or paso_y <= 0:
        return []

    pivote = superficie.centroid
    plano = (affinity.rotate(superficie, -angulo, origin=pivote, use_radians=True)
              if angulo else superficie)

    puntos = []
    partes = getattr(plano, "geoms", None) or [plano]
    for parte in partes:
        if parte.is_empty:
            continue
        minx, miny, maxx, maxy = parte.bounds
        ancho, alto = maxx - minx, maxy - miny

        # ── Cuántos hacen falta para CUBRIR la pieza ────────────────────
        #
        # Redondeando hacia arriba, no hacia abajo. El marco es la distancia
        # a la que dos aspersores se solapan: si un lado mide 15 m y el
        # marco es 12, uno solo en el centro deja las esquinas a 10.6 m —
        # más lejos de lo que alcanza— y ahí no llega el agua. Hacen falta
        # dos filas, aunque la segunda quede holgada.
        #
        # Contando hacia abajo salía UN aspersor para 225 m² cuando su
        # cobertura son 144: la cuenta no cerraba y el mecate se regaba a
        # medias. Se reportó preguntando justamente eso, cuántos dan.
        nx = max(1, math.ceil(ancho / paso_x))
        ny = max(1, math.ceil(alto / paso_y))

        # Repartidos por igual dentro de la pieza, con medio hueco en los
        # bordes: así el primero y el último riegan su franja entera en vez
        # de quedarse la mitad del alcance fuera del terreno.
        de_la_pieza = []
        for j in range(ny):
            for i in range(nx):
                p = Point(minx + ancho * (i + 0.5) / nx,
                          miny + alto * (j + 0.5) / ny)
                if parte.contains(p):
                    de_la_pieza.append(p)

        # Una pieza más chica que el marco no da ningún punto de rejilla
        # —ni siquiera el del centro, si el centro cae en un entrante— y
        # aun así hay que regarla.
        if not de_la_pieza:
            try:
                de_la_pieza.append(parte.representative_point())
            # Shapely lanza tipos variados (GEOS, ValueError...) sobre
            # geometría degenerada; saltar ESA pieza y seguir con las demás
            # es la conducta correcta, no un error escondido.
            except Exception:              # geometría degenerada  # nosec B112
                continue
        puntos.extend(de_la_pieza)

    if angulo:
        puntos = [affinity.rotate(p, angulo, origin=pivote, use_radians=True) for p in puntos]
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

    # Giro de la rejilla ("Rotar el trazo" en el frontend, ver
    # utils/rejillaMecates.js) — sin esto, cintas y aspersores se trazaban
    # a latitud constante sin importar cómo estuviera girada la rejilla de
    # verdad, cruzando los mecates en diagonal (ver `_lineas_de_cinta`/
    # `_puntos_de_aspersor`).
    angulo = float((parcela.rejilla_meta or {}).get("angulo") or 0.0)

    nombres = {c.cultivo_id: c.nombre for c in reparto}
    overrides = {c.cultivo_id: c.separacion_cintas_m for c in reparto}
    piezas: list[tuple] = []           # (cultivo_id, geometría, tipo)

    # ── El método de CADA cultivo, no uno para toda la parcela ──────────
    #
    # Esto tomaba `metodo_clave` y pintaba la parcela entera con él. Y el
    # resto del sistema ya sabía que puede ser mixta —el reparto guarda el
    # método por cultivo, el balance usa la eficiencia de cada uno, la
    # cotización compra aspersores Y cinta— así que el mapa era el único
    # sitio que seguía creyendo que solo hay un riego.
    #
    # El síntoma: una parcela con el maíz por aspersión y la calabaza por
    # goteo salía con 81 cintas y cero aspersores, cinta incluso encima del
    # maíz. El dibujo contradecía al presupuesto que iba al lado.
    metodos = {c.cultivo_id: (c.metodo_riego_clave or metodo_clave)
               for c in reparto}

    # `distribucion` trae `partes` cuando hay mezcla y los datos sueltos
    # cuando no: se normaliza para poder pedirle a cada método los suyos.
    partes = distribucion.get("partes") or {
        distribucion.get("metodo") or metodo_clave: distribucion}

    caudal_por_pieza: dict = {}
    for cultivo_id, superficie in superficies.items():
        clave = metodos.get(cultivo_id) or metodo_clave
        parte = partes.get(clave) or {}

        if clave == "goteo":
            sep = overrides.get(cultivo_id) or parte.get("separacion_cintas_m") \
                or separacion_parcela_m
            if not sep:
                continue
            for linea in _lineas_de_cinta(superficie, float(sep), lat, angulo):
                piezas.append((cultivo_id, linea, "cinta"))
            # Cada cinta entrega su caudal por metro; el sector se corta por
            # longitud, no por número de líneas.
            caudal_m = float(parte.get("caudal_cinta_lph_m") or 0) / 1000.0
            caudal_por_pieza["cinta"] = caudal_m * 20.0   # cinta de un mecate
        elif clave == "aspersion":
            marco = float(parte.get("marco_m") or 0)
            if marco <= 0:
                continue
            for punto in _puntos_de_aspersor(superficie, marco, lat, angulo):
                piezas.append((cultivo_id, punto, "aspersor"))
            caudal_por_pieza["aspersor"] = (
                float(parte.get("caudal_emisor_lph") or 0) / 1000.0)

    if not piezas:
        return None

    # Los sectores no mezclan método —esa es la premisa que permite una
    # sola bomba— así que se reparten POR SEPARADO y luego se corren los
    # números del segundo para que no repita los del primero.
    features = []
    sector_base = 0
    for tipo in ("cinta", "aspersor"):
        del_tipo = [(c, g) for c, g, t in piezas if t == tipo]
        if not del_tipo:
            continue
        sectores = _repartir_en_sectores(
            del_tipo, caudal_por_pieza.get(tipo, 0.0),
            distribucion.get("caudal_bomba_m3h"))
        for (cultivo_id, geom), sector in zip(del_tipo, sectores):
            features.append({
                "type": "Feature",
                "geometry": mapping(geom),
                "properties": {
                    "tipo": tipo,
                    "metodo": "goteo" if tipo == "cinta" else "aspersion",
                    "cultivo_id": cultivo_id,
                    "cultivo": nombres.get(cultivo_id),
                    "sector": sector_base + sector,
                },
            })
        sector_base += (max(sectores) if sectores else 0) + 1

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
            # `sector_base` quedó en el siguiente libre tras repartir los
            # dos métodos, así que el último usado es el anterior.
            "sectores": max(0, sector_base - 1),
            "sectores_cotizados": distribucion.get("sectores"),
            "por_cultivo": {
                nombres.get(cid, str(cid)): sum(1 for c, _, _ in piezas if c == cid)
                for cid in superficies
            },
            # Qué método le tocó a cada cultivo, para que quien lea el
            # trazado no tenga que deducirlo contando piezas.
            "metodo_por_cultivo": {
                nombres.get(cid, str(cid)): metodos.get(cid)
                for cid in superficies
            },
        },
    }


def _punto_de_entrada(parcela, lng: float, lat: float):
    """Por dónde entra el agua al terreno desde el equipo.

    El punto del BORDE de la parcela más cercano a la bomba: es por donde
    se metería la tubería de verdad, y es lo que hace que la línea del
    mapa se lea como una conducción y no como una recta cualquiera
    apuntando al centro.

    Con una salvedad que resultó ser el caso NORMAL: cuando nadie ha
    marcado el pozo se propone un vértice del terreno (`_esquina_para_el_
    equipo`), y el punto del borde más cercano a un vértice es ese mismo
    vértice. La tubería salía de longitud cero —una línea de un solo
    punto, que además ni siquiera es GeoJSON válido.

    Antes, para ese caso, se apuntaba al MEDIO del terreno
    (`ST_PointOnSurface`) — "es adonde va el agua de todas formas". En el
    mapa eso se leía como una diagonal cortando el cultivo por la mitad,
    sin relación con la rejilla de mecates ni con el trazo de la parcela:
    reportado tal cual, con captura. Ahora, si la bomba YA está sobre el
    borde, la entrada avanza unos metros por ese MISMO borde (no hacia
    dentro): la tubería sigue siendo un trazo corto y visible, pero se
    queda pegada al perímetro de la parcela — la esquina de un mecate del
    borde, no el centro del cultivo.
    """
    from sqlalchemy import text
    fila = db.session.execute(text(
        "WITH datos AS ("
        "  SELECT ST_Boundary(geom::geometry) AS borde,"
        "         ST_SetSRID(ST_MakePoint(:x, :y), 4326) AS bomba"
        "    FROM parcelas.parcela WHERE id = :i"
        "), cercano AS ("
        "  SELECT borde, bomba,"
        "         ST_ClosestPoint(borde, bomba) AS p,"
        "         ST_Length(borde::geography) AS largo_m"
        "    FROM datos"
        ") SELECT ST_X(p), ST_Y(p), ST_X(entrada), ST_Y(entrada) FROM ("
        "  SELECT p, borde, bomba,"
        # 8 metros, en fracción del perímetro: un tramo corto y siempre
        # visible sea cual sea el tamaño real de la parcela — un
        # porcentaje fijo del perímetro daría un trazo minúsculo en una
        # parcela chica y uno larguísimo en una grande.
        # Sin operador `%` para `double precision` en Postgres — se
        # envuelve a mano restando la parte entera.
        "         (t.v - floor(t.v)) AS frac"
        "    FROM cercano, LATERAL ("
        "      SELECT ST_LineLocatePoint(borde, bomba)"
        "             + (8.0 / NULLIF(largo_m, 0)) AS v"
        "    ) t"
        "  ) f,"
        "  LATERAL (SELECT ST_LineInterpolatePoint(borde, frac) AS entrada) e"),
        {"i": parcela.id, "x": lng, "y": lat}).first()
    if not fila or fila[0] is None:
        return None
    borde = [float(fila[0]), float(fila[1])]
    # Un metro largo, en grados: por debajo de eso el borde y la bomba son
    # el mismo sitio y la conducción no tendría nada que enseñar.
    if math.hypot(borde[0] - lng, borde[1] - lat) > 1e-5:
        return borde
    if fila[2] is None:
        return None
    return [float(fila[2]), float(fila[3])]


def _direccion_hacia_fuera(parcela, lng: float, lat: float):
    """Hacia dónde se aleja del terreno, desde un punto de su borde.

    Un vector unitario PERPENDICULAR A LA ARISTA del polígono más cercana
    al punto, apuntando afuera — el equipo queda pegado al lado del
    terreno más próximo, en escuadra con ÉL (no con el norte). Antes era
    la dirección centro→punto redondeada al múltiplo de 45° más cercano,
    que sí salía en un ángulo "limpio" pero sin relación con la forma
    real de la parcela — para un polígono girado, un múltiplo de 45°
    tampoco cae pegado a ningún lado suyo. Reportado tal cual: "no
    debería ser 45 [...] debería ir pegado al polígono".
    """
    import json

    from sqlalchemy import text

    fila = db.session.execute(text(
        "SELECT ST_AsGeoJSON(geom::geometry) FROM parcelas.parcela WHERE id = :i"),
        {"i": parcela.id}).first()
    if not fila or not fila[0]:
        return 1.0, 0.0
    try:
        poligono = Polygon(json.loads(fila[0])["coordinates"][0])
    except (ValueError, KeyError, IndexError):
        return 1.0, 0.0
    borde = poligono.exterior
    if borde.length < 1e-9:
        return 1.0, 0.0

    # El punto sobre el borde más cercano al punto dado, y un vecino un
    # paso más adelante EN EL PROPIO BORDE — la diferencia entre los dos
    # da la dirección de ESA arista en concreto, sin tener que decidir a
    # mano en cuál de los N lados del polígono cayó.
    d = borde.project(Point(lng, lat))
    paso = min(1e-6, borde.length / 4)  # ~0.1 m; acotado para polígonos diminutos
    p0 = borde.interpolate(d)
    p1 = borde.interpolate(min(d + paso, borde.length))
    if p1.distance(p0) < 1e-12:
        p1 = borde.interpolate(max(d - paso, 0))

    # A METROS antes de sacar la perpendicular — mezclar grados de
    # longitud y de latitud tal cual da una base torcida (a la latitud de
    # Yucatán, un grado de longitud mide menos que uno de latitud), y eso
    # deja la escuadra abierta o cerrada en vez de recta.
    m_lat, m_lng = metros_por_grado(lat)
    m_lat = m_lat or 111_320.0
    ex = (p1.x - p0.x) * m_lng
    ey = (p1.y - p0.y) * m_lat
    largo = math.hypot(ex, ey)
    if largo < 1e-9:
        return 1.0, 0.0

    # Perpendicular a la arista; de las dos direcciones posibles, la que
    # se aleja del CENTRO del polígono es "afuera".
    nx, ny = ey / largo, -ex / largo
    centro = poligono.centroid
    hacia_x = (lng - centro.x) * m_lng
    hacia_y = (lat - centro.y) * m_lat
    if nx * hacia_x + ny * hacia_y < 0:
        nx, ny = -nx, -ny
    return nx, ny


def _esquina_para_el_equipo(parcela):
    """El vértice más cercano al centroide del trazo, o `None`.

    Una ESQUINA y no el centro: el equipo se planta en el borde del
    terreno —donde llega el camino y donde no estorba a la siembra—, no en
    mitad de la parcela. Y de las esquinas, la más cercana al centro es la
    que menos conducción pide en promedio hacia cualquier punto.

    Es una propuesta, no un dato. Quien la consume la marca como
    `supuesto` para que se pueda corregir.
    """
    from sqlalchemy import text
    fila = db.session.execute(text(
        "SELECT ST_AsText(ST_ClosestPoint("
        "         ST_Points(geom::geometry),"
        "         ST_Centroid(geom::geometry)))"
        "  FROM parcelas.parcela WHERE id = :i"), {"i": parcela.id}).first()
    if not fila or not fila[0]:
        return None
    # 'POINT(-89.3 20.2)' -> (-89.3, 20.2)
    try:
        crudo = fila[0].replace("POINT(", "").rstrip(")")
        lng, lat = (float(v) for v in crudo.split())
    except (ValueError, AttributeError):
        return None
    return lng, lat


def sprites_equipo(parcela, propuesta: dict, num_paneles: int | None,
                   panel: dict | None) -> dict | None:
    """Bomba, controlador, arreglo y estructura, plantados en el pozo.

    ── Cuando nadie ha marcado el pozo ─────────────────────────────────

    Antes devolvía None y punto. El razonamiento era bueno —poner la bomba
    en el centroide porque «algún lado tenía que ser» la pondría donde no
    está y nadie lo notaría— pero la consecuencia no: como marcar el punto
    solo se podía por API, NADIE lo marcaba nunca, así que el equipo no
    aparecía en el mapa de ninguna parcela. Un hueco declarado que nadie
    puede rellenar es un hueco a secas.

    Ahora se PROPONE el vértice más cercano al centroide —una esquina del
    terreno, que es donde de verdad se suele poner— y se marca con
    `origen: "supuesto"`. La pantalla lo dice y deja moverlo; en cuanto
    alguien lo mueve pasa a `"marcado"` y manda su punto. Ver que el
    equipo está en el sitio equivocado es lo que hace que se corrija;
    no ver nada, no.

    Los paneles se reparten en una fila junto al controlador, separados
    por el ancho del módulo — es como se montan de verdad, uno junto a
    otro sobre el mismo riel.
    """
    origen_punto = "marcado"
    lng0 = lat0 = None

    if parcela.punto_equipo is not None:
        # Se lee con SQL y no con `to_shape` sobre el atributo: recién
        # asignado todavía es la cadena EWKT y no una geometría, y ahí
        # `to_shape` revienta. Postgres siempre devuelve el punto.
        from sqlalchemy import text
        fila = db.session.execute(text(
            "SELECT ST_X(punto_equipo::geometry), ST_Y(punto_equipo::geometry) "
            "  FROM parcelas.parcela WHERE id = :i"), {"i": parcela.id}).first()
        if fila and fila[0] is not None:
            lng0, lat0 = float(fila[0]), float(fila[1])

    if lng0 is None:
        propuesto = _esquina_para_el_equipo(parcela)
        if propuesto is None:
            return None
        lng0, lat0 = propuesto
        origen_punto = "supuesto"

    _, m_lng = metros_por_grado(lat0)

    # ── Cómo se reparte el equipo sobre el terreno ──────────────────────
    #
    # Antes iba todo apelotonado —bomba en el pozo, controlador a 1.5 m y
    # los paneles a 3.5 m, pegados uno a otro— y en el mapa se leía como
    # una sola mancha. Estas distancias son las de una instalación de
    # verdad:
    #
    #   · el arreglo se separa del pozo para que la caseta y el brocal no
    #     le den sombra, y para poder trabajar alrededor;
    #   · entre módulo y módulo va un hueco para las bridas del riel, no
    #     se montan a hueso;
    #   · el controlador va entre los dos, que es donde llega el cable de
    #     los paneles y de donde sale el de la bomba.
    #
    # No tienen por qué caer dentro del terreno: el equipo se planta junto
    # al pozo, y el pozo está donde está.
    # Las distancias son GENEROSAS a propósito, y siguen siendo las de una
    # instalación real: el arreglo va a diez o quince metros del pozo. Con
    # 3 y 8 m las piezas seguían leyéndose como un montón, porque los
    # sprites tienen tamaño de PANTALLA y no de terreno: a la escala a la
    # que se mira una parcela, ocho metros son cuatro dedos.
    SEPARACION_CONTROLADOR_M = 8.0
    SEPARACION_ARREGLO_M = 20.0
    # De módulo a módulo DENTRO de una fila, y de fila a fila. Ya no es el
    # ancho del panel más un hueco para las bridas: los sprites tienen tamaño
    # de PANTALLA, no de terreno, así que dos módulos separados sus 2.7 m
    # reales se dibujaban montados uno encima de otro. Lo que se reparte aquí
    # es el DIBUJO, y por eso la medida es la que hace falta para que se lean
    # como piezas distintas.
    # A un LADO de la línea que va del pozo al arreglo, no encima. Con las
    # tres piezas alineadas el cable de la bomba era un tramo más de la misma
    # recta y no se distinguía del resto; apartándolo, el recorrido gira para
    # llegar a él y se ve que ES una pieza aparte, con su entrada y su salida.
    LADO_CONTROLADOR_M = 6.0
    PASO_LATERAL_M = 5.0
    PASO_FILA_M = 6.0
    # Más de cuatro en línea y el arreglo se estira más que la propia parcela.
    # A partir de ahí crece hacia atrás, en filas — que además es como se
    # monta un arreglo grande de verdad.
    PANELES_POR_FILA = 4
    # Dónde corre la bandeja: la línea por la que bajan todos los cables del
    # arreglo antes de girar hacia el controlador. Separada del arreglo para
    # que el giro se vea como un giro y no como un pico.
    RETRANQUEO_BANDEJA_M = 5.0

    # ── Y HACIA FUERA del terreno, no "al este" ─────────────────────────
    #
    # Iba siempre al este, y el este puede caer dentro de la parcela: el
    # equipo acababa plantado encima de los mecates, con los aspersores
    # chocando con la bomba. Siguiendo la dirección que va del centroide al
    # punto del equipo se sale del terreno por definición, sea cual sea la
    # forma de la parcela.
    m_lat_eq, _ = metros_por_grado(lat0)
    m_lat_eq = m_lat_eq or 111_320.0
    ux, uy = _direccion_hacia_fuera(parcela, lng0, lat0)

    # La perpendicular. Con `u` ya unitario EN METROS (ver
    # `_direccion_hacia_fuera`), girarlo un cuarto de vuelta da el eje "de
    # lado" de verdad, y con los dos ejes ya se puede colocar cada pieza por
    # cuánto se aleja del pozo y cuánto se desplaza a un lado — que es como
    # se lee un plano de instalación, y lo que permite que los cables giren
    # en ángulo recto en vez de cruzar en diagonal.
    vx, vy = -uy, ux

    def sitio(adelante, lado=0.0):
        """El punto a `adelante` metros del pozo y `lado` metros a un costado."""
        return [lng0 + (ux * adelante + vx * lado) / m_lng,
                lat0 + (uy * adelante + vy * lado) / m_lat_eq]

    bomba = sitio(0.0)
    ctrl_xy = sitio(SEPARACION_CONTROLADOR_M, LADO_CONTROLADOR_M)

    features = [
        {"type": "Feature",
         "geometry": {"type": "Point", "coordinates": bomba},
         "properties": {"tipo": "bomba",
                        # La PIEZA, no un modelo. El plano dice qué va en
                        # cada sitio; qué marca comprar no lo decide el
                        # sistema, así que ponerle nombre aquí sería
                        # señalar un producto en un dibujo.
                        "etiqueta": "Bomba"}},
    ]

    features.append({
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": ctrl_xy},
        "properties": {"tipo": "controlador", "etiqueta": "Controlador"},
    })

    # Los módulos, en fila y con su hueco. `num_paneles` es lo que dice el
    # dimensionamiento: si son dos, se dibujan DOS — no uno que represente
    # al conjunto.
    n = int(num_paneles or 0)
    # EN REJILLA, no en fila india. Antes se colocaban con `afuera(x0 + i *
    # paso)`: todos sobre la MISMA recta que sale del pozo, cada uno un poco
    # más lejos que el anterior. Eso no es una fila de módulos, es una cola —
    # y con el controlador y la bomba sobre esa misma recta, el circuito
    # entero quedaba en una única diagonal, que es justo lo que se veía.
    #
    # Ahora cada módulo tiene su sitio (cuánto se aleja, cuánto se desplaza):
    # los de una fila van HOMBRO CON HOMBRO, perpendiculares a la línea que
    # va al pozo, que es como se monta un arreglo de verdad.
    plazas = []
    for i in range(n):
        fila, col = divmod(i, PANELES_POR_FILA)
        # Cuántos hay en ESTA fila — la última puede ir a medias, y se
        # centra por sí misma en vez de quedar colgando a un lado.
        en_fila = min(PANELES_POR_FILA, n - fila * PANELES_POR_FILA)
        plazas.append((SEPARACION_ARREGLO_M + fila * PASO_FILA_M,
                       (col - (en_fila - 1) / 2) * PASO_LATERAL_M))
    paneles_xy = [sitio(a, b) for a, b in plazas]

    for i, xy in enumerate(paneles_xy):
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": xy},
            "properties": {
                "tipo": "panel",
                # Cuál de cuántos: "Panel 1 de 2" se entiende sin contar.
                "indice": i + 1,
                "de": n,
                "etiqueta": f"Panel {i + 1} de {n}",
            },
        })

    # UNA estructura POR FILA, en el mismo sitio que esa fila de módulos
    # (mismo `adelante`, centrada igual que ellos) — no una sola, suelta,
    # por delante del arreglo entero.
    #
    # Antes iba en la BANDEJA (`afuera(SEPARACION_ARREGLO_M -
    # RETRANQUEO_BANDEJA_M)`, un punto fijo, uno solo, sin relación con
    # cuántos módulos hubiera): en el mapa se veía como dos objetos sueltos
    # —un caballete genérico por un lado, unos paneles con su propia
    # patita por otro— en vez de UNA pieza montada. Reportado tal cual, con
    # captura. Ahora cada fila trae su propio caballete, dimensionado para
    # los módulos que carga (`properties.n`, que el frontend usa para
    # elegir el sprite del caballete de 1/2/3/4 — ver SPRITE_POR_TIPO en
    # utils/spritesRiego.js), en la MISMA base que esa fila: los módulos
    # quedan dibujados encima, no al lado.
    filas_total = -(-n // PANELES_POR_FILA) if n else 0  # techo sin math
    for fila in range(filas_total):
        en_fila = min(PANELES_POR_FILA, n - fila * PANELES_POR_FILA)
        adelante = SEPARACION_ARREGLO_M + fila * PASO_FILA_M
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": sitio(adelante)},
            "properties": {
                "tipo": "estructura",
                "n": en_fila,
                "etiqueta": f"Estructura de montaje ({en_fila} "
                            f"panel{'es' if en_fila != 1 else ''})",
            },
        })
    # La bandeja de cableado sigue siendo su propio sitio (ver `bandeja_m`
    # más abajo, en el trazado del circuito): es por dónde CORREN los
    # cables, no dónde se apoyan los paneles — dos cosas distintas que
    # antes compartían sin querer el mismo punto.
    bandeja_m = SEPARACION_ARREGLO_M - RETRANQUEO_BANDEJA_M

    # ── El circuito, dibujado ───────────────────────────────────────────
    #
    # Las piezas sueltas no dicen que estén conectadas, y un sistema de
    # bombeo solar ES una cadena: los módulos alimentan al controlador, el
    # controlador manda a la bomba, y la bomba empuja el agua al terreno.
    # Sin las líneas había cuatro dibujos junto a una esquina y nada que
    # dijera cómo se relacionan.
    #
    # Se manda como geometría y no como un adorno del cliente porque las
    # posiciones las decide este módulo: dibujarlas allí sería repetir
    # aquí el reparto de arriba y que las dos copias se separaran.
    # ── Y EN ÁNGULO RECTO ───────────────────────────────────────────────
    #
    # Cada cable era un segmento suelto de la pieza al controlador, y como
    # todo estaba sobre la misma recta salía una única diagonal larga
    # cruzando el terreno. Un cable no va en diagonal por el campo: baja del
    # módulo, corre por la bandeja y gira hacia el controlador. Tres tramos,
    # dos esquinas de noventa grados, y el recorrido se entiende de un
    # vistazo: se ve DE DÓNDE sale y ADÓNDE llega.
    #
    # Se traza en la base local (adelante / de lado) y se pasa a coordenadas
    # al final, así los ángulos son rectos de verdad y no "casi".
    def quiebro(tramos):
        """Puntos del recorrido, sin repetir los que caen en el mismo sitio.

        Un módulo ya centrado en la bandeja no necesita el desvío lateral:
        sin esta limpieza quedaría un vértice repetido, que MapLibre dibuja
        igual pero convierte la geometría en algo que no se puede medir ni
        comparar.
        """
        salida = []
        for a, b in tramos:
            xy = sitio(a, b)
            if not salida or abs(xy[0] - salida[-1][0]) > 1e-12 \
                    or abs(xy[1] - salida[-1][1]) > 1e-12:
                salida.append(xy)
        return salida

    for (a_panel, b_panel) in plazas:
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": quiebro([
                (a_panel, b_panel),        # el módulo
                (bandeja_m, b_panel),      # baja recto hasta la bandeja
                (bandeja_m, 0.0),          # gira y corre por la bandeja
                (SEPARACION_CONTROLADOR_M, 0.0),   # baja por el tronco
                (SEPARACION_CONTROLADOR_M, LADO_CONTROLADOR_M),  # y al controlador
            ])},
            "properties": {"tipo": "cable_cc",
                           "etiqueta": "Cable de los paneles al controlador"},
        })
    if n:
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": quiebro([
                (SEPARACION_CONTROLADOR_M, LADO_CONTROLADOR_M),  # el controlador
                (SEPARACION_CONTROLADOR_M, 0.0),   # sale al tronco
                (0.0, 0.0),                        # y baja hasta la bomba
            ])},
            "properties": {"tipo": "cable_bomba",
                           "etiqueta": "Cable del controlador a la bomba"},
        })

    # Y la tubería de la bomba al terreno: el punto del polígono más
    # cercano al equipo, que es por donde entraría de verdad.
    entrada = _punto_de_entrada(parcela, lng0, lat0)
    if entrada is not None:
        # También quebrada, y por el mismo motivo que los cables: una zanja
        # se abre recta y se gira en la esquina. Se lleva la entrada a la
        # base local (cuánto se aleja del pozo, cuánto se desplaza) para
        # poder trazar el codo; el punto de llegada es el mismo de antes.
        dx = (entrada[0] - lng0) * m_lng
        dy = (entrada[1] - lat0) * m_lat_eq
        a_ent = dx * ux + dy * uy
        b_ent = dx * vx + dy * vy
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString",
                         "coordinates": quiebro([(0.0, 0.0),
                                                 (a_ent, 0.0),
                                                 (a_ent, b_ent)])},
            "properties": {"tipo": "tuberia",
                           "etiqueta": "Tubería de la bomba a la parcela",
                           # `a_ent`/`b_ent` YA están en metros (se sacaron
                           # de `dx`/`dy` convertidos arriba) — el largo
                           # del quiebro es la suma de sus dos tramos
                           # rectos, sin volver a convertir nada. Para
                           # mostrarlo sobre la línea en el mapa.
                           "longitud_m": round(abs(a_ent) + abs(b_ent), 1)},
        })

    # ── La ZONA del equipo ──────────────────────────────────────────────
    #
    # Un recinto que envuelve las piezas. No es adorno: en el mapa, la bomba
    # y los paneles quedan junto a los mecates y no había nada que dijera
    # "esto es la instalación y aquello es lo sembrado". Se pidió que la
    # distinción fuera evidente para el agricultor, y en un plano de verdad
    # esa distinción se dibuja: el área de equipos tiene su recinto.
    #
    # Es la envolvente de las piezas con un margen holgado, que además da la
    # medida de cuánto sitio hay que dejar libre.
    # Se calcula en la base local y NO con una caja en latitud/longitud. La
    # caja estaba siempre alineada al norte, así que en cuanto el equipo salía
    # del pozo en diagonal —lo normal, la dirección la manda la forma del
    # terreno— el recinto quedaba torcido respecto a lo que envolvía: mucho
    # aire en dos esquinas y las piezas rozando las otras dos. Aquí el
    # rectángulo gira CON el equipo y lo ciñe igual por los cuatro lados.
    plazas_todas = [(0.0, 0.0),
                    (SEPARACION_CONTROLADOR_M, LADO_CONTROLADOR_M)]
    if n:
        plazas_todas.append((bandeja_m, 0.0))
        plazas_todas.extend(plazas)
    if len(plazas_todas) >= 2:
        MARGEN_M = 3.0
        adelantes = [a for a, _ in plazas_todas]
        lados = [b for _, b in plazas_todas]
        a_min, a_max = min(adelantes) - MARGEN_M, max(adelantes) + MARGEN_M
        b_min, b_max = min(lados) - MARGEN_M, max(lados) + MARGEN_M
        features.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": [[
                sitio(a_min, b_min), sitio(a_max, b_min),
                sitio(a_max, b_max), sitio(a_min, b_max),
                sitio(a_min, b_min),
            ]]},
            "properties": {"tipo": "zona_equipo",
                           "etiqueta": "Zona del equipo"},
        })

    # `origen` en CADA pieza: la pantalla necesita saber si puede fiarse
    # de dónde está el equipo, y las piezas se consumen sueltas.
    for f in features:
        f["properties"]["origen_punto"] = origen_punto

    return {"type": "FeatureCollection", "features": features,
            "origen_punto": origen_punto}
