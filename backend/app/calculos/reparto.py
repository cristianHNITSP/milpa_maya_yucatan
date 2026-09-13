"""Qué se sembró en cada mecate — SIMDES.

Una parcela de milpa no es un monocultivo: se dibuja el trazo, se parte
en mecates de 20×20 m —subdivisibles en 4 hasta los 5×5— y cada mecate
se pinta con maíz, con frijol, con calabaza, o se deja sin usar.

Ese reparto ya se guarda bien (`parcelas.parcela_celda`, con la geometría
real y el área de cada celda). Lo que faltaba era leerlo como lo que es:
**una lista de cultivos con su superficie**, en vez de colapsarlo en un
Kc promedio antes de que el motor lo vea.

── Por qué una consulta y no un bucle ──────────────────────────────────

`kc_ponderado` traía UNA FILA POR CELDA y agregaba en Python. Con la
subdivisión eso puede ser miles de filas para devolver tres números. Aquí
la agregación la hace Postgres con un `GROUP BY`, que es su trabajo.

── Por qué esto importa más de lo que parece ───────────────────────────

Dos cosas que el promedio escondía:

  · **La superficie.** El motor calcula el agua con `parcela.area_m2` —el
    trazo entero— pero el Kc solo pesa las celdas CON cultivo. Los
    mecates en barbecho consumen agua en el modelo. Con 40 % sin pintar
    la demanda sale 67 % alta.

  · **Las fenologías.** Con fecha de siembra el Kc ponderado se descarta
    entero y se usa la curva del cultivo dominante, así que una parcela
    51 % maíz / 49 % calabaza se dimensiona como 100 % maíz — y cuando el
    ciclo del maíz termina, la demanda de toda la parcela se apaga aunque
    la calabaza siga en pie.

Ninguna de las dos se puede arreglar sin tener el reparto a mano.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

from sqlalchemy import func

from app import db
from app.parcelas.models import (
    Cultivo, Parcela, ParcelaCelda, ParcelaCultivo)


@dataclass(frozen=True)
class CultivoEnParcela:
    """Un cultivo y la superficie que ocupa en esta parcela."""
    cultivo_id: int
    clave: str | None
    nombre: str
    area_ha: float
    kc_medio: float
    # Las cuatro duraciones y los tres Kc, o None si al cultivo le faltan
    # y hay que caer al Kc fijo. Se resuelve por cultivo, no por parcela:
    # se admite maíz con curva y calabaza con Kc medio a la vez.
    etapas: dict | None = None
    # Cuándo se sembró ESTE cultivo. None hereda la de la parcela, que es
    # el caso normal: la milpa se siembra el mismo día en el mismo hoyo.
    fecha_siembra: date | None = None
    # Geometría del goteo propia, si la declara. None hereda la de la
    # parcela — ver `desde_parcela.fraccion_mojada`.
    separacion_cintas_m: float | None = None
    ancho_mojado_m: float | None = None
    # Con qué se riega ESTE cultivo. None hereda el de la parcela, que es
    # el caso normal. Cuando no todos coinciden, la parcela sigue siendo
    # UN sistema: la bomba se dimensiona a la presión mayor y los sectores
    # no mezclan método, así que cada uno riega en su turno.
    metodo_riego_id: int | None = None
    metodo_riego_clave: str | None = None
    # Lo que le CONVENDRÍA a este cultivo, del catálogo. Solo para avisar
    # cuando se riega todo igual y a alguno no le va bien; no decide nada.
    metodo_sugerido_id: int | None = None
    metodo_sugerido_clave: str | None = None
    motivo_metodo: str | None = None


def reparto_por_cultivo(parcela: Parcela, zona_numero: int | None = None,
                        excluir: set[str] | None = None) -> list[CultivoEnParcela]:
    """Los cultivos de la parcela con su superficie, de mayor a menor.

    Lista vacía si la parcela no tiene mecates pintados. Quien llame
    decide qué hacer con eso: hoy se cae al `cultivo_id` de la parcela
    entera, que es el comportamiento de siempre.

    `zona_numero` — para zonas de riego: recorta el `GROUP BY` a los
    mecates de ESA zona (`ParcelaCelda.zona_numero`). `None` (por omisión)
    sigue siendo la parcela entera, sin cambio de comportamiento.

    `excluir` — `clave_celda` que NO cuentan: los mecates a los que el
    agricultor quitó la tubería a mano en el paso 4
    (`ZonaVista.celdas_sin_tuberia`). Están sembrados, pero esta bomba no
    los riega, así que su agua no puede entrar en su dimensionado — la
    bomba se calcula para lo que de verdad riega.
    """
    from app.calculos.desde_parcela import etapas_de

    condiciones = [ParcelaCelda.parcela_id == parcela.id,
                  ParcelaCelda.cultivo_id.isnot(None)]
    if zona_numero is not None:
        condiciones.append(ParcelaCelda.zona_numero == zona_numero)
    if excluir:
        condiciones.append(ParcelaCelda.clave_celda.notin_(list(excluir)))
    filas = (
        db.session.query(
            ParcelaCelda.cultivo_id,
            func.sum(ParcelaCelda.area_m2).label("area_m2"),
        )
        .filter(*condiciones)
        .group_by(ParcelaCelda.cultivo_id)
        .all()
    )
    if not filas:
        return []

    cultivos = {
        c.id: c for c in Cultivo.query.filter(
            Cultivo.id.in_([f.cultivo_id for f in filas])).all()
    }
    # Las claves de los métodos, para no arrastrar ids sueltos hasta el
    # motor: allí se compara por clave ('goteo', 'aspersion').
    from app.parcelas.models import MetodoRiego
    metodos = {m.id: m.clave for m in MetodoRiego.query.all()}
    # Lo que se sale de la norma. Vacío en el caso normal: la milpa lleva
    # un solo sistema de cintas y una sola fecha, y todo se hereda de la
    # parcela.
    overrides = {
        o.cultivo_id: o for o in ParcelaCultivo.query.filter_by(
            parcela_id=parcela.id).all()
    }

    reparto: list[CultivoEnParcela] = []
    for fila in filas:
        cultivo = cultivos.get(fila.cultivo_id)
        area_m2 = float(fila.area_m2 or 0)
        # Un cultivo sin Kc no se puede calcular, y uno con superficie
        # cero no aporta nada. Los dos se saltan en silencio: es lo que
        # hacía `kc_ponderado` y cambiarlo aquí sería cambiar el
        # resultado sin decirlo.
        if cultivo is None or cultivo.kc_medio is None or area_m2 <= 0:
            continue
        o = overrides.get(cultivo.id)
        reparto.append(CultivoEnParcela(
            cultivo_id=cultivo.id,
            clave=cultivo.clave,
            nombre=cultivo.nombre,
            area_ha=area_m2 / 10_000.0,
            kc_medio=float(cultivo.kc_medio),
            etapas=etapas_de(cultivo),
            # None hereda lo de la parcela — lo resuelve quien consume.
            fecha_siembra=o.fecha_siembra if o else None,
            separacion_cintas_m=(float(o.separacion_cintas_m)
                                 if o and o.separacion_cintas_m else None),
            ancho_mojado_m=(float(o.ancho_mojado_m)
                            if o and o.ancho_mojado_m else None),
            metodo_riego_id=o.metodo_riego_id if o else None,
            metodo_riego_clave=(metodos.get(o.metodo_riego_id)
                                if o and o.metodo_riego_id else None),
            metodo_sugerido_id=cultivo.metodo_riego_sugerido_id,
            metodo_sugerido_clave=metodos.get(cultivo.metodo_riego_sugerido_id),
            motivo_metodo=cultivo.motivo_metodo_riego,
        ))

    # De mayor a menor: el primero es el dominante, y así quien solo
    # quiera ese no tiene que volver a ordenar.
    reparto.sort(key=lambda c: c.area_ha, reverse=True)
    return reparto


def area_sembrada_ha(reparto: list[CultivoEnParcela]) -> float:
    """Lo que de verdad se sembró. NO es el área de la parcela.

    La diferencia entre las dos es el barbecho, y es la que hoy hace que
    el modelo riegue tierra que nadie sembró.
    """
    return round(sum(c.area_ha for c in reparto), 6)


def kc_medio_ponderado(reparto: list[CultivoEnParcela]) -> float | None:
    """El Kc promedio pesado por superficie.

    Se conserva porque la API y el frontend lo consumen, pero el cálculo
    ya no pasa por aquí: promediar el Kc ANTES del balance mete un sesgo
    (el clamp `max(0, ETc − Pe)` no es lineal) que solo desaparece cuando
    todos los cultivos están en déficit. Ver `engine.balance_por_cultivo`.
    """
    superficie = sum(c.area_ha for c in reparto)
    if superficie <= 0:
        return None
    return round(
        sum(c.kc_medio * c.area_ha for c in reparto) / superficie, 4)


def fraccion_mojada_ponderada(reparto: list[CultivoEnParcela],
                              separacion_parcela: float | None,
                              ancho_parcela: float | None) -> float | None:
    """La fracción mojada del conjunto cuando cada cultivo tiene la suya.

    Se pondera por superficie, que es lo que significa: qué parte del
    total se moja. Un cultivo sin override usa la geometría de la
    parcela; si tampoco hay, ese bloque cuenta como mojado entero (1.0)
    — no se puede afirmar que se moje menos sin un dato que lo diga.

    Devuelve None si NADIE declara geometría, para que quien llame sepa
    que no hay medida y lo pueda decir en vez de inventar un 1.0 que
    parecería medido.
    """
    from app.data import fraccion_mojada as _fw

    superficie = sum(c.area_ha for c in reparto)
    if superficie <= 0:
        return None

    hay_medida = False
    acumulado = 0.0
    for c in reparto:
        fw = _fw(c.ancho_mojado_m or ancho_parcela,
                 c.separacion_cintas_m or separacion_parcela)
        if fw is None:
            # Sin geometría no se puede afirmar que se moje menos: ese
            # bloque cuenta entero.
            fw = 1.0
        else:
            hay_medida = True
        acumulado += fw * c.area_ha

    return round(acumulado / superficie, 4) if hay_medida else None


# ─────────────────────────────────────────────────────────────
# Cuando no todos los cultivos se riegan igual
#
# La parcela sigue siendo UN sistema: una bomba, un arreglo, una
# conducción. Lo que cambia es que hay dos familias de emisores y cada una
# quiere su presión (aspersión 30.00 m, goteo 21.12 m en la tabla).
#
# La forma barata de resolverlo es la que ya usa el sistema para otra
# cosa: SECTORES POR TURNOS. Si un sector nunca mezcla método, la bomba
# entrega en cada turno la presión que ese turno necesita y no hacen falta
# reguladores. A cambio, el riego tarda más — que es exactamente el
# intercambio que ya se acepta al sectorizar por caudal.
#
# La bomba se dimensiona a la presión MAYOR de las presentes, porque tiene
# que poder con el turno más exigente.
# ─────────────────────────────────────────────────────────────

def metodos_presentes(reparto: list[CultivoEnParcela]) -> list[str]:
    """Las claves de método que de verdad se usan, sin repetir.

    Cada cultivo trae SU propio método — ya no hay `metodo_parcela` de
    respaldo. Quien llama (`brain.py`) valida antes de entrar aquí que
    ningún cultivo del reparto se quedó sin el suyo; un `None` colándose
    hasta acá sería ese guardia fallando, no un caso normal a resolver
    en silencio.
    """
    return sorted({c.metodo_riego_clave for c in reparto if c.metodo_riego_clave})


def es_mixta(reparto: list[CultivoEnParcela]) -> bool:
    """¿Hay más de un método en la misma parcela?"""
    return len(metodos_presentes(reparto)) > 1


def area_por_metodo(reparto: list[CultivoEnParcela]) -> dict[str, float]:
    """Cuánta superficie riega cada método. La cinta y los aspersores se
    cotizan contra esto, no contra el área total: comprar cinta para lo
    que va por aspersión sería pagar dos veces la misma superficie."""
    areas: dict[str, float] = {}
    for c in reparto:
        clave = c.metodo_riego_clave
        if clave is None:
            continue
        areas[clave] = round(areas.get(clave, 0.0) + c.area_ha, 6)
    return areas


def separaciones_por_metodo(reparto: list[CultivoEnParcela]) -> dict[str, float]:
    """La separación de cintas de cada método, pesada por superficie —
    SOLO entre los cultivos que traen su propio override
    (`ParcelaCultivo.separacion_cintas_m`).

    Existía el dato pero se perdía: `area_por_metodo` (arriba) alimenta
    `tuberia.distribucion_mixta`, y solo suma área — la separación de
    cada cultivo nunca llegaba hasta la cotización de cinta, así que dos
    cultivos del mismo método con distinta separación medida cotizaban
    igual, con el número de la parcela entera (o el de respaldo).

    Sin ningún cultivo de ese método con override, la clave no aparece —
    `distribucion_mixta` se queda con el escalar de siempre para ese
    método, que sigue siendo el comportamiento de hoy.
    """
    suma_area: dict[str, float] = {}
    suma_ponderada: dict[str, float] = {}
    for c in reparto:
        clave = c.metodo_riego_clave
        if clave is None or c.separacion_cintas_m is None or c.area_ha <= 0:
            continue
        suma_area[clave] = suma_area.get(clave, 0.0) + c.area_ha
        suma_ponderada[clave] = suma_ponderada.get(clave, 0.0) + c.area_ha * c.separacion_cintas_m
    return {clave: round(suma_ponderada[clave] / suma_area[clave], 4) for clave in suma_area}


def eficiencia_ponderada(reparto: list[CultivoEnParcela],
                         aprovechamiento: dict[str, float]) -> float | None:
    """La eficiencia de riego pesada por superficie.

    Con un solo método sale su propio valor y nada cambia. Con dos, un
    promedio simple mentiría: media hectárea de goteo (0.90) y media de
    aspersión (0.75) no se riegan al 0.825 salvo que ocupen lo mismo.
    """
    total = sum(c.area_ha for c in reparto)
    if total <= 0:
        return None
    acumulado = 0.0
    for c in reparto:
        eta = aprovechamiento.get(c.metodo_riego_clave) if c.metodo_riego_clave else None
        if eta is None:
            return None
        acumulado += c.area_ha * float(eta)
    return round(acumulado / total, 6)


def avisos_de_metodo(reparto: list[CultivoEnParcela]) -> list[dict]:
    """Dónde el método elegido no le conviene al cultivo.

    Solo habla cuando el catálogo tiene una sugerencia Y difiere de lo que
    se va a usar. Sin sugerencia (NULL) se calla: inventar una
    recomendación agronómica sería peor que no decir nada.

    No bloquea ni cambia el cálculo — el agricultor sabe de su tierra más
    que la tabla. Es información para que la decisión sea suya y esté
    tomada a sabiendas.
    """
    avisos = []
    for c in reparto:
        usado = c.metodo_riego_clave
        if not c.metodo_sugerido_clave or not usado:
            continue
        if c.metodo_sugerido_clave == usado:
            continue
        avisos.append({
            "codigo": "metodo_no_sugerido",
            "cultivo_id": c.cultivo_id,
            "cultivo": c.nombre,
            "usa": usado,
            "sugerido": c.metodo_sugerido_clave,
            "area_ha": c.area_ha,
            "motivo": c.motivo_metodo,
        })
    return avisos
