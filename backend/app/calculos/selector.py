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

Flujo completo:
  Ph, Pfv, CDT, caudal (requisitos del cálculo)
    → paneles_compatibles(paneles, ctx)    — resuelve REGLAS_PANEL
    → bombas_compatibles(bombas, ctx)      — resuelve REGLAS_BOMBA contra
                                             los arreglos que dan esos paneles
    → equipo_que_cumple()                  — junta las siete categorías y
                                             estima el costo con la mediana

5. LO QUE ESTE MÓDULO YA NO HACE
   Hasta agosto de 2026 este módulo SELECCIONABA: recorría las parejas
   panel/bomba y se quedaba con la de menor costo total. Ese equipo se
   guardaba en la base, se marcaba en el documento y su precio era el
   presupuesto.

   Se quitó por una razón que no es técnica. SIMDES es una plataforma
   pública, y señalar el producto de un particular como "el que hay que
   comprar" es promoción comercial desde el Estado: choca con el principio
   de imparcialidad del artículo 134 constitucional y con la Ley General de
   Comunicación Social. Si además el dato del proveedor está mal y alguien
   compra con él, entra la Ley Federal de Responsabilidad Patrimonial del
   Estado, que es objetiva y directa y donde la carga de la prueba la lleva
   el Estado.

   Lo que el cálculo sí puede afirmar es: estos son los requisitos, y estos
   productos del catálogo los cumplen. La resolución SLD de arriba no
   cambió ni una línea; lo que se fue es el `min(...)` del final.
"""
from __future__ import annotations

import math

from app import data as _d
from app.calculos import estimacion
from app.catalogo.campos import CAMPOS_DEL_MOTOR
from app.scraping.diccionario import campo_de
from app.calculos.electrico import rango_voltaje_de, series_compatibles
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


# ─────────────────────────────────────────────────────────────
# Selectores públicos — uno por tipo de componente
# ─────────────────────────────────────────────────────────────

def bombas_compatibles(bombas: list[dict], contexto: dict) -> list[dict]:
    """TODAS las bombas que cumplen los requisitos del cálculo, de la más
    barata a la más cara.

    El sistema no señala UN equipo como "el que hay que comprar". Decir
    "compra esta bomba" es promover comercialmente el producto de un
    particular, y desde una plataforma pública choca con el principio de
    imparcialidad del artículo 134 constitucional. Lo que sí puede afirmar
    el cálculo es "estas bombas cumplen con lo que necesita tu parcela";
    elegir entre ellas es del agricultor y su técnico.

    ── Y el arreglo, sin elegir panel ──────────────────────────────────

    La regla de rango FV compara contra los kWp INSTALADOS, que dependen de
    qué panel se monte: con módulos de 550 W el arreglo da 0.55 kWp y con
    los de 250 W da 0.50, y una bomba puede admitir uno y no el otro. Antes
    se resolvía eligiendo el panel primero y preguntando por ese; ahora no
    hay panel elegido.

    Se resuelve con un predicado que no elige nada: una bomba cumple si
    EXISTE al menos un arreglo posible —de los paneles que ya cumplen— cuya
    potencia instalada cae en su rango. Es objetivo, se puede auditar, y no
    privilegia ningún módulo. `arreglos_kwp` en el contexto son esas
    potencias; sin ellas se usa la requerida, como antes.
    """
    arreglos = contexto.get("arreglos_kwp") or [contexto.get("pfv_kwp")]
    compatibles = []
    for b in bombas:
        for kwp in arreglos:
            if kwp is None:
                continue
            if all(cl.predicado(b, {**contexto, "pfv_kwp": kwp})
                   for cl in REGLAS_BOMBA):
                compatibles.append(b)
                break
    compatibles = _marcar_proveedor(compatibles)
    compatibles = _sin_sobradas(compatibles, contexto)
    return _orden_neutro(compatibles)


_NOMBRE_REGLA_BOMBA = {
    "bomba_activa": "no está activa",
    "potencia_fv_en_rango": "su rango de arreglo FV no cubre los kWp del sistema",
    "carga_alcanza": "no levanta la carga",
    "succion_alcanza": "es de superficie y no succiona desde esa profundidad",
    "caudal_alcanza": "no da el caudal",
}


def diagnostico_sin_bomba(bombas: list[dict], contexto: dict) -> dict:
    """POR QUÉ ninguna bomba cumple, con la regla que tumbó a las que más
    cerca estuvieron. Reportado en producción (proyecto 4, 0.64 ha por
    aspersión, CDT 55.6 m, 6.85 m³/h, 5.73 kWp): el aviso decía "ninguna
    bomba cubre 55.6 m con 6.85 m³/h" y era mentira a medias — tres bombas
    SÍ cubren carga y caudal (EVANS SD4100ME300G3, HYUNDAI HYWP3020,
    GRUNDFOS 40 SQF 5); lo que las tumbó fue `potencia_fv_en_rango`: el
    sistema pide 5.7 kWp y su arreglo máximo es 2.5/5.0/2.5. O sea: hace
    falta una bomba MÁS GRANDE de las que hay en el catálogo, no otra
    hidráulica. El agricultor y quien mantiene el catálogo tienen que leer
    eso, no una frase genérica.

    Devuelve el aviso `sin_bomba` con `motivo_dominante`, `candidatas` (las
    que fallan UNA sola regla, con cuál) y `necesita` (lo que el sistema
    pide, en sus tres números)."""
    arreglos = [k for k in (contexto.get("arreglos_kwp") or [contexto.get("pfv_kwp")]) if k is not None]
    carga = float(contexto.get("carga_requerida_m") or 0)
    caudal = float(contexto.get("caudal_requerido_m3h") or 0)
    pfv = float(contexto.get("pfv_kwp") or 0)
    candidatas = []
    for b in bombas:
        if not b.get("activo", True):
            continue
        # La regla que falla con el arreglo que MEJOR le va (el más cercano a
        # su rango): así una bomba no aparece como "fuera de rango FV" por
        # el arreglo equivocado.
        mejor = None
        for kwp in arreglos:
            fallan = [cl.nombre for cl in REGLAS_BOMBA if not cl.predicado(b, {**contexto, "pfv_kwp": kwp})]
            if mejor is None or len(fallan) < len(mejor):
                mejor = fallan
        if mejor and len(mejor) == 1:
            candidatas.append({
                "marca": b.get("marca"), "modelo": b.get("modelo"),
                "regla": mejor[0], "motivo": _NOMBRE_REGLA_BOMBA.get(mejor[0], mejor[0]),
                "carga_max_m": b.get("carga_max_m"), "caudal_max_m3h": b.get("caudal_max_m3h"),
                "fv_min_kwp": b.get("fv_min_kwp"), "fv_max_kwp": b.get("fv_max_kwp"),
            })
    dominante = None
    if candidatas:
        conteo = {}
        for c in candidatas:
            conteo[c["regla"]] = conteo.get(c["regla"], 0) + 1
        dominante = max(conteo, key=conteo.get)
    necesita = {"carga_m": round(carga, 1), "caudal_m3h": round(caudal, 2), "kwp": round(pfv, 2)}
    if dominante == "potencia_fv_en_rango":
        por_fv = [c for c in candidatas if c["regla"] == "potencia_fv_en_rango"]
        mayor = max((float(c.get("fv_max_kwp") or 0) for c in por_fv), default=0)
        mensaje = (f"El sistema pide {pfv:.1f} kWp de arreglo, {carga:.1f} m de carga y {caudal:.2f} m³/h. "
                   f"Hay bombas que dan la carga y el caudal "
                   f"({', '.join(f'{c["marca"]} {c["modelo"]}' for c in por_fv[:3])}) pero ninguna admite "
                   f"un arreglo tan grande: la mayor llega a {mayor:.1f} kWp. Hace falta una bomba de más "
                   f"potencia en el catálogo, o reducir la demanda (menos superficie por pozo, otro método de riego).")
    elif dominante == "carga_alcanza":
        mensaje = (f"Ninguna bomba del catálogo levanta {carga:.1f} m de carga con {caudal:.2f} m³/h: las que dan "
                   f"el caudal se quedan cortas de carga. Hace falta una bomba de más carga, o bajar la presión "
                   f"del riego / la longitud de la tubería.")
    elif dominante == "caudal_alcanza":
        mensaje = (f"Ninguna bomba del catálogo da {caudal:.2f} m³/h a {carga:.1f} m: las que levantan la carga "
                   f"no dan el caudal. Hace falta una bomba de más caudal, o más horas de riego.")
    else:
        mensaje = (f"Ninguna bomba del catálogo cubre {carga:.1f} m de carga con {caudal:.2f} m³/h "
                   f"y {pfv:.1f} kWp de arreglo.")
    return {"codigo": "sin_bomba", "mensaje": mensaje, "motivo_dominante": dominante,
            "necesita": necesita, "candidatas": candidatas[:5]}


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

    Este filtro SE QUEDA aunque el de precio se haya ido, y la diferencia
    importa: es un criterio TÉCNICO, publicado y aplicado igual a todos
    (`HOLGURA_MAXIMA` en app/data/riego.py), no una exclusión por caro. Se
    publica como parte del requisito —"carga entre 36.2 y 90.5 m"— para que
    cualquiera pueda comprobar por qué su producto entró o no.

    Si el filtro dejara la lista vacía se devuelve la original: quedarse sin
    ninguna opción es peor que enseñar una sobrada, y con una holgura tan
    amplia eso solo pasaría en un caso raro que no conviene romper en
    silencio.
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


def _orden_neutro(productos: list[dict]) -> list[dict]:
    """Alfabético por marca y modelo.

    Ordenar por precio ya es poner uno primero, y el primero de una lista se
    lee como el elegido aunque nadie lo diga. El orden alfabético no dice
    nada de nadie: es el criterio que usan los catálogos públicos justamente
    porque no favorece a ningún proveedor.
    """
    return sorted(productos, key=lambda x: (str(x.get("marca") or "").lower(),
                                            str(x.get("modelo") or "").lower()))


def paneles_compatibles(
    paneles: list[dict],
    contexto: dict,
    num_paneles_max: int = NUM_PANELES_MAX,
) -> list[dict]:
    """TODOS los paneles que cumplen, con cuántas piezas pediría cada uno.

    `piezas` va DENTRO de cada panel y no como un número suelto de la
    propuesta porque no existe un número único: para 0.49 kWp, un módulo de
    550 W pide una pieza y uno de 250 W pide dos. Decir "necesitas 2 paneles"
    obliga a haber elegido uno, que es justo lo que ya no se hace.

    Aquí se quitó un filtro que descartaba los que costaban más de
    `HOLGURA_COSTO` veces el más barato. Tenía su motivo —un panel de $45,521
    llevaba el arreglo de $5,611 a $136,565, y eso hacía desconfiar del
    documento entero— pero era una exclusión POR PRECIO, y excluir del
    catálogo público de un programa de gobierno a un fabricante por caro es
    exactamente el trato desigual que hay que evitar. Ya no hace falta: el
    costo estimado sale de la mediana (ver `estimacion.py`), y a la mediana
    un producto caro no la mueve. El problema que el filtro tapaba lo
    resuelve ahora la estadística, y de paso lo dice en vez de esconderlo.
    """
    ctx = {**contexto, "num_paneles_max": num_paneles_max}
    compatibles = _marcar_proveedor(_resolver(paneles, REGLAS_PANEL, ctx))
    montaje = float(ctx.get("costo_montaje_por_panel_mxn") or 0.0)
    for p in compatibles:
        n = _paneles_necesarios(p, ctx)
        p["piezas"] = n
        p["kwp_instalado"] = (round(n * float(p.get("potencia_w") or 0) / 1_000.0, 3)
                              if n else None)
        # Lo que cuesta cubrir la potencia CON ESTE panel, montaje incluido.
        # Es lo que entra en la estadística de la categoría: comparar precios
        # de módulo suelto compararía cosas distintas, porque hacen falta
        # números distintos de cada uno.
        precio = p.get("precio_referencia_mxn", p.get("precio_mxn"))
        p["costo_arreglo_mxn"] = (round(n * (float(precio) + montaje), 2)
                                  if n and precio is not None else None)
    return _orden_neutro(compatibles)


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
# Datos estimados por el asistente (contrato C5)
# ─────────────────────────────────────────────────────────────

_TIPO_DE_CATEGORIA = {"bombas": "bomba", "paneles": "panel_solar", "controladores": "controlador"}
_NOMBRE_DE_TIPO = {"bomba": "Bomba", "panel_solar": "Panel", "controlador": "Controlador",
                   "tuberia": "Tubería"}
# Campos que el diccionario del bot no describe (o que describe con otro nombre).
_ETIQUETA_CAMPO = {
    "voltaje_entrada_v": "el rango de voltaje de entrada",
    "fv_min_kwp": "la potencia solar mínima", "fv_max_kwp": "la potencia solar máxima",
    "area_m2": "el área", "alimentacion": "la alimentación", "tipo_motor": "el tipo de motor",
    "diametro_interior_mm": "el diámetro interior",
}


def _etiqueta_campo(tipo: str, campo: str) -> str:
    if campo in _ETIQUETA_CAMPO:
        return _ETIQUETA_CAMPO[campo]
    d = campo_de(tipo, campo)
    return ("el valor de " + d["nombre"].lower()) if d else campo.replace("_", " ")


def _avisos_datos_estimados(cumplen: dict) -> list[dict]:
    """Un aviso por producto que quedó en las opciones con datos estimados."""
    avisos, vistos = [], set()
    for categoria, productos in cumplen.items():
        tipo = _TIPO_DE_CATEGORIA.get(categoria, "tuberia")
        for p in productos or []:
            est = p.get("estimados") or {}
            if not est or (tipo, p.get("id")) in vistos:
                continue
            vistos.add((tipo, p.get("id")))
            partes = [f"{_etiqueta_campo(tipo, c)} ({e.get('metodo') or 'sin método'})"
                      for c, e in est.items()]
            nombre = " ".join(x for x in (_NOMBRE_DE_TIPO[tipo], p.get("marca"), p.get("modelo")) if x)
            uno = len(partes) == 1
            # Sin concordar con el campo («la potencia… es estimada»): la frase va por «dato».
            avisos.append({
                "codigo": "datos_estimados",
                "mensaje": f"{nombre}: {'un dato estimado' if uno else 'datos estimados'} por el asistente, "
                           f"no {'publicado' if uno else 'publicados'} por la tienda: {', '.join(partes)}.",
                "producto": {"tipo": tipo, "id": p.get("id"),
                             "marca": p.get("marca"), "modelo": p.get("modelo")},
                "campos": list(est),
            })
    return avisos


def _vacio(v) -> bool:
    return v is None or (isinstance(v, str) and not v.strip())


def _avisos_por_investigar(cumplen: dict) -> list[dict]:
    """Como mucho UN aviso `precio_por_investigar` y UNO `datos_por_investigar` por propuesta.
    `cumplen` ya es lo que el agricultor ve: el selector no elige un solo equipo."""
    sin_precio, sin_datos, vistos = [], [], set()
    for categoria, productos in cumplen.items():
        tipo = _TIPO_DE_CATEGORIA.get(categoria, "tuberia")
        for p in productos or []:
            if not isinstance(p, dict) or (tipo, p.get("id")) in vistos:
                continue
            vistos.add((tipo, p.get("id")))
            nombre = " ".join(x for x in (_NOMBRE_DE_TIPO[tipo], p.get("marca"), p.get("modelo")) if x)
            ref = {"tipo": tipo, "id": p.get("id"), "marca": p.get("marca"), "modelo": p.get("modelo"),
                   "nombre": nombre}
            if "precio_mxn" in p and _vacio(p.get("precio_mxn")) and _vacio(p.get("precio_referencia_mxn")):
                ref_p = {**ref, "tiendas_consultadas": sorted(
                    {e.get("tienda") for e in p.get("enlaces") or [] if e.get("tienda")})}
                sin_precio.append(ref_p)
            faltan = [(c, d) for c, d in CAMPOS_DEL_MOTOR.get(tipo, {}).items()
                      if d.get("usa_el_calculo") and d.get("indispensable") is False and c != "precio_mxn"
                      and ("aplica" not in d or p.get("material") in d["aplica"])
                      and _vacio(p.get(c))]
            if faltan:
                partes = "; ".join(f"{_etiqueta_campo(tipo, c)}: {d['para'].rstrip('.')}" for c, d in faltan)
                sin_datos.append({**ref, "campos": [c for c, _ in faltan], "texto": f"{nombre} ({partes})"})
    avisos = []
    if sin_precio:
        nombres = [x["nombre"] for x in sin_precio]
        lista = nombres[0] if len(nombres) == 1 else ", ".join(nombres[:-1]) + " y " + nombres[-1]
        avisos.append({
            "codigo": "precio_por_investigar",
            "mensaje": f"Precio por investigar: {lista} no {'tiene' if len(nombres) == 1 else 'tienen'} precio "
                       "publicado en las tiendas revisadas; "
                       f"{'cumple' if len(nombres) == 1 else 'cumplen'} lo que pide el cálculo y se "
                       f"{'incluye' if len(nombres) == 1 else 'incluyen'}.",
            "productos": sin_precio,
            "tiendas_consultadas": sorted({t for x in sin_precio for t in x["tiendas_consultadas"]}),
        })
    if sin_datos:
        avisos.append({
            "codigo": "datos_por_investigar",
            "mensaje": "Datos por investigar: " + ", ".join(x.pop("texto") for x in sin_datos)
                       + ". Cumplen lo indispensable; se recomienda investigarlos.",
            "productos": sin_datos,
            "campos": sorted({c for x in sin_datos for c in x["campos"]}),
        })
    return avisos


# ─────────────────────────────────────────────────────────────
# Motor de selección completo (Figura 3 DOC1)
# ─────────────────────────────────────────────────────────────

def equipo_que_cumple(
    bombas: list[dict],
    paneles: list[dict],
    controladores: list[dict],
    potencia_hidraulica_w: float,
    potencia_fv_kwp: float,
    carga_requerida_m: float,
    caudal_requerido_m3h: float = 0.0,
    # De dónde salieron los metros de tubería que se usaron en la CDT
    # ('marcado' | 'medido' | 'supuesto' | 'respaldo'). Se recibe en vez de
    # deducirse aquí porque lo decide `brain.py` al armar la hidráulica, y
    # de él depende si esta función publica además la lectura SIN BOMBA
    # (ver `sin_bomba` más abajo).
    origen_longitud_conduccion: str | None = None,
    profundidad_pozo_m: float = 0.0,
    costo_montaje_por_panel_mxn: float = 0.0,
    conduccion: dict | None = None,
    distribucion: dict | None = None,
    estructura_de_paneles=None,
    laterales: dict | None = None,
) -> dict:
    """Los requisitos del sistema y TODO lo del catálogo que los cumple.

    Antes se llamaba `seleccionar_componentes` y hacía honor al nombre:
    recorría las parejas panel/bomba y se quedaba con la de menor costo
    total, el controlador salía de la bomba ganadora, y el precio de ese
    conjunto ERA el presupuesto. El nombre cambia porque lo que hace cambió:
    ya no selecciona.

    Devuelve tres cosas, y ninguna es un producto concreto:

      `requisitos`      Lo que el sistema tiene que dar, en unidades de
                        ingeniería y con el rango de holgura admitido. Es lo
                        único que el cálculo afirma, y se puede comprobar sin
                        mirar ningún catálogo.
      `cumplen`         Por categoría, todos los productos que satisfacen ese
                        requisito, en orden alfabético.
      `costo_estimado`  La mediana de cada categoría, sumadas con propagación
                        de error. Ver `estimacion.py` para por qué no es un
                        promedio.
    """
    contexto: dict = {
        "pfv_kwp": potencia_fv_kwp,
        "potencia_hidraulica_w": potencia_hidraulica_w,
        "carga_requerida_m": carga_requerida_m,
        "caudal_requerido_m3h": caudal_requerido_m3h,
        "profundidad_pozo_m": profundidad_pozo_m,
        "costo_montaje_por_panel_mxn": costo_montaje_por_panel_mxn,
    }

    # ── El orden: paneles, luego bombas ─────────────────────────────────
    #
    # No para elegir uno y preguntar por él, sino porque las bombas se
    # juzgan contra los arreglos POSIBLES. Ver `bombas_compatibles`.
    opciones_panel = paneles_compatibles(paneles, contexto)
    arreglos = sorted({p["kwp_instalado"] for p in opciones_panel
                       if p.get("kwp_instalado")})
    opciones_bomba = bombas_compatibles(
        bombas, {**contexto, "arreglos_kwp": arreglos or [potencia_fv_kwp]})

    # La estructura de montaje se calcula AQUÍ y no antes por un orden que
    # no se puede invertir: los metros de riel dependen del ancho de los
    # módulos, así que hay que saber primero qué paneles cumplen. Se recibe
    # como función en vez de como dato ya hecho por eso mismo.
    estructura = (estructura_de_paneles(opciones_panel)
                  if estructura_de_paneles else None)

    # Los controladores que alguna de las bombas que cumplen referencia. No
    # todo el catálogo: un controlador que ninguna de estas bombas usa no
    # cumple con este dimensionamiento.
    ids_ctrl = {str(b.get("controlador_id")) for b in opciones_bomba
                if b.get("controlador_id")}
    opciones_controlador = _orden_neutro(
        [c for c in controladores if str(c.get("id")) in ids_ctrl])

    # ── Las siete categorías ────────────────────────────────────────────
    #
    # Eran tres. Las otras cuatro existían en el costo pero morían aquí:
    # `tuberia.py` devolvía la pieza ya elegida, así que la API nunca mandó
    # una lista y la pantalla no podía enseñar lo que no le llegaba. El
    # total sumaba siete renglones y sólo tres se podían ver, que es parte
    # de por qué el presupuesto no cuadraba a la vista.
    cumplen = {
        "bombas": opciones_bomba,
        "paneles": opciones_panel,
        "controladores": opciones_controlador,
        "conduccion": (conduccion or {}).get("cumplen") or [],
        **_reparto_del_riego(distribucion),
        "estructura": (estructura or {}).get("cumplen") or [],
    }
    # La manguera que une los aspersores con la principal. Solo si hay
    # aspersión y poliducto en el catálogo: con la clave vacía la categoría
    # se leería como "falta en el catálogo", y aquí lo que pasa es que no
    # aplica (goteo) o que se dice en "no incluye".
    # Con metros pero sin tubería que sirva (o sin precio), la categoría va
    # VACÍA: el total avisa que ese gasto existe y no está sumado.
    if laterales is not None:
        cumplen["laterales"] = laterales.get("cumplen") or []

    # Las DOS cifras, lado a lado. `costo_estimado` sigue siendo la de
    # siempre (comprando en la tienda más barata de cada producto) para no
    # mover de golpe lo que ya está guardado y lo que suman las
    # estadísticas del panel; `costo_tipico` es la misma cuenta a precio
    # normal. Que se vean juntas es lo honesto: la primera es un piso, no
    # un promedio, y sola se lee como si fuera lo que cuesta.
    # Qué formas de regar usa DE VERDAD esta parcela, para no anunciar como
    # faltante un gasto que no existe (ver `no_aplica` en `estimar_costo`).
    metodos_en_uso = {c for c in _CATEGORIAS_DE_EMISOR if (cumplen.get(c) or [])}
    if distribucion:
        partes = distribucion.get("partes") or {distribucion.get("metodo"): distribucion}
        for clave, parte in (partes or {}).items():
            if not parte:
                continue
            if clave == "aspersion":
                metodos_en_uso.add("aspersores")
            elif clave == "goteo":
                metodos_en_uso.add("goteo")
    costo_estimado = estimar_costo(cumplen, metodos_en_uso=metodos_en_uso)
    costo_tipico = estimar_costo(cumplen, tipico=True, metodos_en_uso=metodos_en_uso)

    avisos = []
    if not opciones_panel:
        aviso = _aviso_sin_arreglo(paneles, contexto)
        if aviso:
            avisos.append(aviso)
    if not opciones_bomba:
        avisos.append(diagnostico_sin_bomba(bombas, {**contexto, "arreglos_kwp": arreglos or [potencia_fv_kwp]}))

    # Compatibilidad eléctrica MPPT — el catálogo trae los números
    # (PanelSolar.voltaje_oc_v, Controlador.voltaje_entrada_v) pero nadie
    # los cruzaba: un controlador se emparejaba con una bomba solo por la
    # FK fija de esta (`Bomba.controlador_id`), sin comprobar si el
    # arreglo de paneles que de verdad se propuso entra en su ventana de
    # voltaje. Solo avisa, no descarta nada — ver electrico.py sobre por
    # qué (el texto del rango viene de scraping y a veces no se puede
    # leer, y "no se pudo leer" no es lo mismo que "es incompatible").
    vocs_panel = [float(p["voltaje_oc_v"]) for p in opciones_panel if p.get("voltaje_oc_v")]
    if vocs_panel:
        for c in opciones_controlador:
            if c.get("tipo") != "mppt":
                continue
            rango = rango_voltaje_de(c.get("voltaje_entrada_v"))
            if rango is None:
                # Antes se saltaba callado: el cálculo parecía revisado sin serlo.
                avisos.append({
                    "codigo": "mppt_sin_dato",
                    "mensaje": (
                        f"No se pudo comprobar que los paneles quepan en el controlador "
                        f"{c.get('marca') or ''} {c.get('modelo') or ''}: el catálogo no "
                        "trae su rango de voltaje de entrada."
                    ).replace("  ", " "),
                    "controlador_id": c.get("id"),
                })
                continue
            if not any(series_compatibles(voc, rango) for voc in vocs_panel):
                avisos.append({
                    "codigo": "mppt_incompatible",
                    "mensaje": (
                        f"El controlador {c.get('marca') or ''} {c.get('modelo') or ''} "
                        f"(entrada {c.get('voltaje_entrada_v')}) no tiene ninguna cantidad "
                        "de paneles en serie de los que cumplen que caiga en su ventana "
                        "de voltaje."
                    ).replace("  ", " "),
                    "controlador_id": c.get("id"),
                })

    # ── La lectura SIN BOMBA, cuando el pozo no está marcado ────────────
    #
    # Saltarse «Marca tu pozo» es válido —es un paso opcional—, pero
    # entonces los metros de conducción salen de un respaldo fijo de 24 m
    # (`LONGITUD_TUBERIA_DEFECTO`) que no es el terreno de nadie. Ese número
    # entra en la pérdida de carga y por tanto ELIGE LA BOMBA.
    #
    # Se publican las dos lecturas juntas en vez de elegir una:
    #
    #   · La de arriba, con la distancia estándar, completa y con bomba.
    #   · Esta, sin bomba ni su costo, que es lo que de verdad se puede
    #     afirmar sin saber dónde está el pozo.
    #
    # Enseñar solo la primera hace pasar por medido un supuesto; enseñar
    # solo la segunda deja la propuesta coja. Con las dos, quien lee sabe
    # qué parte depende de un dato que todavía no dio — y el documento las
    # imprime lado a lado.
    #
    # `None` cuando el pozo SÍ está marcado: ahí no hay dos lecturas, hay
    # una y es la buena.
    sin_bomba = None
    if origen_longitud_conduccion == "respaldo":
        cumplen_sin = {k: v for k, v in cumplen.items() if k != "bombas"}
        sin_bomba = {
            "cumplen": cumplen_sin,
            "costo_estimado": estimar_costo(cumplen_sin, metodos_en_uso=metodos_en_uso),
            "porque": "El pozo no está marcado, así que no se sabe cuánta "
                      "tubería hay ni cuánta presión pierde el agua en el "
                      "camino. Todo lo demás no depende de eso.",
        }
        sin_bomba["costo_total_mxn"] = sin_bomba["costo_estimado"]["total_mxn"]
        # Colgada además DENTRO de `costo_estimado`: el generador del PDF
        # recibe ese diccionario suelto, no la propuesta entera, y sin esto
        # no tendría de dónde sacarla. Con guion bajo para que se lea como
        # lo que es: un acompañante del costo, no una categoría más.
        costo_estimado["_sin_bomba"] = sin_bomba

    avisos.extend(_avisos_datos_estimados(cumplen))
    avisos.extend(_avisos_por_investigar(cumplen))

    return {
        "avisos": avisos,
        "requisitos": _requisitos(contexto, arreglos),
        "cumplen": cumplen,
        "costo_estimado": costo_estimado,
        # La segunda lectura, o `None` si el pozo está marcado. Ver arriba.
        "sin_bomba": sin_bomba,
        # A precio normal, no al de la tienda más barata. Va junto y no en
        # lugar del otro: son dos respuestas a dos preguntas distintas, y
        # enseñar solo una de las dos es lo que hacía que el estimado se
        # leyera como más certero de lo que es.
        "costo_tipico": costo_tipico,
        # El cálculo de la estructura ENTERO, no sólo su lista de productos.
        # `cumplen["estructura"]` son los perfiles; esto trae además los
        # metros de riel, de dónde salen y su costo, que es lo que el
        # documento y `proyecto.materiales` necesitan para decir "cuánto" y
        # no sólo "cuáles". Devolverlo aquí y no recalcularlo fuera: los
        # metros dependen de los paneles que cumplen, y eso sólo se sabe
        # dentro.
        "estructura": estructura,
        # Los metros de laterales (y lo que los cumple), para el documento.
        "laterales": ({k: v for k, v in laterales.items() if k != "cumplen"}
                      if laterales is not None else None),
        # El total, para quien solo necesita la cifra (la tarjeta, la
        # columna `costo_total_mxn`). Es la MEDIANA del sistema completo.
        "costo_total_mxn": costo_estimado["total_mxn"],
        "potencia_fv_kwp": potencia_fv_kwp,
        "potencia_hidraulica_w": potencia_hidraulica_w,
    }


def _reparto_del_riego(distribucion: dict | None) -> dict:
    """Los emisores que cumplen, repartidos en sus dos categorías.

    La distribución llega en tres formas distintas y hay que atender las
    tres, porque una parcela puede regarse toda por goteo, toda por
    aspersión, o mezclada — y la mezclada es el caso NORMAL desde que el
    riego se decide cultivo por cultivo:

      · goteo      → `{"metodo": "goteo", "cumplen": [...]}`
      · aspersión  → `{"metodo": "aspersion", "cumplen": [...]}`
      · mixta      → `{"partes": {"goteo": {...}, "aspersion": {...}}}`
        (ver `tuberia.py::distribucion_mixta`)

    Las dos categorías se devuelven SIEMPRE, aunque una vaya vacía: una
    categoría ausente y una vacía se leen igual de mal en la pantalla, y con
    la clave presente se puede decir "esta parcela no lleva aspersores" en
    vez de dejar un hueco.
    """
    salida = {"aspersores": [], "goteo": []}
    if not distribucion:
        return salida
    partes = distribucion.get("partes") or {distribucion.get("metodo"): distribucion}
    for clave, parte in partes.items():
        if not parte:
            continue
        destino = "aspersores" if clave == "aspersion" else "goteo" if clave == "goteo" else None
        if destino:
            salida[destino] = parte.get("cumplen") or []
    return salida


# Qué precio de cada categoría entra en la estadística. Los paneles van por
# el costo del ARREGLO y no por el del módulo suelto: hacen falta números
# distintos de cada uno, así que comparar precios unitarios compararía cosas
# que no son comparables.
_PRECIO_DE_CATEGORIA = {
    "paneles": "costo_arreglo_mxn",
    # Y TODO lo que se compra por piezas o por metros. Aquí sólo estaba
    # `paneles`, así que las otras cuatro categorías caían al respaldo —el
    # precio de UNA unidad— y el presupuesto salía corto por mucho:
    #
    #     Tubería      $129.90 (un tramo)   contra   $519.60 (los 4 que hacen falta)
    #     Aspersores   $408.75 (uno)        contra   $3,575  (los 9 del marco)
    #
    # El renglón decía "Tubería $129.90" al lado de una lista que pedía 24 m,
    # y no había forma de que cuadrara. Comparar precios unitarios entre
    # productos que se compran en cantidades distintas es comparar cosas que
    # no son comparables: un rollo de 500 m y otro de 1000 no cuestan lo
    # mismo ni cubren lo mismo.
    "conduccion": "costo_total_mxn",
    "aspersores": "costo_total_mxn",
    "goteo": "costo_total_mxn",
    "estructura": "costo_total_mxn",
    "laterales": "costo_total_mxn",
}

_NOMBRE_CATEGORIA = {
    "bombas": "Bomba",
    "paneles": "Paneles",
    "controladores": "Controlador",
    # La red marcada, del pozo a cada bloque (no a cada aspersor: eso son
    # los laterales).
    "conduccion": "Tubería (del pozo a la orilla de cada bloque)",
    "aspersores": "Aspersores",
    "goteo": "Cinta o manguera de goteo",
    "estructura": "Estructura de montaje",
    "laterales": "Manguera dentro de los mecates",
}


def _precio_para_estimar(producto: dict, categoria: str, *, tipico: bool = False):
    """El precio con el que este producto entra en la estadística.

    Dos lecturas, y las dos legítimas:

      · `tipico=False` → `precio_referencia_mxn`, el más barato de las
        tiendas donde consta. Responde a "¿cuánto me costaría buscando
        bien?" y es el que ya enseña la pantalla del catálogo.
      · `tipico=True`  → `precio_tipico_mxn`, la MEDIANA de sus tiendas.
        Responde a "¿cuánto cuesta esto normalmente?".

    Existen las dos porque calcular solo con la primera sesga el total
    hacia abajo de forma sistemática: se tomaba el mínimo de cada producto
    y luego la mediana ENTRE productos, o sea un mínimo por debajo de una
    mediana. El resultado se presenta con mediana, MAD y detección de
    atípicos —parece robusto— y arrancaba de un dato que no lo es.

    Las categorías que se compran por cantidad (tubería, aspersores, goteo,
    estructura) traen su propio `costo_total_mxn` ya calculado para lo que
    hace falta, y ahí no hay tiendas que promediar: la misma cifra sirve
    para las dos lecturas.
    """
    clave = _PRECIO_DE_CATEGORIA.get(categoria)
    if clave:
        return producto.get(clave)
    if tipico:
        valor = producto.get("precio_tipico_mxn")
        if valor is not None:
            return valor
    valor = producto.get("precio_referencia_mxn")
    return valor if valor is not None else producto.get("precio_mxn")


# Las categorías que solo existen si esa forma de regar se usa. Una parcela
# de puro goteo no lleva aspersores, y decir que "no hay aspersores en el
# catálogo" es contestar a una pregunta que nadie hizo.
_CATEGORIAS_DE_EMISOR = ("aspersores", "goteo")


def estimar_costo(cumplen: dict, *, tipico: bool = False,
                  metodos_en_uso: set | None = None) -> dict:
    """El costo del sistema a partir de lo que cumple, categoría a categoría.

    `tipico` elige con qué precio de cada producto se hace la cuenta (ver
    `_precio_para_estimar`). La estadística de arriba —mediana de la
    categoría y suma de medianas— es la misma en los dos casos: lo único
    que cambia es de dónde sale el precio de cada producto.
    """
    resumenes = []
    for categoria, productos in cumplen.items():
        precios = [_precio_para_estimar(p, categoria, tipico=tipico)
                   for p in (productos or [])]
        resumen = estimacion.resumen(
            precios, etiqueta=_NOMBRE_CATEGORIA.get(categoria, categoria))
        # La CLAVE además de la etiqueta. La pantalla tiene que poder poner
        # cada estimado al pie de su lista, y hacerlo casando los textos no
        # funciona: aquí la bomba se llama "Bomba" y allí el encabezado dice
        # "Bombas". Con la clave el emparejamiento no depende de que dos
        # archivos escriban lo mismo.
        resumen["clave"] = categoria
        # ── "No aplica" no es lo mismo que "no hay" ──────────────────────
        #
        # Una parcela de puro goteo salía con "Aspersores: ninguno en el
        # catálogo", y peor, esa categoría entraba en `categorias_sin_datos`
        # —la lista que hace que el documento avise "ese gasto existe y no
        # está sumado arriba"—. Ahí el gasto NO existe: no se van a comprar
        # aspersores. El total estaba completo y se anunciaba como
        # incompleto, que es la peor forma de equivocarse en una cifra.
        # Reportado tal cual.
        #
        # Solo se marca cuando de verdad se sabe qué métodos hay en uso: con
        # `metodos_en_uso` sin pasar, se deja como estaba y nada cambia para
        # quien no lo mande.
        if (metodos_en_uso is not None
                and categoria in _CATEGORIAS_DE_EMISOR
                and not (productos or [])
                and categoria not in metodos_en_uso):
            resumen["no_aplica"] = True
        resumenes.append(resumen)
    return estimacion.sumar(resumenes)


def _requisitos(contexto: dict, arreglos: list[float]) -> dict:
    """Lo que el sistema tiene que dar, con el rango de holgura admitido.

    Se publica el TOPE además del mínimo porque el filtro de sobradas
    (`_sin_sobradas`) usa ese tope para decidir qué entra en la lista.
    Enseñar solo el mínimo dejaría sin explicar por qué una bomba que
    "alcanza de sobra" no aparece, y un criterio que no se puede comprobar
    no sirve de criterio.
    """
    carga = float(contexto.get("carga_requerida_m") or 0)
    caudal = float(contexto.get("caudal_requerido_m3h") or 0)
    return {
        "carga_min_m": round(carga, 2),
        "carga_max_m": round(carga * _d.HOLGURA_MAXIMA, 2) if carga else None,
        "caudal_min_m3h": round(caudal, 3),
        "caudal_max_m3h": round(caudal * _d.HOLGURA_MAXIMA, 3) if caudal else None,
        "potencia_fv_kwp": round(float(contexto.get("pfv_kwp") or 0), 3),
        "potencia_hidraulica_w": round(
            float(contexto.get("potencia_hidraulica_w") or 0), 2),
        "holgura_maxima": _d.HOLGURA_MAXIMA,
        # Las potencias de arreglo que salen de los paneles que cumplen. Es
        # lo que hace auditable el predicado de la bomba.
        "arreglos_posibles_kwp": arreglos,
    }
