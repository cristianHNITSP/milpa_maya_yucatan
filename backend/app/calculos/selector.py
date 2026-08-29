"""
Motor de selección lógica de componentes — SIMDES.

Paradigma Lógico (DOC1 SCC-1019 §2.2)
=======================================
Este módulo implementa el paradigma de programación lógica directamente
en Python, sin depender de pyDatalog, para mayor transparencia académica.

FUNDAMENTOS TEÓRICOS APLICADOS
───────────────────────────────

1. CLÁUSULAS DE HORN
   Una cláusula de Horn tiene la forma:
       cabeza :- cuerpo₁, cuerpo₂, …, cuerpoₙ
   En Python se representa como `Clausula(nombre, predicado)` donde:
     - `nombre`    = cabeza (identificador de la regla)
     - `predicado` = cuerpo (función (componente, ctx) → bool)
   Un componente "satisface" una cláusula si su predicado retorna True.

2. BASE DE CONOCIMIENTO (HECHOS + REGLAS)
   Los componentes del catálogo (bombas, paneles, controladores) son los
   HECHOS de la base de conocimiento — datos concretos sin variables.
   Las listas REGLAS_BOMBA, REGLAS_PANEL y REGLAS_CONTROLADOR son las
   REGLAS declarativas que expresan restricciones de compatibilidad:
     "una bomba es compatible si está activa Y su rango FV cubre Pfv".

3. RESOLUCIÓN SLD (Selective Linear Definite)
   `_resolver()` implementa la resolución SLD:
     - Para cada candidato (hecho), intenta unificar todas las cláusulas.
     - Si todas tienen éxito (predicado = True), el candidato es solución.
     - Si alguna falla, el candidato se descarta (backtracking implícito).
   Esto es equivalente a la estrategia de resolución lineal por defecto
   de Prolog, aplicada a nuestro dominio de componentes FV.

4. POR QUÉ SIN pyDatalog
   DOC1 §5 menciona pyDatalog como librería de apoyo. Se optó por
   implementación manual porque:
     a) Mayor transparencia — el alumno demuestra comprensión del paradigma.
     b) Sin dependencias externas — pyDatalog no mantiene soporte activo.
     c) Equivalencia formal — `_resolver` realiza exactamente SLD sobre
        cláusulas de Horn representadas como predicados Python.

Flujo completo (Figura 3 DOC1):
  Ph, Pfv (contexto)
    → seleccionar_bomba(bombas, ctx)       — resuelve REGLAS_BOMBA
    → seleccionar_panel(paneles, ctx)      — resuelve REGLAS_PANEL
    → seleccionar_controlador(ctrl, ctx)   — resuelve REGLAS_CONTROLADOR
    → seleccionar_componentes()            — combina y minimiza costo total
"""
from __future__ import annotations

import math

from app import data as _d
from app.data import NUM_PANELES_MAX
from dataclasses import dataclass
from typing import Any, Callable


# ─────────────────────────────────────────────────────────────
# CLÁUSULA DE HORN — representación Python
#
# Forma lógica:  compatible(B) :- activo(B), rango_fv(B, Pfv).
# Forma Python:  Clausula("compatible", lambda b, ctx: activo(b) and rango_fv(b, ctx))
#
# `frozen=True` hace la cláusula inmutable una vez definida,
# garantizando que la base de conocimiento no cambie en runtime.
# ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Clausula:
    """
    Representación de una cláusula de Horn definida (Horn clause):

      nombre    — cabeza de la cláusula (identificador de la regla)
      predicado — cuerpo de la cláusula como función Python:
                    (componente: dict, ctx: dict) → bool
                  Retorna True si el componente satisface la regla
                  dado el contexto de diseño (Ph, Pfv, etc.).

    Al ser un dataclass frozen, es inmutable — las reglas de la base
    de conocimiento no pueden modificarse después de declararse.
    """
    nombre: str
    predicado: Callable[[dict, dict], bool]


# ─────────────────────────────────────────────────────────────
# BASE DE CONOCIMIENTO — hechos (catálogo) + reglas (cláusulas)
#
# Equivalencia Prolog → Python:
#
#   % Prolog
#   bomba_compatible(B) :- activo(B), rango_fv(B, Pfv).
#
#   # Python
#   REGLAS_BOMBA = [
#       Clausula("activo",      lambda b, _:   b["activo"]),
#       Clausula("rango_fv",    lambda b, ctx: fv_min <= ctx["pfv_kwp"] <= fv_max),
#   ]
#
# Los HECHOS son los dicts del catálogo en BD (bomba, panel, controlador).
# Las REGLAS son estas listas de Clausula — declarativas, sin procedimiento.
# ─────────────────────────────────────────────────────────────

def _carga_de(bomba: dict) -> float | None:
    """La carga máxima de la bomba, o None si no se sabe.

    `carga_max_m` es la columna buena y la que hay que llenar. Mientras
    tanto, para una SUMERGIBLE la profundidad máxima investigada es su
    carga, así que sirve. Para una de SUPERFICIE no: ahí los 7 m son el
    límite de SUCCIÓN (presión atmosférica, no depende de la marca), y una
    de superficie puede tener 30 m de carga con 7 de succión. Confundirlos
    las excluiría de todo proyecto por encima de 7 m, que son todos.
    """
    if bomba.get("carga_max_m") is not None:
        return float(bomba["carga_max_m"])
    if bomba.get("tipo_bomba") == "sumergible" and bomba.get("profundidad_max_m"):
        return float(bomba["profundidad_max_m"])
    return None


# ─────────────────────────────────────────────────────────────
# SE_CONSIGUE: una ADVERTENCIA, y nada más
#
# Esto ha ido perdiendo peso dos veces, y las dos por la misma razón: lo
# que hace falta para PROPONER un equipo son sus specs y su precio; el
# proveedor es otra cosa.
#
#   1. Empezó como cláusula de Horn: sin enlace de compra, fuera de la
#      lista de compatibles. Demasiado grueso — un producto con carga,
#      caudal y rango FV es una opción técnicamente válida aunque hoy
#      nadie lo surta, y mañana puede aparecer un distribuidor.
#
#   2. Pasó a excluirlo solo de la ELECCIÓN automática, y sigue siendo de
#      más. Lo que impide poner una cifra en el presupuesto es no tener
#      PRECIO, no no tener tienda — y de eso ya se encarga `_minimo_costo`,
#      que salta los candidatos sin `precio_mxn`. Un producto con specs y
#      precio se puede cotizar; que haya que llamar para conseguirlo es
#      información útil, no un impedimento.
#
# Así que ahora `sin_proveedor` es solo una MARCA que viaja con cada
# opción. La pantalla la enseña; el cálculo no la mira.
#
# Lo que sí sigue siendo una exclusión de verdad está en otra parte y por
# otro motivo: `descontinuado` (el fabricante ya no lo hace, así que no
# hay refacción) y `activo` (decisión nuestra de no ofrecerlo).
# ─────────────────────────────────────────────────────────────

def _se_consigue(producto: dict) -> bool:
    """¿Hay al menos una tienda viva para este producto?

    Sin la clave `enlaces` devuelve True: quien llamó no los cargó, y eso
    es falta de información, no ausencia probada de proveedor.
    """
    enlaces = producto.get("enlaces")
    if enlaces is None:
        return True
    return any(e.get("activo", True) for e in enlaces)


def _marcar_proveedor(candidatos: list[dict]) -> list[dict]:
    """Añade `sin_proveedor` a cada opción, para que la lista lo diga."""
    for c in candidatos:
        c["sin_proveedor"] = not _se_consigue(c)
    return candidatos




REGLAS_BOMBA: list[Clausula] = [
    # Regla 1 — hecho de activación: bomba_activa(B) :- activo(B).
    Clausula(
        "bomba_activa",
        lambda b, _: bool(b.get("activo", True)),
    ),
    # Regla 2 — compatibilidad FV: rango_fv(B, Pfv) :- fv_min ≤ Pfv ≤ fv_max.
    Clausula(
        "potencia_fv_en_rango",
        lambda b, ctx: (
            float(b.get("fv_min_kwp") or 0) <= ctx["pfv_kwp"]
            <= float(b.get("fv_max_kwp") or 9_999)
        ),
    ),
    # Regla 3 — alcance hidráulico real: carga_alcanza(B, CDT) :-
    #   profundidad_max_m(B) ≥ CDT.
    #
    # Contra la CARGA DINÁMICA TOTAL, no contra la profundidad del pozo.
    # Comparaba los 45 m de una bomba contra los 18 m del pozo cuando lo
    # que tiene que vencer son los 45.98 m de carga completa: pozo,
    # abatimiento, presión del emisor y pérdidas. Aprobaba bombas que no
    # llegan. Con el criterio correcto siguen quedando 13 candidatas de 26
    # para el caso de Valladolid, así que el catálogo lo aguanta.
    #
    # ANTES no existía esta regla — `seleccionar_bomba` nunca miraba la
    # profundidad del pozo (ni siquiera llegaba en el contexto), así que una
    # bomba de SUPERFICIE (límite físico real de succión ≈ 7-8 m, por
    # presión atmosférica, sin importar la marca) podía "recomendarse" para
    # un pozo de 50 m — imposible de instalar así. Una bomba sin
    # `profundidad_max_m` clasificada (dato desconocido/sin verificar) se
    # EXCLUYE en vez de asumirse compatible: recomendar equipo para una
    # profundidad que nunca se confirmó que alcance es exactamente el error
    # que esta regla existe para cerrar.
    Clausula(
        "carga_alcanza",
        lambda b, ctx: (
            _carga_de(b) is not None
            and _carga_de(b) >= ctx["carga_requerida_m"]
        ),
    ),
    # Regla 4 bis — SUCCIÓN, y solo para las de superficie.
    #
    # Una bomba de superficie no puede chupar el agua desde más abajo de
    # unos 8-9 m: se lo impide la presión atmosférica, no la marca. Es un
    # límite DISTINTO de la carga —cuánto empuja después— y confundirlos
    # lleva a los dos errores contrarios: proponer una de superficie para
    # un pozo de 40 m, o excluirlas de todo por creer que sus 7 m de
    # succión son su carga.
    #
    # Para las sumergibles no aplica: van dentro del agua, no succionan.
    #
    # Hace falta porque el catálogo SÍ tiene que traer de superficie: 158
    # de las 369 mediciones de CONAGUA están por debajo de 10 m, y para
    # esos pozos una sumergible de 100 m es sobredimensionamiento.
    Clausula(
        "succion_alcanza",
        lambda b, ctx: (
            b.get("tipo_bomba") != "superficie"
            or not ctx.get("profundidad_pozo_m")
            or (b.get("profundidad_max_m") is not None
                and float(b["profundidad_max_m"]) >= ctx["profundidad_pozo_m"])
        ),
    ),
    # Regla 4 — caudal: la bomba tiene que poder ENTREGAR el volumen del
    # día dentro de las horas de sol, que es la premisa de todo el sistema.
    #
    # NECESARIA PERO NO SUFICIENTE, y conviene tenerlo claro. El
    # `caudal_max_m3h` del catálogo es el caudal al MÍNIMO de carga, o sea
    # el máximo de la curva: la KOLOS3-47-40-4 da 46 L/min a 5 mca y 5 L/min
    # a 45 mca, nueve veces menos. Así que una bomba cuyo máximo ya está por
    # debajo de lo que hace falta seguro que no sirve —y esta regla la
    # descarta—, pero una por encima puede seguir sin servir a la carga del
    # proyecto.
    #
    # Descartar lo imposible sin afirmar que lo demás alcanza es lo honesto
    # con el dato que hay. Afirmarlo pide la curva completa del fabricante,
    # dos o tres puntos por modelo, que es el paso siguiente.
    #
    # Las que no declaran caudal pasan (hoy 20 de 26): vaciar la lista sería
    # peor que dejar pasar, y el dato se está llenando modelo por modelo.
    Clausula(
        "caudal_alcanza",
        lambda b, ctx: (
            b.get("caudal_max_m3h") is None
            or not ctx.get("caudal_requerido_m3h")
            or float(b["caudal_max_m3h"]) >= ctx["caudal_requerido_m3h"]
        ),
    ),
]



REGLAS_PANEL: list[Clausula] = [
    # Regla 1 — panel_activo(P) :- activo(P).
    Clausula(
        "panel_activo",
        lambda p, _: bool(p.get("activo", True)),
    ),
    # Regla 2 — cobertura FV con N paneles en paralelo:
    #   cubre_pfv(P, N) :- (potencia_w(P) / 1000) * N ≥ Pfv.
    Clausula(
        "potencia_cubre_pfv_con_n_paneles",
        lambda p, ctx: (
            (float(p.get("potencia_w") or 0) / 1_000.0)
            * ctx.get("num_paneles_max", NUM_PANELES_MAX)
            >= ctx["pfv_kwp"]
        ),
    ),
]




# ─────────────────────────────────────────────────────────────
# RESOLUCIÓN SLD (Selective Linear Definite)
#
# En Prolog, la resolución SLD parte de una meta (goal) y, en cada
# paso, selecciona un literal del goal y lo unifica con la cabeza de
# una cláusula de la base de conocimiento.
#
# Aquí la "meta" es: "encontrar un componente compatible con el diseño".
# La "unificación" es la evaluación del predicado de cada Clausula con
# el componente candidato (hecho) y el contexto (variables del diseño).
#
# `_resolver` implementa esto en una sola pasada (list comprehension):
#   Para cada hecho (componente) de la KB,
#     para cada cláusula de Horn en las reglas,
#       evaluar predicado(hecho, ctx).
#   Si TODAS tienen éxito → hecho es solución (unificación exitosa).
#   Si alguna falla → hecho descartado (backtracking implícito).
# ─────────────────────────────────────────────────────────────

def _resolver(
    candidatos: list[dict],
    clausulas: list[Clausula],
    contexto: dict,
) -> list[dict]:
    """
    Resolución SLD sobre la base de conocimiento.

    Dado un conjunto de hechos (candidatos) y un conjunto de reglas
    (clausulas), retorna los hechos que unifican exitosamente con todas
    las cláusulas dado el contexto (variables de diseño: Ph, Pfv).

    Complejidad: O(|candidatos| × |clausulas|) — lineal en la KB.
    """
    return [
        c for c in candidatos
        if all(cl.predicado(c, contexto) for cl in clausulas)
    ]


def _minimo_costo(candidatos: list[dict]) -> dict | None:
    """
    Criterio de optimización post-resolución: mínimo precio_mxn.

    Equivale a la estrategia de selección del "mejor" modelo en Prolog
    con predicados de comparación numérica (msort + primero).
    """
    con_precio = [c for c in candidatos if c.get("precio_mxn") is not None]
    if not con_precio:
        return candidatos[0] if candidatos else None
    return min(con_precio, key=lambda c: float(c["precio_mxn"]))


# ─────────────────────────────────────────────────────────────
# Selectores públicos — uno por tipo de componente
# ─────────────────────────────────────────────────────────────

def bombas_compatibles(bombas: list[dict], contexto: dict) -> list[dict]:
    """TODAS las bombas que cumplen los requisitos del cálculo, de la más
    barata a la más cara.

    Existe aparte de `seleccionar_bomba` por una razón que no es técnica:
    el sistema no debe señalar UN equipo como "el que hay que comprar".
    Decir "compra esta bomba" es una recomendación comercial sobre un
    producto de un tercero, con las implicaciones que eso trae si el
    equipo falla o no rinde. Lo que sí puede afirmar —y es lo que el
    cálculo respalda— es "estas bombas cumplen con lo que necesita tu
    parcela"; elegir entre ellas es del agricultor y su técnico.
    """
    compatibles = _marcar_proveedor(_resolver(bombas, REGLAS_BOMBA, contexto))
    compatibles = _sin_sobradas(compatibles, contexto)
    return sorted(compatibles, key=lambda b: float(b.get("precio_mxn") or float("inf")))


def _sin_sobradas(bombas: list[dict], contexto: dict) -> list[dict]:
    """Fuera las que cumplen por MUCHÍSIMO de más.

    Las reglas de compatibilidad solo miran si el equipo ALCANZA, así que
    una bomba de 150 m de carga y 9 m³/h "cumple" para una parcela que pide
    36.52 m y 1.88 m³/h. Y el documento la listaba, a $45,630, al lado de
    una propuesta de $21,033.

    Eso no es una alternativa. Es ruido que hace desconfiar del documento
    entero —«¿por qué me recomienda algo de 45 mil si mi sistema cuesta
    21?»— y además es mal consejo: una bomba tan sobrada trabaja lejos de
    su punto de mejor rendimiento, gasta más energía por litro (o sea, pide
    más paneles) y le cuesta arrancar en las horas flojas del día.

    Se filtra lo que se ENSEÑA, no lo que se elige: `seleccionar_bomba`
    sigue viendo la lista completa. Y si el filtro dejara la lista vacía se
    devuelve la original — quedarse sin ninguna opción es peor que enseñar
    una sobrada, y con una holgura tan amplia eso solo pasaría en un caso
    raro que no conviene romper en silencio.
    """
    carga = float(contexto.get("carga_requerida_m") or 0)
    caudal = float(contexto.get("caudal_requerido_m3h") or 0)
    if carga <= 0 and caudal <= 0:
        return bombas

    tope_carga = carga * _d.HOLGURA_MAXIMA
    tope_caudal = caudal * _d.HOLGURA_MAXIMA

    def razonable(b):
        c = b.get("carga_max_m")
        q = b.get("caudal_max_m3h")
        # Sin el dato no se descarta: la falta de una ficha no es motivo
        # para esconder un equipo que puede servir.
        if carga > 0 and c is not None and float(c) > tope_carga:
            return False
        if caudal > 0 and q is not None and float(q) > tope_caudal:
            return False
        return True

    filtradas = [b for b in bombas if razonable(b)]
    return filtradas or bombas


def seleccionar_bomba(bombas: list[dict], contexto: dict) -> dict | None:
    """La más barata de las compatibles.

    Se conserva para el cálculo de costo estimado del sistema (hay que
    poner UN número en el presupuesto), no como recomendación: la lista
    completa va en `bombas_compatibles`.
    """
    compatibles = _marcar_proveedor(_resolver(bombas, REGLAS_BOMBA, contexto))
    return _minimo_costo(compatibles)


# ─────────────────────────────────────────────────────────────
# COSTO DEL ARREGLO, NO DEL MÓDULO
#
# Durante mucho tiempo el panel propuesto fue "el de precio_mxn más
# bajo". Mientras los precios del catálogo venían de listados viejos e
# inflados el orden nunca cambiaba, así que el defecto no se veía. Al
# corregir los precios contra ficha salió a la luz:
#
#   para 2.382 kWp        módulos      con montaje
#     8 x ERDM   310 W    $14,701.60   $25,901.60
#     5 x TRINA  505 W    $15,514.95   $22,514.95   <- más barato de verdad
#     5 x JASolar 540 W   $16,455.00   $23,455.00
#
# El módulo más barato por watt daba el arreglo MÁS CARO. Ocho paneles
# chicos ahorran $813 en módulos y cuestan tres estructuras, tres juegos
# de herrajes y tres instalaciones más que cinco grandes.
#
# Así que se compara lo que el agricultor paga:
#
#     n     = ceil(Pfv / potencia_del_panel)
#     costo = n · (precio_del_panel + montaje_por_panel)
#
# `costo_montaje_por_panel_mxn` es un parámetro de `calculos.parametro`,
# editable como el resto y declarado en los supuestos. No cubre el
# sistema entero —falta inversor, cableado de corriente continua, obra
# civil— porque aquí no hace falta: lo que se compara son alternativas
# que solo se diferencian en CUÁNTOS módulos llevan, y esos otros rubros
# son casi iguales entre ellas. Es un costo marginal por módulo, no un
# presupuesto.
#
# Sin el parámetro en el contexto (llamadas viejas) vale 0 y el criterio
# vuelve a ser el de antes, para que nada existente cambie en silencio.
# ─────────────────────────────────────────────────────────────

def _paneles_necesarios(panel: dict, ctx: dict) -> int | None:
    potencia_w = float(panel.get("potencia_w") or 0)
    pfv_kwp = float(ctx.get("pfv_kwp") or 0)
    if potencia_w <= 0 or pfv_kwp <= 0:
        return None
    return math.ceil(pfv_kwp * 1_000.0 / potencia_w)


def _costo_arreglo(panel: dict, ctx: dict) -> float:
    """Lo que cuesta cubrir la potencia con ESTE panel: módulos y montaje."""
    if panel.get("precio_mxn") is None:
        return float("inf")
    n = _paneles_necesarios(panel, ctx)
    if n is None:
        return float(panel["precio_mxn"])
    montaje = float(ctx.get("costo_montaje_por_panel_mxn") or 0.0)
    return n * (float(panel["precio_mxn"]) + montaje)


def _minimo_costo_arreglo(candidatos: list[dict], ctx: dict) -> dict | None:
    con_precio = [c for c in candidatos if c.get("precio_mxn") is not None]
    if not con_precio:
        return candidatos[0] if candidatos else None
    return min(con_precio, key=lambda c: _costo_arreglo(c, ctx))


def seleccionar_panel(
    paneles: list[dict],
    contexto: dict,
    num_paneles_max: int = NUM_PANELES_MAX,
) -> dict | None:
    """Resuelve las cláusulas de panel fotovoltaico."""
    ctx = {**contexto, "num_paneles_max": num_paneles_max}
    compatibles = _marcar_proveedor(_resolver(paneles, REGLAS_PANEL, ctx))
    return _minimo_costo_arreglo(compatibles, ctx)


def paneles_compatibles(
    paneles: list[dict],
    contexto: dict,
    num_paneles_max: int = NUM_PANELES_MAX,
) -> list[dict]:
    """TODOS los paneles que cumplen — ver `bombas_compatibles` para el
    porqué de listar en vez de recomendar."""
    ctx = {**contexto, "num_paneles_max": num_paneles_max}
    compatibles = _marcar_proveedor(_resolver(paneles, REGLAS_PANEL, ctx))
    # Ordenados por lo que cuesta el ARREGLO, que es como se comparan de
    # verdad — ver `_costo_arreglo`.
    ordenados = sorted(compatibles, key=lambda p: _costo_arreglo(p, ctx))
    return _sin_desproporcionados(ordenados, lambda p: _costo_arreglo(p, ctx))


def _sin_desproporcionados(ordenados: list[dict], costo) -> list[dict]:
    """Fuera lo que cuesta un disparate comparado con lo más barato.

    Las reglas técnicas dejan pasar un panel de 465 W aunque cueste
    $45,521: cumple. Pero con él el arreglo pasa de $5,611 a $136,565
    —veinticuatro veces— y eso no es una alternativa, es una broma. De las
    que hacen desconfiar del documento entero: quien lo lee no sabe si su
    sistema cuesta 21 mil o 136 mil.

    Se compara el COSTO DEL CONJUNTO y no el precio unitario porque es lo
    que de verdad se paga: un panel caro pero muy potente puede salir a
    cuenta si hacen falta menos.

    La lista llega ya ordenada de más barato a más caro, así que el
    referente es el primero. Los que no tienen precio se conservan: sin
    dato no se puede juzgar, y esconderlos sería tratar una falta de
    información como si fuera un veredicto.
    """
    if not ordenados:
        return ordenados
    referencia = costo(ordenados[0])
    if not referencia or referencia == float("inf"):
        return ordenados
    tope = referencia * _d.HOLGURA_COSTO
    return [x for x in ordenados
            if x.get("precio_mxn") is None or costo(x) <= tope]





# ─────────────────────────────────────────────────────────────
# EL PANEL Y LA BOMBA SE ELIGEN JUNTOS
#
# El panel se elegía por lo que cuesta el arreglo, y la bomba después,
# contra el arreglo ya decidido. Parece razonable y está mal: el panel
# NO es una decisión independiente, porque su potencia decide cuántos
# módulos se montan, y eso decide qué bombas admite el sistema.
#
# El caso medido, parcela de 1600 m² de Valladolid, 0.545 kWp
# requeridos, escenario del estudio:
#
#   2 x ERDM 310 W   0.620 kWp   paneles $ 5,475   bomba $45,630   $51,105
#   2 x ERDM 400 W   0.800 kWp   paneles $ 7,843   bomba $10,437   $18,280
#   2 x TRINA 505 W  1.010 kWp   paneles $ 8,006   bomba $ 2,682   $10,688
#
# El módulo más barato daba el sistema CINCO VECES más caro. Los 2,530
# pesos de más en paneles ahorran 42,948 en la bomba, porque un arreglo
# de 1.010 kWp cabe en bombas normales y uno de 0.620 solo cabe en una
# GRUNDFOS SQF de nueve veces el caudal necesario.
#
# Así que se recorren las parejas y gana la de menor costo total. Son
# unas decenas de combinaciones: el catálogo tiene 21 paneles y 25
# bombas, y las reglas de Horn ya podaron casi todo antes de llegar aquí.
#
# Si ninguna pareja cierra —porque no hay bomba para ningún arreglo— se
# vuelve a elegir por separado, para no quedarse sin propuesta.
# ─────────────────────────────────────────────────────────────

def _mejor_pareja(
    paneles: list[dict],
    bombas: list[dict],
    contexto: dict,
    potencia_fv_kwp: float,
) -> tuple[dict | None, int | None, dict | None]:
    """(panel, num_paneles, bomba) de menor costo total del conjunto."""
    candidatos = _marcar_proveedor(_resolver(paneles, REGLAS_PANEL,
                                             {**contexto, "num_paneles_max": NUM_PANELES_MAX}))
    montaje = float(contexto.get("costo_montaje_por_panel_mxn") or 0.0)

    mejor = None
    for p in candidatos:
        if p.get("precio_mxn") is None:
            continue
        n = _paneles_necesarios(p, contexto)
        if not n:
            continue
        instalada = n * float(p["potencia_w"]) / 1_000.0
        bomba = seleccionar_bomba(bombas, {**contexto, "pfv_kwp": instalada})
        if bomba is None or bomba.get("precio_mxn") is None:
            continue
        total = n * (float(p["precio_mxn"]) + montaje) + float(bomba["precio_mxn"])
        if mejor is None or total < mejor[0]:
            mejor = (total, p, n, bomba)

    if mejor is not None:
        _, p, n, b = mejor
        return p, n, b

    # Sin ninguna pareja viable: cada uno por su lado, como antes.
    panel = seleccionar_panel(paneles, contexto)
    n = _paneles_necesarios(panel, contexto) if panel else None
    ctx = dict(contexto)
    if panel and n:
        ctx["pfv_kwp"] = n * float(panel["potencia_w"]) / 1_000.0
    return panel, n, seleccionar_bomba(bombas, ctx)



# ─────────────────────────────────────────────────────────────
# Cuando no sale propuesta, decirlo — no devolver None a secas
#
# Una parcela de 10.4 ha pide más kWp de los que caben en 16 módulos,
# así que ningún panel pasa la regla y `num_paneles` sale None. El
# número en blanco parece un error del programa; el motivo es una
# decisión de diseño (el tope de arreglo) y hay que enseñarlo con la
# cifra que lo explica, para que se pueda subir el tope a sabiendas o
# partir la parcela en dos sistemas.
# ─────────────────────────────────────────────────────────────

def _aviso_sin_arreglo(paneles: list[dict], contexto: dict) -> dict | None:
    """Explica por qué ningún panel cerró el arreglo, con números."""
    pfv = float(contexto.get("pfv_kwp") or 0)
    if pfv <= 0:
        return {"codigo": "sin_demanda",
                "mensaje": "No hay potencia que cubrir: revisa la superficie "
                           "sembrada y el método de riego."}

    tope = int(contexto.get("num_paneles_max") or NUM_PANELES_MAX)
    activos = [p for p in paneles
               if p.get("activo", True) and float(p.get("potencia_w") or 0) > 0]
    if not activos:
        return {"codigo": "catalogo_vacio",
                "mensaje": "No hay paneles activos en el catálogo."}

    mayor = max(activos, key=lambda p: float(p["potencia_w"]))
    w = float(mayor["potencia_w"])
    necesarios = math.ceil(pfv * 1_000.0 / w)
    if necesarios > tope:
        return {
            "codigo": "supera_tope_de_paneles",
            "mensaje": (
                f"Hacen falta {pfv:.2f} kWp y el arreglo está topado en {tope} "
                f"módulos. Ni con el panel más grande del catálogo "
                f"({mayor.get('marca', '')} {w:.0f} W) alcanza: pediría "
                f"{necesarios} módulos. Sube el tope o divide la parcela en "
                f"varios sistemas."),
            "kwp_requerido": round(pfv, 3),
            "num_paneles_max": tope,
            "paneles_necesarios": necesarios,
            "panel_mayor_w": w,
        }
    return {
        "codigo": "sin_panel_cotizable",
        "mensaje": ("Hay paneles que técnicamente sirven, pero ninguno con "
                    "precio para cotizar el arreglo."),
        "kwp_requerido": round(pfv, 3),
    }


# ─────────────────────────────────────────────────────────────
# Motor de selección completo (Figura 3 DOC1)
# ─────────────────────────────────────────────────────────────

def seleccionar_componentes(
    bombas: list[dict],
    paneles: list[dict],
    controladores: list[dict],
    potencia_hidraulica_w: float,
    potencia_fv_kwp: float,
    carga_requerida_m: float,
    caudal_requerido_m3h: float = 0.0,
    profundidad_pozo_m: float = 0.0,
    costo_montaje_por_panel_mxn: float = 0.0,
    conduccion: dict | None = None,
    distribucion: dict | None = None,
) -> dict:
    """
    Motor de selección lógica y comercial completo.
    """
    contexto: dict = {
        "pfv_kwp": potencia_fv_kwp,
        "potencia_hidraulica_w": potencia_hidraulica_w,
        "carga_requerida_m": carga_requerida_m,
        "caudal_requerido_m3h": caudal_requerido_m3h,
        # El nivel del agua, para la regla de succión de las de superficie.
        "profundidad_pozo_m": profundidad_pozo_m,
        # Lo que cuesta montar UN módulo más: hace que se compare el
        # arreglo completo y no el precio del módulo suelto.
        "costo_montaje_por_panel_mxn": costo_montaje_por_panel_mxn,
    }

    # ── El orden importa ──────────────────────────────────────────
    #
    # Primero el panel, luego cuántos, y HASTA ENTONCES la bomba.
    #
    # La bomba se elegía primero, contra la potencia REQUERIDA. Pero una
    # bomba no se conecta a un requerimiento: se conecta al arreglo que
    # de verdad se monta, y ese arreglo siempre es mayor, porque los
    # paneles vienen en piezas enteras.
    #
    # Medido en la parcela de 1600 m² de Valladolid:
    #
    #   potencia requerida    0.749 kWp
    #   arreglo instalado     2 x 400 W = 0.800 kWp
    #
    #   con 0.749 la KOLOS3-47-40-4 queda fuera por 51 W (su rango
    #   empieza en 0.80) y la bomba más barata que pasa es una GRUNDFOS
    #   40 SQF 5 de $45,630 — nueve veces el caudal que hace falta.
    #   con 0.800 entra la KOLOSAL: $10,437 y 2.76 m³/h.
    #
    # $35,193 de diferencia por comparar contra el número equivocado. Y
    # el síntoma era visible sin mirar el código: el sistema de 1600 m²
    # costaba casi el doble que el de media hectárea.
    # ──────────────────────────────────────────────────────────────
    # El panel y la bomba se eligen JUNTOS, no uno y luego el otro.
    # Ver `_mejor_pareja`.
    panel, num_paneles, bomba = _mejor_pareja(
        paneles, bombas, contexto, potencia_fv_kwp)

    pfv_instalada_kwp = potencia_fv_kwp
    if panel and num_paneles:
        pfv_instalada_kwp = num_paneles * float(panel["potencia_w"]) / 1_000.0
    ctx_bomba = {**contexto, "pfv_kwp": pfv_instalada_kwp,
                 "pfv_requerida_kwp": potencia_fv_kwp}

    # 1. Selección Relacional del Controlador
    controlador = None
    if bomba and bomba.get("controlador_id"):
        ref = bomba.get("controlador_id")
        for c in controladores:
            if str(c.get("id")) == str(ref) or c.get("modelo") == ref:
                controlador = c
                break

    # 3. Cálculo de Costos
    #
    # `conduccion` llega ya cotizada desde brain.py (tramos enteros por el
    # precio del tramo). Se suma aquí y no allá porque este es el único
    # lugar donde se arma el total, y dejarla fuera era exactamente el
    # problema: la propuesta enseñaba un total que no incluía la tubería
    # que ella misma acababa de elegir.
    costo_bomba = float(bomba.get("precio_mxn") or 0) if bomba else 0.0
    costo_paneles = float(panel.get("precio_mxn") or 0) * (num_paneles or 1) if panel else 0.0
    costo_controlador = float(controlador.get("precio_mxn") or 0) if controlador else 0.0
    costo_tuberia = float((conduccion or {}).get("costo_mxn") or 0.0)
    # La cinta dentro de la parcela. Era el renglón más grande de los que
    # faltaban: el presupuesto cotizaba los 24 m del pozo a la parcela y
    # nada de lo que va dentro.
    costo_distribucion = float((distribucion or {}).get("costo_mxn") or 0.0)
    # El montaje de los módulos ya se usaba para ELEGIR el panel pero no
    # se sumaba al presupuesto, así que el total mentía por lo mismo.
    costo_montaje = float(costo_montaje_por_panel_mxn or 0) * (num_paneles or 0)

    costo_total_mxn = (costo_bomba + costo_paneles + costo_controlador
                       + costo_tuberia + costo_distribucion + costo_montaje)

    # Opciones que CUMPLEN, no una recomendación. `bomba`/`panel` siguen
    # siendo la más barata de cada lista y sirven para poner un número en
    # el presupuesto; lo que se le enseña al agricultor es la lista
    # completa (ver el docstring de `bombas_compatibles`).
    opciones_bomba = bombas_compatibles(bombas, ctx_bomba)
    opciones_panel = paneles_compatibles(paneles, contexto)
    # Los controladores compatibles son los que alguna de las bombas
    # candidatas referencia — no todo el catálogo: un controlador que
    # ninguna de estas bombas usa no "cumple con el dimensionamiento".
    ids_ctrl = {str(b.get("controlador_id")) for b in opciones_bomba if b.get("controlador_id")}
    opciones_controlador = [c for c in controladores if str(c.get("id")) in ids_ctrl]

    avisos = []
    if panel is None or not num_paneles:
        aviso = _aviso_sin_arreglo(paneles, contexto)
        if aviso:
            avisos.append(aviso)
    if bomba is None:
        avisos.append({
            "codigo": "sin_bomba",
            "mensaje": (f"Ninguna bomba del catálogo cubre {carga_requerida_m:.1f} m "
                        f"de carga con {caudal_requerido_m3h:.2f} m3/h."),
        })

    return {
        # Vacío cuando todo cerró. Con contenido, dice qué faltó y por qué:
        # un `num_paneles` en blanco sin explicación parece una falla.
        "avisos": avisos,
        "bomba": bomba,
        "panel": panel,
        "num_paneles": num_paneles,
        "controlador": controlador,
        # Qué compone el total. Sin el desglose, un presupuesto que no
        # cuadra no se puede discutir.
        "costos": {
            "bomba_mxn": round(costo_bomba, 2),
            "paneles_mxn": round(costo_paneles, 2),
            "controlador_mxn": round(costo_controlador, 2),
            "tuberia_mxn": round(costo_tuberia, 2),
            # Cinta de goteo o aspersores, según el método.
            "distribucion_mxn": round(costo_distribucion, 2),
            "montaje_mxn": round(costo_montaje, 2),
            "total_mxn": round(costo_total_mxn, 2),
        },
        "opciones": {
            "bombas": opciones_bomba,
            "paneles": opciones_panel,
            "controladores": opciones_controlador,
        },
        "costo_equipos_mxn": round(costo_total_mxn, 2),
        "costo_total_mxn": round(costo_total_mxn, 2),
        "potencia_fv_kwp": potencia_fv_kwp,
        "potencia_hidraulica_w": potencia_hidraulica_w,
    }
