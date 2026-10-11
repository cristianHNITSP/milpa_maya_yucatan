"""
DENUE (INEGI) — negocios reales como referencia en el mapa.

Directorio Estadístico Nacional de Unidades Económicas: el censo oficial de
negocios de México. Se agregó para complementar los íconos
de POI que ya vienen de OpenStreetMap (MapView.jsx, capas 'ciudad3d-poi-*'):
verificado en vivo que OSM casi no tiene nada mapeado en pueblos chicos de
Yucatán — Telchac Pueblo trae 9 POI de OSM (2 útiles: iglesia y palacio
municipal) contra 345 negocios reales en DENUE a 1.5km del centro, cifra
confirmada también contra Overpass (consulta directa a OSM, para descartar
que fuera solo un tile de OpenFreeMap desactualizado). No es un problema de
procesamiento de este lado — es que la fuente OSM está genuinamente
incompleta ahí, y DENUE la complementa con datos reales del gobierno.

Hoy el dato vive en nuestra base (scripts/denue_carga.py, tabla
gis.denue_negocio) y el mapa lo recibe como teselas vectoriales
(scripts/denue_pmtiles.py → <clave>_negocios.pmtiles). De este módulo solo
queda la clasificación de actividad → grupo de ícono que usa la carga.
"""
# Clase de ícono (MISMOS 6 grupos que utils/poiIconos.js en el frontend —
# tienda/salud/educacion/servicios/comida/transporte — para que un negocio de
# DENUE use el mismo glifo que uno de OSM, sin que el usuario final note de
# qué fuente vino cada insignia) ← lista de palabras clave a buscar dentro de
# `Clase_actividad` (texto SCIAN de INEGI, no un enum limpio como el `class`
# de OpenMapTiles — de ahí que esto sea por coincidencia de texto, no un
# mapeo exacto). Orden importa: la primera categoría que matchea gana, así
# que las más específicas van primero (p. ej. "farmacia" antes que el
# genérico "comercio al por menor").
_PALABRAS_POR_GRUPO = [
    ("salud", ["farmacia", "consultorio", "médic", "medic", "dental", "hospital",
               "clínic", "clinic", "laboratorio clínico", "óptica", "optica"]),
    ("educacion", ["escuela", "educación", "educacion", "preescolar", "kínder", "kinder",
                   "primaria", "secundaria", "preparatoria", "universi", "capacitación"]),
    ("comida", ["restaurant", "cafeter", "lonchería", "loncheria", "antojit", "pizza",
                "taco", "alimentos para consumo", "bares", "cantina", "paletería",
                "paleteria", "panader", "panifica", "pasteler", "tortiller", "tortilla",
                "helado", "frappe", "esquite"]),
    ("transporte", ["transporte", "autobús", "autobus", "taxi", "mensajería",
                     "mensajeria", "paquetería", "paqueteria"]),
    ("tienda", ["comercio al por menor", "comercio al por mayor", "abarrote",
                "ferreter", "papeler", "ropa", "calzado", "minisúper", "minisuper"]),
]


def _grupo_icono(clase_actividad):
    # Subcadena simple ("in"), no expresión regular — MÁS RÁPIDO probarlo así
    # que armar un patrón por palabra, y funciona bien siempre que las
    # palabras clave no sean tan cortas como para colar dentro de otra
    # palabra sin relación. Ya pasó una vez de verdad: "bar" (para cantinas)
    # hacía match dentro de "aBARrotes", clasificando una tienda de abarrotes
    # como "comida" — se corrigió cambiando la palabra clave a "bares" (el
    # plural real que usa INEGI en "Bares, cantinas y similares"), no
    # complicando el matching en general. Si aparece otra colisión así, el
    # arreglo es el mismo: una palabra clave más específica, no una regla
    # nueva para toda la lista.
    texto = (clase_actividad or "").lower()
    for grupo, palabras in _PALABRAS_POR_GRUPO:
        if any(p in texto for p in palabras):
            return grupo
    return "servicios"  # respaldo: gobierno, culto, salones, gimnasios... lo genérico


# ── Giro: el ícono FINO de cada negocio en el mapa ──────────────────────────
#
# Reportado: "los íconos se ven muy mal y no combinan con la app… anexa más
# por contexto". Los 6 grupos de arriba daban seis insignias para 146 mil
# negocios: una tortillería, una veterinaria y un taller se veían igual.
# El giro es más fino (una insignia por tipo de negocio que de verdad se
# busca en un pueblo de Yucatán: sacado de las actividades más frecuentes de
# la tabla, ver la cuenta en el commit) y viaja en las teselas
# (scripts/denue_pmtiles.py). Los ids son los MISMOS que
# frontend/src/utils/poiIconos.js::GIROS. Lo que no case con ninguno se queda
# sin giro y el mapa usa el grupo (`categoria`).
#
# Orden = prioridad: gana el primero ("medicamentos veterinarios" es
# veterinaria, no farmacia; "hojalatería y pintura de automóviles" es
# taller, no ferretería).
GIROS_DENUE = [
    ("tortilleria", ["tortilla", "nixtamal"]),
    ("veterinaria", ["veterinari", "mascota"]),
    ("agropecuario", ["fertiliz", "semilla", "forraje", "alimentos para animales", "agrícola",
                      "agropecuari", "plaguicida", "ganado", "apícola", "avícola"]),
    ("pesca", ["pesca y captura", "acuicultura"]),
    ("farmacia", ["farmacia", "naturista"]),
    ("consultorio", ["consultorio", "hospital", "clínic", "laboratorios médicos", "médic", "dental",
                     "lentes", "óptic", "enfermer"]),
    ("agua", ["embotellado de agua", "purificación", "hielo"]),
    ("gasolinera", ["gasolina", "gas l.p", "gas licuado"]),
    ("lavado", ["lavado y lubricado"]),
    ("taller", ["automóviles y camiones", "hojalatería", "llantas", "motocicleta", "bicicleta"]),
    ("refacciones", ["refacciones"]),
    ("bar", ["bares", "cantina", "cerveza", "vinos y licores"]),
    ("mariscos", ["pescados y mariscos"]),
    ("cafe", ["cafeter", "nevería", "panifica", "pasteler", "repostería", "dulces", "paleter", "helados"]),
    ("antojitos", ["antojitos", "tacos", "pizzas", "para llevar", "consumo inmediato", "autoservicio"]),
    ("comida", ["restaurante"]),
    ("frutas", ["frutas y verduras"]),
    ("super", ["supermercado", "tiendas departamentales"]),
    ("abarrotes", ["abarrotes", "minisuper", "misceláneas", "carnes", "carne de aves", "otros alimentos",
                   "bebidas no alcohólicas", "leche", "huevo"]),
    ("ropa", ["ropa", "calzado", "bisutería", "confección", "prendas de vestir", "joyería",
              "perfumería", "textil", "sombrero"]),
    ("ferreteria", ["ferreter", "tlapaler", "pintura", "vidrios", "cemento", "materiales para la construcción",
                    "herrería", "madera"]),
    ("papeleria", ["papelería", "impresión", "fotocopi"]),
    ("electronica", ["teléfonos", "computadoras", "electrónic", "celular", "electrodomésticos", "línea blanca"]),
    ("artesanias", ["cordelería", "hamaca", "artesanías", "regalos", "juguetes", "flores"]),
    ("belleza", ["belleza", "peluquer", "estética", "barber"]),
    ("lavanderia", ["lavandería", "tintorería"]),
    ("banco", ["banca", "bancos", "empeño", "crédito", "cajeros", "divisas", "financier", "lotería"]),
    ("gimnasio", ["acondicionamiento físico", "deportiv"]),
    ("hotel", ["hotel", "hospedaje", "motel", "cabañas"]),
    ("fiestas", ["fiestas", "mesas, sillas"]),
    ("iglesia", ["religios"]),
    ("gobierno", ["administración pública", "gobierno", "justicia", "seguridad pública", "orden público", "bienestar social"]),
    ("escuela", ["escuela", "educación", "guardería"]),
    ("transporte", ["transporte", "autobús", "taxi", "mensajería", "paquetería"]),
]


def giro_de(actividad):
    """El giro de una actividad SCIAN (mismo criterio que `sql_giro`)."""
    texto = (actividad or "").lower()
    for giro, palabras in GIROS_DENUE:
        if any(p in texto for p in palabras):
            return giro
    return None


def sql_giro(columna="actividad"):
    """`CASE` de PostgreSQL equivalente a `giro_de`, para la exportación a
    teselas: el cálculo se hace en la base, una vez por negocio."""
    ramas = []
    for giro, palabras in GIROS_DENUE:
        condicion = " OR ".join(
            f"lower({columna}) LIKE '%{p.replace(chr(39), chr(39) * 2)}%'" for p in palabras
        )
        ramas.append(f"WHEN {condicion} THEN '{giro}'")
    return "CASE " + " ".join(ramas) + " END"


# ── Correcciones de ubicación ───────────────────────────────────────────
#
# El DENUE ubica cada negocio en la dirección con la que se REGISTRÓ, que no
# siempre es donde está: la Reserva Natural El Corchito sale ~400 m al oeste,
# en el Libramiento, lejos de la reserva (reportado con captura). Aquí va el
# punto bueno, con de dónde se sacó, por `id_inegi` (estable entre cargas).
#
# Se aplica al CARGAR (`denue_carga.py`, así la recarga mensual no las
# borra y el buscador las ve) y al GENERAR las teselas (`sql_punto`, por si
# la tabla viene de una carga anterior).
CORRECCIONES_DENUE = [
    {"id_inegi": "11569335", "nombre": "RESERVA NATURAL EL CORCHITO",
     "lat": 21.2785774, "lng": -89.6442584,
     "fuente": "OpenStreetMap: mirador El Corchito, Libramiento Progreso–Chicxulub"},
]


def sql_punto(columna="punto"):
    """La columna del punto con las correcciones encima, para la exportación."""
    if not CORRECCIONES_DENUE:
        return columna
    ramas = " ".join(
        f"WHEN id_inegi = '{c['id_inegi']}' THEN ST_SetSRID(ST_MakePoint({c['lng']}, {c['lat']}), 4326)"
        for c in CORRECCIONES_DENUE)
    return f"(CASE {ramas} ELSE {columna} END)"


def aplicar_correcciones(ejecutar):
    """Mueve en la tabla los negocios de `CORRECCIONES_DENUE`. `ejecutar(sql,
    params)` es quien habla con la base (SQLAlchemy en la carga)."""
    for c in CORRECCIONES_DENUE:
        ejecutar("UPDATE gis.denue_negocio SET punto = ST_SetSRID(ST_MakePoint(:lng, :lat), 4326) "
                 "WHERE id_inegi = :id_inegi", {"lng": c["lng"], "lat": c["lat"], "id_inegi": c["id_inegi"]})
