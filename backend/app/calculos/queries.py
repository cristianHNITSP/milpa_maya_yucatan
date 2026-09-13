"""
Capa de acceso a datos GIS para el motor de cálculo SIMDES.
"""
from __future__ import annotations
from dataclasses import dataclass
from typing import Optional

from sqlalchemy import func, text
from app import db
from app.gis.models import (
    Municipio, ClimatologiaET0, IrradiacionMunicipio, FuenteDatoClimatico,
    Pozo, PozoMedicion,
)
from app.gis._helpers import FUENTE_IRRADIACION_PREFERIDA


@dataclass(frozen=True)
class DatoClimatico:
    """Estructura de datos para inyectar al engine puro."""
    mes: int
    # TASAS DIARIAS. Antes eran totales de un mes de 30 días; ver el
    # comentario largo de `gis.models.ClimatologiaET0`. El motor trabaja
    # en tasas de principio a fin y solo convierte a volumen donde de
    # verdad hace falta, con los días del calendario.
    et0_mm_dia: float           # mm/día (ET0 Penman-Monteith FAO-56)
    precipitacion_mm_dia: float # mm/día (NASA PRECTOTCORR)
    hsp: float                  # kWh/m2/día (Horas Solar Pico)

    # La altitud del municipio, del modelo digital de elevación. Solo se
    # usa para saber si la celda es COSTERA: ahí la precipitación de
    # satélite mezcla mar y tierra y deja de sostenerse (Progreso sale un
    # 62 % alta contra pluviómetro; tierra adentro POWER acierta dentro
    # de ±10 %). Ver `services/lluvia_observada.py`.
    #
    # `None` en las filas anteriores a que la ingesta la guardara: se
    # tratan como interior, que es lo que son 96 de los 106.
    altitud_m: float | None = None


def obtener_clima_municipio(municipio_id: int) -> list[DatoClimatico]:
    """
    Recupera la climatología mensual (12 meses) para un municipio.
    Une ET0 y Precipitación de NASA con HSP de la base de datos.
    """
    # 1. Clima NASA (ET0 + Precipitación)
    clima = (
        ClimatologiaET0.query
        .filter_by(municipio_id=municipio_id)
        .order_by(ClimatologiaET0.mes)
        .all()
    )
    if not clima or len(clima) < 12:
        return []

    # 2. Irradiación (HSP) — PREFIERE la fuente NASA (actualizada por la
    # rutina anual, ver app/tasks.py) y cae al seed (INIFAP, desactualizado)
    # solo si esa fuente no tiene datos para este municipio. Sin este
    # filtro, un municipio con las dos fuentes cargadas mezclaba filas de
    # ambas en el mismo dict por mes — de cuál "ganaba" dependía nada más
    # del orden en que Postgres las devolviera, no de cuál es la buena.
    irrad = (
        IrradiacionMunicipio.query
        .join(FuenteDatoClimatico, FuenteDatoClimatico.id == IrradiacionMunicipio.fuente_id)
        .filter(
            IrradiacionMunicipio.municipio_id == municipio_id,
            FuenteDatoClimatico.clave == FUENTE_IRRADIACION_PREFERIDA,
        )
        .order_by(IrradiacionMunicipio.mes)
        .all()
    )
    if not irrad:
        irrad = (
            IrradiacionMunicipio.query
            .filter_by(municipio_id=municipio_id)
            .order_by(IrradiacionMunicipio.mes)
            .all()
        )
    hsp_map: dict[int, float] = {
        r.mes: float(r.valor) for r in irrad
    } if irrad else {}

    return [
        DatoClimatico(
            mes=c.mes,
            et0_mm_dia=float(c.et0_mm_dia),
            precipitacion_mm_dia=float(c.precipitacion_mm_dia or 0.0),
            hsp=hsp_map.get(c.mes, 5.5),
            altitud_m=float(c.altitud_m) if c.altitud_m is not None else None,
        )
        for c in clima
    ]


class SinDatosClimaticos(RuntimeError):
    """No hay clima utilizable para unas coordenadas.

    Se prefiere fallar a inventar. Antes, cuando la interpolación no
    encontraba ninguna estación cerca, esta función rellenaba con 100 mm de
    ET0, 0 de lluvia y 5.5 de HSP. Eso no es un respaldo prudente: son los
    tres números de los que salen los litros, la bomba y los paneles, de
    modo que una parcela sin datos alrededor recibía una propuesta completa,
    con su costo y su equipo, calculada sobre cifras que nadie midió. Un
    error se ve; un número inventado se firma.

    Decisión explícita del proyecto: "prefiero que falle a que dé datos
    sesgados y mal informe". Quien la reciba la convierte en un 503 —el
    servicio no está en condiciones de contestar—, no en un 500.
    """


def obtener_clima_coordenadas(lat: float, lon: float) -> list[DatoClimatico]:
    """El clima mensual en un punto, interpolado de las estaciones cercanas.

    Levanta `SinDatosClimaticos` si falta cualquiera de las tres series en
    cualquier mes: no se completa un año a medias. Un solo mes inventado
    basta para mover el mes crítico, que es justo el que elige la bomba.
    """
    from app.gis.interpolacion import (
        interpolar_et0, interpolar_precipitacion, interpolar_irradiacion
    )

    resultados = []
    for mes in range(1, 13):
        et0 = interpolar_et0(lat, lon, mes)
        precip = interpolar_precipitacion(lat, lon, mes)
        hsp = interpolar_irradiacion(lat, lon, mes)

        # `is None` y no un `or`: cero milímetros de lluvia en un mes seco de
        # Yucatán es un dato REAL y frecuente, y con `or` se confundía con
        # "no hay dato". Aquí eso daba igual porque el respaldo también era
        # 0.0, pero en cuanto se distingue faltar de valer cero, la
        # diferencia importa.
        faltan = [n for n, v in (("ET0", et0), ("lluvia", precip),
                                 ("irradiación", hsp)) if v is None]
        if faltan:
            raise SinDatosClimaticos(
                f"Sin {', '.join(faltan)} para el mes {mes} en "
                f"({lat:.4f}, {lon:.4f})")

        resultados.append(DatoClimatico(
            mes=mes,
            et0_mm_dia=et0,
            precipitacion_mm_dia=precip,
            hsp=hsp
        ))
    return resultados


def obtener_profundidad_pozo(municipio_id: int) -> Optional[float]:
    """
    Estima la profundidad del pozo (nivel estático) promediando las 
    mediciones de la CNA para ese municipio.
    """
    # Subconsulta para obtener la medición más reciente por pozo
    subq = (
        db.session.query(
            PozoMedicion.pozo_id,
            func.max(PozoMedicion.fecha_medicion).label("ultima_fecha")
        )
        .group_by(PozoMedicion.pozo_id)
        .subquery()
    )

    resultado = (
        db.session.query(
            func.avg(PozoMedicion.nivel_estatico_m)
        )
        .join(Pozo, Pozo.id == PozoMedicion.pozo_id)
        .join(subq, (PozoMedicion.pozo_id == subq.c.pozo_id) & 
                    (PozoMedicion.fecha_medicion == subq.c.ultima_fecha))
        .filter(Pozo.municipio_id == municipio_id)
        .scalar()
    )

    return float(resultado) if resultado else None


def profundidad_de_municipio(municipio_id: int) -> tuple[Optional[float], Optional[str]]:
    """(profundidad, origen) para un municipio, sin rendirse a la primera.

    `obtener_profundidad_pozo` solo acierta cuando el municipio tiene pozos
    DENTRO de sus límites: 57 de los 106 de Yucatán. Los otros 49 caían a un
    18.0 fijo escrito en brain.py — teniendo los mismos pozos de CONAGUA a
    doce o veinte kilómetros y una interpolación ya escrita que los usa.

    Para Valladolid, que no tiene ninguno, esto devuelve 20.43 m apoyándose
    en Temozón (19.95 m a 12 km) y Tixcacalcupul (21.44 m a 18 km). El pozo
    real de la parcela demostrativa está a 22 m: 7 % de error, contra el
    21 % del respaldo fijo.

    El `origen` viaja hasta la respuesta de la API. Una profundidad medida y
    una interpolada valen distinto, y la propuesta tiene que poder decirlo.
    """
    medida = obtener_profundidad_pozo(municipio_id)
    if medida is not None:
        return medida, "medido"

    # El centroide se pide en SQL y no por el ORM: `:g::geometry` choca con
    # el prefijo `:` de los parámetros de SQLAlchemy y el CAST se lee como
    # dos puntos sueltos. Aquí no hace falta ningún parámetro geométrico.
    punto = db.session.execute(
        text("""
            SELECT ST_Y(centroide::geometry) AS lat,
                   ST_X(centroide::geometry) AS lon
              FROM gis.municipio
             WHERE id = :id AND centroide IS NOT NULL
        """),
        {"id": municipio_id},
    ).first()
    if punto is None or punto.lat is None:
        return None, None

    interpolada = obtener_profundidad_coordenadas(float(punto.lat), float(punto.lon))
    return (interpolada, "interpolado") if interpolada is not None else (None, None)


def obtener_profundidad_coordenadas(lat: float, lon: float) -> Optional[float]:
    """
    Estima la profundidad del pozo interpolando mediciones de pozos cercanos.
    """
    from app.gis.interpolacion import interpolar_nivel_freatico
    return interpolar_nivel_freatico(lat, lon)
