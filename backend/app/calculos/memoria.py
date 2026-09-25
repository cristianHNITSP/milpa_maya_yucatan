"""La memoria de cálculo: todo el camino, paso a paso y con los números.

Un resultado sin su derivación no se puede auditar; solo se puede creer.
Este módulo reconstruye el camino entero —las doce iteraciones mensuales,
la elección del mes crítico, la carga contra la que empuja la bomba, la
fricción término a término y la conversión a paneles— cada fórmula con
sus valores YA SUSTITUIDOS, para que cualquiera con una calculadora llegue
al mismo número o encuentre dónde no llega.

── Se DERIVA de lo guardado, nunca se recalcula ────────────────────────

La memoria sale del dict que el motor produjo y que el proyecto guarda en
`escenarios_calculados`. Eso es lo que la hace persistir al cerrar la
pantalla, y lo que la hace honesta: recalcular hoy daría otros números si
el catálogo o la climatología cambiaron desde que se generó la propuesta,
y entonces la memoria estaría explicando un documento que ya no existe.

Es una función pura sobre ese dict. Ni base de datos, ni motor, ni red.

── La misma memoria en los dos sitios ──────────────────────────────────

La consumen el anexo del PDF (`reportes/generador.py`) y la pantalla de
detalle. Si cada uno armara su versión, tarde o temprano dirían cosas
distintas del mismo cálculo — que es exactamente lo que un documento
auditable no puede permitirse.
"""

MESES = ("", "enero", "febrero", "marzo", "abril", "mayo", "junio",
         "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre")

# Lo que el motor guarda como origen de un dato, en palabras.
_ORIGENES = {
    "medida": "medido en campo",
    "medido": "medido en campo",
    "marcado": "calculado de la geometría dibujada",
    "supuesto": "calculado de la geometría dibujada",
    "estimada": "estimado del catálogo",
    "estimado": "estimado del catálogo",
    "interpolado": "interpolado de estaciones cercanas",
    "preset": "elegido de una lista",
    "catalogo": "del catálogo",
    "sin_dato": "sin dato: se usa el supuesto",
    "respaldo": "valor de respaldo",
    "parametro": "de la tabla de parámetros",
    "bd": "de la tabla de parámetros",
    "curva": "curva fenológica del cultivo",
    "kc_medio": "coeficiente medio (sin fecha de siembra)",
    "chirps": "CHIRPS v2.0 (satélite con pluviómetros)",
    "nasa_power": "NASA POWER",
    "era5": "ERA5 (ECMWF)",
    "daily": "serie diaria 2015-2024",
    "metodo_riego": "del método de riego (goteo, aspersión…)",
    "escenario": "del escenario de supuestos",
    "reposicion_total": "se repone todo el déficit",
    "auxilio": "riego de auxilio",
    "geometria": "de la geometría del riego",
}


SIN_DATO = "Sin dato"


def _t(valor, decimales=3):
    """Un número legible, o "Sin dato" si no lo hay (nunca una raya, §3.1)."""
    if valor is None:
        return SIN_DATO
    if isinstance(valor, (int, float)):
        return f"{valor:,.{decimales}f}".rstrip("0").rstrip(".") if decimales else f"{valor:,.0f}"
    return str(valor)


def origen(clave):
    return _ORIGENES.get(str(clave), str(clave)) if clave else None


def _paso(concepto, formula, sustitucion, resultado, unidad=None, nota=None):
    return {"concepto": concepto, "formula": formula,
            "sustitucion": sustitucion, "resultado": resultado,
            "unidad": unidad, "nota": nota}


def construir(resultado: dict) -> dict:
    """`{'secciones': [...]}` con el cálculo entero, paso a paso.

    Cada sección lleva `pasos` (fórmula, sustitución, resultado) y puede
    llevar además una `tabla` cuando lo que hay que enseñar es una
    iteración y no un despeje.
    """
    if not isinstance(resultado, dict):
        return {"secciones": []}

    agro = resultado.get("agronomia") or {}
    hidr = resultado.get("hidraulica") or {}
    ing = resultado.get("ingenieria") or {}
    sup = resultado.get("supuestos") or {}
    critico = agro.get("mes_critico") or {}
    perdidas = hidr.get("perdidas") or {}
    presion = hidr.get("desglose_presion") or {}
    area = (sup.get("area") or {}) if isinstance(sup.get("area"), dict) else {}
    area_ha = area.get("efectiva_ha") or area.get("total_ha")

    secciones = []

    # ── 1. Con qué se entra ─────────────────────────────────────────────
    entradas = [
        _paso("Superficie que se riega", "área efectiva",
              "la sembrada, no la del polígono", _t(area_ha, 4), "ha"),
        _paso("Eficiencia del riego", "aprovechamiento del método",
              origen(sup.get("origen_eficiencia_riego")) or SIN_DATO,
              _t(sup.get("eficiencia_riego"), 2)),
        _paso("Lluvia aprovechable", "fracción de la lluvia que llega a la raíz",
              f"escenario {sup['escenario']}" if sup.get('escenario') else SIN_DATO,
              _t(sup.get("lluvia_efectiva"), 2)),
        _paso("Reposición", "criterio de riego",
              "1.0 repone todo el déficit; menos es riego de auxilio",
              _t(sup.get("fraccion_riego"), 4)),
    ]
    if sup.get("fraccion_mojada") is not None:
        entradas.append(_paso(
            "Suelo que moja el goteo", "fw = ancho de banda / separación",
            f"{sup.get('suelo') or 'suelo declarado'}"
            f" · {origen(sup.get('origen_fraccion_mojada')) or ''}",
            _t(sup.get("fraccion_mojada"), 4), None,
            "Corrige la curva de Kc solo en la etapa inicial y el desarrollo "
            "(FAO-56 ec. 60): mojar menos superficie reduce la evaporación "
            "del suelo, no la transpiración de la planta."))
    secciones.append({
        "clave": "entradas",
        "titulo": "1. Con qué se entra",
        "descripcion": "Los datos de la parcela y del escenario, con de dónde salió cada uno.",
        "pasos": entradas,
    })

    # ── 2. Las doce iteraciones ─────────────────────────────────────────
    desglose = agro.get("desglose_mensual") or []
    if desglose:
        filas = []
        for d in desglose:
            filas.append([
                MESES[d["mes"]] if 0 < d.get("mes", 0) < 13 else str(d.get("mes")),
                _t(d.get("et0_mm_dia")), _t(d.get("kc_mes")),
                _t(d.get("etc_mm_dia")), _t(d.get("precipitacion_mm_dia")),
                _t(d.get("deficit_mm_dia")), _t(d.get("demanda_m3_dia")),
                _t(d.get("hsp"), 2), _t(d.get("potencia_fv_kwp")),
            ])
        secciones.append({
            "clave": "meses",
            "titulo": "2. El balance de agua, mes a mes",
            "descripcion": (
                "El cálculo corre los doce meses y se queda con el que más "
                "agua pide. No se promedia: un sistema que solo aguanta el "
                "mes medio se queda corto justo cuando hace falta."),
            "tabla": {
                "cabecera": ["Mes", "ET0", "Kc", "ETc", "Lluvia",
                             "Déficit", "Agua", "HSP", "kWp"],
                "unidades": ["", "mm/día", "", "mm/día", "mm/día",
                             "mm/día", "m³/día", "h", ""],
                "filas": filas,
                "destacar": (critico.get("mes") or 0) - 1,
            },
            "pasos": [],
        })

    # ── 3. El mes que manda ─────────────────────────────────────────────
    mes_n = critico.get("mes") or 0
    nombre_mes = MESES[mes_n] if 0 < mes_n < 13 else SIN_DATO
    lluvia_efectiva = sup.get("lluvia_efectiva")
    pe = (critico.get("precipitacion_mm_dia") or 0) * (lluvia_efectiva or 0)
    eficiencia = sup.get("eficiencia_riego")
    secciones.append({
        "clave": "critico",
        "titulo": f"3. El mes que dimensiona: {nombre_mes}",
        "descripcion": (
            "De los doce, el que más agua pide. Todo el equipo se calcula "
            "para él: si aguanta el peor, aguanta el resto del año."),
        "pasos": [
            _paso("Evapotranspiración del cultivo", "ETc = ET0 × Kc",
                  f"{_t(critico.get('et0_mm_dia'))} × {_t(critico.get('kc_mes'))}",
                  _t(critico.get("etc_mm_dia")), "mm/día"),
            _paso("Lluvia aprovechable", "Pe = P × lluvia efectiva",
                  f"{_t(critico.get('precipitacion_mm_dia'))} × {_t(lluvia_efectiva, 2)}",
                  _t(pe), "mm/día"),
            _paso("Déficit a cubrir", "D = max(0, ETc − Pe) × reposición",
                  f"max(0, {_t(critico.get('etc_mm_dia'))} − {_t(pe)})"
                  f" × {_t(sup.get('fraccion_riego'), 4)}",
                  _t(critico.get("deficit_mm_dia")), "mm/día"),
            _paso("Volumen diario", "V = D × área × 10 ÷ eficiencia",
                  f"{_t(critico.get('deficit_mm_dia'))} × {_t(area_ha, 4)} × 10"
                  f" ÷ {_t(eficiencia, 2)}",
                  _t(critico.get("demanda_m3_dia")), "m³/día"),
            _paso("Caudal de diseño", "Q = V ÷ horas de sol",
                  f"{_t(critico.get('demanda_m3_dia'))} ÷ {_t(critico.get('hsp'), 2)}",
                  _t(hidr.get("caudal_diseno_m3h")), "m³/h",
                  "Entre las HORAS DE SOL, no entre las 24 del día: la bomba "
                  "es solar y solo trabaja mientras hay sol que la mueva."),
        ],
    })

    # ── 4. Contra qué empuja la bomba ───────────────────────────────────
    secciones.append({
        "clave": "cdt",
        "titulo": "4. La carga contra la que empuja la bomba",
        "descripcion": "Los cuatro términos que la bomba tiene que vencer, sumados.",
        "pasos": [
            _paso("Profundidad del pozo", "nivel estático",
                  origen(hidr.get("origen_profundidad")) or SIN_DATO,
                  _t(hidr.get("profundidad_estimada_m"), 2), "m"),
            _paso("Abatimiento", "cuánto baja el nivel al bombear",
                  "de la tabla de parámetros",
                  _t(hidr.get("abatimiento_m"), 2), "m"),
            _paso("Presión del riego",
                  "emisor + filtrado + distribución"
                  + (f" (emisor de la ficha de {', '.join(presion.get('emisores') or [])})"
                     if presion.get("origen_emisor") == "catalogo" and presion.get("emisores")
                     else " (emisor: valor típico del método)" if presion.get("origen_emisor") == "metodo" else ""),
                  f"{_t(presion.get('emisor_m'), 2)} + {_t(presion.get('filtrado_m'), 2)}"
                  f" + {_t(presion.get('distribucion_m'), 2)}",
                  _t(hidr.get("presion_riego_m"), 2), "m"),
            _paso("Pérdida por fricción", "tubería + accesorios",
                  f"{_t(perdidas.get('friccion_m'))} + {_t(perdidas.get('accesorios_m'))}",
                  _t(perdidas.get("total_m")), "m"),
            _paso("Carga dinámica total", "CDT = suma de los cuatro",
                  f"{_t(hidr.get('profundidad_estimada_m'), 2)}"
                  f" + {_t(hidr.get('abatimiento_m'), 2)}"
                  f" + {_t(hidr.get('presion_riego_m'), 2)}"
                  f" + {_t(perdidas.get('total_m'))}",
                  _t(hidr.get("cdt_calculada_m"), 2), "m"),
        ],
    })

    # ── 5. La fricción, término a término ───────────────────────────────
    secciones.append({
        "clave": "friccion",
        "titulo": "5. La fricción, término a término",
        "descripcion": (
            "Darcy-Weisbach con el factor de Churchill. La red entera se "
            "compra, pero el agua no la recorre seguida: la fricción se "
            "calcula sobre el camino más largo desde la bomba hasta el punto "
            "de riego más lejano, a caudal completo."),
        "pasos": [
            _paso("Longitud que se compra", "toda la red",
                  origen(hidr.get("origen_longitud_conduccion")) or SIN_DATO,
                  _t(hidr.get("longitud_conduccion_m"), 2), "m"),
            _paso("Longitud que roza", "camino del agua",
                  origen(hidr.get("origen_longitud_friccion")) or SIN_DATO,
                  _t(hidr.get("longitud_friccion_m"), 2), "m"),
            _paso("Velocidad del agua", "v = Q ÷ sección",
                  f"Q = {_t(hidr.get('caudal_diseno_m3h'))} m³/h",
                  _t(perdidas.get("velocidad_ms")), "m/s"),
            _paso("Número de Reynolds", "Re = v · D ÷ ν",
                  f"v = {_t(perdidas.get('velocidad_ms'))} m/s",
                  _t(perdidas.get("reynolds"), 0)),
            _paso("Factor de fricción", "Churchill",
                  f"Re = {_t(perdidas.get('reynolds'), 0)}",
                  _t(perdidas.get("factor_friccion"), 4)),
            _paso("Pérdida en la tubería", "hf = f · (L/D) · v²/2g",
                  f"f = {_t(perdidas.get('factor_friccion'), 4)},"
                  f" L = {_t(hidr.get('longitud_friccion_m'), 2)} m",
                  _t(perdidas.get("friccion_m")), "m"),
            _paso("Pérdida en accesorios", "Σ K · v²/2g",
                  "codos, tés y válvulas del tendido",
                  _t(perdidas.get("accesorios_m")), "m"),
        ],
    })

    # ── 6. De los metros de agua a los paneles ──────────────────────────
    secciones.append({
        "clave": "energia",
        "titulo": "6. De los metros de agua a los paneles",
        "descripcion": "La energía que hay que poner para mover ese volumen contra esa carga.",
        "pasos": [
            _paso("Potencia hidráulica", "Ph = ρ·g·Q·H ÷ (η bomba × η transporte)",
                  f"Q = {_t(hidr.get('caudal_diseno_m3h'))} m³/h,"
                  f" H = {_t(hidr.get('cdt_calculada_m'), 2)} m,"
                  f" η = {_t(sup.get('eta_bomba'), 2)} × {_t(sup.get('eta_transporte'), 2)}",
                  _t(ing.get("potencia_hidraulica_w"), 2), "W"),
            _paso("Energía del día", "E = Ph × horas de sol",
                  f"{_t(ing.get('potencia_hidraulica_w'), 2)} W"
                  f" × {_t(critico.get('hsp'), 2)} h",
                  _t(critico.get("energia_requerida_kwh")), "kWh"),
            _paso("Rendimiento del arreglo", "η FV = 1 − pérdidas",
                  f"suciedad {_t(sup.get('perdida_suciedad'), 2)}",
                  _t(ing.get("eficiencia_panel"), 4)),
            _paso("Potencia fotovoltaica", "Pfv = E ÷ (HSP × η FV)",
                  f"{_t(critico.get('energia_requerida_kwh'))} ÷"
                  f" ({_t(critico.get('hsp'), 2)} × {_t(ing.get('eficiencia_panel'), 4)})",
                  _t(ing.get("potencia_fv_kwp")), "kWp"),
        ],
    })

    # ── 7. Cuánto creerle ───────────────────────────────────────────────
    banda = agro.get("banda_demanda")
    if banda:
        secciones.append({
            "clave": "banda",
            "titulo": "7. Cuánto se puede creer este número",
            "descripcion": (
                "No es un intervalo estadístico: se deduce del ORIGEN de cada "
                "dato que entró. Medir en la parcela estrecha la banda; "
                "estimar del catálogo la ensancha."),
            "pasos": [
                _paso("Agua del mes crítico", "valor ± banda",
                      f"±{_t(banda.get('banda_pct'), 1)} %",
                      f"entre {_t(banda.get('min'), 2)} y {_t(banda.get('max'), 2)}",
                      "m³/día"),
            ],
        })

    return {"secciones": secciones}
