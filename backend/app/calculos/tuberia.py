"""Elección y costo de la conducción — SIMDES.

Hasta ahora la tubería era un supuesto: 24 m de 2" con una Te, escritos
primero en `engine.py` y después en `calculos.parametro`. Servía para
calcular la fricción, pero no para decirle a nadie qué comprar ni cuánto
cuesta, que es la mitad del problema para un agricultor.

Este módulo cierra eso: elige el diámetro comercial más chico que mueva
el caudal de diseño sin pasarse de velocidad, y cotiza los metros que
haga falta con los tramos que se venden de verdad.

── El tubo se paga dos veces ───────────────────────────────────────────

La primera versión de este módulo elegía "el más chico que cumpla la
velocidad", y lo justificaba diciendo que la fricción era el 2 % de la
CDT y no valía la pena subir de diámetro. El argumento era circular: ese
2 % venía de suponer 2", que era justo el supuesto que se estaba
quitando. Al medirlo con el diámetro elegido de verdad:

    0.5 ha, escenario del estudio, 24 m de conducción
      1"     fricción 16.03 m   CDT 58.81 m
      2"     fricción  0.86 m   CDT 43.11 m

Quince metros de carga, un 37 % más de energía TODOS LOS DÍAS durante
veinte años, por ahorrarse unos cientos de pesos de tubo una vez.

Así que el criterio es el costo completo: lo que cuesta el tubo más lo
que cuesta la potencia fotovoltaica que su fricción obliga a instalar.

    costo = tramos x precio_tramo  +  kWp_extra x costo_por_kWp

Es la misma lección que el panel y la bomba: optimizar una pieza sin ver
lo que le hace a la de al lado sale caro.

── La velocidad manda ──────────────────────────────────────────────────

El límite no es "cuánta agua cabe" sino cuánta se puede mover sin
maltratar la instalación. Por encima de 1.5 m/s el golpe de ariete al
cerrar deja de ser despreciable y el desgaste sube; la literatura de
riego admite hasta 2.0 en conducción. De ahí que sea un parámetro por
escenario y no una constante:

    neutro    1.5 m/s   pide más diámetro, cuesta más tubo
    estudio   2.0 m/s   aprieta el tubo, ahorra en material

Es de los pocos supuestos donde el prudente es el que gasta.

── Los tramos son enteros ──────────────────────────────────────────────

Un tubo de PVC se vende en tramos de 6 m y un poliducto en rollos de 50
o 100. Nadie vende 24 m de tubo: vende cuatro tramos. El costo se calcula
sobre tramos completos, igual que los paneles se cuentan en piezas.
"""
from __future__ import annotations

import math

from app import data as _d

# Sin `velocidad_max_m_s` en los parámetros se usa esto. Mismo criterio
# que el resto: el código es el último respaldo, no la fuente.
VELOCIDAD_MAX_DEFECTO = _d.VELOCIDAD_MAX_DEFECTO


def caudal_admisible_m3h(diametro_interior_mm: float,
                         velocidad_max_m_s: float) -> float:
    """Lo que pasa por ese diámetro sin exceder la velocidad."""
    radio_m = float(diametro_interior_mm) / 1000.0 / 2.0
    return math.pi * radio_m ** 2 * float(velocidad_max_m_s) * 3600.0


def tramos_necesarios(longitud_m: float, longitud_tramo_m: float) -> int:
    if not longitud_tramo_m:
        return 0
    return math.ceil(float(longitud_m) / float(longitud_tramo_m))


# Lo que sirve para CONDUCIR del pozo a la parcela. Es una lista corta y
# hace falta: sin ella el selector eligió una manguera plana porque era
# la más barata por metro ($13.40 contra $46.32 del PVC de 2"), y una
# manguera plana se aplana cuando se vacía, va tendida en superficie y no
# se entierra. Cumplía el diámetro y la velocidad —lo único que la regla
# miraba— y era la respuesta equivocada.
#
# La cinta y los aspersores quedan fuera por obvio: reparten, no
# conducen. La estructura ni siquiera lleva agua.
MATERIALES_CONDUCCION = ("pvc", "pead", "poliducto")


def candidatas(tuberias: list[dict], caudal_m3h: float,
               velocidad_max_m_s: float = VELOCIDAD_MAX_DEFECTO,
               material: str | None = None,
               materiales: tuple[str, ...] = MATERIALES_CONDUCCION) -> list[dict]:
    """Las que mueven ese caudal sin pasarse de velocidad, de menor a
    mayor diámetro. Quien llame decide cuál conviene: para eso hace falta
    saber cuánta energía cuesta la fricción de cada una."""
    salida = []
    for t in tuberias:
        if not t.get("activo", True) or t.get("deleted_at"):
            continue
        if t.get("descontinuado"):
            continue
        if material and t.get("material") != material:
            continue
        if materiales and t.get("material") not in materiales:
            continue
        interior = t.get("diametro_interior_mm")
        if not interior:
            continue
        admisible = caudal_admisible_m3h(interior, velocidad_max_m_s)
        if admisible < float(caudal_m3h):
            continue
        salida.append((float(interior), admisible, t))

    # Por diámetro; en empate —dos materiales del mismo calibre— primero
    # la que tenga precio, y entre esas la más barata: una tubería sin
    # precio no se puede cotizar.
    salida.sort(key=lambda c: (
        c[0],
        c[2].get("precio_mxn") is None,
        float(c[2].get("precio_mxn") or 0),
    ))
    return salida


def cotizar(entrada: tuple, caudal_m3h: float, longitud_m: float,
            velocidad_max_m_s: float) -> dict:
    """Una candidata, con sus tramos, su costo y su velocidad real."""
    interior, admisible, elegida = entrada
    tramos = tramos_necesarios(longitud_m, elegida.get("longitud_tramo_m") or 0)
    precio = elegida.get("precio_mxn")
    costo = round(float(precio) * tramos, 2) if precio is not None else None
    velocidad_real = (float(caudal_m3h) / 3600.0) / (math.pi * (interior / 2000.0) ** 2)

    return {
        "tuberia": elegida,
        "diametro_interior_mm": interior,
        "tramos": tramos,
        "metros_comprados": round(tramos * float(elegida.get("longitud_tramo_m") or 0), 2),
        "metros_necesarios": round(float(longitud_m), 2),
        "costo_mxn": costo,
        "caudal_admisible_m3h": round(admisible, 3),
        "caudal_diseno_m3h": round(float(caudal_m3h), 3),
        # A qué velocidad va de verdad el agua con el diámetro elegido.
        # Es el número que dice si el tubo quedó holgado o justo.
        "velocidad_real_m_s": round(velocidad_real, 3),
        "velocidad_max_m_s": float(velocidad_max_m_s),
        "sin_precio": precio is None,
    }


# ─────────────────────────────────────────────────────────────
# LA DISTRIBUCIÓN DENTRO DE LA PARCELA
#
# Lo de arriba cotiza la CONDUCCIÓN: los metros que van del pozo a la
# parcela. Dentro de la parcela no había nada, y es el renglón más
# grande de los que faltaban — para cuatro mecates con cintas cada
# 0.75 m son 2 133 m de cinta.
#
# Los metros se calculan, no se capturan:
#
#     metros de cinta = superficie / separación entre cintas
#
# Es la MISMA geometría con la que se calcula la fracción mojada. El
# dato medido en campo sirve para las dos cosas: cuánta agua pide la
# parcela y cuánta cinta hay que comprar. Capturar los metros aparte
# sería dejar que los dos números se contradigan.
#
# ── La sectorización, que aparece sola ───────────────────────────────
#
# Una cinta de 3.33 L/h por metro tendida sobre 2 133 m entrega 7.1 m³/h
# si se abre entera. La bomba de esa parcela mueve 1.17 m³/h. No caben:
# hay que regar por sectores.
#
# El número de sectores no es un dato que alguien teclee — sale de
# dividir lo que la cinta pide entre lo que la bomba da. Y es de las
# cosas que más cambian la operación diaria: no es lo mismo abrir una
# llave que abrir seis a distintas horas. El informe de Valladolid lo
# menciona justamente al revés, como un alivio: al reducirse la parcela
# a 1600 m² con el equipo comprado para media hectárea, pudieron regar
# todo junto "sin necesidad de dividir el riego por sectores como se
# había planeado".
# ─────────────────────────────────────────────────────────────

# Caudal de la cinta cuando su ficha no lo dice. 1 L/h cada 30 cm es el
# formato más común en México y da 3.33 L/h por metro — el mismo que
# cita el informe de Valladolid.
CAUDAL_CINTA_DEFECTO_LPH_M = _d.CAUDAL_CINTA_DEFECTO_LPH_M


def distribucion(componentes: list[dict], area_ha: float,
                 separacion_cintas_m: float,
                 caudal_bomba_m3h: float | None = None,
                 caudal_cinta_lph_m: float = CAUDAL_CINTA_DEFECTO_LPH_M,
                 metodo_riego: str = "goteo",
                 traslape: float = _d.TRASLAPE_DEFECTO) -> dict | None:
    """Lo que hay que comprar para repartir el agua DENTRO de la parcela.

    Depende del método, y hay que decirlo porque no decirlo costó caro:
    la primera versión elegía cualquier producto de material
    `cinta_goteo` sin mirar con qué se riega, así que una propuesta de
    ASPERSIÓN venía presupuestada con 6 667 m de cinta de goteo —$9,585
    de un material que no se iba a usar, y cero de lo que sí hace falta.
    """
    if metodo_riego == "aspersion":
        return _por_aspersion(componentes, area_ha, caudal_bomba_m3h, traslape)
    if metodo_riego != "goteo":
        # Manual y microaspersión están desactivados; si vuelven, hay que
        # decidir qué compran. Devolver la cinta sería repetir el defecto.
        return None
    disponibles = [c for c in componentes
                   if c.get("material") == "cinta_goteo"
                   and c.get("activo", True) and not c.get("deleted_at")
                   and not c.get("descontinuado")]
    if not disponibles or not separacion_cintas_m or float(separacion_cintas_m) <= 0:
        return None

    area_m2 = float(area_ha) * 10_000.0
    metros = area_m2 / float(separacion_cintas_m)

    # La más barata por metro de las que hay. A diferencia de la
    # conducción aquí no hay que comparar contra energía: la cinta no
    # mete carga al sistema, va casi a presión de emisor.
    con_precio = [c for c in disponibles if c.get("precio_por_metro_mxn")]
    elegida = min(con_precio, key=lambda c: c["precio_por_metro_mxn"]) \
        if con_precio else disponibles[0]

    rollo_m = float(elegida.get("longitud_tramo_m") or 0)
    rollos = tramos_necesarios(metros, rollo_m) if rollo_m else 0
    precio = elegida.get("precio_mxn")
    costo = round(float(precio) * rollos, 2) if precio is not None else None

    # Lo que la cinta entera pediría, contra lo que la bomba da.
    caudal_cinta_m3h = metros * float(caudal_cinta_lph_m) / 1000.0
    sectores = None
    if caudal_bomba_m3h and caudal_bomba_m3h > 0:
        sectores = max(1, math.ceil(caudal_cinta_m3h / float(caudal_bomba_m3h)))

    return {
        "metodo": "goteo",
        "cinta": elegida,
        "separacion_cintas_m": round(float(separacion_cintas_m), 3),
        "metros_necesarios": round(metros, 1),
        "rollos": rollos,
        "metros_comprados": round(rollos * rollo_m, 1),
        "costo_mxn": costo,
        "sin_precio": precio is None,
        "caudal_cinta_lph_m": float(caudal_cinta_lph_m),
        # Si se abriera toda la cinta a la vez.
        "caudal_total_m3h": round(caudal_cinta_m3h, 3),
        "caudal_bomba_m3h": caudal_bomba_m3h,
        # Cuántas veces hay que abrir y cerrar para regar la parcela.
        "sectores": sectores,
    }


def _por_aspersion(componentes: list[dict], area_ha: float,
                   caudal_bomba_m3h: float | None,
                   traslape: float) -> dict | None:
    """Cuántos aspersores y en cuántos sectores.

    El marco sale del alcance del emisor y del traslape: un aspersor no
    reparte parejo —moja mucho cerca y poco en el borde— así que los
    círculos tienen que encimarse o quedan zonas secas entre ellos.

        marco = alcance x 2 x traslape
        aspersores = superficie / marco²

    La primera versión elegía el de MAYOR alcance, razonando que cada
    metro de más ahorra aspersores al cuadrado. Medido, es falso — y del
    mismo modo en que ya falló dos veces antes en este motor: optimizar
    una pieza sin mirar lo que le hace al resto.

        Truper ASP-1BR    12.2 m  ->  24 piezas  $12,300  15 sectores
        Truper ASP-3/4BR  10.8 m  ->  30 piezas  $ 9,150  11 sectores

    El de más alcance salió más caro Y con más sectores, porque un
    aspersor que llega más lejos también traga más agua, y lo que limita
    aquí no es la superficie sino el caudal de la bomba. Así que se elige
    por costo, y los sectores se reportan como consecuencia.
    """
    aspersores = [c for c in componentes
                  if c.get("material") == "aspersor"
                  and c.get("activo", True) and not c.get("deleted_at")
                  and not c.get("descontinuado") and c.get("alcance_m")]
    if not aspersores:
        return None

    area_m2 = float(area_ha) * 10_000.0

    def _evaluar(a: dict) -> tuple:
        alcance = float(a["alcance_m"])
        tr = float(a.get("traslape") or traslape)
        marco = alcance * 2.0 * tr
        piezas = math.ceil(area_m2 / (marco ** 2))
        precio = a.get("precio_mxn") or a.get("precio_referencia_mxn")
        costo = round(float(precio) * piezas, 2) if precio else None
        return piezas, costo, marco, tr, alcance

    # Los que no tienen precio no compiten: no se puede comparar contra
    # un hueco. Si NINGUNO lo tiene, gana el de más alcance, que es lo
    # único que se puede decidir sin dinero.
    con_precio = [a for a in aspersores if _evaluar(a)[1] is not None]
    if con_precio:
        elegido = min(con_precio, key=lambda a: _evaluar(a)[1])
    else:
        elegido = max(aspersores, key=lambda a: float(a["alcance_m"]))

    piezas, costo, marco_m, traslape_real, alcance = _evaluar(elegido)
    precio = elegido.get("precio_mxn") or elegido.get("precio_referencia_mxn")

    caudal_total_m3h = piezas * float(elegido.get("caudal_lph") or 0) / 1000.0
    sectores = None
    if caudal_bomba_m3h and caudal_bomba_m3h > 0:
        sectores = max(1, math.ceil(caudal_total_m3h / float(caudal_bomba_m3h)))

    return {
        "metodo": "aspersion",
        "emisor": elegido,
        "alcance_m": alcance,
        "traslape": traslape_real,
        "origen_traslape": ("emisor" if elegido.get("traslape")
                            else "escenario"),
        "marco_m": round(marco_m, 2),
        "piezas": piezas,
        "costo_mxn": costo,
        "sin_precio": precio is None,
        "caudal_emisor_lph": float(elegido.get("caudal_lph") or 0),
        "caudal_total_m3h": round(caudal_total_m3h, 3),
        "caudal_bomba_m3h": caudal_bomba_m3h,
        "sectores": sectores,
    }


def estructura(componentes: list[dict], panel: dict | None, num_paneles: int | None,
               rieles_por_fila: float = 2.0) -> dict | None:
    """Sobre qué van montados los paneles.

    El costo de montaje por módulo sirve para COMPARAR paneles entre sí,
    pero no dice dónde va montado nada — un presupuesto con paneles y sin
    estructura los deja tirados en el suelo.

    Los metros de riel salen de la geometría del módulo, no de un número
    tecleado: dos rieles horizontales por fila, cada uno tan largo como
    la fila de módulos puestos uno junto a otro.

        metros = rieles_por_fila x ancho_del_panel x num_paneles

    Se cotiza en tramos enteros, como todo lo que se vende en tramos.
    """
    if not panel or not num_paneles or not panel.get("ancho_mm"):
        return None
    perfiles = [c for c in componentes
                if c.get("material") == "estructura"
                and c.get("activo", True) and not c.get("deleted_at")
                and not c.get("descontinuado")]
    if not perfiles:
        return None

    def _precio(p):
        # El riel se publica en DÓLARES, así que `precio_mxn` viene vacío
        # y el número vive en el enlace con su moneda. `precio_referencia`
        # es el más barato de los enlaces — se usa tal cual, sin convertir
        # a un tipo de cambio que nadie ha fijado.
        return p.get("precio_mxn") or p.get("precio_referencia_mxn")

    con_precio = [p for p in perfiles if _precio(p)]
    elegido = min(con_precio, key=lambda p: float(_precio(p)) / float(
        p.get("longitud_tramo_m") or 1)) if con_precio else perfiles[0]

    ancho_m = float(panel["ancho_mm"]) / 1000.0
    metros = float(rieles_por_fila) * ancho_m * int(num_paneles)
    tramo = float(elegido.get("longitud_tramo_m") or 0)
    piezas = tramos_necesarios(metros, tramo) if tramo else 0
    precio = _precio(elegido)
    costo = round(float(precio) * piezas, 2) if precio is not None else None

    return {
        "perfil": elegido,
        "precio_tramo": float(precio) if precio is not None else None,
        "rieles_por_fila": float(rieles_por_fila),
        "ancho_panel_m": round(ancho_m, 3),
        "metros_necesarios": round(metros, 2),
        "piezas": piezas,
        "metros_comprados": round(piezas * tramo, 2),
        "costo": costo,
        # El riel se publica en dólares. Se dice, no se convierte a un
        # tipo de cambio inventado: el enlace lleva su moneda.
        "moneda": next((e.get("moneda") for e in (elegido.get("enlaces") or [])
                        if e.get("precio_mxn")), "MXN"),
        "sin_precio": precio is None,
        "area_total_m2": (round(float(panel.get("area_m2") or 0) * int(num_paneles), 2)
                          if panel.get("area_m2") else None),
        "peso_total_kg": (round(float(panel.get("peso_kg") or 0) * int(num_paneles), 1)
                          if panel.get("peso_kg") else None),
    }


def distribucion_mixta(componentes: list[dict],
                       areas_por_metodo: dict[str, float],
                       separacion_cintas_m: float,
                       caudal_bomba_m3h: float | None = None,
                       caudal_cinta_lph_m: float = CAUDAL_CINTA_DEFECTO_LPH_M,
                       traslape: float = _d.TRASLAPE_DEFECTO) -> dict | None:
    """Lo que hay que comprar cuando la parcela no se riega toda igual.

    Se cotiza CADA MÉTODO CONTRA SU PROPIA SUPERFICIE y se suma. Cotizar
    los dos contra el área total sería pagar dos veces la misma tierra:
    cinta para lo que va por aspersión y aspersores para lo que va por
    goteo.

    Los sectores SE SUMAN, no se toman al máximo, y ahí está lo importante
    de este diseño: un sector nunca mezcla método, así que cada turno pide
    solo la presión de su familia de emisores y la bomba —dimensionada a
    la mayor— la cubre sin reguladores. El costo es tiempo: regar tarda la
    suma de los turnos.

    Con un solo método devuelve exactamente lo que devolvería
    `distribucion`, para que nada cambie en el caso normal.
    """
    presentes = {k: v for k, v in (areas_por_metodo or {}).items() if v and v > 0}
    if not presentes:
        return None

    partes: dict[str, dict] = {}
    for clave, area_ha in presentes.items():
        parte = distribucion(
            componentes, area_ha=area_ha,
            separacion_cintas_m=separacion_cintas_m,
            caudal_bomba_m3h=caudal_bomba_m3h,
            caudal_cinta_lph_m=caudal_cinta_lph_m,
            metodo_riego=clave, traslape=traslape)
        if parte is not None:
            partes[clave] = parte

    if not partes:
        return None
    if len(partes) == 1:
        return next(iter(partes.values()))

    costos = [p.get("costo_mxn") for p in partes.values()]
    return {
        "metodo": "mixto",
        # Qué se compra para cada método, entero. La pantalla y el
        # documento necesitan poder desglosarlo: "300 m de cinta para el
        # frijol, 12 aspersores para el maíz" es lo que se va a comprar.
        "partes": partes,
        "metodos": sorted(partes),
        "area_por_metodo_ha": {k: presentes[k] for k in partes},
        # None si a alguna parte le falta precio: un total que suma solo
        # lo que tiene precio parece completo y no lo está.
        "costo_mxn": (round(sum(c for c in costos if c is not None), 2)
                      if all(c is not None for c in costos) else None),
        "sin_precio": any(p.get("sin_precio") for p in partes.values()),
        # La SUMA: los turnos de cada método van uno tras otro porque un
        # sector no mezcla método.
        "sectores": sum(p.get("sectores") or 1 for p in partes.values()),
        "caudal_bomba_m3h": caudal_bomba_m3h,
    }
