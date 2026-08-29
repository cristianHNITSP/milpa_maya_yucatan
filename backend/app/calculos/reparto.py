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


def reparto_por_cultivo(parcela: Parcela) -> list[CultivoEnParcela]:
    """Los cultivos de la parcela con su superficie, de mayor a menor.

    Lista vacía si la parcela no tiene mecates pintados. Quien llame
    decide qué hacer con eso: hoy se cae al `cultivo_id` de la parcela
    entera, que es el comportamiento de siempre.
    """
    from app.calculos.desde_parcela import etapas_de

    filas = (
        db.session.query(
            ParcelaCelda.cultivo_id,
            func.sum(ParcelaCelda.area_m2).label("area_m2"),
        )
        .filter(ParcelaCelda.parcela_id == parcela.id,
                ParcelaCelda.cultivo_id.isnot(None))
        .group_by(ParcelaCelda.cultivo_id)
        .all()
    )
    if not filas:
        return []

    cultivos = {
        c.id: c for c in Cultivo.query.filter(
            Cultivo.id.in_([f.cultivo_id for f in filas])).all()
    }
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
    from app.calculos.desde_parcela import FW_MAX, FW_MIN

    superficie = sum(c.area_ha for c in reparto)
    if superficie <= 0:
        return None

    hay_medida = False
    acumulado = 0.0
    for c in reparto:
        sep = c.separacion_cintas_m or separacion_parcela
        ancho = c.ancho_mojado_m or ancho_parcela
        if sep and ancho and sep > 0:
            fw = min(max(ancho / sep, FW_MIN), FW_MAX)
            hay_medida = True
        else:
            fw = 1.0
        acumulado += fw * c.area_ha

    return round(acumulado / superficie, 4) if hay_medida else None
