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

# Lo que un lado puede pasarse de un múltiplo exacto del marco sin pedir otra
# fila de aspersores: el ruido de convertir grados a metros (ver
# `_puntos_de_aspersor`), no terreno que se quede sin agua.
_HOLGURA_M = 0.05


def metros_por_grado(lat: float) -> tuple[float, float]:
    """(metros por grado de latitud, de longitud) en este paralelo.

    Serie de WGS84, la misma que usa `rejillaMecates.js` en el frontend —
    tienen que coincidir o las cintas no caerían sobre los mecates.
    """
    r = math.radians(lat)
    m_lat = 111132.92 - 559.82 * math.cos(2 * r) + 1.175 * math.cos(4 * r)
    m_lng = 111412.84 * math.cos(r) - 93.5 * math.cos(3 * r)
    return m_lat, m_lng


def _union_por_cultivo(parcela_id: int,
                       zona_numero: int | None = None,
                       excluir: set[str] | None = None) -> dict[int, object]:
    """La superficie continua de cada cultivo, uniendo sus mecates.

    Se unen para que las cintas no se corten en cada frontera de mecate:
    una cinta atraviesa varios seguidos, y si se recortara celda por celda
    saldrían tramos sueltos que no existen en el campo.

    `zona_numero` limita la superficie a los mecates de ESA zona — lo que
    riega ESA bomba. `None` (por omisión) es toda la parcela, el
    comportamiento de siempre.

    `excluir` saca los mecates a los que se quitó la tubería a mano: no se
    dibujan emisores sobre tierra que esta bomba no riega.

    Sin el filtro, el trazado de cada zona salía con los cultivos de TODAS:
    al fundir las zonas para la vista "Total" cada emisor se dibujaba N
    veces, superpuesto, y las insignias de cultivo se tapaban unas a otras
    en coordenadas idénticas. Reportado tal cual: "sale tanto aspersión
    como goteo sobre los mecates" y "ambos cultivos dicen zona 2".
    """
    from sqlalchemy import text
    from shapely import wkb

    filas = db.session.execute(text("""
        SELECT cultivo_id, ST_AsBinary(ST_Union(geom)) AS geom
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p AND cultivo_id IS NOT NULL
           AND (:z IS NULL OR zona_numero = :z)
           AND NOT (clave_celda = ANY(:fuera))
         GROUP BY cultivo_id
    """), {"p": parcela_id, "z": zona_numero,
           "fuera": sorted(excluir or ())}).all()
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
        #
        # Con 5 cm de holgura: los mecates miden múltiplos de 20 m, y un lado
        # de 60 m salía como 60.0003 por el paso a grados — `ceil` lo subía a
        # SEIS columnas con marco de 12, una fila entera de más (30 aspersores
        # donde caben 25) por menos de un milímetro.
        nx = max(1, math.ceil(ancho / paso_x - _HOLGURA_M / marco_m))
        ny = max(1, math.ceil(alto / paso_y - _HOLGURA_M / marco_m))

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


def marco_de_rejilla(lng0: float, lat0: float, angulo: float = 0.0):
    """(a_plano, a_lnglat): de grados al plano de la rejilla, en METROS, y
    vuelta. En el plano las filas de aspersores quedan horizontales.

    Se gira en GRADOS y después se escala, en ese orden, porque así colocó
    los aspersores `_puntos_de_aspersor`: girar ya en metros dejaría las
    filas un pelo torcidas en cuanto la rejilla tiene ángulo.
    """
    m_lat, m_lng = metros_por_grado(lat0)
    m_lat = m_lat or 111_320.0
    c, s = math.cos(-angulo), math.sin(-angulo)

    def a_plano(lng, lat):
        dx, dy = lng - lng0, lat - lat0
        return ((dx * c - dy * s) * m_lng, (dx * s + dy * c) * m_lat)

    def a_lnglat(x, y):
        dx, dy = x / m_lng, y / m_lat
        return (lng0 + dx * c + dy * s, lat0 - dx * s + dy * c)

    return a_plano, a_lnglat


def laterales_de_aspersores(emisores: list, tuberia: list | None,
                            angulo: float = 0.0) -> dict | None:
    """La manguera que une los aspersores de cada pieza con la tubería
    principal: un LATERAL por fila y un CABEZAL que los junta.

    `emisores`: rasgos del trazado (`tipo='aspersor'`, con `marco_m`);
    `tuberia`: los tramos de la red principal, listas de [lng, lat]. Devuelve
    `{tramos: [[[lng, lat], [lng, lat]], …], longitud_m, filas, cabezales}`
    o `None` si no hay aspersores.

    Es lo que en el plano de un instalador va entre la tubería principal y
    cada aspersor, y lo que el presupuesto no contaba: con 140 aspersores a
    12 m son más de 1.5 km de manguera. No se traza el recorrido exacto de
    campo; se tiende como lo haría un instalador en una rejilla regular:

      · las filas de la rejilla son los laterales (se cortan donde falta un
        aspersor, p. ej. entre dos mecates separados);
      · cada grupo de filas contiguas es una pieza, con su cabezal en
        perpendicular a la altura del final de la tubería principal más
        cercano (dentro de la pieza);
      · cada lateral llega hasta el cabezal, y el cabezal hasta ese final.
    """
    puntos = [f for f in emisores or []
              if (f.get("properties") or {}).get("tipo") == "aspersor"
              and (f.get("geometry") or {}).get("type") == "Point"]
    if not puntos:
        return None
    marco = float((puntos[0].get("properties") or {}).get("marco_m") or 0) or 10.0
    lngs = [f["geometry"]["coordinates"][0] for f in puntos]
    lats = [f["geometry"]["coordinates"][1] for f in puntos]
    a_plano, a_lnglat = marco_de_rejilla(sum(lngs) / len(lngs), sum(lats) / len(lats), angulo)

    # Finales de la tubería principal (donde la red entrega a un bloque).
    finales = []
    for tramo in tuberia or []:
        if len(tramo) >= 2:
            finales.append(a_plano(*tramo[-1]))
            finales.append(a_plano(*tramo[0]))

    # Filas: por cultivo, la misma altura en el plano (con tolerancia).
    por_cultivo: dict = {}
    for f in puntos:
        x, y = a_plano(*f["geometry"]["coordinates"][:2])
        por_cultivo.setdefault((f.get("properties") or {}).get("cultivo_id"), []).append((x, y))
    segmentos = []  # (y, x0, x1)
    for pts in por_cultivo.values():
        pts.sort(key=lambda p: p[1])
        filas, actual = [], [pts[0]]
        for p in pts[1:]:
            if abs(p[1] - actual[-1][1]) <= 0.3 * marco:
                actual.append(p)
            else:
                filas.append(actual)
                actual = [p]
        filas.append(actual)
        for fila in filas:
            y = sum(p[1] for p in fila) / len(fila)
            xs = sorted(p[0] for p in fila)
            x0 = xs[0]
            for a, b in zip(xs, xs[1:]):
                if b - a > 1.6 * marco:
                    segmentos.append((y, x0, a))
                    x0 = b
            segmentos.append((y, x0, xs[-1]))

    # Piezas: filas vecinas (a un marco y poco) que se solapan en x.
    padre = list(range(len(segmentos)))

    def raiz(i):
        while padre[i] != i:
            padre[i] = padre[padre[i]]
            i = padre[i]
        return i
    for i, (yi, ai, bi) in enumerate(segmentos):
        for j in range(i + 1, len(segmentos)):
            yj, aj, bj = segmentos[j]
            if abs(yi - yj) <= 1.6 * marco and ai <= bj + marco and aj <= bi + marco:
                padre[raiz(i)] = raiz(j)
    piezas: dict = {}
    for i, seg in enumerate(segmentos):
        piezas.setdefault(raiz(i), []).append(seg)

    tramos, total = [], 0.0
    for segs in piezas.values():
        y0, y1 = min(s[0] for s in segs), max(s[0] for s in segs)
        x0, x1 = min(s[1] for s in segs), max(s[2] for s in segs)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        fin = min(finales, key=lambda p: math.hypot(p[0] - cx, p[1] - cy)) if finales else (cx, cy)
        xh = min(max(fin[0], x0), x1)
        for y, a, b in segs:
            a, b = min(a, xh), max(b, xh)
            if b - a > 1e-6:
                tramos.append([list(a_lnglat(a, y)), list(a_lnglat(b, y))])
                total += b - a
        # El cabezal, de la primera a la última fila y hasta el final de la
        # tubería si queda fuera de ese tramo.
        c0, c1 = min(y0, fin[1]) if finales else y0, max(y1, fin[1]) if finales else y1
        if c1 - c0 > 1e-6:
            tramos.append([list(a_lnglat(xh, c0)), list(a_lnglat(xh, c1))])
            total += c1 - c0
    return {"tramos": tramos, "longitud_m": round(total, 1),
            "filas": len(segmentos), "cabezales": len(piezas)}


def fraccion_mojada_dentro(emisores: list, superficies: dict) -> float | None:
    """Qué fracción del área que mojan los aspersores cae sobre lo sembrado.

    `emisores`: rasgos del trazado (`tipo='aspersor'`, con `alcance_m` y
    `cultivo_id`); `superficies`: `{cultivo_id: geometría en grados}`, la de
    `_union_por_cultivo`. Se une el círculo de cada aspersor (en metros) y
    se compara con lo que de él cae dentro. `None` si no hay con qué.

    Es lo que dice si un aspersor es demasiado grande para el terreno: en
    una parcela chica el círculo de un aspersor grande sale casi entero
    fuera, y el agua que cae fuera se paga en bomba y paneles sin regar
    nada. Ver `desde_parcela.alternativa_aspersion`.
    """
    puntos = [f for f in emisores or []
              if (f.get("properties") or {}).get("tipo") == "aspersor"
              and (f.get("geometry") or {}).get("type") == "Point"
              and (f.get("properties") or {}).get("alcance_m")]
    zonas = [g for g in (superficies or {}).values() if g is not None and not g.is_empty]
    if not puntos or not zonas:
        return None
    lngs = [f["geometry"]["coordinates"][0] for f in puntos]
    lats = [f["geometry"]["coordinates"][1] for f in puntos]
    a_plano, _ = marco_de_rejilla(sum(lngs) / len(lngs), sum(lats) / len(lats), 0.0)

    def a_metros(geom):
        return affinity.affine_transform(geom, _afin_de(a_plano))

    mojado = unary_union([
        Point(*a_plano(*f["geometry"]["coordinates"][:2]))
        .buffer(float(f["properties"]["alcance_m"]), 32) for f in puntos])
    sembrado = unary_union([a_metros(g) for g in zonas])
    if mojado.area <= 0:
        return None
    return round(mojado.intersection(sembrado).area / mojado.area, 3)


def _afin_de(a_plano):
    """La transformación afín de `a_plano` (sin giro), para shapely."""
    x0, y0 = a_plano(0.0, 0.0)
    x1, _ = a_plano(1.0, 0.0)
    _, y1 = a_plano(0.0, 1.0)
    return [x1 - x0, 0.0, 0.0, y1 - y0, x0, y0]


def contador_de_aspersores(parcela, reparto, zona_numero: int | None = None,
                           sin_tuberia: set[str] | None = None):
    """Una función `marco_m -> cuántos aspersores hacen falta` sobre los
    mecates por aspersión, con la MISMA colocación que dibuja el trazado.

    El presupuesto contaba `superficie / marco²`, que supone un terreno
    continuo. Con los mecates repartidos en bloques sueltos no alcanza: cada
    bloque necesita cubrirse entero, y tres mecates de 20×20 separados con
    un marco de 13 m piden cuatro aspersores cada uno, doce en total, donde
    la división decía ocho. El mapa dibujaba doce y el presupuesto compraba
    ocho. `None` si no hay geometría con qué contar (simulación suelta).
    """
    from sqlalchemy import text

    ids = {c.cultivo_id for c in (reparto or []) if c.metodo_riego_clave == "aspersion"}
    if parcela is None or not ids:
        return None
    superficies = [g for cid, g in _union_por_cultivo(parcela.id, zona_numero, sin_tuberia).items()
                   if cid in ids]
    fila = db.session.execute(text(
        "SELECT ST_Y(centroide::geometry) FROM parcelas.parcela WHERE id = :i"),
        {"i": parcela.id}).first()
    lat = float(fila[0]) if fila and fila[0] is not None else None
    if not superficies or lat is None:
        return None
    angulo = float((parcela.rejilla_meta or {}).get("angulo") or 0.0)
    memo: dict = {}

    def contar(marco_m: float) -> int | None:
        if not marco_m or marco_m <= 0:
            return None
        clave = round(float(marco_m), 3)
        if clave not in memo:
            memo[clave] = sum(len(_puntos_de_aspersor(g, float(marco_m), lat, angulo))
                              for g in superficies)
        return memo[clave] or None

    return contar


def _repartir_en_sectores(piezas: list, caudal_pieza_m3h: float,
                          caudal_bomba_m3h: float | None,
                          por_sector: int | None = None) -> list[int]:
    """A qué sector le toca cada emisor.

    La bomba no puede alimentar todos a la vez, así que se riega por
    turnos. El corte es hidráulico —cuántos caben en el caudal— y el
    orden es el de recorrido de la parcela, que deja cada sector junto en
    vez de salpicado: nadie va a abrir seis llaves repartidas por el
    terreno.
    """
    if por_sector:
        # Lo que ya decidió la distribución (`aspersores_por_turno`): el
        # dibujo no puede contar turnos distintos de los del presupuesto.
        por_sector = max(1, int(por_sector))
        return [i // por_sector + 1 for i in range(len(piezas))]
    if not caudal_bomba_m3h or caudal_bomba_m3h <= 0 or caudal_pieza_m3h <= 0:
        return [1] * len(piezas)
    por_sector = max(1, int(caudal_bomba_m3h // caudal_pieza_m3h))
    return [i // por_sector + 1 for i in range(len(piezas))]


def trazado_riego(parcela, reparto, metodo_clave: str, distribucion: dict | None,
                  separacion_parcela_m: float | None = None,
                  zona_numero: int | None = None,
                  sin_tuberia: set[str] | None = None) -> dict | None:
    """GeoJSON con dónde va cada emisor y a qué sector pertenece.

    Devuelve None si no hay mecates pintados o si el método no tiene
    trazado que dibujar — sin celdas no hay superficie sobre la que
    colocar nada.

    `zona_numero` dibuja SOLO lo que riega la bomba de esa zona. `None` es
    toda la parcela — el caso de un solo pozo, que es el 99%.
    """
    if not reparto or not distribucion:
        return None
    superficies = _union_por_cultivo(parcela.id, zona_numero, sin_tuberia)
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
    por_turno: dict = {}
    # La geometría REAL con la que se colocó cada tipo de pieza, para que
    # viaje pegada al rasgo y el mapa no tenga que inventarse un tamaño.
    medida_de_tipo: dict = {}
    for cultivo_id, superficie in superficies.items():
        clave = metodos.get(cultivo_id) or metodo_clave
        parte = partes.get(clave) or {}

        if clave == "goteo":
            sep = overrides.get(cultivo_id) or parte.get("separacion_cintas_m") \
                or separacion_parcela_m
            if not sep:
                continue
            # La MEDIDA con la que se colocó, guardada para que viaje con la
            # pieza. La separación de GOTEROS no está en `parte` cuando esto
            # corre —`por_zona._detallar_goteo` la anota DESPUÉS del
            # cálculo—, así que se resuelve aquí con la misma regla que el
            # resto del sistema (`separacion_con_origen`: lo que el
            # agricultor puso, o su preset, o nada). Reportado: "cuántos
            # goteros debe haber y a qué separación, tráelo del backend".
            from app.calculos.desde_parcela import separacion_con_origen, EJE_GOTEROS
            sep_goteros, origen_goteros = (separacion_con_origen(parcela, EJE_GOTEROS)
                                           if parcela is not None else (None, "sin_dato"))
            ancho_mojado = getattr(parcela, "ancho_mojado_m", None)
            medida_de_tipo["cinta"] = {
                "separacion_cintas_m": round(float(sep), 3),
                "separacion_goteros_m": round(float(sep_goteros), 3) if sep_goteros else None,
                "origen_separacion_goteros": origen_goteros,
                # QUÉ eligió, con el nombre del catálogo: el globo del mapa
                # lo dice ("lo elegiste: Goteros muy separados").
                "nombre_separacion_goteros": (getattr(getattr(parcela, "gotero_preset", None), "nombre", None)
                                              if origen_goteros == "preset" else None),
                "ancho_mojado_m": round(float(ancho_mojado), 3) if ancho_mojado else None,
            }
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
            # ── Lo que el aspersor MOJA de verdad ───────────────────────
            #
            # El mapa dibujaba un disco de tamaño inventado (4 m fijos), así
            # que no decía nada sobre el riego real: "no veo que rieguen la
            # distancia real", reportado.
            #
            # Hasta dónde llega el chorro lo dice el PRODUCTO: `alcance_m`
            # de la ficha del aspersor (catalogo.tuberia), y de él salió el
            # marco (tuberia.py::_evaluar). Se manda la mediana de los que
            # cumplen —el mismo criterio con el que se toma su caudal— y no
            # una cuenta a partir del marco: reportado, "ya deben enviar a
            # cuántos metros llega su chorro, no hay que inventar nada".
            # Sin ficha (un trazado viejo, un aspersor sin dato), el respaldo
            # es la mitad de la diagonal del marco: lo que cubre las
            # esquinas sin dejar seco.
            from app.calculos import estimacion as _est
            alcances = [float(a["alcance_m"]) for a in (parte.get("cumplen") or [])
                        if a.get("alcance_m")]
            alcance = _est.mediana(alcances) if alcances else None
            # ── Qué aspersor es, en palabras ────────────────────────────
            #
            # Reportado (un instalador de la zona): "el modelo de aspersor
            # es más grande… por hectárea son 9 de 15 m de radio". La app
            # no decía con QUÉ aspersor contaba ni a qué presión salía su
            # alcance: el mismo Truper de 1" llega a 12 m a 40 psi y a 15 m
            # a 90 psi. Se manda en el rasgo para que el globo lo diga.
            # 1 m de columna de agua = 1.4219 psi.
            #
            # SIN marca ni modelo (2026-10-06): esto lo leen el globo del mapa
            # y el plano del documento como "el aspersor de tu sistema", y
            # nombrar uno es recomendar la mercancía de un particular desde
            # una plataforma pública (ver selector.py). Se dice QUÉ tipo es:
            # medida, alcance y a qué presión. Los productos concretos están
            # en "Equipo del catálogo que cumple", que dice que no es
            # recomendación.
            modelos = []
            for a in parte.get("cumplen") or []:
                if not a.get("alcance_m"):
                    continue
                pulg = a.get("diametro_nominal_pulg")
                psi = (round(float(a["presion_operacion_m"]) * 1.4219)
                       if a.get("presion_operacion_m") else None)
                texto = (f'Aspersor de {float(pulg):g}"' if pulg else "Aspersor del catálogo") \
                    + f": llega {float(a['alcance_m']):g} m" + (f" a {psi} psi" if psi else "")
                if texto not in modelos:
                    modelos.append(texto)
            medida_de_tipo["aspersor"] = {
                "marco_m": round(marco, 3),
                "alcance_m": round(alcance, 3) if alcance else None,
                "radio_mojado_m": round(alcance if alcance else marco * math.sqrt(2) / 2, 3),
                "origen_radio": "catalogo" if alcance else "marco",
                # Texto plano (no lista): las propiedades de un rasgo de
                # MapLibre llegan como texto si no son primitivas.
                "modelos_texto": "\n".join(modelos) or None,
                "marco_min_m": parte.get("marco_min_m"),
                "marco_max_m": parte.get("marco_max_m"),
                "traslape": parte.get("traslape"),
            }
            for punto in _puntos_de_aspersor(superficie, marco, lat, angulo):
                piezas.append((cultivo_id, punto, "aspersor"))
            # El caudal de UN aspersor: la mediana de los que cumplen. Se leía
            # `caudal_emisor_lph`, del aspersor "elegido" que ya no existe;
            # valía 0 y todos los aspersores caían en un solo sector —el
            # mapa decía "8 aspersores, en 1 sector" con 8 turnos cotizados.
            from app.calculos import estimacion
            caudales = [float(a.get("caudal_lph")) / 1000.0
                        for a in (parte.get("cumplen") or []) if a.get("caudal_lph")]
            caudal_por_pieza["aspersor"] = (
                float(parte.get("caudal_emisor_lph") or 0) / 1000.0
                or (estimacion.mediana(caudales) or 0.0))
            por_turno["aspersor"] = parte.get("aspersores_por_turno")

    if not piezas:
        return None

    # Las cintas se reparten en los MISMOS turnos que calculó la distribución
    # (`sectores` de su parte), no en unos propios: el mapa decía 2 turnos
    # donde el presupuesto y el horario decían 5.
    parte_goteo = partes.get("goteo") or {}
    n_cintas = sum(1 for _, _, t in piezas if t == "cinta")
    if n_cintas and parte_goteo.get("sectores"):
        por_turno["cinta"] = math.ceil(n_cintas / int(parte_goteo["sectores"]))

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
            distribucion.get("caudal_bomba_m3h"),
            por_sector=por_turno.get(tipo))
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
                    # Con qué medidas se colocó: el mapa las dibuja a escala
                    # en vez de suponerlas. Ver `medida_de_tipo` arriba.
                    **(medida_de_tipo.get(tipo) or {}),
                },
            })
        # Cuántos son y cómo se turnan, en CADA aspersor: el globo del mapa
        # explica el turno con números ("turno 3 de 8: se abren 8 a la
        # vez") en vez de un "Turno 3" suelto que no se entendía
        # (reportado). Por hectárea, sobre la tierra que riegan.
        if tipo == "aspersor" and sectores:
            from app.gis.services import calcular_area_ha
            area_ha = sum(
                calcular_area_ha(mapping(superficies[cid]))
                for cid in {c for c, _ in del_tipo} if cid in superficies)
            total = len(del_tipo)
            por_turno_real = max(sum(1 for x in sectores if x == s) for s in set(sectores))
            for f in features[-total:]:
                f["properties"].update({
                    "aspersores_total": total,
                    "por_hectarea": round(total / area_ha, 1) if area_ha > 0 else None,
                    "por_turno": por_turno_real,
                })
        # Sin hueco entre métodos: con `+ 1` las cintas iban 1–2 y los
        # aspersores empezaban en 4, y el resumen contaba un turno que no
        # existe.
        sector_base += (max(sectores) if sectores else 0)

    # Turnos de TODA la parcela (cintas y aspersores no se mezclan, van
    # seguidos): "turno 3 de 8" se lee contra el horario y el presupuesto.
    # `sector` ya viene contado desde 1.
    for f in features:
        f["properties"]["turnos_total"] = sector_base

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
            # `sector_base` quedó en el último turno usado.
            "sectores": sector_base,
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


def _metros_para_liberar(parcela, lng: float, lat: float, ux: float, uy: float,
                         desde_m: float, hasta_m: float) -> float:
    """Cuántos metros hay que correr el equipo para que deje de pisar SIEMBRA.

    `0.0` cuando el tramo [desde_m, hasta_m] a lo largo del rayo (ux, uy) ya
    está limpio — que es el caso normal, y también el de un pozo marcado en
    mitad de un mecate SIN asignar.

    ── Qué estorba de verdad: el cultivo, no el trazo ──────────────────

    Esta función medía antes contra el ANILLO de la parcela: si el pozo
    caía dentro del polígono, el equipo se empujaba hasta cruzar el borde,
    daba igual lo que hubiera ahí. Reportado tal cual, y con razón: se
    marca el pozo sobre un mecate sin asignar —tierra libre, sin nada
    sembrado— y el arreglo se plantaba lejísimos, fuera de la parcela,
    cuando tenía sitio de sobra justo al lado.

    Lo que hay que respetar es la SIEMBRA: los paneles sobre el cultivo le
    hacen sombra y estorban para trabajarlo. Un mecate sin asignar es
    tierra del propio agricultor, disponible, y es donde conviene poner el
    equipo — no a cincuenta metros fuera del terreno. Así que se mide
    contra la unión de los mecates CON cultivo (`parcela_celda` con
    `cultivo_id`), y el resto del trazo cuenta como espacio libre.

    ── Cómo ────────────────────────────────────────────────────────────

    Se avanza a pasos por el mismo rayo que ya usa el reparto (la salida
    perpendicular al lado más cercano, la más corta por construcción) y se
    devuelve el primer empuje con el que el tramo entero del equipo queda
    fuera de la siembra. Si ni saliendo del terreno se libera —una parcela
    sembrada de lado a lado—, se devuelve lo que haga falta para cruzar el
    borde, que es el comportamiento de antes y sigue siendo el correcto
    para ESE caso.
    """
    import json

    from shapely import wkb
    from sqlalchemy import text

    filas = db.session.execute(text("""
        SELECT ST_AsBinary(ST_Union(geom)) AS geom
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p AND cultivo_id IS NOT NULL
    """), {"p": parcela.id}).first()
    if not filas or not filas[0]:
        return 0.0  # nada sembrado todavía: el equipo no le estorba a nadie
    # SIN `unary_union` aquí: `ST_Union` ya unió en SQL, así que esto llega
    # como UNA geometría. Pasársela a `unary_union` —que espera una
    # secuencia— lanza `TypeError`, y como estaba dentro de un `except` que
    # devolvía 0.0, el fallo se tragaba en silencio: la función contestaba
    # "no hace falta empujar nada" para TODA parcela y el equipo se quedaba
    # sobre la siembra. Lo cazó la prueba del pozo en medio.
    sembrado = wkb.loads(bytes(filas[0]))
    if sembrado.is_empty:
        return 0.0

    m_lat, m_lng = metros_por_grado(lat)
    m_lat = m_lat or 111_320.0

    # El bloque no es una línea: el arreglo se abre en rejilla (y el
    # controlador llegó a ir desplazado a un costado). Midiendo
    # solo el eje, el controlador aterrizaba sobre la siembra aunque el
    # centro estuviera limpio — lo detectó la prueba
    # `test_con_el_pozo_en_medio_solo_la_bomba_se_queda_sobre_la_siembra`.
    # Se comprueba la FRANJA entera, con holgura para montarlo.
    SEMIANCHO_BLOQUE_M = 10.0
    vx, vy = -uy, ux

    def tramo_limpio(empuje: float) -> bool:
        """¿El equipo, corrido `empuje` metros, queda fuera de la siembra?"""
        def punto(adelante: float, lado: float):
            return (lng + (ux * adelante + vx * lado) / m_lng,
                    lat + (uy * adelante + vy * lado) / m_lat)

        a = desde_m + empuje
        b = hasta_m + empuje
        franja = Polygon([
            punto(a, -SEMIANCHO_BLOQUE_M), punto(b, -SEMIANCHO_BLOQUE_M),
            punto(b, SEMIANCHO_BLOQUE_M), punto(a, SEMIANCHO_BLOQUE_M),
        ])
        return not franja.intersects(sembrado)

    if tramo_limpio(0.0):
        return 0.0

    # A pasos de medio mecate: fino para no alejarlo de más (cada metro es
    # tubería y cable), y con un tope que cubre cualquier parcela del piloto.
    PASO_M = 5.0
    MAX_M = 3000.0
    empuje = PASO_M
    while empuje <= MAX_M:
        if tramo_limpio(empuje):
            return empuje
        empuje += PASO_M

    # Nada limpio en todo el barrido: la parcela está sembrada de lado a
    # lado en esta dirección. Entonces sí hay que SALIR del terreno, que es
    # lo que hacía la versión anterior para todos los casos y sigue siendo
    # la respuesta correcta para ESTE. Devolver 0 aquí —lo que hacía este
    # código— dejaba el equipo plantado sobre la siembra sin avisar, que es
    # justo lo que la función existe para impedir.
    RESPIRO_FUERA_M = 4.0
    salida_m = _metros_para_salir(parcela, lng, lat, ux, uy)
    return max(0.0, (salida_m + RESPIRO_FUERA_M) - desde_m)


def _metros_para_salir(parcela, lng: float, lat: float, ux: float, uy: float) -> float:
    """Cuántos metros hay que avanzar desde (lng, lat) hacia (ux, uy) para
    dejar atrás el trazo. `0.0` si el punto ya está fuera.

    Se conserva porque sigue siendo la respuesta correcta para "sacar algo
    del terreno". Ya NO decide dónde va el equipo: eso lo resuelve
    `_metros_para_liberar`, que mide contra la siembra y no contra el
    anillo — ver el porqué en su docstring.
    """
    import json

    from sqlalchemy import text

    fila = db.session.execute(text(
        "SELECT ST_AsGeoJSON(geom::geometry) FROM parcelas.parcela WHERE id = :i"),
        {"i": parcela.id}).first()
    if not fila or not fila[0]:
        return 0.0
    try:
        poligono = Polygon(json.loads(fila[0])["coordinates"][0])
    except (ValueError, KeyError, IndexError):
        return 0.0

    punto = Point(lng, lat)
    if not poligono.contains(punto):
        return 0.0  # ya está fuera: el reparto de siempre vale tal cual

    # El rayo, en GRADOS: (ux, uy) viene unitario en metros, así que se
    # deshace la escala de cada eje por separado — a esta latitud un grado
    # de longitud mide bastante menos que uno de latitud, y usarlos como
    # si midieran igual torcería la dirección.
    m_lat, m_lng = metros_por_grado(lat)
    m_lat = m_lat or 111_320.0
    # Largo de sobra para cruzar cualquier parcela: la mayor del piloto no
    # llega a 2 km de lado, y pasarse no cuesta nada (solo se usa el corte
    # más lejano con el borde).
    LARGO_RAYO_M = 3000.0
    destino = Point(lng + (ux * LARGO_RAYO_M) / m_lng,
                    lat + (uy * LARGO_RAYO_M) / m_lat)
    corte = LineString([punto, destino]).intersection(poligono.exterior)
    if corte.is_empty:
        return 0.0

    # El corte MÁS LEJANO, no el primero: con un polígono cóncavo el rayo
    # puede entrar y salir varias veces, y quedarse con el primero dejaría
    # el arreglo dentro de la siguiente entrante.
    puntos = [corte] if corte.geom_type == "Point" else list(getattr(corte, "geoms", []))
    distancias = [
        math.hypot((p.x - lng) * m_lng, (p.y - lat) * m_lat)
        for p in puntos if p.geom_type == "Point"
    ]
    return max(distancias) if distancias else 0.0


# ── Retícula fina y tendido en escuadra ──────────────────────────────────
# Gemelos de `PASO_NODO_M`, `ejeDeRejilla`, `alineadoCon` y `arranqueEnL` en
# utils/redConduccion.js — cualquier cambio aquí se hace también allí.
PASO_NODO_M = 5
_SENO_ALINEADO = 0.035  # ~2°


def _eje_de_rejilla(lados) -> tuple[float, float]:
    """Rumbo de la rejilla: el más repetido de los lados (en metros),
    módulo 90° y pesado por su largo."""
    peso: dict = {}
    for dx, dy in lados:
        largo = math.hypot(dx, dy)
        if largo < 0.01:
            continue
        ang = math.atan2(dy, dx) % (math.pi / 2)
        cubeta = round(math.degrees(ang) * 2) % 180
        peso[cubeta] = peso.get(cubeta, 0.0) + largo
    mejor = max(peso, key=peso.get) if peso else 0
    t = math.radians(mejor / 2)
    return math.cos(t), math.sin(t)


def _alineado_con(eje, dx: float, dy: float) -> bool:
    largo = math.hypot(dx, dy)
    if largo < 0.01:
        return True
    ux, uy = eje
    s = abs(dx * uy - dy * ux) / largo
    c = abs(dx * ux + dy * uy) / largo
    return min(s, c) < _SENO_ALINEADO


def _arranque_en_l(pozo, nodos, a_grados, eje, m_lng, m_lat, cruza, max_candidatos=60):
    """`(raiz, esquina)` del tendido en L del pozo a la retícula, o None."""
    ux, uy = eje
    vx, vy = -uy, ux
    candidatos = []
    for n in nodos:
        p = a_grados(n)
        dx = (p[0] - pozo[0]) * m_lng
        dy = (p[1] - pozo[1]) * m_lat
        a = dx * ux + dy * uy
        b = dx * vx + dy * vy
        candidatos.append((abs(a) + abs(b), math.hypot(dx, dy), n, a, b, p))
    candidatos.sort(key=lambda c: (c[0], c[1], c[2]))
    for _, _, n, a, b, p in candidatos[:max_candidatos]:
        if abs(a) < 0.05 or abs(b) < 0.05:
            if not cruza(pozo, p):
                return n, None
            continue
        for s, ex, ey in ((a, ux, uy), (b, vx, vy)):
            esquina = [pozo[0] + s * ex / m_lng, pozo[1] + s * ey / m_lat]
            if not cruza(pozo, esquina) and not cruza(esquina, p):
                return n, esquina
    return None


def ruta_de_conduccion(parcela, desde=None, celdas_incluidas: set[str] | None = None) -> dict | None:
    """La RED de tubería: de la bomba a todos los bloques sembrados.

    `celdas_incluidas` — para zonas de riego (varios pozos en la misma
    parcela): un conjunto de `clave_celda` que restringe a qué mecates
    llega ESTA red. `None` (por omisión) es el comportamiento de siempre,
    toda la siembra de la parcela. La RETÍCULA por donde se traza (los
    lados de TODOS los mecates) y la superficie que no se puede cruzar
    (`siembra`, TODA la parcela) se quedan sin filtrar a propósito: una
    zanja no debe cruzar el cultivo de la zona vecina aunque no vaya a
    regarlo, y el camino hacia un mecate de esta zona puede pasar de largo
    por uno "sin usar" que resulta ser de otra.

    ── Qué problema resuelve ───────────────────────────────────────────

    La conducción se medía como la distancia de la bomba al BORDE del
    polígono. Eso tenía tres defectos, reportados los tres mirando el mapa:

      · Con el pozo DENTRO del terreno, el borde más cercano es la salida
        más próxima: la tubería apuntaba hacia afuera, alejándose del
        cultivo al que va el agua.
      · Llegar a la linde no es llegar al cultivo. El tramo de la linde a
        la siembra existía en el campo y no en la cuenta.
      · Y llegar a UN mecate no es regar la parcela. Con la siembra
        repartida en bloques separados —lo normal en una milpa— el agua
        llegaba al primero y los demás quedaban sin línea que los uniera.

    ── Cómo se traza ───────────────────────────────────────────────────

    Por las ORILLAS de los mecates, nunca por encima. Los lados de las
    celdas forman una retícula —las "calles" entre cuadros— y es por donde
    se abre una zanja de verdad: no parte una siembra en dos, se puede
    recorrer para dar mantenimiento, y va en escuadra por construcción.

    Sobre esa retícula se arma un ÁRBOL, no una sola ruta: se arranca en la
    bomba y se va enganchando el bloque sembrado más barato de alcanzar,
    midiendo desde TODO lo ya tendido (no solo desde la bomba) — que es
    como se ramifica una instalación real, colgándose del ramal más cercano
    en vez de volver al origen por cada destino. Es un Prim sobre los
    caminos mínimos, y el resultado es la red más corta que toca todos los
    bloques.

    ── Por qué en el backend ───────────────────────────────────────────

    Porque no es un dibujo: este metraje entra a la pérdida de carga y por
    tanto elige la bomba. El frontend enseña lo que esto devuelve.

    Devuelve `{"tramos": [[[lng, lat], ...], ...], "longitud_m": float,
    "bloques": int}`, o `None` si no hay pozo, trazo o siembra.
    """
    import heapq

    from shapely import wkb
    from sqlalchemy import text

    # `desde` permite trazar la red desde un punto que NO es el pozo
    # guardado. Lo usa el dibujo cuando el paso «Marca tu pozo» se saltó: se
    # propone una esquina del terreno (`_esquina_para_el_equipo`) y se traza
    # desde ahí, con el mismo cálculo de siempre — no un adorno aparte.
    # Así el mapa enseña una instalación creíble en vez de un hueco, y como
    # sale del cálculo de verdad, los metros que rotula son consistentes con
    # la distancia estándar que usa la propuesta.
    if desde is not None:
        lng0, lat0 = float(desde[0]), float(desde[1])
        fila = db.session.execute(text(
            "SELECT ST_Contains(geom::geometry, ST_SetSRID(ST_Point(:x, :y), 4326))"
            "  FROM parcelas.parcela WHERE id = :id AND geom IS NOT NULL"),
            {"id": parcela.id, "x": lng0, "y": lat0}).first()
        if fila is None:
            return None
        dentro = bool(fila[0])
    else:
        fila = db.session.execute(text("""
            SELECT ST_X(punto_equipo::geometry), ST_Y(punto_equipo::geometry),
                   ST_Contains(geom::geometry, punto_equipo::geometry)
              FROM parcelas.parcela
             WHERE id = :id AND punto_equipo IS NOT NULL AND geom IS NOT NULL
        """), {"id": parcela.id}).first()
        if not fila or fila[0] is None:
            return None
        lng0, lat0, dentro = float(fila[0]), float(fila[1]), bool(fila[2])

    celdas = db.session.execute(text("""
        SELECT clave_celda, cultivo_id, ST_AsBinary(geom::geometry)
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p
    """), {"p": parcela.id}).all()
    if not celdas:
        return None

    m_lat, m_lng = metros_por_grado(lat0)
    m_lat = m_lat or 111_320.0

    # Los nodos se cuantizan a ~1 cm: dos celdas vecinas comparten esquina,
    # pero sus coordenadas salen de cálculos distintos y difieren en el
    # último bit. Sin esto la retícula queda desconectada —cada celda una
    # isla— y no hay camino que encontrar.
    ESCALA = 1e7

    def nodo(p):
        return (round(p[0] * ESCALA), round(p[1] * ESCALA))

    def a_grados(n):
        return [n[0] / ESCALA, n[1] / ESCALA]

    def metros(a, b):
        return math.hypot((b[0] - a[0]) / ESCALA * m_lng,
                          (b[1] - a[1]) / ESCALA * m_lat)

    grafo: dict = {}
    # Un grupo por CELDA sembrada; luego se funden las que comparten
    # esquina, que es lo que las hace un mismo bloque de siembra.
    celdas_sembradas: list[set] = []
    lados_para_eje: list = []
    # Y la siembra como SUPERFICIE, para poder preguntarle a una recta si la
    # cruza (ver `enderezar`, más abajo). Se une en SQL con `ST_Union` y no
    # con `unary_union` de shapely: en este entorno esa función revienta
    # ("ufunc 'create_collection' not supported"), shapely 2.0.4 compilado
    # contra otro numpy. Postgres ya sabe unir polígonos y lo hace en el
    # mismo viaje.
    union = db.session.execute(text("""
        SELECT ST_AsBinary(ST_Union(geom::geometry))
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p AND cultivo_id IS NOT NULL
    """), {"p": parcela.id}).first()
    siembra = wkb.loads(bytes(union[0])) if union and union[0] else None
    # Preparada: `enderezar` le pregunta `crosses`/`within` por cada salto
    # posible de cada ramal. Sin índice interno, cada pregunta recorre todos
    # los lados de la siembra; preparada, usa su árbol de segmentos.
    siembra_preparada = None
    if siembra is not None:
        from shapely.prepared import prep
        siembra_preparada = prep(siembra)
    for clave_celda, cultivo_id, geom_wkb in celdas:
        if not geom_wkb:
            continue
        anillo = list(wkb.loads(bytes(geom_wkb)).exterior.coords)
        nodos = [nodo(p) for p in anillo]
        # Cada lado se parte por su MITAD. Sin ese nodo intermedio la red
        # solo podía entrar y salir por las ESQUINAS de los cuadros, y el
        # camino daba rodeos por la orilla para alcanzar un vértice teniendo
        # el mecate enfrente — reportado: "el camino más corto a la parcela
        # o mecate, no a un vértice; no importa si se dobla un poco o va en
        # línea recta, debe ser inteligente". Con el punto medio la ruta
        # entra por donde de verdad conviene, y sigue yendo por las orillas,
        # que es lo que evita partir la siembra.
        #
        # Y ya no solo por la mitad: cada ~PASO_NODO_M (5 m). Con nodos cada
        # 10 m la tubería se seguía enganchando lejos de donde tocaba y hacía
        # formas raras (reportado con captura en el paso 4). Gemelo de
        # `puntosDelLado` en utils/redConduccion.js.
        de_esta: set = set()
        for a, b in zip(nodos, nodos[1:]):
            if a == b:
                continue
            n = max(2, round(metros(a, b) / PASO_NODO_M))
            pts = [(round(a[0] + (b[0] - a[0]) * k / n), round(a[1] + (b[1] - a[1]) * k / n))
                   for k in range(n + 1)]
            for x, y in zip(pts, pts[1:]):
                if x == y:
                    continue
                d = metros(x, y)
                grafo.setdefault(x, []).append((y, d))
                grafo.setdefault(y, []).append((x, d))
            de_esta.update(pts)
            lados_para_eje.append(((b[0] - a[0]) / ESCALA * m_lng, (b[1] - a[1]) / ESCALA * m_lat))
        if cultivo_id is not None and (
                celdas_incluidas is None or clave_celda in celdas_incluidas):
            celdas_sembradas.append(de_esta)
    if not grafo or not celdas_sembradas:
        return None

    # ── Bloques: celdas sembradas que se tocan son UNA sola cosa ────────
    # Unión por nodos compartidos con un índice nodo → bloque (id): comparar
    # cada celda contra todos los bloques era cuadrático. GEMELO de
    # `utils/redConduccion.js`.
    bloques: list[set] = []
    bloque_de_nodo: dict = {}
    for celda in celdas_sembradas:
        tocan = {id(bloque_de_nodo[n]): bloque_de_nodo[n] for n in celda if n in bloque_de_nodo}
        fundido = set(celda)
        for b in tocan.values():
            fundido |= b
            bloques.remove(b)
        for n in fundido:
            bloque_de_nodo[n] = fundido
        bloques.append(fundido)

    # ── Dónde engancha la red ───────────────────────────────────────────
    #
    # Con la bomba dentro del trazo, en el nodo de retícula más cercano.
    # Fuera, primero se llega al perímetro por el camino de siempre y desde
    # AHÍ se busca el nodo: así el tramo a campo abierto y el que va por las
    # orillas quedan separados y cada uno se mide como lo que es.
    ux, uy = _eje_de_rejilla(lados_para_eje)

    def cruza(p, q) -> bool:
        # `crosses` y no `intersects`: ver `enderezar` más abajo.
        if siembra_preparada is None:
            return False
        recta = LineString([p, q])
        return siembra_preparada.crosses(recta) or siembra_preparada.contains(recta)

    def alineado(p, q) -> bool:
        return _alineado_con((ux, uy), (q[0] - p[0]) * m_lng, (q[1] - p[1]) * m_lat)

    # Del pozo a la retícula en L alineada con los mecates (gemelo de
    # `arranqueEnL`): el nodo más cerca en distancia de escuadra cuya L no
    # cruce siembra. Antes se iba recto al punto del borde más cercano, y
    # como el polígono no va alineado con la rejilla, eso era una diagonal.
    # Si ninguno sirve, como siempre.
    en_l = _arranque_en_l((lng0, lat0), grafo.keys(), a_grados, (ux, uy), m_lng, m_lat, cruza)
    if en_l is None and dentro:
        # Con el pozo DENTRO de lo sembrado toda salida "cruza siembra", así
        # que la regla no se puede cumplir y se caía a la recta al nodo más
        # cercano: una diagonal (parcela 30 de desarrollo, acometida de 6.9 m
        # a 10° de la rejilla). Se tiende igual en L. El gemelo JS
        # (`arranqueEnL`) ya la daba: su cruce solo mira aristas.
        en_l = _arranque_en_l((lng0, lat0), grafo.keys(), a_grados, (ux, uy), m_lng, m_lat,
                              lambda _p, _q: False)
    if en_l is not None:
        raiz, esquina = en_l
        cabecera = [[lng0, lat0]] + ([esquina] if esquina else [])
    else:
        if dentro:
            cabecera = [[lng0, lat0]]
            ancla = nodo((lng0, lat0))
        else:
            entrada = _punto_de_entrada(parcela, lng0, lat0)
            if entrada is None:
                return None
            cabecera = [[lng0, lat0], [entrada[0], entrada[1]]]
            ancla = nodo((entrada[0], entrada[1]))
        raiz = min(grafo, key=lambda n: metros(n, ancla))

    def pendiente_mas_cercano(origenes: set, pendientes_por_nodo: dict):
        """El mecate pendiente más cercano a lo ya tendido, con su camino.

        UN Dijkstra multi-origen por paso de Prim que para en cuanto alcanza
        un nodo de algún pendiente. Antes se lanzaba uno por CADA pendiente en
        cada paso (N² búsquedas): en la vista previa del paso 4 eso eran 30 s
        con 400 mecates y el pozo a 850 m. Mismo resultado: gana la menor
        distancia y, a igual distancia, el pendiente que va antes en la lista.
        GEMELO de `utils/redConduccion.js::pendienteMasCercano`.
        """
        dist = {o: 0.0 for o in origenes}
        previo: dict = {}
        monton = [(0.0, o) for o in origenes]
        heapq.heapify(monton)
        hallado = None  # (idx, nodo, d)
        while monton:
            d, actual = heapq.heappop(monton)
            if d > dist.get(actual, float("inf")):
                continue
            if hallado is not None and d > hallado[2]:
                break
            aqui = pendientes_por_nodo.get(actual)
            if aqui:
                idx = min(aqui)
                if hallado is None or idx < hallado[0]:
                    hallado = (idx, actual, d)
                continue
            for vecino, peso in grafo.get(actual, ()):
                nd = d + peso
                if nd < dist.get(vecino, float("inf")):
                    dist[vecino] = nd
                    previo[vecino] = actual
                    heapq.heappush(monton, (nd, vecino))
        if hallado is None:
            return None, None, None
        ruta = [hallado[1]]
        while ruta[-1] in previo:
            ruta.append(previo[ruta[-1]])
        ruta.reverse()
        return ruta, hallado[2], hallado[0]

    # ── Tensar la cuerda ────────────────────────────────────────────────
    #
    # El camino sale de la retícula de orillas, así que viene en escalones:
    # es lo que garantiza no partir la siembra, pero fuerza quiebros donde
    # una recta iría igual de bien y más corta — reportado: "trata de
    # generar a fuerza ángulos de 90 cuando puede hacer línea recta; el
    # punto es que se acomode la forma mejor".
    #
    # Se recorre el camino intentando saltar directo al punto MÁS LEJANO al
    # que se pueda llegar en recta sin cruzar un mecate sembrado. Lo que no
    # se puede enderezar se queda como estaba, así que el resultado nunca
    # pisa cultivo: la recta aparece donde sobra sitio y el quiebro donde
    # hace falta. Es el "tensado de cuerda" clásico de un camino en rejilla.
    def enderezar(puntos: list) -> list:
        if len(puntos) < 3:
            return puntos
        salida = [puntos[0]]
        i = 0
        while i < len(puntos) - 1:
            # Del más lejano hacia atrás: el primer salto que no cruce manda.
            salto = len(puntos) - 1
            while salto > i + 1:
                # `crosses` y no `intersects` (en `cruza`): la ruta ARRANCA
                # y TERMINA tocando el borde de un mecate sembrado (es su
                # destino), y con `intersects` eso contaría como estorbo y
                # no se enderezaría nunca nada. Y solo en tramos ALINEADOS
                # con la rejilla: una zanja no cruza en diagonal los mecates
                # libres (gemelo de `enderezar` en redConduccion.js).
                if alineado(puntos[i], puntos[salto]) and not cruza(puntos[i], puntos[salto]):
                    break
                salto -= 1
            salida.append(puntos[salto])
            i = salto
        return salida

    # ── Prim: se cuelga cada bloque del ramal ya tendido más cercano ────
    tendido = {raiz}
    tramos: list[list] = []
    # En paralelo a `tramos`, mismo índice: a qué bloque alimenta cada ramal
    # y cuánto mide. Es lo que permite rotular cada trozo en el mapa con SU
    # metraje en vez de repetir el total. GEMELO de `redConduccion.js`, que
    # ya lo devolvía: sin esto, las parcelas cuya red calcula el servidor
    # (una vieja, o un pozo puesto por API) salían sin esos rótulos y las
    # dibujadas por la interfaz sí — la misma pantalla diciendo dos cosas
    # según de dónde viniera el dato.
    ramales: list[dict] = []
    # Por el orden en que EL AGUA LLEGA, igual que el gemelo. No es
    # decorativo: es como se recorre una instalación al arrancarla o al
    # buscar una fuga.
    numero_bloque = 0
    # A CADA MECATE, no al borde de la mancha. Ver el porqué largo en el
    # gemelo `utils/redConduccion.js`: enganchar la mancha entera daba por
    # terminado el trabajo al TOCARLA, y con la siembra continua eso deja la
    # tubería en la orilla sin regar nada. Prim, con las celdas sueltas como
    # destinos, cuelga cada mecate de lo más cercano ya tendido —que suele
    # ser el mecate de al lado—, y de ahí salen los ramales de mecate a
    # mecate. `bloques` se conserva solo para CONTARLOS en la respuesta.
    pendientes = [set(c) for c in celdas_sembradas]
    # Nodo → índices (en `pendientes`) de los mecates pendientes que lo tocan.
    pendientes_por_nodo: dict = {}
    for idx, celda in enumerate(pendientes):
        for n in celda:
            pendientes_por_nodo.setdefault(n, set()).add(idx)
    largo_total = 0.0
    quedan = len(pendientes)
    while quedan:
        ruta, d, i = pendiente_mas_cercano(tendido, pendientes_por_nodo)
        if ruta is None:
            break  # bloques inalcanzables por la retícula: se dejan fuera
        quedan -= 1
        for n in pendientes[i]:
            conjunto = pendientes_por_nodo[n]
            conjunto.discard(i)
            if not conjunto:
                del pendientes_por_nodo[n]
        numero_bloque += 1
        if len(ruta) >= 2:
            recto = enderezar([a_grados(n) for n in ruta])
            tramos.append(recto)
            ramales.append({
                "bloque": numero_bloque,
                # Del recorrido YA enderezado, no del que devolvió Dijkstra:
                # tensar acorta, y rotular lo de antes serían metros que no
                # se tienden. Mismo criterio que el total.
                "longitud_m": round(sum(
                    math.hypot((b[0] - a[0]) * m_lng, (b[1] - a[1]) * m_lat)
                    for a, b in zip(recto, recto[1:])), 2),
            })
            # Al `tendido` solo los nodos que SOBREVIVEN a enderezar, no
            # toda la ruta de Dijkstra. Meterla entera dejaba disponibles
            # como enganche vértices que `enderezar` acababa de tirar del
            # dibujo, y el siguiente ramal arrancaba de un punto que no
            # estaba sobre ninguna línea pintada: se veía un tramo suelto
            # flotando en medio de un cuadrante (reportado con captura,
            # "se corta en un cuadrante"). La red ha de ser conexa en lo
            # que se DIBUJA, que es lo que se va a zanjar.
            tendido.update(nodo(p) for p in recto)
        else:
            tendido.update(ruta)

    # El arranque: de la bomba (y del punto de entrada, si venía de fuera)
    # hasta donde engancha con la retícula.
    arranque = cabecera + [a_grados(raiz)]
    limpio = [arranque[0]]
    for p in arranque[1:]:
        if math.hypot((p[0] - limpio[-1][0]) * m_lng,
                      (p[1] - limpio[-1][1]) * m_lat) > 0.05:
            limpio.append(p)
    if len(limpio) >= 2:
        tramos.insert(0, limpio)
        # `bloque: None` — este trozo no alimenta un bloque, trae el agua del
        # pozo hasta la parcela. Va DELANTE para que siga cuadrando con
        # `tramos`, que comparten índice.
        ramales.insert(0, {
            "bloque": None,
            "longitud_m": round(sum(
                math.hypot((b[0] - a[0]) * m_lng, (b[1] - a[1]) * m_lat)
                for a, b in zip(limpio, limpio[1:])), 2),
        })

    if not tramos:
        return None

    # El largo se mide sobre la geometría FINAL, ya enderezada — no sobre la
    # distancia que devolvió Dijkstra. Tensar la cuerda acorta el recorrido,
    # así que sumar lo de antes cobraría metros de tubería que ya no se
    # tienden. Es el mismo desfase dibujo/cálculo que costó encontrar con la
    # medida en escuadra: la cifra sale de lo que se dibuja, siempre.
    #
    # Y el total es la SUMA de los ramales ya redondeados, que son las cifras
    # rotuladas en el mapa: redondear cada uno por su lado y el total por el
    # suyo descuadraba la suma con muchos ramales (42 ramales: 1048.30 contra
    # 1048.19), y una suma que no da delante del agricultor cuesta confianza.
    # La diferencia con la medida exacta es de centímetros. GEMELO de
    # utils/redConduccion.js (frontend), mismo criterio.
    return {"tramos": tramos,
            "ramales": ramales,
            "longitud_m": round(sum(r["longitud_m"] for r in ramales), 2),
            "bloques": len(bloques)}


def partir_red(parcela, red: dict | None, zona_numero: int | None = None,
               sin_tuberia: set[str] | None = None) -> dict | None:
    """Qué parte de la red es TUBERÍA y qué parte es MANGUERA.

    La red (`ruta_de_conduccion` o su gemelo del frontend) se cuelga de CADA
    mecate sembrado, a propósito: llegar a la orilla de un bloque no riega
    sus mecates. Pero no todo ese metraje es lo mismo en el campo:

      · TUBERÍA (PVC, enterrada): del pozo hasta la orilla de cada bloque
        sembrado, cruzando tierra sin sembrar.
      · MANGUERA: lo que corre entre mecates del MISMO bloque, por sus
        orillas, repartiendo el agua a las cintas o a los aspersores.

    Se cotizaba todo como tubería de conducción. Reportado: "dentro de los
    mecates es zona de manguera y no tubería"; en "flambo" (29267) eran
    50 de los 99.5 m de su red.

    Un ramal es manguera si TODO él corre sobre la siembra de esta zona
    (sus orillas incluidas, con 30 cm de holgura). El que cruza tierra sin
    sembrar —el tronco desde el pozo, el que salta de un bloque a otro— es
    tubería entero: lleva el agua de los bloques que alimenta. Se mide sobre
    la geometría, así que vale igual para la red guardada desde la interfaz.

    Devuelve `{tuberia_m, manguera_m, tramos_tuberia, tramos_manguera}`, o
    None sin red.
    """
    tramos = (red or {}).get("tramos") or []
    if not tramos:
        return None
    from shapely import wkb
    from shapely.prepared import prep
    from sqlalchemy import text

    fila = db.session.execute(text("""
        SELECT ST_AsBinary(ST_Buffer(ST_Union(geom::geometry)::geography, 0.3)::geometry)
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p AND cultivo_id IS NOT NULL
           AND (:z IS NULL OR zona_numero = :z)
           AND NOT (clave_celda = ANY(:fuera))
    """), {"p": parcela.id, "z": zona_numero, "fuera": sorted(sin_tuberia or ())}).first()
    siembra = prep(wkb.loads(bytes(fila[0]))) if fila and fila[0] else None

    ramales = (red or {}).get("ramales") or []
    lat0 = tramos[0][0][1]
    m_lat, m_lng = metros_por_grado(lat0)
    salida = {"tuberia_m": 0.0, "manguera_m": 0.0, "tramos_tuberia": [], "tramos_manguera": []}
    for i, tramo in enumerate(tramos):
        if len(tramo) < 2:
            continue
        ramal = ramales[i] if len(ramales) == len(tramos) else {}
        # El ramal rotulado ya redondeado, para que tubería + manguera sumen
        # el total del mapa (que es la suma de esos mismos redondeos).
        largo = ramal.get("longitud_m")
        if largo is None:
            largo = sum(math.hypot((b[0] - a[0]) * m_lng, (b[1] - a[1]) * m_lat)
                        for a, b in zip(tramo, tramo[1:]))
        del_pozo = i == 0 and ramal.get("bloque", 0) is None
        dentro = (siembra is not None and not del_pozo
                  and siembra.covers(LineString([p[:2] for p in tramo])))
        clave = "manguera" if dentro else "tuberia"
        salida[f"{clave}_m"] += float(largo)
        salida[f"tramos_{clave}"].append(tramo)
    salida["tuberia_m"] = round(salida["tuberia_m"], 2)
    salida["manguera_m"] = round(salida["manguera_m"], 2)
    return salida


def marcar_manguera(parcela, red: dict | None, zona_numero: int | None = None) -> dict | None:
    """La red con cada ramal marcado `manguera: true/false`, para guardarla.

    El cálculo parte la red en vivo (`partir_red`); esto es para la PREVIA,
    que se dibuja en el navegador sin calcular nada (utils/trazadoVisible.js)
    y rotulaba "Al bloque 1" sobre tramos que son manguera (reportado).
    """
    if not red or not red.get("ramales") or len(red["ramales"]) != len(red.get("tramos") or ()):
        return red
    partes = partir_red(parcela, red, zona_numero, set(red.get("sin_tuberia") or ())) or {}
    manguera = {id(t) for t in partes.get("tramos_manguera") or ()}
    for ramal, tramo in zip(red["ramales"], red["tramos"]):
        ramal["manguera"] = id(tramo) in manguera
    return red


def asignar_zonas(parcela) -> dict[str, int]:
    """A qué zona pertenece cada mecate, por cercanía SOBRE LA RETÍCULA (no
    en línea recta) al pozo de cada zona — así la asignación coincide con
    lo que de verdad cuesta la tubería, no con una distancia que ignora que
    el agua tiene que rodear la siembra. Es un Voronoi de grafo: Dijkstra
    de una sola pasada, sembrado con TODOS los pozos a la vez, donde cada
    nodo se queda con la etiqueta de quien lo alcanzó primero.

    GEMELO de `utils/asignarZonas.js` (frontend) — mismo criterio que
    `ruta_de_conduccion`/`redConduccion.js`: cualquier cambio aquí se hace
    también allá.

    Las celdas con `zona_fijada = true` en la base se RESPETAN tal cual —
    el agricultor las reasignó a mano y esto no las mueve — así que ni
    siquiera entran a la cuenta.

    Con UNA sola zona con pozo, todos los mecates son suyos: es la única
    bomba que puede regarlos. Eso incluye el caso de la zona 1 sin pozo y
    la 2 con pozo — antes devolvía `{}` y el pozo de la 2 se ignoraba
    entero, sin decir nada, dejando los mecates en una zona 1 que no tiene
    de dónde sacar agua. Sin NINGÚN pozo no hay nada que decidir: `{}`.

    Devuelve `{clave_celda: zona_numero}` — SOLO las celdas que cambian de
    zona respecto de lo que ya tienen guardado; quien llama aplica el
    UPDATE con esto tal cual.
    """
    from sqlalchemy import text

    zonas = [z for z in parcela.todas_las_zonas() if z.punto_equipo is not None]
    if not zonas:
        return {}

    filas = db.session.execute(text("""
        SELECT clave_celda, zona_numero, zona_fijada, ST_AsBinary(geom::geometry)
          FROM parcelas.parcela_celda
         WHERE parcela_id = :p
    """), {"p": parcela.id}).all()
    if not filas:
        return {}

    if len(zonas) == 1:
        unica = zonas[0].numero
        return {f[0]: unica for f in filas if not f[2] and f[1] != unica}

    from shapely import wkb as _wkb

    lat0 = None
    for z in zonas:
        from geoalchemy2.shape import to_shape
        lat0 = to_shape(z.punto_equipo).y
        break
    m_lat, m_lng = metros_por_grado(lat0)
    m_lat = m_lat or 111_320.0
    ESCALA = 1e7

    def nodo(p):
        return (round(p[0] * ESCALA), round(p[1] * ESCALA))

    def metros(a, b):
        return math.hypot((b[0] - a[0]) / ESCALA * m_lng,
                          (b[1] - a[1]) / ESCALA * m_lat)

    grafo: dict = {}
    nodos_de: dict[str, set] = {}
    fijadas: dict[str, int] = {}
    for clave_celda, zona_actual, fijada, geom_wkb in filas:
        if fijada:
            fijadas[clave_celda] = zona_actual
            continue
        anillo = list(_wkb.loads(bytes(geom_wkb)).exterior.coords)
        nodos = [nodo(p) for p in anillo]
        de_esta = set()
        for a, b in zip(nodos, nodos[1:]):
            if a == b:
                continue
            medio = ((a[0] + b[0]) // 2, (a[1] + b[1]) // 2)
            for x, y in ((a, medio), (medio, b)):
                d = metros(x, y)
                grafo.setdefault(x, []).append((y, d))
                grafo.setdefault(y, []).append((x, d))
            de_esta.update((a, medio, b))
        nodos_de[clave_celda] = de_esta
    if not grafo or not nodos_de:
        return {}

    import heapq
    from geoalchemy2.shape import to_shape

    # Una raíz DISTINTA por zona. Si dos pozos caen sobre el mismo nodo más
    # cercano —pozos próximos, o una parcela chica— las dos semillas
    # entraban con el mismo nodo y distancia 0: la primera en salir lo
    # marcaba y la segunda se descartaba entera (`actual in visto`), así que
    # una zona se quedaba SIN NINGUNA celda y su bomba no regaba nada. El
    # desempate lo ganaba siempre la de número menor, o sea que el pozo que
    # el agricultor acababa de anexar era el que desaparecía.
    monton = []
    pozos = {}
    tomados = set()
    for z in zonas:
        p = to_shape(z.punto_equipo)
        pozos[z.numero] = (p.x, p.y)
        centro = nodo((p.x, p.y))
        libres = [n for n in grafo if n not in tomados]
        if not libres:
            break
        raiz = min(libres, key=lambda n: metros(n, centro))
        tomados.add(raiz)
        heapq.heappush(monton, (0.0, raiz, z.numero))
    visto: dict = {}
    while monton:
        d, actual, zona = heapq.heappop(monton)
        if actual in visto:
            continue
        visto[actual] = zona
        for vecino, peso in grafo.get(actual, ()):
            if vecino not in visto:
                heapq.heappush(monton, (d + peso, vecino, zona))

    cambios: dict[str, int] = {}
    for clave_celda, zona_actual, fijada, _ in filas:
        if fijada:
            continue
        nodos_celda = nodos_de.get(clave_celda)
        if not nodos_celda:
            continue
        # Voto por mayoría entre los nodos de ESTA celda — casi siempre
        # coinciden todos (son contiguos en su propio borde); cuando no,
        # gana la zona que alcanzó más de ellos primero.
        conteo: dict[int, int] = {}
        for n in nodos_celda:
            z = visto.get(n)
            if z is not None:
                conteo[z] = conteo.get(z, 0) + 1
        if not conteo:
            # Celda inalcanzable por la retícula: cuantizar a 1e-7 grados no
            # une dos mecates cuyos vértices no coinciden, y el grafo puede
            # quedar en trozos. Antes se hacía `continue` y la celda se
            # quedaba CALLADA con la zona que ya tuviera —normalmente la 1—
            # aunque su pozo estuviera al otro extremo. Mejor la respuesta
            # aproximada que la equivocada: el pozo más cercano en línea
            # recta. Se marca en el nombre de la variable, no en la fila: es
            # un reparto, no una medida.
            centro_celda = next(iter(nodos_celda))
            ganadora = min(
                pozos, key=lambda num: metros(centro_celda, nodo(pozos[num])))
            if ganadora != zona_actual:
                cambios[clave_celda] = ganadora
            continue
        ganadora = max(conteo.items(), key=lambda kv: kv[1])[0]
        if ganadora != zona_actual:
            cambios[clave_celda] = ganadora

    # ── Ninguna bomba se queda sin nada que regar ───────────────────────
    #
    # El Voronoi de grafo puede dejar una zona con cero celdas: con los dos
    # pozos casi en el mismo punto, el frente de onda de uno gana el voto de
    # mayoría en TODAS. El resultado es una bomba comprada que no riega
    # nada, y la zona sale marcada como vacía en el dimensionado —
    # reportado tal cual: "hice una bomba para ambos... o solo se toma en
    # cuenta una y la otra quedó vacía, sin bomba".
    #
    # Marcar un pozo es una decisión explícita del agricultor, así que la
    # regla es: toda zona con pozo se lleva al menos un mecate, el más
    # cercano al suyo, y solo se le quita a una zona que quede con más de
    # uno. Si no hay de dónde sacarlo (hay más pozos que mecates), se queda
    # como esté: repartir a la fuerza sería inventar.
    if len(pozos) > 1:
        libres = {f[0]: f[1] for f in filas if not f[2] and nodos_de.get(f[0])}
        final = {c: cambios.get(c, z) for c, z in libres.items()}
        cuantas: dict[int, int] = {}
        for z in final.values():
            cuantas[z] = cuantas.get(z, 0) + 1
        for numero in sorted(pozos):
            if cuantas.get(numero):
                continue
            candidatas = sorted(
                (c for c, z in final.items() if cuantas.get(z, 0) > 1),
                key=lambda c: metros(next(iter(nodos_de[c])), nodo(pozos[numero])),
            )
            if not candidatas:
                continue
            elegida = candidatas[0]
            cuantas[final[elegida]] -= 1
            final[elegida] = numero
            cuantas[numero] = 1
            if libres[elegida] != numero:
                cambios[elegida] = numero
            else:
                cambios.pop(elegida, None)
    return cambios


def longitud_tuberia_en_escuadra(parcela, zona=None) -> float | None:
    """Cuánta tubería pide llegar de la bomba a la siembra, en metros.

    Es el largo de la ruta que se DIBUJA (`ruta_de_conduccion`), no una
    medida aparte: si el mapa enseña un recorrido y la bomba se dimensiona
    con otro número, uno de los dos miente. Aquí solo se lee el largo de
    ese mismo camino.

    `zona` (un `ZonaVista`, ver parcelas/models.py) — mide DESDE el pozo de
    esa zona y SOLO hasta sus propios mecates sembrados. `None` (por
    omisión) es el comportamiento de siempre: desde `parcela.punto_equipo`,
    hasta toda la siembra.

    `None` sin pozo marcado, sin trazo o sin mecates sembrados — quien
    llama cae entonces a su respaldo (ver `_longitud_conduccion_real`).
    """
    if zona is not None:
        desde = zona.punto_equipo_lnglat()
        if desde is None:
            return None
        # Menos los mecates a los que el agricultor quitó la tubería a mano
        # ("eliminar una conexión", paso 4): si no se les tiende tubería,
        # sus metros no se compran ni cuentan para la pérdida de carga.
        claves = _claves_de_zona(parcela, zona.numero) - zona.celdas_sin_tuberia()
        if not claves:
            return None
        ruta = ruta_de_conduccion(parcela, desde=desde, celdas_incluidas=claves)
    else:
        ruta = ruta_de_conduccion(parcela)
    return None if ruta is None else ruta["longitud_m"]


def _eje_de_parcela(parcela) -> tuple[float, float]:
    """El rumbo de la rejilla de mecates de esta parcela (ver
    `_eje_de_rejilla`), leído de sus celdas."""
    from shapely import wkb
    from sqlalchemy import text
    filas = db.session.execute(text(
        "SELECT ST_AsBinary(geom::geometry) FROM parcelas.parcela_celda WHERE parcela_id = :p"),
        {"p": parcela.id}).all()
    lados = []
    for (geom_wkb,) in filas:
        if not geom_wkb:
            continue
        anillo = list(wkb.loads(bytes(geom_wkb)).exterior.coords)
        m_lat, m_lng = metros_por_grado(anillo[0][1])
        lados.extend(((b[0] - a[0]) * m_lng, (b[1] - a[1]) * m_lat)
                     for a, b in zip(anillo, anillo[1:]))
    return _eje_de_rejilla(lados)


def red_tiene_diagonales(parcela, red) -> bool:
    """¿La red GUARDADA trae algún tramo cruzado respecto a la rejilla?

    Es la huella del algoritmo de antes (tensaba la cuerda en diagonal y
    llegaba del pozo recto al borde). Se mira el contenido y no una
    versión: las redes viejas no traen ninguna, y así cualquier red que se
    haya colado en diagonal —venga de donde venga— se detecta igual."""
    if not isinstance(red, dict) or not red.get("tramos"):
        return False
    eje = _eje_de_parcela(parcela)
    for tramo in red["tramos"]:
        for a, b in zip(tramo, tramo[1:]):
            m_lat, m_lng = metros_por_grado(a[1])
            dx, dy = (b[0] - a[0]) * m_lng, (b[1] - a[1]) * m_lat
            if math.hypot(dx, dy) > 0.5 and not _alineado_con(eje, dx, dy):
                return True
    return False


def red_en_escuadra(parcela, zona) -> dict | None:
    """La red de `zona` (un `ZonaVista`) rehecha con el algoritmo de hoy
    —retícula de 5 m, pozo en L, sin diagonales—, con la misma forma que
    guarda el paso 4 y conservando los mecates que se quitaron a mano
    (`sin_tuberia`). `None` si no hay pozo o nada que regar."""
    desde = zona.punto_equipo_lnglat()
    if desde is None:
        return None
    sin = sorted(zona.celdas_sin_tuberia())
    claves = _claves_de_zona(parcela, zona.numero) - set(sin)
    if not claves:
        return None
    ruta = ruta_de_conduccion(parcela, desde=desde, celdas_incluidas=claves)
    if not ruta:
        return None
    return {**ruta,
            "codos": sum(max(0, len(t) - 2) for t in ruta["tramos"]),
            "sin_tuberia": sin}


def _claves_de_zona(parcela, numero: int) -> set[str]:
    """`clave_celda` de los mecates SEMBRADOS que pertenecen a la zona
    `numero`, para restringir `ruta_de_conduccion` a lo que esa bomba
    riega. Consulta directa (no via ORM) porque solo hace falta la clave."""
    from sqlalchemy import text
    filas = db.session.execute(text("""
        SELECT clave_celda FROM parcelas.parcela_celda
         WHERE parcela_id = :p AND zona_numero = :z AND cultivo_id IS NOT NULL
    """), {"p": parcela.id, "z": numero}).all()
    return {f[0] for f in filas}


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


def _pozo_supuesto_a_la_distancia_elegida(parcela, lng: float, lat: float):
    """Aleja el pozo SUPUESTO del terreno hasta la distancia que se eligió.

    Sin pozo marcado, el dibujo arrancaba en la esquina del terreno y el
    rótulo decía "Desde el pozo 13.49 m (ejemplo)" mientras la bomba se
    calculaba con los 60 m que el agricultor eligió en «Distancia al pozo».
    Dos cifras para lo mismo en la misma pantalla — reportado con captura
    ("el trazo obtenido está completamente bug"), parcela 11 de producción.

    Con una distancia elegida (`longitud_tuberia_m`), el pozo se corre hacia
    afuera, en escuadra con el lado más cercano, lo que le falte al tramo
    que ya va por dentro del terreno hasta la siembra — así el "Desde el
    pozo" del dibujo mide lo mismo que usa el cálculo. Sin distancia
    elegida se queda en la esquina, como antes: no hay otra cifra con la
    que contradecirse.
    """
    elegida = parcela.longitud_tuberia_m
    if elegida is None:
        return lng, lat
    elegida = float(elegida)

    def tronco_desde(punto):
        ramales = (ruta_de_conduccion(parcela, desde=punto) or {}).get("ramales") or []
        return (float(ramales[0]["longitud_m"])
                if ramales and ramales[0].get("bloque") is None else 0.0)

    ux, uy = _direccion_hacia_fuera(parcela, lng, lat)
    m_lat, m_lng = metros_por_grado(lat)
    m_lat = m_lat or 111_320.0
    # Desde fuera, la red puede engancharse a la retícula por otro nodo que
    # desde la esquina, así que el tramo de dentro cambia al mover el pozo.
    # Se corrige el desfase unas pocas veces (converge en 2-3: cada paso
    # solo cambia el tramo recto de fuera).
    fuera = 0.0
    punto = (lng, lat)
    for _ in range(4):
        falta = elegida - tronco_desde(punto)
        if abs(falta) < 0.5:
            break
        fuera = max(fuera + falta, 0.0)
        punto = (lng + ux * fuera / m_lng, lat + uy * fuera / m_lat)
    return punto


def sprites_equipo(parcela, propuesta: dict, num_paneles: int | None,
                   panel: dict | None, zona=None) -> dict | None:
    """Bomba, controlador, arreglo y estructura, plantados en el pozo.

    `zona` es un `ZonaVista` (ver parcelas/models.py): el equipo se planta
    en el pozo de ESA zona y los rótulos de cultivo son solo los de sus
    mecates. `None` (por omisión) es la parcela entera y su `punto_equipo`
    — el caso de un solo pozo.

    Sin esto, el equipo de todas las zonas caía en el MISMO punto (el de la
    zona 1): al fundirlas para la vista "Total" salían dos bombas, dos
    controladores y dos arreglos superpuestos píxel a píxel, que es lo que
    se leía como "Panel solar x2, Controlador x2" duplicando el sistema en
    vez de calcular cada zona.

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
    zona_numero = getattr(zona, "numero", None)

    if zona is not None:
        # `ZonaVista.punto_equipo_lnglat()` ya resuelve la zona 1 (columnas
        # de la parcela) y las demás (filas de `parcela_zona`) con el mismo
        # contrato, así que aquí no hay que distinguirlas.
        punto = zona.punto_equipo_lnglat()
        if punto is not None:
            lng0, lat0 = float(punto[0]), float(punto[1])
    elif parcela.punto_equipo is not None:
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
        lng0, lat0 = _pozo_supuesto_a_la_distancia_elegida(parcela, lng0, lat0)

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
    #
    # ── El plano es a ESCALA REAL, y sale de la pieza ───────────────────
    #
    # Aquí había constantes de PANTALLA: controlador a 8 m, arreglo a 20 m,
    # módulos a 5 m uno de otro, filas a 6 m. Estaban infladas a propósito
    # porque los sprites del mapa tenían tamaño de píxeles y a 3 m se
    # leían como un montón. Desde que el mapa dibuja las piezas con sus
    # metros (`dim_m`, más abajo), esa compensación se volvió el defecto:
    # una fila de dos módulos mide 2.29 m y sus cables salían de puntos a
    # 5 m — reportado con captura, "los paneles no llegan a los cables".
    #
    # Ahora cada distancia se DERIVA del módulo real del catálogo
    # (`largo_panel_m` × `ancho_panel_m`), que es lo que pide una
    # instalación de verdad y lo único que hace que el cable termine en el
    # panel: el paso entre módulos es su ancho más la brida, el paso entre
    # filas es lo que ocupa una fila inclinada más el pasillo para montarla.
    largo_panel_m = (float(panel["largo_mm"]) / 1000.0
                     if isinstance(panel, dict) and panel.get("largo_mm") else 2.278)
    ancho_panel_m = (float(panel["ancho_mm"]) / 1000.0
                     if isinstance(panel, dict) and panel.get("ancho_mm") else 1.134)
    # Inclinación de montaje en Yucatán: la latitud (~21°). Una fila
    # inclinada ocupa en planta largo·cos(θ), no el largo entero.
    INCLINACION_RAD = math.radians(21.0)
    fondo_fila_m = largo_panel_m * math.cos(INCLINACION_RAD)

    # El controlador, a mano del pozo y SOBRE la línea que va al arreglo: 3 m
    # adelante, en el poste de siempre a unos metros del brocal.
    #
    # Iba 2 m a un lado, para que el recorrido girara y se leyera como pieza
    # aparte. Pero ese ramal en ángulo recto, visto con la cámara inclinada
    # (lo normal en el mapa), se proyecta en DIAGONAL respecto al tronco
    # —medido: a unos 48° de inclinación un 90° del suelo se ve a ~240° en
    # vez de 270°—. Reportado con foto ("está en diagonal en vez de en
    # paralelo"); elegido por el usuario: en línea. Así su cable es un tramo
    # recto más del tronco y se ve recto con cualquier cámara; las piezas ya
    # se dibujan a escala, así que bomba y controlador no se pisan a 3 m.
    SEPARACION_CONTROLADOR_M = 3.0
    LADO_CONTROLADOR_M = 0.0
    # El arreglo, donde no le haga sombra nada del pozo y se pueda rodear.
    SEPARACION_ARREGLO_M = 6.0
    # De módulo a módulo DENTRO de una fila: el ancho del módulo más la
    # brida. Es la misma cuenta que el ancho de la `estructura` de abajo, y
    # tiene que serlo: los cables salen de cada módulo y el caballete se
    # dibuja tan ancho como la suma de ellos.
    BRIDA_M = 0.02
    PASO_LATERAL_M = ancho_panel_m + BRIDA_M
    # De fila a fila: lo que ocupa la fila en planta más un pasillo de
    # montaje, que además evita que una fila sombree a la de atrás.
    PASILLO_M = 1.5
    PASO_FILA_M = fondo_fila_m + PASILLO_M
    # Más de cuatro en línea y el arreglo se estira más que la propia parcela.
    # A partir de ahí crece hacia atrás, en filas — que además es como se
    # monta un arreglo grande de verdad.
    PANELES_POR_FILA = 4
    # Dónde corre la bandeja: la línea por la que bajan todos los cables del
    # arreglo antes de girar hacia el controlador, un paso por delante del
    # borde delantero de la primera fila.
    RETRANQUEO_BANDEJA_M = fondo_fila_m / 2 + 1.0

    # ── Y HACIA FUERA del terreno, no "al este" ─────────────────────────
    #
    # Iba siempre al este, y el este puede caer dentro de la parcela: el
    # equipo acababa plantado encima de los mecates, con los aspersores
    # chocando con la bomba. Siguiendo la dirección que va del centroide al
    # punto del equipo se sale del terreno por definición, sea cual sea la
    # forma de la parcela.
    m_lat_eq, _ = metros_por_grado(lat0)
    m_lat_eq = m_lat_eq or 111_320.0

    # ── Orientación: automática, o la que el agricultor eligió ──────────
    #
    # `_direccion_hacia_fuera` da un ángulo LIMPIO en el eje local del
    # bloque (los cables sí giran en ángulo recto, ver `quiebro` más
    # abajo), pero ese eje local está girado a lo que diga el lado más
    # cercano del polígono — casi nunca norte-sur. En un mapa con el norte
    # arriba, un ángulo recto girado 37° se SIGUE viendo diagonal, aunque
    # internamente sea perfectamente ortogonal. Reportado tal cual: se
    # pidió poder fijar la orientación a mano (preset "|"/"_"/diagonal, en
    # los ocho rumbos) para que el bloque quede alineado con el mapa que
    # el agricultor está mirando, no con la geometría interna del cálculo.
    #
    # `orientacion_equipo_grados`: rumbo en grados desde el norte, sentido
    # horario (0=Norte, 90=Este, 180=Sur, 270=Oeste) — la convención de
    # cualquier brújula. `None` (el respaldo de siempre) usa el cálculo
    # automático.
    if parcela.orientacion_equipo_grados is not None:
        rumbo = math.radians(float(parcela.orientacion_equipo_grados))
        # (seno, coseno) y no al revés: a 0° (Norte) el desplazamiento es
        # todo en Y (latitud) y nada en X — es la misma convención con la
        # que se gira una brújula, no la de un círculo trigonométrico
        # normal (que empezaría en el Este).
        ux, uy = math.sin(rumbo), math.cos(rumbo)
    else:
        ux, uy = _direccion_hacia_fuera(parcela, lng0, lat0)

    # La perpendicular. Con `u` ya unitario EN METROS (ver
    # `_direccion_hacia_fuera`), girarlo un cuarto de vuelta da el eje "de
    # lado" de verdad, y con los dos ejes ya se puede colocar cada pieza por
    # cuánto se aleja del pozo y cuánto se desplaza a un lado — que es como
    # se lee un plano de instalación, y lo que permite que los cables giren
    # en ángulo recto en vez de cruzar en diagonal.
    vx, vy = -uy, ux

    # ── Si el pozo cayó DENTRO del trazo, el arreglo sale ───────────────
    #
    # La bomba se queda donde está el pozo (va metida en él, no hay dónde
    # más), pero controlador, paneles y estructura se corren hasta pasar
    # el borde: puestos sobre los mecates le hacen sombra al cultivo y
    # estorban para trabajarlo. Se empuja lo justo para salir, más un
    # respiro para poder rodear el arreglo al montarlo.
    #
    # Con el pozo fuera del trazo —el caso normal— esto da 0 y las
    # distancias son exactamente las de siempre, sin tocar nada.
    # Se mide contra la SIEMBRA, no contra el anillo del trazo: un mecate
    # sin asignar es tierra libre del propio agricultor y es donde conviene
    # plantar el equipo, no cincuenta metros fuera de su parcela. Ver
    # `_metros_para_liberar` — reportado tal cual: "lo puse dentro de un
    # área sin asignar y se pone fuera de la parcela, no tiene sentido".
    #
    # El tramo que tiene que quedar limpio va del controlador (la pieza más
    # cercana al pozo) al arreglo (la más lejana): empujando solo lo que el
    # arreglo necesita, el controlador se quedaba corto y aterrizaba encima
    # de la siembra —comprobado en vivo: paneles fuera, controlador dentro—.
    # El mismo empuje para las dos conserva la separación entre ellas, que
    # es la disposición estándar de la instalación.
    empuje_m = _metros_para_liberar(
        parcela, lng0, lat0, ux, uy,
        SEPARACION_CONTROLADOR_M, SEPARACION_ARREGLO_M,
    )
    SEPARACION_CONTROLADOR_M += empuje_m
    SEPARACION_ARREGLO_M += empuje_m

    def sitio(adelante, lado=0.0):
        """El punto a `adelante` metros del pozo y `lado` metros a un costado."""
        return [lng0 + (ux * adelante + vx * lado) / m_lng,
                lat0 + (uy * adelante + vy * lado) / m_lat_eq]

    bomba = sitio(0.0)
    ctrl_xy = sitio(SEPARACION_CONTROLADOR_M, LADO_CONTROLADOR_M)

    # ── Cuánto MIDE cada pieza, de verdad ───────────────────────────────
    #
    # El mapa las dibujaba con un tamaño de PANTALLA, y este archivo lo
    # compensaba separándolas 8 y 20 m: dos compensaciones que se anulaban
    # mal. Reportado: "los paneles deben cubrir su área, no importa el zoom
    # in o out; ahora mismo está demasiado chico". Las distancias reales
    # están arriba, junto a `largo_panel_m`.
    #
    # Con la medida pegada al rasgo, el mapa puede dibujarlas a escala y
    # dejar de suponer. El PANEL sale del catálogo —`largo_mm`/`ancho_mm` de
    # la ficha del módulo elegido, resueltos arriba, donde también mandan
    # las distancias del plano— y lo demás son medidas de pieza estándar,
    # que es lo que hay hasta que el catálogo guarde también las de bomba y
    # controlador.

    def _dim(largo_m: float, ancho_m: float, alto_m: float) -> dict:
        """Caja envolvente de una pieza, en metros. `largo` es su lado mayor
        en planta, `ancho` el menor, `alto` lo que levanta del suelo."""
        return {"dim_m": [round(largo_m, 3), round(ancho_m, 3), round(alto_m, 3)]}

    features = [
        {"type": "Feature",
         "geometry": {"type": "Point", "coordinates": bomba},
         "properties": {"tipo": "bomba",
                        # La PIEZA, no un modelo. El plano dice qué va en
                        # cada sitio; qué marca comprar no lo decide el
                        # sistema, así que ponerle nombre aquí sería
                        # señalar un producto en un dibujo.
                        "etiqueta": "Bomba",
                        # Brocal de pozo con su cabezal: ~1.2 m de boca.
                        **_dim(1.2, 1.2, 1.1)}},
    ]

    features.append({
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": ctrl_xy},
        "properties": {"tipo": "controlador", "etiqueta": "Controlador",
                       # Caja mural de variador: ~45 × 25 cm, a 1.4 m de alto.
                       **_dim(0.45, 0.25, 0.55)},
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
                # El módulo REAL del catálogo. Un panel de 2.28 × 1.13 m
                # dibujado a escala ocupa lo que ocupa: es la mitad de la
                # razón por la que el arreglo se veía como una miniatura.
                **_dim(largo_panel_m, ancho_panel_m, 0.04),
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
                # La fila ENTERA: tantos módulos de ancho como lleve, más un
                # dedo de brida entre ellos. Es el área que hay que dejar
                # libre, y la que el mapa tiene que cubrir.
                **_dim(en_fila * ancho_panel_m + (en_fila - 1) * BRIDA_M,
                       largo_panel_m, 1.0),
                # Con qué inclinación se monta: el mapa la usa para dibujar
                # la fila levantada de verdad, no un rectángulo plano.
                "inclinacion_grados": 21.0,
                "paneles_en_fila": en_fila,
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

    # ── La tubería de la bomba a la SIEMBRA ─────────────────────────────
    #
    # Por las orillas de los mecates hasta el primer cuadro sembrado, no en
    # línea al borde del polígono: ver `ruta_de_conduccion` para el porqué.
    # Se dibuja el MISMO recorrido cuyo largo entra a la pérdida de carga,
    # así que el metraje rotulado sobre la zanja es el que pagó la bomba.
    # La red GUARDADA primero (`Parcela.red_conduccion`, la que dibujó la
    # interfaz en "Marca tu pozo" y el agricultor vio). Recalcularla aquí
    # daría un recorrido que puede no coincidir con el que se guardó, y el
    # motor cobra el guardado (`_longitud_conduccion_real`): el mapa
    # rotularía un metraje y la bomba se elegiría con otro. Sin red
    # guardada —una parcela vieja, o un pozo puesto por API— se calcula.
    #
    # La de ESTA zona: con dos pozos, la zona 2 dibujaba la red de la zona 1
    # (la de `parcela`) mientras su cálculo cobraba la suya —en "flambo"
    # (29267), 99.5 m dibujados contra 57.1 m cobrados, y ninguna tubería
    # llegando a sus mecates—.
    propia = zona.red_conduccion if zona is not None else parcela.red_conduccion
    guardada = propia if isinstance(propia, dict) else None
    if guardada and guardada.get("tramos"):
        ruta = guardada
    else:
        # Sin red guardada se calcula, desde el pozo de ESTA zona y solo a
        # sus mecates. Sin pozo marcado, desde la esquina propuesta: es un
        # EJEMPLO —lo dice cada rasgo con `supuesto`— pero está bien
        # calculado, no dibujado a ojo.
        ruta = ruta_de_conduccion(
            parcela, desde=(lng0, lat0),
            celdas_incluidas=_claves_de_zona(parcela, zona.numero) if zona is not None else None)
    if ruta and ruta.get("tramos"):
        # Tubería y MANGUERA por separado (ver `partir_red`): lo que corre
        # entre mecates del mismo bloque es manguera y se cotiza con los
        # laterales, así que se dibuja y se rotula como tal.
        partes = partir_red(
            parcela, ruta, getattr(zona, "numero", None),
            zona.celdas_sin_tuberia() if zona is not None else set(ruta.get("sin_tuberia") or ())) or {}
        tramos_tuberia = partes.get("tramos_tuberia") or ruta["tramos"]
        tuberia_m = partes.get("tuberia_m") if partes.get("tramos_tuberia") else ruta.get("longitud_m")
        if partes.get("tramos_manguera"):
            features.append({
                "type": "Feature",
                "geometry": {"type": "MultiLineString", "coordinates": partes["tramos_manguera"]},
                "properties": {"tipo": "manguera_red",
                               "etiqueta": "Manguera entre los mecates",
                               "longitud_m": partes.get("manguera_m")},
            })
        # UN solo `Feature` multilínea y no uno por ramal: es una sola
        # instalación, y así el rótulo del metraje sale una vez —con el
        # total— en vez de repetirse por cada rama y sumar visualmente algo
        # que ya está sumado.
        features.append({
            "type": "Feature",
            "geometry": {"type": "MultiLineString", "coordinates": tramos_tuberia},
            "properties": {"tipo": "tuberia",
                           "etiqueta": "Tubería de la bomba a la siembra",
                           "longitud_m": tuberia_m,
                           "manguera_m": partes.get("manguera_m"),
                           # Cuántos bloques de siembra alcanza: con la
                           # milpa repartida en varios cuadros separados, la
                           # red se ramifica, y decirlo evita que el metraje
                           # se lea como "un tubo larguísimo".
                           "bloques": ruta.get("bloques")},
        })
        # El metraje, en UN punto y no sobre la línea: con la red ramificada,
        # `symbol-placement: line-center` pondría el TOTAL encima de cada
        # ramal, y cuatro veces "101.5 m" se lee como cuatro tuberías de 101
        # m. Se ancla a la mitad del tramo que sale de la bomba, que es el
        # tronco del que cuelga todo lo demás.
        tronco = ruta["tramos"][0]
        medio = tronco[len(tronco) // 2]
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": medio},
            "properties": {"tipo": "tuberia_total",
                           "etiqueta": "Tubería en total",
                           "longitud_m": tuberia_m,
                           "manguera_m": partes.get("manguera_m")},
        })

        # ── Y cuánto mide CADA RAMAL, sobre su propio tramo ──────────────
        #
        # El total solo dice cuánta manguera comprar. Para abrir la zanja
        # hace falta saber cuánta va a cada sitio, y con la red ramificada
        # eso no se deduce del total. Es lo mismo que ya enseña el paso
        # "Marca tu pozo" mientras se coloca el pozo, y no había motivo
        # para que el mapa de la propuesta dijera menos que el asistente.
        #
        # Un punto por ramal, en su mitad, y no `symbol-placement` sobre la
        # línea: con una multilínea, MapLibre repite el MISMO rótulo en
        # cada parte, así que el largo de un ramal aparecería encima de
        # todos los demás.
        es_manguera = {id(t) for t in partes.get("tramos_manguera") or ()}
        for i, ramal in enumerate(ruta.get("ramales") or []):
            tramo = ruta["tramos"][i] if i < len(ruta["tramos"]) else None
            if not tramo or ramal.get("longitud_m") is None:
                continue
            manguera = id(tramo) in es_manguera
            features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": tramo[len(tramo) // 2]},
                "properties": {
                    "tipo": "tuberia_ramal",
                    # De dónde a dónde va este trozo, en los términos del
                    # campo: el primero trae el agua del pozo y los demás
                    # alimentan un bloque.
                    # Qué ES el tramo, no solo adónde va: "Al bloque 1"
                    # sobre un tramo de manguera se leía como tubería
                    # (reportado). Tubería y manguera se compran aparte.
                    "etiqueta": ("Tubería desde el pozo" if ramal.get("bloque") is None
                                 else "Manguera" if manguera
                                 else f"Tubería al bloque {ramal['bloque']}"),
                    "manguera": manguera,
                    "longitud_m": ramal["longitud_m"],
                },
            })

    # ── QUÉ hay sembrado en cada parte ──────────────────────────────────
    #
    # El mapa pinta cada mecate del color de su cultivo, pero el color solo
    # se entiende con la leyenda al lado. Sobre el terreno, el nombre.
    #
    # Es la misma lógica que el paso "Marca tu pozo", que rotula cada bloque
    # sobre los mecates que lo forman: si allí se dice, aquí también, y con
    # los mismos criterios. Reportado: el mapa de la propuesta decía menos
    # que el asistente.
    #
    # Un rótulo por MANCHA de cultivo (cuadros que se tocan), no por mecate:
    # con veinte cuadros de maíz saldrían veinte veces "Maíz". `ST_Dump`
    # sobre la unión separa las manchas, y `ST_PointOnSurface` da un punto
    # que cae DENTRO de cada una —el centroide de una mancha en forma de L
    # puede quedar fuera de ella—.
    # El import aquí y no arriba: `text` ya se importa dentro de una rama
    # anterior de esta función, y eso basta para que Python lo trate como
    # variable LOCAL en todo el cuerpo. Si esa rama no corre —una parcela
    # sin pozo marcado— la variable llega aquí sin valor y revienta con
    # `UnboundLocalError`. Es una trampa clásica de los imports dentro de
    # funciones, y esto la cierra sin tocar el resto.
    from sqlalchemy import text as _sql

    # Filtrado por zona cuando hay zona: cada bomba rotula lo que ELLA
    # riega. Sin esto, el rótulo "Maíz" salía en el trazado de las dos
    # zonas, en el mismo punto, y al fundirlas una insignia tapaba a la
    # otra — el síntoma de "la zona 1 quedó vacía" cuando en realidad
    # estaba debajo.
    manchas = db.session.execute(_sql("""
        WITH por_cultivo AS (
            SELECT c.cultivo_id, ST_Union(c.geom::geometry) AS g
              FROM parcelas.parcela_celda c
             WHERE c.parcela_id = :p AND c.cultivo_id IS NOT NULL
               AND (:z IS NULL OR c.zona_numero = :z)
               AND NOT (c.clave_celda = ANY(:fuera))
             GROUP BY c.cultivo_id
        )
        SELECT cu.nombre,
               ST_X(ST_PointOnSurface((ST_Dump(pc.g)).geom)) AS lng,
               ST_Y(ST_PointOnSurface((ST_Dump(pc.g)).geom)) AS lat,
               ST_Area((ST_Dump(pc.g)).geom::geography) AS area_m2
          FROM por_cultivo pc
          JOIN parcelas.cultivo cu ON cu.id = pc.cultivo_id
    """), {"p": parcela.id, "z": zona_numero,
           "fuera": sorted(getattr(zona, "celdas_sin_tuberia", set)() or ())
                    if zona is not None else []}).all()
    for fila in manchas:
        if fila.lng is None:
            continue
        # Las manchas MINÚSCULAS no se rotulan: un mecate suelto de 20 x 20 m
        # visto desde la altura a la que se mira la parcela entera no tiene
        # sitio para su nombre, y el rótulo acaba encima del de al lado.
        if (fila.area_m2 or 0) < 200:
            continue
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [float(fila.lng), float(fila.lat)]},
            "properties": {"tipo": "cultivo", "etiqueta": fila.nombre},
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
        # Un metro de respiro alrededor de las piezas, que ahora sí miden
        # lo suyo: con 3 m sobre constantes infladas la zona era un campo.
        MARGEN_M = 1.5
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


# La cabecera del pozo: las piezas que lleva cualquier instalación, vaya la
# tubería derecha o dé diez vueltas. Son las mismas que traen los tres
# `AccesoriosPreset` sin excepción (ver `parcelas.accesorios_preset`), que es
# de donde salen: no se deducen del dibujo porque no dependen de él.
_CABECERA_POZO = {"check": 1, "filtro_malla": 1, "valvula_compuerta": 1}

# Cuánto tiene que doblar un vértice para contar como pieza. Por debajo de
# 20° la tubería se acomoda sola en la zanja: cobrar un codo ahí sería
# inventar una compra. Y el corte entre 45 y 90 va por la mitad (67.5°),
# que es lo que se hace al elegir la pieza en la ferretería.
_GRADOS_MINIMOS_CODO = 20.0
_GRADOS_CORTE_45_90 = 67.5


def accesorios_de_red(red: dict | None) -> dict | None:
    """Las piezas que pide el tendido REALMENTE dibujado.

    Mientras no se marcaba el pozo, los accesorios salían de un preset que
    el agricultor elegía en sus propios términos ("derecho", "con una
    vuelta", "con varias vueltas"). Eso está bien cuando no hay dibujo, y
    sigue siendo el respaldo. Pero cuando SÍ lo hay, contar las vueltas de
    una lista de tres opciones teniendo la geometría exacta delante es
    tirar el dato: cada codo suma su factor K a la pérdida de carga, y de
    ahí sale la bomba que se propone y se compra.

    Se cuenta de la geometría GUARDADA y no del número que manda la
    interfaz. La interfaz ya reporta sus `codos`, pero ese número es un
    dato de cliente y este entra al cálculo hidráulico: mismo criterio que
    la longitud, que también se recalcula al validar
    (`_validar_red_conduccion` en gis/routes.py).

    Devuelve `{clave: cantidad}` como los presets, o `None` si no hay red.
    """
    if not isinstance(red, dict):
        return None
    tramos = red.get("tramos")
    if not isinstance(tramos, list) or not tramos:
        return None

    piezas = dict(_CABECERA_POZO)
    codos_90 = 0
    codos_45 = 0
    for tramo in tramos:
        if not isinstance(tramo, list) or len(tramo) < 3:
            continue
        # Coordenadas geográficas: a esta latitud un grado de longitud mide
        # bastante menos que uno de latitud, y medir el ángulo sin corregir
        # eso convertiría un codo recto en uno de 60°. Basta el coseno de la
        # latitud, que en una parcela es constante.
        cos_lat = math.cos(math.radians(tramo[0][1])) or 1.0
        plano = [(p[0] * cos_lat, p[1]) for p in tramo]
        for antes, vertice, despues in zip(plano, plano[1:], plano[2:]):
            ax, ay = vertice[0] - antes[0], vertice[1] - antes[1]
            bx, by = despues[0] - vertice[0], despues[1] - vertice[1]
            na = math.hypot(ax, ay)
            nb = math.hypot(bx, by)
            if na == 0 or nb == 0:
                continue
            # El ángulo que DOBLA, no el que forman: 0° es seguir derecho.
            coseno = max(-1.0, min(1.0, (ax * bx + ay * by) / (na * nb)))
            giro = math.degrees(math.acos(coseno))
            if giro < _GRADOS_MINIMOS_CODO:
                continue
            if giro < _GRADOS_CORTE_45_90:
                codos_45 += 1
            else:
                codos_90 += 1
    if codos_90:
        piezas["codo_90"] = codos_90
    if codos_45:
        piezas["codo_45"] = codos_45

    # Una te por cada ramal que se desprende del tronco. El primer tramo
    # trae el agua del pozo y no es una derivación; los demás sí, y cada
    # uno necesita una te donde se separa. Con un solo tramo queda la te de
    # la cabecera, que es la que traen todos los presets.
    piezas["te"] = max(1, len(tramos) - 1)
    return piezas


# ── Camino hidráulico ───────────────────────────────────────────────────

# Cuánto puede separarse el arranque de un tramo de la geometría de su
# padre y seguir considerándose enganchado. Prim engancha sobre nodos de la
# retícula, así que en teoría la distancia es 0; medio metro absorbe el
# redondeo de coordenadas y el tensado sin llegar a emparentar tramos que
# de verdad no se tocan.
_TOLERANCIA_ENGANCHE_M = 0.5


def _proyeccion_en_polilinea(punto, polilinea, m_lat, m_lng):
    """(distancia al punto, metros recorridos por la polilínea hasta ahí).

    Se recorre la polilínea segmento a segmento proyectando el punto sobre
    cada uno. Lo que interesa no es solo si engancha, sino DÓNDE: un ramal
    que sale a la mitad del tronco solo hereda la mitad del tronco.
    """
    px = punto[0] * m_lng
    py = punto[1] * m_lat

    mejor_dist = float("inf")
    mejor_recorrido = 0.0
    recorrido = 0.0

    for a, b in zip(polilinea, polilinea[1:]):
        ax, ay = a[0] * m_lng, a[1] * m_lat
        bx, by = b[0] * m_lng, b[1] * m_lat
        dx, dy = bx - ax, by - ay
        largo2 = dx * dx + dy * dy
        if largo2 == 0:
            continue
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / largo2))
        cx, cy = ax + t * dx, ay + t * dy
        dist = math.hypot(px - cx, py - cy)
        if dist < mejor_dist:
            mejor_dist = dist
            mejor_recorrido = recorrido + t * math.sqrt(largo2)
        recorrido += math.sqrt(largo2)

    return mejor_dist, mejor_recorrido


def _largo_polilinea(polilinea, m_lat, m_lng) -> float:
    return sum(
        math.hypot((b[0] - a[0]) * m_lng, (b[1] - a[1]) * m_lat)
        for a, b in zip(polilinea, polilinea[1:])
    )


def camino_hidraulico_mas_largo(red: dict | None) -> float | None:
    """Metros de tubería que recorre el agua hasta el punto MÁS LEJANO.

    ── Por qué no vale el total ────────────────────────────────────────

    La fricción se venía calculando sobre `longitud_m`, o sea la SUMA de
    todos los tramos, y a caudal completo. Eso es dos cosas a la vez: cobra
    metros que el agua nunca recorre seguidos, y los cobra todos al gasto
    máximo. El total sirve para COMPRAR tubería; para la pérdida de carga
    hay que saber por dónde va el agua.

    ── Por qué hay que reconstruir el árbol ────────────────────────────

    La red no es un tronco con ramas colgando. `red_conduccion` cuelga cada
    mecate del nodo YA TENDIDO más cercano, que suele ser el mecate de al
    lado, así que los ramales se ENCADENAN. Un ramal de 40 m que cuelga de
    uno de 20, que cuelga de uno de 15, que cuelga del tronco de 9, da un
    camino de 84 m y no de 49.

    Y `ramales` no guarda de quién cuelga cada uno, así que el árbol no se
    puede leer: hay que reconstruirlo de la GEOMETRÍA. Se puede, porque por
    construcción de Prim el primer punto del tramo *i* cae sobre la
    polilínea de algún tramo anterior. Se hace en el servidor y de lo
    guardado, sin volver a trazar y sin pedirle nada al frontend — mismo
    criterio que `accesorios_de_red`.

    ── Qué representa el número ────────────────────────────────────────

    El camino raíz→hoja más largo, a caudal completo. Es una COTA
    SUPERIOR, no una simulación de turnos: los sectores salen de la
    capacidad de la bomba y no de la topología, y un sector puede abarcar
    mecates de ramales distintos. Conservador por construcción, que es lo
    que se quiere de una pérdida de carga — quedarse corto de fricción es
    quedarse corto de bomba.

    Devuelve `None` si no hay red utilizable, para que el llamador decida
    su respaldo.
    """
    if not isinstance(red, dict):
        return None
    tramos = red.get("tramos")
    if not isinstance(tramos, list) or not tramos:
        return None

    limpios = [t for t in tramos if isinstance(t, list) and len(t) >= 2]
    if not limpios:
        return None

    m_lat, m_lng = metros_por_grado(limpios[0][0][1])
    m_lat = m_lat or 111_320.0

    largos = [_largo_polilinea(t, m_lat, m_lng) for t in limpios]

    # `acumulado[i]` = metros desde la bomba hasta el FINAL del tramo i.
    # El tramo 0 arranca en la bomba (`red_conduccion` lo inserta delante),
    # así que es la raíz por construcción.
    acumulado = [0.0] * len(limpios)
    acumulado[0] = largos[0]

    for i in range(1, len(limpios)):
        arranque = limpios[i][0]
        mejor = None
        for j in range(i):
            dist, recorrido = _proyeccion_en_polilinea(
                arranque, limpios[j], m_lat, m_lng
            )
            if mejor is None or dist < mejor[0]:
                mejor = (dist, acumulado[j] - largos[j] + recorrido)

        # Si no engancha con nadie, se cuelga de la raíz. Es lo
        # conservador: un tramo huérfano suelto por ahí NO puede costar
        # menos fricción de la que costaría llegando desde la bomba.
        distancia_padre, hasta_el_enganche = mejor
        if distancia_padre > _TOLERANCIA_ENGANCHE_M:
            hasta_el_enganche = acumulado[0]

        acumulado[i] = hasta_el_enganche + largos[i]

    return round(max(acumulado), 2)
