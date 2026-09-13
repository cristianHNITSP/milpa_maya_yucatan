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
ET0/evaporación daba 0.876 cuando las dos series se comparaban en
unidades distintas (ver el comentario de la consulta); en mm/día — apenas por encima del 0.85 que FAO pone como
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
from app.utils.cubeta import fuera_de_rango, kp_fao56
from app.utils.penman import viento_a_2m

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

    # ── Tasa contra tasa, no mes contra mes ─────────────────────────────
    #
    # La ET0 se guarda como tasa diaria y la evaporación de cubeta como el
    # acumulado del mes de CALENDARIO. Cruzarlas sin normalizar comparaba
    # peras con manzanas: hasta hace poco la ET0 era un total de un mes
    # ficticio de 30 días, así que la razón salía +3.3 % alta en los meses
    # de 31 y −6.7 % baja en febrero. Ese sesgo iba DENTRO del Kp implícito
    # de 0.876 que este módulo publicaba.
    #
    # Comprobado que la cubeta es de calendario y no de 30 días: la razón
    # `feb / promedio(ene, mar)` vale 0.969 en nuestra ET0 (base de 30 días
    # conocida, o sea la curvatura pura del ciclo) y 0.871 en la cubeta; lo
    # que sobra, 0.898, se acerca al 0.933 que predice 28/30 y está lejos
    # del 1.00 que daría una serie ya normalizada.
    #
    # Se divide la cubeta entre sus días en vez de multiplicar la ET0: así
    # las dos quedan en mm/día, que es la unidad en que el resto del motor
    # razona desde que se quitó el par ×30/÷30.
    filas = db.session.execute(text("""
        SELECT m.id, m.nomgeo, c.mes,
               c.et0_mm_dia::float      AS et0_penman,
               COALESCE(c.viento_10m_era5_ms, c.viento_10m_ms)::float AS viento_10m,
               c.rh_pct::float          AS rh,
               (e.valor / EXTRACT(DAY FROM (
                   make_date(2001, c.mes, 1) + INTERVAL '1 month - 1 day'
               )))::float               AS evaporacion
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

    # ── El Kp, fila a fila ──────────────────────────────────────────────
    #
    # La precedencia es POR FILA y no global porque durante una re-ingesta
    # conviven municipios de las dos clases: los ya recalculados guardan
    # sus insumos y los que faltan no. Un criterio global obligaría a
    # esperar a que terminen los 106 para poder mirar ninguno.
    #
    # El viento que pide la ec. 34 es el de 2 m sobre la superficie de
    # referencia. Se usa el de ERA5 trasladado por la ec. 47 —el mismo que
    # entra en Penman— y no el WS2M guardado, que es viento de dentro del
    # dosel y aquí describiría una cubeta que no existe. Si la fila no
    # tiene ERA5 se cae al WS10M de NASA, que es lo que había.
    #
    # Ojo con la consecuencia: el Kp de la ec. 34 BAJA cuando sube el
    # viento, así que corregir el viento no acerca las dos fuentes, las
    # separa. Se deja así porque el criterio es usar el dato correcto, no
    # el que hace cuadrar el contraste.
    #
    # Es la única pieza que este módulo comparte con `penman.py` —una
    # conversión de altura, no un modelo— y se deja dicho para que la
    # independencia de las dos estimaciones siga siendo cierta.
    detalle = []
    con_fao = 0
    acotados = 0
    for f in filas:
        if f.viento_10m is not None and f.rh is not None:
            u2 = viento_a_2m(f.viento_10m)
            kp_fila = kp_fao56(u2, f.rh)
            origen_kp = "fao56"
            avisos = fuera_de_rango(u2, f.rh)
            con_fao += 1
            if avisos:
                acotados += 1
        else:
            kp_fila = kp
            origen_kp = "parametro"
            avisos = []

        et0_cubeta = kp_fila * f.evaporacion
        # Contra la de Penman, que es la que usa el cálculo.
        diferencia = (et0_cubeta - f.et0_penman) / f.et0_penman
        detalle.append({
            "municipio_id": f.id, "municipio": f.nomgeo, "mes": f.mes,
            "et0_penman_mm": round(f.et0_penman, 2),
            "evaporacion_mm": round(f.evaporacion, 2),
            "et0_cubeta_mm": round(et0_cubeta, 2),
            "kp_fila": round(kp_fila, 4),
            "origen_kp": origen_kp,
            "avisos_kp": avisos,
            "diferencia": round(diferencia, 4),
        })

    # Kp implícito: qué coeficiente haría que las dos fuentes coincidieran.
    # Si se aleja mucho del rango de FAO (0.65-0.85), o la climatología o la
    # evaporación tienen un problema.
    kp_implicito = sum(f.et0_penman / f.evaporacion for f in filas) / len(filas)

    # ── Dónde vive el desacuerdo ────────────────────────────────────────
    #
    # El promedio global es el número menos útil de este módulo: dice que
    # hay desacuerdo pero no dónde, y una sola cifra invita a mover un
    # parámetro hasta que "cuadre".
    #
    # Medido sobre los 552 pares, el desacuerdo NO se reparte y NO es
    # estacional: es POR MUNICIPIO. 139 de los 552 (25 %) dan una razón
    # ET0/cubeta mayor que 1, que en una cubeta clase A es imposible —la
    # cubeta es una lámina de agua libre y siempre evapora más que el pasto
    # de referencia—, y esos 139 se agrupan en unos pocos municipios:
    # Tecoh 10 meses de 12, Sotuta 11, Temax 9; mientras Tekax, Mocochá y
    # Motul no tienen ninguno.
    #
    # ── Y se puede saber cuál de las dos fuentes es la rara ─────────────
    #
    # Comparando cada municipio con sus cinco vecinos más cercanos, donde
    # ni la ET0 ni la evaporación pueden cambiar mucho en 30 km:
    #
    #                      ET0 vs vecinos    cubeta vs vecinos     Kp
    #     Tecoh                 −1.1 %            −24.0 %         1.167
    #     Sotuta                −1.7 %            −16.9 %         1.084
    #     Peto                  −2.0 %            −19.1 %         1.039
    #     Tekax                 −0.6 %            +24.5 %         0.714
    #     Mocochá               +0.5 %            +12.7 %         0.773
    #
    # Nuestra ET0 se queda dentro de ±2.6 % de su vecindario en TODOS los
    # casos extremos; la cubeta se va hasta ±24 %. La dispersión entre los
    # 46 municipios lo dice igual: 4.8 % la ET0 contra 10.5 % la cubeta.
    #
    # O sea que los municipios donde el Kp sale imposible son aquellos cuya
    # CUBETA está fuera de lugar para su zona, no aquellos donde nuestra
    # ET0 se dispara. Tiene sentido: cada cubeta es UNA estación, con su
    # emplazamiento, su exposición, su observador y su periodo de registro;
    # la ET0 viene de una malla continua. Y la cubeta clase A además deja
    # de medir bien con lluvias sobre 30 mm —hay que vaciarla varias veces
    # al día o se desborda, y si la lluvia supera a la evaporación la
    # lectura sale negativa (ver `Pan evaporation`, limitaciones).
    #
    # OJO CON LO QUE ESTO NO DEMUESTRA: que la ET0 sea coherente en el
    # espacio no dice que su NIVEL sea correcto. Un sesgo uniforme del 9 %
    # movería todos los Kp por igual y esta comparación no lo vería. Para
    # el nivel, el ancla es FAO-56 (Ejemplo 18 reproducido término a
    # término, ver `tests/test_penman_fao56.py`), no la cubeta.
    por_mes: dict[int, dict] = {}
    for d in detalle:
        m = por_mes.setdefault(d["mes"], {"registros": 0, "suma_kp": 0.0,
                                          "suma_kp_fao": 0.0, "imposibles": 0})
        razon = d["et0_penman_mm"] / d["evaporacion_mm"] if d["evaporacion_mm"] else 0.0
        m["registros"] += 1
        m["suma_kp"] += razon
        m["suma_kp_fao"] += d["kp_fila"]
        if razon >= 1.0:
            m["imposibles"] += 1

    por_municipio: dict[int, dict] = {}
    for d in detalle:
        m = por_municipio.setdefault(
            d["municipio_id"],
            {"municipio": d["municipio"], "registros": 0, "suma_kp": 0.0,
             "imposibles": 0})
        razon = d["et0_penman_mm"] / d["evaporacion_mm"] if d["evaporacion_mm"] else 0.0
        m["registros"] += 1
        m["suma_kp"] += razon
        if razon >= 1.0:
            m["imposibles"] += 1

    resumen_municipio = sorted(
        (
            {
                "municipio_id": mid,
                "municipio": v["municipio"],
                "registros": v["registros"],
                "kp_implicito": round(v["suma_kp"] / v["registros"], 4),
                "imposibles": v["imposibles"],
            }
            for mid, v in por_municipio.items()
        ),
        key=lambda x: -x["kp_implicito"],
    )

    resumen_mes = [
        {
            "mes": mes,
            "registros": v["registros"],
            "kp_implicito": round(v["suma_kp"] / v["registros"], 4),
            "kp_fao": round(v["suma_kp_fao"] / v["registros"], 4),
            # Cuántos municipios dan ET0 ≥ evaporación de cubeta ese mes.
            # No es una discrepancia de grado: es una imposibilidad física,
            # y señala el DATO, no el modelo.
            "imposibles": v["imposibles"],
        }
        for mes, v in sorted(por_mes.items())
    ]
    imposibles = sum(v["imposibles"] for v in por_mes.values())
    discrepantes = [d for d in detalle if abs(d["diferencia"]) > UMBRAL_DISCREPANCIA]

    # Cuánto se separa el Kp implícito del que PREDICE la regresión, que
    # es el criterio que sustituye a «¿cae dentro de 0.65-0.85?». La banda
    # plana mal-etiquetaba la mitad de los meses: exigirle a un mes de
    # invierno el mismo Kp que a uno de mayo no dice nada de la ET0.
    kps_predichos = [d["kp_fila"] for d in detalle if d["origen_kp"] == "fao56"]

    return {
        "registros": len(filas),
        "municipios": len({f.id for f in filas}),
        "kp": kp,
        "kp_por_fila": con_fao,
        "kp_por_parametro": len(filas) - con_fao,
        "kp_con_insumos_acotados": acotados,
        "kp_fao_medio": (
            round(sum(kps_predichos) / len(kps_predichos), 4)
            if kps_predichos else None
        ),
        "kp_implicito": round(kp_implicito, 4),
        "kp_en_rango_fao": 0.65 <= kp_implicito <= 0.85,
        "por_mes": resumen_mes,
        # Ordenado de peor a mejor: es la lista por la que se empieza a
        # mirar, porque el desacuerdo se agrupa por municipio y no por mes.
        "por_municipio": resumen_municipio,
        # El titular honesto: no "cuánto nos separamos de media" sino
        # cuántos pares son físicamente imposibles y en qué meses.
        "imposibles": imposibles,
        "diferencia_media": round(
            sum(d["diferencia"] for d in detalle) / len(detalle), 4),
        "umbral": UMBRAL_DISCREPANCIA,
        "discrepantes": sorted(
            discrepantes, key=lambda d: -abs(d["diferencia"]))[:20],
        "total_discrepantes": len(discrepantes),
        "detalle": detalle if municipio_id else [],
    }
