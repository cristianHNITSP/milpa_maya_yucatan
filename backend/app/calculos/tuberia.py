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
from app.calculos import estimacion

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
                 traslape: float = _d.TRASLAPE_DEFECTO,
                 contar_aspersores=None) -> dict | None:
    """Lo que hay que comprar para repartir el agua DENTRO de la parcela.

    Depende del método, y hay que decirlo porque no decirlo costó caro:
    la primera versión elegía cualquier producto de material
    `cinta_goteo` sin mirar con qué se riega, así que una propuesta de
    ASPERSIÓN venía presupuestada con 6 667 m de cinta de goteo —$9,585
    de un material que no se iba a usar, y cero de lo que sí hace falta.
    """
    if metodo_riego == "aspersion":
        return _por_aspersion(componentes, area_ha, caudal_bomba_m3h, traslape,
                              contar=contar_aspersores)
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

    # ── TODAS las que sirven, no la más barata ──────────────────────────
    #
    # Aquí no hay ninguna decisión de ingeniería que tomar: a diferencia de
    # la conducción, la cinta no mete carga al sistema (va casi a presión de
    # emisor), así que ninguna opción cambia el cálculo. Lo único que
    # cambiaba al elegir la más barata era a qué fabricante se señalaba.
    #
    # Los rollos SÍ dependen del producto (un rollo de 500 m y otro de 1000
    # no piden la misma cantidad), así que la cuenta va por cinta.
    cumplen = []
    for c in disponibles:
        rollo = float(c.get("longitud_tramo_m") or 0)
        piezas = tramos_necesarios(metros, rollo) if rollo else 0
        precio = c.get("precio_referencia_mxn", c.get("precio_mxn"))
        cumplen.append({
            **c,
            "piezas": piezas,
            "metros_comprados": round(piezas * rollo, 1),
            # El costo de cubrir la parcela CON ESTA cinta. Es lo que entra
            # en la estadística: comparar precios de rollo compararía
            # rollos de largos distintos.
            "costo_total_mxn": (round(float(precio) * piezas, 2)
                                if precio is not None and piezas else None),
        })
    cumplen.sort(key=lambda x: (str(x.get("marca") or "").lower(),
                               str(x.get("modelo") or "").lower()))

    # Magnitudes de referencia para el resto del cálculo (sectores, trazado).
    # Salen del rollo más común, no de un producto elegido: lo que hace falta
    # es un tamaño de rollo típico para poder hablar de "cuántos rollos", y
    # el precio ya no sale de aquí.
    rollo_m = float(disponibles[0].get("longitud_tramo_m") or 0)
    rollos = tramos_necesarios(metros, rollo_m) if rollo_m else 0

    # Lo que la cinta entera pediría, contra lo que la bomba da.
    caudal_cinta_m3h = metros * float(caudal_cinta_lph_m) / 1000.0
    sectores = None
    if caudal_bomba_m3h and caudal_bomba_m3h > 0:
        sectores = max(1, math.ceil(caudal_cinta_m3h / float(caudal_bomba_m3h)))

    costos = [c["costo_total_mxn"] for c in cumplen
              if c["costo_total_mxn"] is not None]
    costo = estimacion.mediana(costos)

    return {
        "metodo": "goteo",
        # Todas las que sirven. `cinta` (la elegida) ya no existe.
        "cumplen": cumplen,
        "separacion_cintas_m": round(float(separacion_cintas_m), 3),
        "metros_necesarios": round(metros, 1),
        "rollos": rollos,
        "metros_comprados": round(rollos * rollo_m, 1),
        # La MEDIANA de lo que costaría con cada una. Ver estimacion.py.
        "costo_mxn": costo,
        "sin_precio": not costos,
        "caudal_cinta_lph_m": float(caudal_cinta_lph_m),
        # Si se abriera toda la cinta a la vez.
        "caudal_total_m3h": round(caudal_cinta_m3h, 3),
        "caudal_bomba_m3h": caudal_bomba_m3h,
        # Cuántas veces hay que abrir y cerrar para regar la parcela.
        "sectores": sectores,
    }


_MATERIAL_POR_METODO = {"goteo": "cinta_goteo", "aspersion": "aspersor"}


def emisores_a_la_presion(componentes: list[dict],
                          presion_emisor_por_metodo: dict[str, float | None]
                          ) -> tuple[list[dict], list[dict]]:
    """Quita del catálogo los emisores que NO trabajan a la presión de diseño.

    La presión del emisor con la que se dimensiona la bomba es la MEDIANA de
    las fichas de los candidatos (brain.py::presion_emisor_del_catalogo). Un
    aspersor cuya ficha pide MÁS que eso no va a alcanzar su chorro con esa
    bomba, así que no se propone comprarlo: se aparta ANTES de repartir y de
    cotizar, y queda dicho cuál y por qué. Es la garantía de que lo que el
    plan propone trabaja con la bomba que el plan propone — sin segunda
    vuelta de cálculo.

    Un emisor SIN `presion_operacion_m` en su ficha tampoco se propone: no
    se sabe si trabaja a la presión de diseño, y "no se sabe" no es "sí".
    Se aparta con `motivo = 'sin_presion_en_ficha'` para que quede dicho
    qué producto le falta el dato — nada de dejarlo pasar en silencio.
    Puro: lo prueba test_riego_mixto.

    @returns (los que quedan, los apartados con `presion_diseno_m` y `motivo`)
    """
    metodo_de_material = {m: k for k, m in _MATERIAL_POR_METODO.items()}
    quedan, apartados = [], []
    for c in componentes:
        clave = metodo_de_material.get(c.get("material"))
        if not clave:
            quedan.append(c)          # no es un emisor
            continue
        limite = presion_emisor_por_metodo.get(clave)
        propia = c.get("presion_operacion_m")
        if propia is None:
            apartados.append({**c, "presion_diseno_m": limite, "motivo": "sin_presion_en_ficha"})
            continue
        if limite is not None and float(propia) > float(limite) + 1e-6:
            apartados.append({**c, "presion_diseno_m": float(limite), "motivo": "pide_mas_presion"})
            continue
        quedan.append(c)
    return quedan, apartados


def _aspersores_disponibles(componentes: list[dict]) -> list[dict]:
    return [c for c in componentes
            if c.get("material") == "aspersor"
            and c.get("activo", True) and not c.get("deleted_at")
            and not c.get("descontinuado") and c.get("alcance_m")]


def al_punto_alto(aspersor: dict) -> dict:
    """El mismo aspersor trabajando a la presión MÁS ALTA de su ficha.

    El catálogo calcula con el punto bajo (el de menos energía). A más
    presión la pieza llega más lejos —menos aspersores por hectárea— pero
    traga más agua y pide más bomba. Esto da la variante para comparar; el
    cálculo de siempre no la usa. Sin tabla en la ficha, devuelve el mismo.
    """
    curva = aspersor.get("curva_operacion") or []
    if not curva:
        return aspersor
    # `float`: la tabla también se puede escribir desde el admin de Flask,
    # que no pasa por la normalización de catalogo/routes.py.
    alto = max(curva, key=lambda f: float(f["presion_m"]))
    return {**aspersor, "presion_operacion_m": float(alto["presion_m"]),
            "alcance_m": float(alto["alcance_m"]), "caudal_lph": float(alto["caudal_lph"])}


def caudal_minimo_de_turno(componentes: list[dict],
                           metodos: list[str]) -> float | None:
    """El caudal por debajo del cual un turno de riego no puede funcionar.

    Un aspersor no riega con menos agua de la que pide: a menos caudal no
    llega a su presión y el chorro no alcanza. Así que la bomba tiene que
    dar, como mínimo, lo que pide UN aspersor — el de menor caudal de los
    que hay, porque con ese al menos un turno sí funciona.

    Sin esto la bomba se dimensionaba repartiendo el volumen del día en
    las horas de sol (volumen/HSP), y en una parcela chica ese número queda
    por debajo de cualquier aspersor: salían siete aspersores en diez turnos
    —más turnos que aspersores— y ninguno recibía su caudal.

    Solo aspersión. Una cinta de goteo se reparte en tramos tan cortos como
    haga falta, así que no impone un piso.
    """
    if "aspersion" not in (metodos or []):
        return None
    caudales = [float(a.get("caudal_lph") or 0) / 1000.0
                for a in _aspersores_disponibles(componentes)
                if a.get("caudal_lph")]
    return round(min(caudales), 4) if caudales else None


def laterales_que_cumplen(metros: float, componentes: list[dict],
                          caudal_m3h: float | None = None,
                          velocidad_max_m_s: float | None = None) -> dict | None:
    """La tubería de los laterales de aspersión, con los rollos o tramos que
    pide cada opción para `metros`.

    Los metros salen de `trazado.laterales_de_aspersores` —una línea por
    fila de aspersores hasta su cabezal—, la misma cuenta que dibuja el plano
    del documento.

    El DIÁMETRO sale del caudal del lateral (`caudal_m3h`: los aspersores que
    abren a la vez) contra `velocidad_max_m_s`, con los mismos materiales y
    la misma regla que la conducción (`candidatas`): el más chico que lo
    mueve y que tiene precio. Antes era cualquier poliducto, y el único con
    precio era de 1": un cañón (7.5 m³/h) iba a casi 4 m/s.

    Sin nada que sirva y tenga precio: `cumplen` vacío, y el presupuesto lo
    dice como gasto sin dato en el catálogo en vez de cotizar un tubo que no
    sirve. `None` solo sin metros.
    """
    if not metros or metros <= 0:
        return None
    if caudal_m3h and velocidad_max_m_s:
        aptas = [c for c in candidatas(componentes, caudal_m3h, velocidad_max_m_s)
                 if c[2].get("precio_referencia_mxn", c[2].get("precio_mxn")) is not None]
        diametro = aptas[0][0] if aptas else None
        disponibles = [t for d, _, t in aptas if d == diametro]
    else:
        disponibles = [c for c in componentes
                       if c.get("material") == "poliducto"
                       and c.get("activo", True) and not c.get("deleted_at")
                       and not c.get("descontinuado")]
    cumplen = []
    for c in disponibles:
        rollo = float(c.get("longitud_tramo_m") or 0)
        piezas = tramos_necesarios(metros, rollo) if rollo else 0
        precio = c.get("precio_referencia_mxn", c.get("precio_mxn"))
        cumplen.append({
            **c,
            "piezas": piezas,
            "metros_comprados": round(piezas * rollo, 1),
            "costo_total_mxn": (round(float(precio) * piezas, 2)
                                if precio is not None and piezas else None),
        })
    cumplen.sort(key=lambda x: (str(x.get("marca") or "").lower(),
                               str(x.get("modelo") or "").lower()))
    return {"cumplen": cumplen, "metros_necesarios": round(float(metros), 1),
            "caudal_lateral_m3h": round(float(caudal_m3h), 2) if caudal_m3h else None,
            "diametro_nominal_pulg": (cumplen[0].get("diametro_nominal_pulg") if cumplen else None)}


def _por_aspersion(componentes: list[dict], area_ha: float,
                   caudal_bomba_m3h: float | None,
                   traslape: float, contar=None) -> dict | None:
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
    aspersores = _aspersores_disponibles(componentes)
    if not aspersores:
        return None

    # ── Solo los que la bomba puede alimentar ───────────────────────────
    #
    # Un aspersor que pide más agua de la que da la bomba no funciona ni
    # solo en su turno. No "cumple": se aparta, y se dice cuáles para que
    # quien vea el catálogo no se pregunte por qué no sale.
    no_caben = []
    if caudal_bomba_m3h and caudal_bomba_m3h > 0:
        caben = [a for a in aspersores
                 if float(a.get("caudal_lph") or 0) / 1000.0
                 <= float(caudal_bomba_m3h) + 1e-6]
        no_caben = [a for a in aspersores if a not in caben]
        # Si ninguno cabe (quien llama no aplicó el piso de
        # `caudal_minimo_de_turno`), se conservan todos y se AVISA: sin
        # aspersores no hay propuesta, y ocultarlos sería peor.
        if caben:
            aspersores = caben
        else:
            no_caben = []
    caudal_insuficiente = bool(
        caudal_bomba_m3h and all(
            float(a.get("caudal_lph") or 0) / 1000.0 > float(caudal_bomba_m3h) + 1e-6
            for a in aspersores))

    area_m2 = float(area_ha) * 10_000.0

    def _evaluar(a: dict) -> tuple:
        alcance = float(a["alcance_m"])
        tr = float(a.get("traslape") or traslape)
        marco = alcance * 2.0 * tr
        # Sobre la geometría real si la hay (ver
        # `trazado.contador_de_aspersores`); si no, por superficie.
        piezas = (contar(marco) if contar else None) or math.ceil(area_m2 / (marco ** 2))
        precio = a.get("precio_mxn") or a.get("precio_referencia_mxn")
        costo = round(float(precio) * piezas, 2) if precio else None
        return piezas, costo, marco, tr, alcance

    # ── TODOS los que sirven, cada uno con su cuenta ────────────────────
    #
    # Un aspersor de más alcance pide menos piezas pero traga más agua, así
    # que ni el alcance ni el precio bastan para decir cuál "conviene": son
    # compromisos distintos y la decisión es del agricultor. Aquí se
    # calculan las dos cifras para cada uno y se enseñan todas.
    def _turnos(piezas: int, q_pieza: float) -> tuple[int | None, int | None]:
        """Cuántos aspersores caben abiertos a la vez, y en cuántos turnos.

        Se cuenta por PIEZAS enteras: la bomba abre aspersores completos,
        no fracciones. Antes era `ceil(caudal_total / caudal_bomba)`, que
        puede dar más turnos que aspersores hay."""
        if not caudal_bomba_m3h or caudal_bomba_m3h <= 0 or q_pieza <= 0:
            return None, None
        por_turno = max(1, math.floor(float(caudal_bomba_m3h) / q_pieza + 1e-9))
        por_turno = min(por_turno, max(1, piezas))
        return por_turno, max(1, math.ceil(piezas / por_turno))

    cumplen = []
    for a in aspersores:
        piezas, costo, marco, tr, alcance = _evaluar(a)
        q_pieza = float(a.get("caudal_lph") or 0) / 1000.0
        caudal = piezas * q_pieza
        por_turno, sectores = _turnos(piezas, q_pieza)
        cumplen.append({
            **a,
            "piezas": piezas,
            "marco_m": round(marco, 2),
            "traslape": tr,
            "costo_total_mxn": costo,
            "caudal_total_m3h": round(caudal, 3),
            "aspersores_por_turno": por_turno,
            "sectores": sectores,
        })
    cumplen.sort(key=lambda x: (str(x.get("marca") or "").lower(),
                               str(x.get("modelo") or "").lower()))

    # ── La geometría de referencia, para poder DIBUJAR ──────────────────
    #
    # El trazado del mapa necesita un marco concreto: hay que pintar
    # aspersores en algún sitio. Antes salía del emisor elegido; ahora sale
    # de la MEDIANA de los marcos de los que cumplen, que es una geometría
    # representativa y no el producto de nadie.
    #
    # El plano es indicativo, como cualquier plano previo a comprar: quien
    # monte con un aspersor de más alcance pondrá menos y más separados, y
    # eso se dice en la leyenda en vez de esconderlo.
    marcos = [c["marco_m"] for c in cumplen]
    marco_m = estimacion.mediana(marcos) or 0.0
    piezas = (((contar(marco_m) if contar else None) or math.ceil(area_m2 / (marco_m ** 2)))
              if marco_m else 0)

    # ── Y hasta dónde llega ese "aproximadamente" ───────────────────────
    #
    # La mediana sola se lee como una medida exacta, y no lo es: cada
    # aspersor del catálogo pide su propio marco según lo que alcanza, así
    # que el número de arriba es el del montón, no el de lo que se vaya a
    # comprar. Guardar el rango deja decirlo en vez de aparentar precisión
    # que no hay ("uno cada 12 m", cuando según el aspersor son 10 o 14).
    #
    # Solo cuando hay más de uno: con un único aspersor que cumple, el
    # marco es EL suyo y un rango sobraría.
    marco_min = round(min(marcos), 2) if len(marcos) > 1 else None
    marco_max = round(max(marcos), 2) if len(marcos) > 1 else None
    if marco_min == marco_max:
        # Varios aspersores que coinciden en marco: tampoco hay rango.
        marco_min = marco_max = None
    alcance = round(estimacion.mediana([float(a["alcance_m"])
                                        for a in aspersores]) or 0.0, 2)
    traslape_real = estimacion.mediana([c["traslape"] for c in cumplen]) or traslape

    caudal_total_m3h = estimacion.mediana(
        [c["caudal_total_m3h"] for c in cumplen]) or 0.0
    # Los turnos del plano salen de los de cada aspersor que cumple, no de
    # dividir caudales de una mediana: así nunca hay más turnos que piezas.
    sectores_de = [c["sectores"] for c in cumplen if c.get("sectores")]
    sectores = (min(max(1, math.ceil(estimacion.mediana(sectores_de))), max(1, piezas))
                if sectores_de else None)
    por_turno_de = [c["aspersores_por_turno"] for c in cumplen
                    if c.get("aspersores_por_turno")]
    aspersores_por_turno = (max(1, math.floor(estimacion.mediana(por_turno_de)))
                            if por_turno_de else None)

    costos = [c["costo_total_mxn"] for c in cumplen
              if c["costo_total_mxn"] is not None]

    return {
        "metodo": "aspersion",
        # Todos los que sirven. `emisor` (el elegido) ya no existe.
        "cumplen": cumplen,
        "alcance_m": alcance,
        "traslape": traslape_real,
        "origen_traslape": "mediana",
        "marco_m": round(marco_m, 2),
        # Hasta dónde se mueve según con qué aspersor se monte. `None`
        # cuando no hay rango que enseñar (ver arriba).
        "marco_min_m": marco_min,
        "marco_max_m": marco_max,
        "piezas": piezas,
        # MEDIANA de lo que costaría con cada uno. Ver estimacion.py.
        "costo_mxn": estimacion.mediana(costos),
        "sin_precio": not costos,
        "caudal_total_m3h": round(caudal_total_m3h, 3),
        "caudal_bomba_m3h": caudal_bomba_m3h,
        "sectores": sectores,
        "aspersores_por_turno": aspersores_por_turno,
        # Los que piden más agua de la que da la bomba, apartados.
        "no_caben": [{"marca": a.get("marca"), "modelo": a.get("modelo"),
                      "caudal_lph": a.get("caudal_lph")} for a in no_caben],
        "caudal_insuficiente": caudal_insuficiente,
    }


def estructura(componentes: list[dict], paneles_que_cumplen: list[dict] | None,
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

    ── Sin panel elegido ───────────────────────────────────────────────

    Antes recibía UN panel y UN número de módulos. Ya no hay panel
    elegido, y los metros de riel dependen del ancho del módulo: cinco
    paneles de 505 W ocupan menos riel que ocho de 310 W aunque den la
    misma potencia.

    Así que los metros salen de la MEDIANA del riel que pediría cada panel
    que cumple. Es una medida representativa del arreglo, no la de ningún
    módulo concreto, y es honesta: quien monte con módulos grandes usará
    algo menos de riel, y con chicos algo más.
    """
    paneles_que_cumplen = [p for p in (paneles_que_cumplen or [])
                           if p.get("ancho_mm") and p.get("piezas")]
    if not paneles_que_cumplen:
        return None
    perfiles = [c for c in componentes
                if c.get("material") == "estructura"
                and c.get("activo", True) and not c.get("deleted_at")
                and not c.get("descontinuado")]
    if not perfiles:
        return None

    def _precio(p):
        # `precio_referencia_mxn` PRIMERO, y no `precio_mxn`.
        #
        # Los dos deberían valer lo mismo —el de referencia es el más
        # barato de los enlaces, y la columna del producto es un derivado
        # de eso—, pero solo el de referencia descarta los enlaces que no
        # constan en pesos (`enlace_en_pesos`, catalogo/models.py). El riel
        # Aluminex se publica en DÓLARES: mientras su columna estuvo vacía
        # este `or` caía sola en el de referencia y salía $1,497; en cuanto
        # la rutina de precios la rellenó con los 36 sin convertir, la
        # estructura de montaje empezó a costar $36.
        #
        # Se prefiere el que aplica la guarda, no el que llega antes.
        return p.get("precio_referencia_mxn") or p.get("precio_mxn")

    metros_por_panel = [
        float(rieles_por_fila) * (float(p["ancho_mm"]) / 1000.0) * int(p["piezas"])
        for p in paneles_que_cumplen
    ]
    metros = estimacion.mediana(metros_por_panel) or 0.0
    ancho_m = estimacion.mediana(
        [float(p["ancho_mm"]) / 1000.0 for p in paneles_que_cumplen]) or 0.0

    cumplen = []
    for perfil in perfiles:
        tramo = float(perfil.get("longitud_tramo_m") or 0)
        piezas = tramos_necesarios(metros, tramo) if tramo else 0
        precio = _precio(perfil)
        cumplen.append({
            **perfil,
            "piezas": piezas,
            "metros_comprados": round(piezas * tramo, 2),
            "costo_total_mxn": (round(float(precio) * piezas, 2)
                                if precio is not None and piezas else None),
            # El riel se publica en dólares. Se dice, no se convierte a un
            # tipo de cambio inventado: el enlace lleva su moneda.
            "moneda": next((e.get("moneda") for e in (perfil.get("enlaces") or [])
                            if e.get("precio_mxn")), "MXN"),
        })
    cumplen.sort(key=lambda x: (str(x.get("marca") or "").lower(),
                               str(x.get("modelo") or "").lower()))

    costos = [c["costo_total_mxn"] for c in cumplen
              if c["costo_total_mxn"] is not None]

    return {
        "cumplen": cumplen,
        "rieles_por_fila": float(rieles_por_fila),
        "ancho_panel_m": round(ancho_m, 3),
        "metros_necesarios": round(metros, 2),
        "origen_metros": "mediana de los paneles que cumplen",
        "costo": estimacion.mediana(costos),
        "sin_precio": not costos,
    }


def distribucion_mixta(componentes: list[dict],
                       areas_por_metodo: dict[str, float],
                       separacion_cintas_m: float,
                       caudal_bomba_m3h: float | None = None,
                       caudal_cinta_lph_m: float = CAUDAL_CINTA_DEFECTO_LPH_M,
                       traslape: float = _d.TRASLAPE_DEFECTO,
                       separaciones_por_metodo: dict[str, float] | None = None,
                       contar_aspersores=None) -> dict | None:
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

    `separaciones_por_metodo`: la separación de CADA método, cuando algún
    cultivo la trae medida (ver `reparto.separaciones_por_metodo`) — sin
    esto, un cultivo con la cinta medida a mano cotizaba con el número de
    toda la parcela (o el de respaldo), como si nadie la hubiera medido.
    Para el método que no aparece ahí, se usa `separacion_cintas_m` de
    siempre.
    """
    presentes = {k: v for k, v in (areas_por_metodo or {}).items() if v and v > 0}
    if not presentes:
        return None

    separaciones = separaciones_por_metodo or {}
    partes: dict[str, dict] = {}
    for clave, area_ha in presentes.items():
        parte = distribucion(
            componentes, area_ha=area_ha,
            separacion_cintas_m=separaciones.get(clave, separacion_cintas_m),
            caudal_bomba_m3h=caudal_bomba_m3h,
            caudal_cinta_lph_m=caudal_cinta_lph_m,
            metodo_riego=clave, traslape=traslape,
            contar_aspersores=contar_aspersores)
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
