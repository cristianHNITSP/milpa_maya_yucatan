"""Cuándo prender la bomba, cuándo apagarla, y qué se ahorra al hacerlo así.

Todo sale del resultado del motor que ya existe: el agua de cada mes, el
caudal y la potencia de la bomba, los kWp del arreglo y las horas de sol.
No hay datos nuevos, hay una lectura nueva de los mismos: el motor dice
CUÁNTO; esto dice A QUÉ HORA.

── El modelo del día ──────────────────────────────────────────────────

El sol sale y se pone según la latitud y el día del año (FAO-56, ec. 24,
25 y 34). Entre esas dos horas la irradiancia sigue una campana de día
claro con PICO en 1 kW/m² —la condición estándar con la que se tasan los
paneles y con la que el motor fija la potencia de la bomba— y con área igual
a la HSP del mes:

    g(t) = sen(π · (t − salida) / N)^k,   ∫ g dt = HSP  →  N · B(k) = HSP

`B(k)` es la integral normalizada de la potencia k del seno; `k` se resuelve
por mes. Un seno simple (k = 1) con área HSP deja el pico en 0.8 kW/m² y la
bomba no llegaría nunca a su potencia de diseño: contradiría la tasación.

El arreglo entrega `kWp · 1000 · η_panel · g(t)` watts y la bomba mueve un
caudal proporcional a esa potencia, hasta su caudal de diseño. Es la misma
hipótesis con la que el motor dimensiona (energía del día = HSP a potencia
de diseño), así que el mes que dimensiona completa su agua justo con el sol
del día: si este módulo contara distinto, contradiría al cálculo.

Lo que sí añade es la PRESIÓN: con poca luz la bomba da agua, pero sin
fuerza. Un aspersor necesita casi toda su presión para que el chorro llegue
(`UMBRAL_ASPERSION`); una cinta de goteo reparte con bastante menos
(`UMBRAL_GOTEO`). La hora de arrancar es cuando se cruza ese umbral, y lo
que se bombea antes se cuenta y se dice.

Se recorre el día en pasos de cinco minutos acumulando agua; la hora de
apagar es la primera en que el acumulado llega a lo que pide el cultivo ese
mes. Es una recomendación sobre un día típico del mes, no un pronóstico: un
día nublado se apaga más tarde, y un día que llovió no se prende.
"""
from __future__ import annotations

import math

# Desde qué fracción de su potencia de diseño el agua sale con presión útil.
# Supuestos declarados (se publican en la respuesta): el aspersor necesita
# la mayor parte de su presión para que el chorro alcance; la cinta reparte
# con mucha menos.
UMBRAL_ASPERSION = 0.60
UMBRAL_GOTEO = 0.30

# Horario oficial de Yucatán: tiempo del centro, UTC−6, sin horario de
# verano desde la Ley de los Sistemas de Horario de 2022.
HUSO_UTC = -6.0

# ── Sin "plus ecológico" ─────────────────────────────────────────────────
#
# Este módulo devolvía un bloque `ecologico` (kWh de sol al año, m³
# bombeados y el CO₂ "que no se emite frente a la red", con el factor del
# SEN 2023 de la CRE), y el documento le dedicaba una sección con gráfica.
# Antes tuvo además un "ahorro de diésel" (0.35 L/kWh de un generador
# supuesto y 2.68 kg CO₂/L), que se retiró primero por el mismo motivo.
#
# Se quita entero. Pedido tal cual, dos veces: "la sección del PDF que dice
# ahorro de diésel no está bien fundamentado y es una funcionalidad que
# está de más", y luego "esto sobra: 4.4 El plus ecológico". El fondo es el
# mismo en los dos: compara contra un sistema que el agricultor NO tiene ni
# va a comprar (una planta a diésel, o la red eléctrica en un pozo que no
# la tiene), así que el "ahorro" es contra nada. El documento dimensiona un
# sistema; no hace falta que además lo venda.

PASO_MIN = 5
_MES_MEDIO_DOY = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344]
NOMBRE_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
              "agosto", "septiembre", "octubre", "noviembre", "diciembre"]


def _sol(lat: float, lng: float, mes: int) -> dict:
    """Salida y puesta del sol en hora del reloj, para el día medio del mes."""
    doy = _MES_MEDIO_DOY[mes - 1]
    phi = math.radians(lat)
    decl = 0.409 * math.sin(2 * math.pi * doy / 365 - 1.39)            # FAO-56 ec. 24
    ws = math.acos(max(-1.0, min(1.0, -math.tan(phi) * math.tan(decl))))  # ec. 25
    n_horas = 24.0 / math.pi * ws                                        # ec. 34
    # Ecuación del tiempo (Spencer) en minutos, y la corrección por estar al
    # este/oeste del meridiano del huso: el mediodía solar no cae a las 12.
    b = 2 * math.pi * (doy - 81) / 364
    eot_min = 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)
    meridiano = 15.0 * HUSO_UTC
    mediodia = 12.0 - (4.0 * (lng - meridiano) + eot_min) / 60.0
    return {"salida": mediodia - n_horas / 2, "puesta": mediodia + n_horas / 2,
            "mediodia": mediodia, "horas_luz": n_horas}


def _reloj(h: float | None) -> str | None:
    if h is None:
        return None
    total = int(round(h * 60))
    return f"{(total // 60) % 24:02d}:{total % 60:02d}"


def _integral_normalizada(k: float) -> float:
    """∫₀¹ sen(πx)^k dx = Γ((k+1)/2) / (√π · Γ(k/2 + 1))."""
    return math.gamma((k + 1) / 2) / (math.sqrt(math.pi) * math.gamma(k / 2 + 1))


def _forma(hsp: float, horas_luz: float) -> tuple[float, float]:
    """`(pico, k)` de la campana del día. Pico 1 kW/m² y `k` tal que el área
    sea la HSP; si la HSP no cabe ni con un seno simple, k = 1 y el pico sube
    lo necesario."""
    if horas_luz <= 0 or hsp <= 0:
        return 0.0, 1.0
    objetivo = hsp / horas_luz
    if objetivo >= _integral_normalizada(1.0):
        return objetivo / _integral_normalizada(1.0), 1.0
    bajo, alto = 1.0, 40.0
    for _ in range(60):
        medio = (bajo + alto) / 2
        if _integral_normalizada(medio) > objetivo:
            bajo = medio
        else:
            alto = medio
    return 1.0, (bajo + alto) / 2


def _dia(mes_fila: dict, sol: dict, *, kwp: float, eta_panel: float,
         potencia_bomba_w: float, caudal_m3h: float, metodo: str,
         turnos: int | None = None, area_m2: float | None = None) -> dict:
    """El día típico del mes, en pasos de cinco minutos.

    ── Solo cuenta el agua CON presión ─────────────────────────────────

    Antes el acumulado sumaba todo lo que salía de la bomba, también lo de
    la madrugada, cuando la potencia no alcanza para que el agua salga con
    presión. En un mes de poca demanda la meta del día se "completaba" con
    ese chorrito sin fuerza: la hora de apagar caía ANTES de la de prender
    ("Apagar 08:00" con la ventana de 10:15 a 13:35 al lado), que es un
    horario imposible. Ahora el agua sin presión se cuenta aparte —sirve
    para llenar un tanque— y la del cultivo es la que sale con presión, así
    que apagar siempre va después de prender.
    """
    hsp = float(mes_fila.get("hsp") or 0)
    demanda = float(mes_fila.get("demanda_m3_dia") or 0)
    n = sol["horas_luz"]
    g_pico, k = _forma(hsp, n)
    potencia_pico = kwp * 1000.0 * eta_panel * g_pico

    umbral = UMBRAL_ASPERSION if metodo == "aspersion" else UMBRAL_GOTEO
    paso_h = PASO_MIN / 60.0
    n_turnos = int(turnos) if turnos and int(turnos) > 1 else 1
    ventana_pico = [None, None]

    def recorrer(solo_con_presion: bool):
        """Un día entero. Con `solo_con_presion` la meta se junta solo con el
        agua que sale con fuerza; sin él, con toda la que mueve la bomba."""
        t = sol["salida"]
        acumulado = sin_presion = 0.0
        arranque = apagado = media = None
        cortes, curva = [], []
        while t <= sol["puesta"] + 1e-9:
            x = math.sin(math.pi * (t - sol["salida"]) / n) if n > 0 else 0.0
            g = g_pico * max(0.0, x) ** k
            potencia = max(0.0, kwp * 1000.0 * eta_panel * g)
            if g >= 0.8 * g_pico:
                ventana_pico[0] = t if ventana_pico[0] is None else ventana_pico[0]
                ventana_pico[1] = t
            fraccion = potencia / potencia_bomba_w if potencia_bomba_w > 0 else 0.0
            bombeando = demanda > 0.005 and apagado is None and fraccion > 0
            con_presion = bombeando and fraccion >= umbral - 1e-9
            cuenta = con_presion or (bombeando and not solo_con_presion)
            caudal = caudal_m3h * min(1.0, fraccion) if bombeando else 0.0
            if cuenta and arranque is None:
                arranque = t
            if cuenta:
                acumulado += caudal * paso_h
                if not con_presion:
                    sin_presion += caudal * paso_h
                if media is None and acumulado >= demanda / 2:
                    media = t
                # Con la tolerancia de MEDIO paso de integración, en los
                # cortes y en el apagado por igual: el día se recorre de 5
                # en 5 minutos y el dimensionado deja la demanda justo en el
                # borde (demanda == caudal × HSP), así que exigir la
                # igualdad exacta convertía el error de discretización en
                # "no alcanza" — o en un turno de menos.
                holgura = caudal * paso_h * 0.5
                while (len(cortes) < n_turnos
                       and acumulado >= demanda * (len(cortes) + 1) / n_turnos - holgura):
                    cortes.append(t)
                if acumulado >= demanda - holgura:
                    apagado = t
                    # El último corte ES el apagado: si la holgura cerró el
                    # día, cierra también el turno que faltaba.
                    while len(cortes) < n_turnos:
                        cortes.append(t)
            elif bombeando:
                sin_presion += caudal * paso_h
            # Agua acumulada del día hasta esta hora: la misma integración
            # que decide la hora de apagar, para que quien la dibuje no tenga
            # que rehacerla.
            curva.append({"hora": round(t, 3), "potencia_w": round(potencia, 1),
                          "bombeando": bool(cuenta), "con_presion": bool(con_presion),
                          "agua_m3": round(min(acumulado, demanda) if demanda > 0 else 0.0, 3)})
            t += paso_h
        return acumulado, sin_presion, arranque, apagado, media, cortes, curva

    # Primero, solo con presión. Si un día claro no alcanza así —el mes que
    # dimensiona, típicamente: el motor cuenta TODA la energía del día—, se
    # riega desde que la bomba mueve agua, y se dice.
    acumulado, sin_presion, arranque, apagado, media, cortes, curva = recorrer(True)
    desde_primera_agua = False
    if demanda > 0.005 and apagado is None:
        acumulado, sin_presion, arranque, apagado, media, cortes, curva = recorrer(False)
        desde_primera_agua = True

    alcanza = demanda <= 0.005 or apagado is not None
    riega = demanda > 0.005
    deficit_mm = float(mes_fila.get("deficit_mm_dia") or 0)
    horario_turnos = []
    if riega and arranque is not None:
        desde = arranque
        for i, hasta in enumerate(cortes, start=1):
            horario_turnos.append({"turno": i, "desde": _reloj(desde), "hasta": _reloj(hasta),
                                   "minutos": int(round((hasta - desde) * 60)),
                                   "m3": round(demanda / n_turnos, 2)})
            desde = hasta
    return {
        "mes": mes_fila.get("mes"),
        "nombre": NOMBRE_MES[int(mes_fila.get("mes")) - 1],
        "salida_sol": _reloj(sol["salida"]),
        "puesta_sol": _reloj(sol["puesta"]),
        "horas_luz": round(n, 2),
        "hsp": round(hsp, 2),
        "potencia_pico_w": round(potencia_pico, 1),
        "pico_desde": _reloj(ventana_pico[0]),
        "pico_hasta": _reloj(ventana_pico[1]),
        "demanda_m3_dia": round(demanda, 2),
        "sin_riego": demanda <= 0.005,
        "arranque": _reloj(arranque) if demanda > 0.005 else None,
        "apagado": _reloj(apagado) if demanda > 0.005 else None,
        "horas_bombeo": (round((apagado - arranque), 2)
                         if arranque is not None and apagado is not None else None),
        "alcanza": alcanza,
        "agua_bombeada_m3": round(min(acumulado, demanda) if demanda > 0 else 0.0, 2),
        # Lo que sale antes de que haya presión: con aspersión cae al pie
        # del aspersor en vez de repartirse.
        "agua_sin_presion_m3": round(sin_presion, 2),
        "umbral_potencia_w": round(potencia_bomba_w * umbral, 1),
        # Cuánto sobra de sol ese mes: la energía del día menos la que pide
        # el riego. Es lo que se podría usar en otra cosa (un tanque, otra
        # carga) sin comprar nada.
        "excedente_kwh": round(float(mes_fila.get("balance_kwh") or 0.0), 2),
        # Si llueve al menos lo que el cultivo pide en UN día, ese día no se
        # prende. Es la regla práctica, en milímetros, que se puede leer de
        # un pluviómetro.
        # ── Lluvia: en milímetros, en litros y en la hora de apagar ─────
        #
        # "No regar si llovió 2.5 mm" no se lo explica nadie. Un milímetro
        # de lluvia es un litro de agua sobre cada metro cuadrado; con el
        # área sembrada de la zona se dice cuánta agua puso esa lluvia, y si
        # cayó la mitad, a qué hora apagar en vez de la de siempre.
        "no_regar_si_llueve_mm": round(deficit_mm, 1),
        "lluvia_media_mm": round(deficit_mm / 2, 1),
        "lluvia_litros_m2": round(deficit_mm, 1),
        "lluvia_pone_m3": (round(deficit_mm * area_m2 / 1000.0, 1)
                           if area_m2 and deficit_mm else None),
        "apagado_si_llovio_media": _reloj(media) if riega else None,
        # True: un día claro no junta el agua solo con presión, así que la
        # bomba va desde que empieza a sacar agua (la del arranque sale con
        # poca fuerza). La pantalla y el documento lo dicen.
        "desde_primera_agua": desde_primera_agua if riega else False,
        "turnos": n_turnos if riega else None,
        "horario_turnos": horario_turnos,
        "curva": curva[::6],   # cada 30 min: suficiente para dibujar
    }


def horario_de_riego(resultado: dict, lat: float | None = None,
                     lng: float | None = None) -> dict | None:
    """El horario recomendado de cada mes.

    `lat`/`lng` solo hacen falta para resultados guardados antes de que el
    motor publicara `supuestos.ubicacion`. `None` si no hay con qué.
    """
    if not isinstance(resultado, dict):
        return None
    ubic = ((resultado.get("supuestos") or {}).get("ubicacion") or {})
    lat = ubic.get("lat", lat)
    lng = ubic.get("lng", lng)
    meses = ((resultado.get("agronomia") or {}).get("desglose_mensual") or [])
    ing = resultado.get("ingenieria") or {}
    hid = resultado.get("hidraulica") or {}
    if lat is None or lng is None or not meses:
        return None
    kwp = float(ing.get("potencia_fv_kwp") or 0)
    eta_panel = float(ing.get("eficiencia_panel") or 0)
    potencia_bomba = float(ing.get("potencia_hidraulica_w") or 0)
    caudal = float(hid.get("caudal_diseno_m3h") or 0)
    if kwp <= 0 or eta_panel <= 0 or potencia_bomba <= 0 or caudal <= 0:
        return None
    dist = resultado.get("distribucion") or {}
    metodos = (resultado.get("agronomia") or {}).get("metodos_riego") or []
    # Con mezcla manda la aspersión: es la que no admite bombear a medias.
    metodo = "aspersion" if "aspersion" in metodos or hid.get("tipo_riego") == "aspersion" else "goteo"

    area = (resultado.get("supuestos") or {}).get("area") or {}
    area_m2 = float(area.get("efectiva_ha") or area.get("parcela_ha") or 0) * 10_000 or None
    turnos = dist.get("sectores")
    filas = [
        _dia(m, _sol(float(lat), float(lng), int(m["mes"])), kwp=kwp,
             eta_panel=eta_panel, potencia_bomba_w=potencia_bomba,
             caudal_m3h=caudal, metodo=metodo, turnos=turnos, area_m2=area_m2)
        for m in meses
    ]
    for f in filas:
        if f["turnos"] and f["horas_bombeo"]:
            f["minutos_por_turno"] = int(round(f["horas_bombeo"] * 60 / f["turnos"]))

    return {
        "metodo": metodo,
        "ubicacion": {"lat": lat, "lng": lng},
        "supuestos": {
            "umbral_presion": UMBRAL_ASPERSION if metodo == "aspersion" else UMBRAL_GOTEO,
            "huso_utc": HUSO_UTC,
            "potencia_bomba_w": potencia_bomba,
            "caudal_m3h": caudal,
            "kwp": kwp,
            "eficiencia_panel": eta_panel,
        },
        "meses": filas,
        "meses_sin_riego": [f["nombre"] for f in filas if f["sin_riego"]],
        "consejos": _consejos(filas, metodo),
    }



def _consejos(filas: list[dict], metodo: str) -> list[str]:
    consejos = []
    activos = [f for f in filas if not f["sin_riego"]]
    if metodo == "aspersion":
        consejos.append(
            "Con aspersión abre los turnos desde la hora de arranque: antes la "
            "bomba ya da agua, pero sin presión, y el aspersor la tira al pie. "
            "Si tienes tanque, llénalo en ese rato y riega después.")
        tarde = [f["nombre"] for f in activos if f["apagado"] and f["apagado"] > "14:00"]
        if tarde:
            consejos.append(
                "En " + ", ".join(tarde) + " el riego se alarga hasta la tarde. "
                "Si hay viento, deja esos turnos para el día siguiente temprano: "
                "con viento y calor el aspersor pierde más agua en el aire.")
    else:
        consejos.append(
            "Con goteo la bomba puede arrancar temprano, a menos caudal. La cinta "
            "reparte igual; lo importante es completar el agua del día.")
    if any(not f["alcanza"] for f in activos):
        consejos.append(
            "Hay meses en que un día típico no alcanza para toda el agua. Esos "
            "meses riega por turnos en dos días, o revisa si falta un panel.")
    consejos.append(
        "Apaga la bomba al completar el agua del día aunque siga habiendo sol: "
        "regar de más encharca, lava el suelo y no le da más a la planta.")
    consejos.append(
        "Para saber cuánto llovió basta un vaso recto de boca ancha al descubierto: "
        "los milímetros de agua que junta en el fondo son los milímetros de lluvia "
        "(1 mm = 1 litro sobre cada metro cuadrado). Si llegó a lo que dice el mes, "
        "ese día no prendas la bomba; si llegó a la mitad, apágala a la hora que "
        "dice «si llovió la mitad».")
    return consejos


def sol_de_la_parcela(resultado: dict, lat: float | None = None,
                      lng: float | None = None) -> list[dict] | None:
    """El sol de cada mes, que es el MISMO para todas las zonas de la parcela:
    salida, puesta, horas pico y la campana de irradiancia (W/m²).

    Es lo único del horario que se comparte. Las zonas difieren en su bomba,
    sus paneles y su agua, así que su hora de prender y de apagar es suya;
    el sol no. Repetir la gráfica de horas pico por zona hacía pensar que
    cada zona tenía otro sol.
    """
    if not isinstance(resultado, dict):
        return None
    ubic = ((resultado.get("supuestos") or {}).get("ubicacion") or {})
    lat = ubic.get("lat", lat)
    lng = ubic.get("lng", lng)
    meses = ((resultado.get("agronomia") or {}).get("desglose_mensual") or [])
    if lat is None or lng is None or not meses:
        return None
    salida = []
    for m in meses:
        sol = _sol(float(lat), float(lng), int(m["mes"]))
        hsp = float(m.get("hsp") or 0)
        g_pico, k = _forma(hsp, sol["horas_luz"])
        curva, pico = [], [None, None]
        t = sol["salida"]
        while t <= sol["puesta"] + 1e-9:
            x = math.sin(math.pi * (t - sol["salida"]) / sol["horas_luz"]) if sol["horas_luz"] > 0 else 0
            g = g_pico * max(0.0, x) ** k
            if g >= 0.8 * g_pico:
                pico[0] = t if pico[0] is None else pico[0]
                pico[1] = t
            curva.append({"hora": round(t, 3), "irradiancia_w_m2": round(g * 1000.0, 1)})
            t += 0.5
        salida.append({
            "mes": int(m["mes"]), "nombre": NOMBRE_MES[int(m["mes"]) - 1],
            "salida_sol": _reloj(sol["salida"]), "puesta_sol": _reloj(sol["puesta"]),
            "horas_luz": round(sol["horas_luz"], 2), "hsp": round(hsp, 2),
            "pico_desde": _reloj(pico[0]), "pico_hasta": _reloj(pico[1]),
            "curva": curva,
        })
    return salida


def horario_de_parcela(zonas: list[dict], lat: float | None = None,
                       lng: float | None = None) -> dict:
    """El horario de TODAS las zonas de una parcela y su sol compartido.

    `zonas`: `[{numero, resultado}]`, en el escenario que se mira. Cada zona
    trae su horario completo (bomba, turnos, lluvia); `apagar_todo` dice, mes
    a mes, a qué hora queda apagada la última bomba y de qué zona es.
    """
    filas = []
    for z in zonas:
        filas.append({"numero": z["numero"],
                      "horario": horario_de_riego(z.get("resultado"), lat=lat, lng=lng)})
    primera = next((z.get("resultado") for z in zonas if z.get("resultado")), None)
    apagar_todo = []
    for mes in range(1, 13):
        ultimas = [(f["horario"]["meses"][mes - 1]["apagado"], f["numero"]) for f in filas
                   if f["horario"] and f["horario"]["meses"][mes - 1].get("apagado")]
        primeras = [(f["horario"]["meses"][mes - 1]["arranque"], f["numero"]) for f in filas
                    if f["horario"] and f["horario"]["meses"][mes - 1].get("arranque")]
        apagar_todo.append({
            "mes": mes,
            "primera": min(primeras)[0] if primeras else None,
            "primera_zona": min(primeras)[1] if primeras else None,
            "ultima": max(ultimas)[0] if ultimas else None,
            "ultima_zona": max(ultimas)[1] if ultimas else None,
        })
    return {"sol": sol_de_la_parcela(primera, lat=lat, lng=lng),
            "zonas": filas, "apagar_todo": apagar_todo}
