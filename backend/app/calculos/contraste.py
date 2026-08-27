"""
Contraste de la ET0 contra la cubeta clase A — SIMDES.

La ET0 con la que calcula el sistema sale de Penman-Monteith
(`app/utils/penman.py`). El informe de Valladolid menciona la cubeta
evaporímetro clase A como la alternativa de campo, y la base tiene 552
registros de evaporación mensual en 46 municipios que nadie consumía.

Esto NO cambia el cálculo. Es la segunda opinión:

    ET0_cubeta = Kp · E_cubeta

donde `Kp` es el coeficiente de cubeta (FAO-56 tabla 5, entre 0.65 y 0.85
según viento, humedad y borde de cultivo), y vive en `calculos.parametro`
para poder ajustarlo.

── Para qué sirve ──────────────────────────────────────────────────────

Una climatología puede estar mal y parecer bien: son 1272 números
plausibles. Contrastarla contra una medición física independiente es la
única forma barata de enterarse.

Medido sobre los 552 registros que tienen las dos fuentes, la razón
ET0/evaporación da 0.876 — apenas por encima del 0.85 que FAO pone como
techo. O sea que nuestra ET0 es coherente con la evaporación observada,
tirando un 3 % a lo alto. Eso es un resultado, no una casualidad: dos
fuentes independientes que coinciden.

Lo que este módulo aporta es el aviso cuando dejen de coincidir en algún
municipio, que es cuando hay que ir a mirar.
"""
from __future__ import annotations

from sqlalchemy import text

from app import db
from app.calculos.parametros import cargar as cargar_parametros

# Cuánto puede separarse la ET0 de Penman de la de cubeta antes de que
# valga la pena mirarlo. Un 25 % es holgado a propósito: los dos métodos
# miden cosas distintas y una diferencia moderada es esperable; lo que se
# busca aquí es el municipio que se sale de la nube, no el ruido.
UMBRAL_DISCREPANCIA = 0.25


def contrastar(municipio_id: int | None = None, escenario: str | None = None) -> dict:
    """Compara la ET0 de Penman con la que da la cubeta, mes a mes.

    Sin `municipio_id`, resume los 46 municipios que tienen las dos series.
    """
    parametros = cargar_parametros(escenario)
    kp = parametros["kp_cubeta"]

    filas = db.session.execute(text("""
        SELECT m.id, m.nomgeo, c.mes,
               c.valor::float           AS et0_penman,
               e.valor::float           AS evaporacion
          FROM gis.climatologia_et0_municipio c
          JOIN gis.evaporacion_municipio e
            ON e.municipio_id = c.municipio_id AND e.mes = c.mes
          JOIN gis.municipio m ON m.id = c.municipio_id
         WHERE e.valor > 0
           AND (:municipio_id IS NULL OR c.municipio_id = :municipio_id)
         ORDER BY m.nomgeo, c.mes
    """), {"municipio_id": municipio_id}).fetchall()

    if not filas:
        return {
            "registros": 0,
            "mensaje": ("No hay evaporación de cubeta para ese municipio: "
                        "solo 46 de los 106 la tienen."),
            "kp": kp, "detalle": [], "discrepantes": [],
        }

    detalle = []
    for f in filas:
        et0_cubeta = kp * f.evaporacion
        # Contra la de Penman, que es la que usa el cálculo.
        diferencia = (et0_cubeta - f.et0_penman) / f.et0_penman
        detalle.append({
            "municipio_id": f.id, "municipio": f.nomgeo, "mes": f.mes,
            "et0_penman_mm": round(f.et0_penman, 2),
            "evaporacion_mm": round(f.evaporacion, 2),
            "et0_cubeta_mm": round(et0_cubeta, 2),
            "diferencia": round(diferencia, 4),
        })

    # Kp implícito: qué coeficiente haría que las dos fuentes coincidieran.
    # Si se aleja mucho del rango de FAO (0.65-0.85), o la climatología o la
    # evaporación tienen un problema.
    kp_implicito = sum(f.et0_penman / f.evaporacion for f in filas) / len(filas)
    discrepantes = [d for d in detalle if abs(d["diferencia"]) > UMBRAL_DISCREPANCIA]

    return {
        "registros": len(filas),
        "municipios": len({f.id for f in filas}),
        "kp": kp,
        "kp_implicito": round(kp_implicito, 4),
        "kp_en_rango_fao": 0.65 <= kp_implicito <= 0.85,
        "diferencia_media": round(
            sum(d["diferencia"] for d in detalle) / len(detalle), 4),
        "umbral": UMBRAL_DISCREPANCIA,
        "discrepantes": sorted(
            discrepantes, key=lambda d: -abs(d["diferencia"]))[:20],
        "total_discrepantes": len(discrepantes),
        "detalle": detalle if municipio_id else [],
    }
