"""
Lo que el dimensionamiento necesita saber de una parcela — SIMDES.

`/api/calculos/dimensionar` nació pidiéndolo todo por la query string:
área, Kc, método de riego, municipio. Funciona, pero deja fuera lo que la
parcela YA sabe de sí misma y nadie estaba leyendo — su criterio de
riego, su fecha de siembra, su conducción. Tres columnas guardadas que no
hacían nada, que es peor que no tenerlas: parece que el sistema las
respeta, y no.

Esto las junta. Con `?parcela_id=`, el cálculo sale de la parcela; lo que
llegue explícito en la query string sigue mandando, para que ningún
llamador existente cambie de comportamiento.
"""
from __future__ import annotations

from app import db
from app.parcelas.models import Cultivo, Parcela, ParcelaCelda


def kc_ponderado(parcela: Parcela) -> tuple[float | None, Cultivo | None]:
    """Kc de la parcela, pesando cada cultivo por la superficie que ocupa.

    Una milpa no es un monocultivo: en la misma parcela hay mecates de
    maíz y de calabaza, con Kc distintos. El frontend ya pondera así
    (utils/dimensionamiento.js::kcPonderado); esto es lo mismo del lado
    del servidor, para que un cliente que no sea la app obtenga el mismo
    número y no uno inventado.

    Devuelve además el cultivo DOMINANTE —el de más superficie—, que es de
    donde salen las etapas fenológicas: repartir el ciclo entre dos
    cultivos con calendarios distintos daría una curva que no es la de
    ninguno de los dos.
    """
    celdas = (
        db.session.query(ParcelaCelda.cultivo_id, ParcelaCelda.area_m2)
        .filter(ParcelaCelda.parcela_id == parcela.id,
                ParcelaCelda.cultivo_id.isnot(None))
        .all()
    )
    if not celdas:
        # Sin reparto por mecate, el cultivo de la parcela entera.
        if parcela.cultivo_id:
            cultivo = db.session.get(Cultivo, parcela.cultivo_id)
            if cultivo and cultivo.kc_medio is not None:
                return float(cultivo.kc_medio), cultivo
        return None, None

    cultivos = {
        c.id: c for c in Cultivo.query.filter(
            Cultivo.id.in_({cid for cid, _ in celdas})).all()
    }
    acumulado = 0.0
    superficie = 0.0
    por_cultivo: dict[int, float] = {}
    for cultivo_id, area in celdas:
        cultivo = cultivos.get(cultivo_id)
        area = float(area or 0)
        if cultivo is None or cultivo.kc_medio is None or area <= 0:
            continue
        acumulado += float(cultivo.kc_medio) * area
        superficie += area
        por_cultivo[cultivo_id] = por_cultivo.get(cultivo_id, 0.0) + area

    if superficie <= 0:
        return None, None

    dominante = cultivos.get(max(por_cultivo, key=por_cultivo.get))
    return round(acumulado / superficie, 4), dominante


def etapas_de(cultivo: Cultivo | None) -> dict | None:
    """Las cuatro duraciones y los tres Kc, o None si al cultivo le faltan."""
    if cultivo is None or cultivo.kc_medio is None:
        return None
    return {
        "kc_inicial": float(cultivo.kc_inicial or cultivo.kc_medio),
        "kc_medio": float(cultivo.kc_medio),
        "kc_final": float(cultivo.kc_final or cultivo.kc_medio),
        "dias_inicial": cultivo.dias_inicial,
        "dias_desarrollo": cultivo.dias_desarrollo,
        "dias_media": cultivo.dias_media,
        "dias_final": cultivo.dias_final,
    }


def contexto(parcela: Parcela) -> dict:
    """Todo lo que el motor puede sacar de la parcela, ya resuelto.

    Las claves coinciden con los argumentos de `dimensionar_proyecto`, así
    que la ruta las pasa tal cual y no hay una tercera traducción donde
    equivocarse.
    """
    kc, dominante = kc_ponderado(parcela)

    # El criterio: reponer todo el déficit o dar un riego de auxilio. La
    # fracción solo aplica al segundo; con reposición total es 1.0 aunque
    # la columna traiga otra cosa, para que un valor viejo no se cuele.
    fraccion = 1.0
    if parcela.criterio_riego == "auxilio" and parcela.fraccion_riego:
        fraccion = float(parcela.fraccion_riego)

    metodo = parcela.metodo_riego.clave if parcela.metodo_riego else None

    # Coordenadas del centroide, porque `municipio_id` viene vacío en las
    # parcelas: `gis.municipio.geom` está NULO en los 106 municipios, así
    # que el trazado no puede resolver dentro de cuál cae. Con el centroide
    # el cálculo usa la ruta por coordenadas, que además interpola clima y
    # profundidad de los puntos más cercanos en vez de promediar un
    # municipio entero — es la mejor de las dos.
    lat = lng = None
    if parcela.centroide is not None:
        from sqlalchemy import text
        punto = db.session.execute(
            text("SELECT ST_Y(centroide::geometry) AS lat, "
                 "       ST_X(centroide::geometry) AS lon "
                 "  FROM parcelas.parcela WHERE id = :id"),
            {"id": parcela.id},
        ).first()
        if punto and punto.lat is not None:
            lat, lng = float(punto.lat), float(punto.lon)

    return {
        "lat": lat,
        "lng": lng,
        "area_ha": (float(parcela.area_m2) / 10_000.0) if parcela.area_m2 else None,
        "kc": kc,
        "tipo_riego": metodo,
        "municipio_id": parcela.municipio_id,
        "fecha_siembra": parcela.fecha_siembra,
        "etapas_cultivo": etapas_de(dominante),
        "fraccion_riego": fraccion,
        "longitud_tuberia_m": (float(parcela.longitud_tuberia_m)
                               if parcela.longitud_tuberia_m else None),
        "diametro_tuberia_pulg": (float(parcela.diametro_tuberia_pulg)
                                  if parcela.diametro_tuberia_pulg else None),
        "accesorios": parcela.accesorios or None,
        # Para que la respuesta pueda decir de dónde salió cada cosa.
        "_origen": {
            "parcela_id": parcela.id,
            "cultivo_dominante": dominante.clave if dominante else None,
            "criterio_riego": parcela.criterio_riego,
            "conduccion": ("parcela" if parcela.longitud_tuberia_m
                           else "valores por omisión"),
        },
    }
