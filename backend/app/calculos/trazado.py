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
    """Aspersores en marco cuadrado, pieza por pieza.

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

    puntos = []
    partes = getattr(superficie, "geoms", None) or [superficie]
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
            except Exception:              # geometría degenerada
                continue
        puntos.extend(de_la_pieza)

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
            for linea in _lineas_de_cinta(superficie, float(sep), lat):
                piezas.append((cultivo_id, linea, "cinta"))
            # Cada cinta entrega su caudal por metro; el sector se corta por
            # longitud, no por número de líneas.
            caudal_m = float(parte.get("caudal_cinta_lph_m") or 0) / 1000.0
            caudal_por_pieza["cinta"] = caudal_m * 20.0   # cinta de un mecate
        elif clave == "aspersion":
            marco = float(parte.get("marco_m") or 0)
            if marco <= 0:
                continue
            for punto in _puntos_de_aspersor(superficie, marco, lat):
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
    """
    from sqlalchemy import text
    fila = db.session.execute(text(
        "SELECT ST_X(p), ST_Y(p) FROM ("
        "  SELECT ST_ClosestPoint("
        "           ST_Boundary(geom::geometry),"
        "           ST_SetSRID(ST_MakePoint(:x, :y), 4326)) AS p"
        "    FROM parcelas.parcela WHERE id = :i) q"),
        {"i": parcela.id, "x": lng, "y": lat}).first()
    if not fila or fila[0] is None:
        return None
    return [float(fila[0]), float(fila[1])]


def _direccion_hacia_fuera(parcela, lng: float, lat: float):
    """Hacia dónde se aleja del terreno, desde un punto de su borde.

    Un vector unitario que apunta del centroide al punto: siguiéndolo se sale
    de la parcela. Sirve para plantar el equipo FUERA, que es donde va.
    """
    from sqlalchemy import text
    fila = db.session.execute(text(
        "SELECT ST_X(c), ST_Y(c) FROM ("
        "  SELECT ST_Centroid(geom::geometry) AS c"
        "    FROM parcelas.parcela WHERE id = :i) q"), {"i": parcela.id}).first()
    if not fila or fila[0] is None:
        return 1.0, 0.0
    dx, dy = lng - float(fila[0]), lat - float(fila[1])
    largo = math.hypot(dx, dy)
    # Punto y centroide coincidentes: no hay dirección, se usa el este.
    if largo < 1e-12:
        return 1.0, 0.0
    return dx / largo, dy / largo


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


def sprites_equipo(parcela, seleccion: dict, num_paneles: int | None,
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
    SEPARACION_CONTROLADOR_M = 6.0
    SEPARACION_ARREGLO_M = 16.0
    HUECO_ENTRE_MODULOS_M = 1.6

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

    def afuera(metros):
        return [lng0 + ux * metros / m_lng, lat0 + uy * metros / m_lat_eq]

    bomba = [lng0, lat0]
    ctrl_xy = afuera(SEPARACION_CONTROLADOR_M)

    features = [
        {"type": "Feature",
         "geometry": {"type": "Point", "coordinates": bomba},
         "properties": {"tipo": "bomba",
                        "etiqueta": (seleccion.get("bomba") or {}).get("modelo")}},
    ]

    ctrl = seleccion.get("controlador") or {}
    features.append({
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": ctrl_xy},
        "properties": {"tipo": "controlador", "etiqueta": ctrl.get("modelo")},
    })

    # Los módulos, en fila y con su hueco. `num_paneles` es lo que dice el
    # dimensionamiento: si son dos, se dibujan DOS — no uno que represente
    # al conjunto.
    ancho_m = float((panel or {}).get("ancho_mm") or 1100) / 1000.0
    paso_m = ancho_m + HUECO_ENTRE_MODULOS_M
    n = int(num_paneles or 0)
    # Centrada en el eje: con dos módulos, uno a cada lado del centro del
    # arreglo, en vez de crecer siempre hacia un lado.
    x0 = SEPARACION_ARREGLO_M - (n - 1) * paso_m / 2 if n else SEPARACION_ARREGLO_M
    paneles_xy = [afuera(x0 + i * paso_m) for i in range(n)]

    for i, xy in enumerate(paneles_xy):
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": xy},
            "properties": {
                "tipo": "panel",
                # Cuál de cuántos: "Panel 1 de 2" se entiende sin contar.
                "indice": i + 1,
                "de": n,
                "etiqueta": f"{(panel or {}).get('marca', '')} "
                            f"{(panel or {}).get('potencia_w', '')} W".strip(),
            },
        })

    if n:
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point",
                         "coordinates": afuera(SEPARACION_ARREGLO_M)},
            "properties": {"tipo": "estructura",
                           "etiqueta": (seleccion.get("estructura") or {})
                           .get("perfil", {}).get("modelo")},
        })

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
    for xy in paneles_xy:
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [xy, ctrl_xy]},
            "properties": {"tipo": "cable_cc",
                           "etiqueta": "Cable de los paneles al controlador"},
        })
    if n:
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [ctrl_xy, bomba]},
            "properties": {"tipo": "cable_bomba",
                           "etiqueta": "Cable del controlador a la bomba"},
        })

    # Y la tubería de la bomba al terreno: el punto del polígono más
    # cercano al equipo, que es por donde entraría de verdad.
    entrada = _punto_de_entrada(parcela, lng0, lat0)
    if entrada is not None:
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [bomba, entrada]},
            "properties": {"tipo": "tuberia",
                           "etiqueta": "Tubería de la bomba a la parcela"},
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
    puntos_equipo = [f["geometry"]["coordinates"] for f in features
                     if f["geometry"]["type"] == "Point"]
    if len(puntos_equipo) >= 2:
        MARGEN_M = 2.5
        mx = MARGEN_M / m_lng
        my = MARGEN_M / m_lat_eq
        xs = [p[0] for p in puntos_equipo]
        ys = [p[1] for p in puntos_equipo]
        x0, x1 = min(xs) - mx, max(xs) + mx
        y0, y1 = min(ys) - my, max(ys) + my
        features.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": [[
                [x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0],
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
