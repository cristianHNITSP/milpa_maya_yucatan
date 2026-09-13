"""Cuánto se puede creer cada número, dicho en el propio número.

«ET₀ = 6.09 mm/día» y «agua = 34.61 m³/día» se leen con la misma
autoridad, y no la tienen: el primero sale de un reanálisis contrastado
contra otro y contra un anemómetro; el segundo depende además de un ancho
de banda húmeda que nadie ha medido y cuya fuente citada no comprueba.

Este módulo no calcula incertidumbre estadística —no hay con qué— sino
que traduce el ORIGEN de cada dato, que el motor ya rastrea, a una banda.
Es una escala de confianza declarada, no un intervalo de confianza.

── De dónde salen los porcentajes ──────────────────────────────────────

Cada uno está anclado a algo medido en este proyecto, no elegido a ojo:

  · ET₀, ±5 %. Medido: la desviación media contra ERA5 sobre 43
    municipios y 10 años es −1.4 %, con σ de 3.0 % entre municipios; y la
    dispersión dentro de la familia ECMWF (ERA5, IFS, conjunto) es de
    2.5 %. Cinco puntos cubre las dos cosas con holgura.

  · Geometría MEDIDA con cinta métrica, ±10 %. Es el error de medir un
    ancho de banda húmeda a ojo en el campo, no el de la cinta.

  · Geometría ESTIMADA del catálogo, ±35 %. Es la duda sobre el ancho de
    banda húmeda del suelo. Contrastado después contra la Tabla 7-14 del
    USDA-NRCS, el catálogo acierta dentro del 3 % en dos de sus tres
    clases (arenoso 45 cm contra 46, arcilloso 110 contra 107) y se queda
    un 18 % por debajo en el franco, por una razón física identificada:
    la tabla es para un emisor de 3.785 L/h y la cinta entrega ~1 L/h por
    gotero. Se mantiene el 35 % porque cubre ese 18 % con holgura, y
    porque la clase intermedia es la más común.

  · Valor de RESPALDO, ±50 %. Cuando ni se midió ni se estimó de nada de
    la parcela, la banda tiene que ser lo bastante ancha para que nadie
    la confunda con un cálculo.

── Por qué las bandas se COMPONEN en cuadratura ────────────────────────

Sumarlas linealmente supondría que todos los errores se equivocan en la
misma dirección a la vez, que es pesimista hasta lo inútil: con tres
fuentes de ±30 % daría ±90 %. En cuadratura (√Σ) supone que son
independientes, que es lo razonable aquí — el ancho de banda del suelo y
el sesgo del reanálisis no tienen ninguna razón para conspirar.

Lo que NO se hace: usar la banda para cambiar un número. Se publica al
lado. Un cálculo que se corrige a sí mismo con su propia incertidumbre
deja de ser auditable.
"""

import math

# Los orígenes que el motor ya rastrea, con su banda relativa.
BANDA_POR_ORIGEN: dict[str, float] = {
    "medida": 0.10,
    "medido": 0.10,
    "marcado": 0.10,      # calculado de la geometría dibujada
    "estimada": 0.35,
    "estimado": 0.35,
    "interpolado": 0.20,  # de estaciones cercanas, no de esta parcela
    "preset": 0.25,       # lo eligió una persona, de una lista
    "catalogo": 0.30,
    "sin_dato": 0.50,
    "respaldo": 0.50,
    "parametro": 0.15,
}

# La ET0, que ya no depende del origen sino de la física. Ver arriba.
BANDA_ET0: float = 0.05

# ── La lluvia ───────────────────────────────────────────────────────────
#
# Medida contra pluviómetros reales de GHCN-Daily, 2015-2024, día contra
# día (ver `services/lluvia_observada.py`):
#
#   tierra adentro   Mérida −4.2 %, Valladolid −3.8 %, F.C.Puerto −5.6 %,
#                    Campeche +9.5 %      → mediana −3.8 %
#   en la costa      Progreso +62.1 %, y El Palmar +43 % contra la torre
#
# La celda de satélite mezcla mar y tierra en el litoral, y ahí el dato no
# se sostiene. Se separan las dos bandas en vez de promediarlas: cobrarle
# a los municipios de interior la duda de la costa sería castigar a la
# mayoría por el problema de unos pocos.
BANDA_LLUVIA: float = 0.10
BANDA_LLUVIA_COSTA: float = 0.60

# ── Cuánto de la duda del riego llega al RESULTADO ──────────────────────
#
# Esto estaba mal y hay que decirlo: la banda de la fracción mojada se
# publicaba en bruto, como si un 35 % de duda en el ancho de banda fuera
# un 35 % de duda en el agua. No lo es, y desde la corrección de la
# versión 8 del método lo es mucho menos.
#
# Desde entonces la fracción mojada solo corrige la etapa INICIAL y el
# desarrollo (FAO-56 ec. 60), no la etapa media — que es donde suele caer
# el mes crítico, con el dosel ya cerrado. Medido sobre la parcela de
# referencia, bajando el ancho de banda de 0.75 a 0.30 m (un error del
# 60 %):
#
#     siembra de febrero, mes crítico abril     −2.9 %
#     siembra de marzo,   mes crítico mayo      −2.1 %
#     siembra de junio,   mes crítico agosto    −6.8 %
#     sin fecha de siembra (Kc fijo)             0.0 %
#
# El peor caso traslada 6.8 puntos de agua por cada 60 de ancho. Publicar
# el 35 % en bruto prometía cinco veces más incertidumbre de la que hay, y
# una banda inflada es tan poco informativa como una optimista: deja de
# distinguir una propuesta medida de una supuesta.
TRASPASO_MOJADA: float = 0.068 / 0.60

# Nada se publica con menos de esto: implicaría una precisión que ni la
# mejor de nuestras entradas tiene.
BANDA_MINIMA: float = 0.05


def banda_de(origen: str | None) -> float:
    """Cuánto vale la incertidumbre de un dato por su origen."""
    if not origen:
        return BANDA_POR_ORIGEN["sin_dato"]
    return BANDA_POR_ORIGEN.get(str(origen), BANDA_POR_ORIGEN["sin_dato"])


def componer(*bandas: float) -> float:
    """Compone bandas independientes en cuadratura, con su piso."""
    utiles = [b for b in bandas if b]
    if not utiles:
        return BANDA_MINIMA
    return max(BANDA_MINIMA, math.sqrt(sum(b * b for b in utiles)))


def banda_de_la_lluvia(altitud_m: float | None) -> float:
    """La de la precipitación, que depende de si el municipio es costero.

    No es la banda del dato en bruto: es lo que ese error puede mover en
    el resultado. La lluvia se RESTA de la demanda, y en el mes crítico
    —abril, seco— apenas participa: medido sobre la parcela de referencia,
    bajar la lluvia un 40 % sube el agua entre 4.0 % y 7.7 %. Así que un
    60 % de duda en la lluvia costera vale bastante menos que un 60 % en
    el resultado, y se declara aquí para que la composición lo recoja sin
    exagerarlo.

    Sin altitud —las filas anteriores a que la ingesta la guardara— se
    supone interior, que es lo que son 96 de los 106 municipios.
    """
    from app.services.lluvia_observada import ALTITUD_COSTERA_M

    if altitud_m is not None and altitud_m < ALTITUD_COSTERA_M:
        return BANDA_LLUVIA_COSTA
    return BANDA_LLUVIA


def banda_del_agua(origen_fraccion_mojada: str | None,
                   tipo_riego: str | None,
                   altitud_m: float | None = None) -> float:
    """La del volumen de agua: la ET₀, la lluvia y la geometría del riego.

    En aspersión la geometría no participa —se moja todo, no hay fracción
    que estimar— así que no entra. Cobrarle a la aspersión la
    incertidumbre de un dato que no usa sería castigarla por la duda de
    otro.

    La lluvia entra SIEMPRE, con el peso que de verdad tiene: su
    contribución se escala por lo que mueve en el resultado (medido: un
    40 % de error en la lluvia son 4-8 % en el agua), no por su error
    directo.
    """
    # Cuánto del error de la lluvia llega al resultado. Medido sobre la
    # parcela de referencia: −40 % de lluvia → +4.0 % de agua en el
    # escenario prudente y +7.7 % en el optimista. Se toma el peor.
    TRASPASO_LLUVIA = 0.077 / 0.40

    partes = [BANDA_ET0, banda_de_la_lluvia(altitud_m) * TRASPASO_LLUVIA]
    if tipo_riego == "goteo":
        partes.append(banda_de(origen_fraccion_mojada) * TRASPASO_MOJADA)
    return componer(*partes)


def rango(valor: float | None, banda: float) -> dict | None:
    """`{'min', 'max', 'banda_pct'}` alrededor de un valor, o `None`."""
    if valor is None:
        return None
    return {
        "min": round(valor * (1 - banda), 3),
        "max": round(valor * (1 + banda), 3),
        "banda_pct": round(banda * 100, 1),
    }
