"""
Núcleo funcional del módulo de cálculo — SIMDES.
Refactorizado a "Cerebro Dinámico" bajo paradigma funcional y tipado estricto.
"""
from __future__ import annotations

from app import data as _d
import math
from typing import NamedTuple

# ─────────────────────────────────────────────────────────────
# Constantes de Ingeniería
# ─────────────────────────────────────────────────────────────
#
# Las eficiencias y las pérdidas YA NO VIVEN AQUÍ. Salen de
# `calculos.parametro` y llegan como argumento (ver calculos/parametros.py):
# eran los números que más movían el resultado y los únicos que no se
# podían corregir sin desplegar. Este módulo vuelve a ser lo que dice ser,
# funciones puras de ingeniería.
#
# El factor de conversión sí se queda: no es un supuesto, es la conversión
# entre metros cúbicos por metro de elevación y kilovatios hora —
# 3.6e6/(ρ·g), física. Ya NO es el 367 redondeado: se deriva de la
# gravedad y la densidad en `app/data/fisica.py` (367.3469 con g = 9.8),
# donde está el porqué del cambio. Aquí solo se reexporta con el nombre de
# siempre, para no romper importaciones ni pruebas.
_FACTOR_CONVERSION_KWH: float = _d.FACTOR_CONVERSION_KWH


class ResultadoAgronomico(NamedTuple):
    """Contenedor para balance hídrico mensual.

    `et0_mm` y `etc_mm` son del MES, no del día. Se dice porque la columna
    donde se guardaba se llama `eto_mm_dia`, y ahí acabó un valor mensual
    presentado como diario: el documento enseñaba «ET0 171.25 mm/d», que
    serían más de cinco metros de agua al mes.
    """
    mes: int
    et0_mm: float
    kc_mes: float
    etc_mm: float
    precipitacion_mm: float
    deficit_mm: float
    demanda_m3: float
    hsp: float
    potencia_hidraulica_w: float = 0.0
    potencia_fv_kwp: float = 0.0
    balance_kwh: float = 0.0
    # Las dos mitades del balance, no solo su resta.
    #
    # Se calculaban y se quedaban dentro de la función, así que las tres
    # columnas de energía del documento salían «Sin dato» — con el sistema
    # ya dimensionado y los números en la mano. El balance a secas dice si
    # sobra o falta; estas dicen CUÁNTO se pide y cuánto se puede dar, que
    # es lo que permite ver de dónde viene el problema en un mes flojo.
    energia_requerida_kwh: float = 0.0
    energia_disponible_kwh: float = 0.0

# ─────────────────────────────────────────────────────────────
# Funciones Puras
# ─────────────────────────────────────────────────────────────

def kc_del_dia(
    dias_desde_siembra: int,
    kc_inicial: float,
    kc_medio: float,
    kc_final: float,
    dias_inicial: int,
    dias_desarrollo: int,
    dias_media: int,
    dias_final: int,
) -> float:
    """Coeficiente de cultivo en un día del ciclo — curva de FAO-56.

        etapa inicial     Kc = kc_inicial
        desarrollo        interpolado kc_inicial -> kc_medio
        media             Kc = kc_medio
        final             interpolado kc_medio -> kc_final
        fuera del ciclo   0.0 — no hay planta que transpire

    Devolver 0 fuera del ciclo NO es un detalle: aplicar kc_medio los doce
    meses, que es lo que se hacía, pone al maíz transpirando a pleno
    desarrollo en enero, cuando la milpa se siembra con las lluvias.
    """
    if dias_desde_siembra < 0:
        return 0.0

    fin_inicial = dias_inicial
    fin_desarrollo = fin_inicial + dias_desarrollo
    fin_media = fin_desarrollo + dias_media
    fin_ciclo = fin_media + dias_final

    if dias_desde_siembra < fin_inicial:
        return kc_inicial
    if dias_desde_siembra < fin_desarrollo:
        avance = (dias_desde_siembra - fin_inicial) / dias_desarrollo
        return kc_inicial + (kc_medio - kc_inicial) * avance
    if dias_desde_siembra < fin_media:
        return kc_medio
    if dias_desde_siembra < fin_ciclo:
        avance = (dias_desde_siembra - fin_media) / dias_final
        return kc_medio + (kc_final - kc_medio) * avance
    return 0.0


def kc_del_mes(
    mes: int,
    fecha_siembra,
    etapas: dict,
    anio: int | None = None,
) -> float:
    """Kc medio del mes: el promedio de los Kc diarios.

    El motor razona por meses y la curva de FAO-56 es diaria, así que hay
    que promediarla. No se toma el Kc del día 15 como atajo: en el mes en
    que la planta pasa de desarrollo a etapa media, el día 15 puede estar a
    un lado o al otro y el mes entero se iría con él.
    """
    import calendar
    from datetime import date

    anio = anio or fecha_siembra.year
    dias_del_mes = calendar.monthrange(anio, mes)[1]

    suma = 0.0
    for dia in range(1, dias_del_mes + 1):
        transcurridos = (date(anio, mes, dia) - fecha_siembra).days
        suma += kc_del_dia(
            transcurridos,
            etapas["kc_inicial"], etapas["kc_medio"], etapas["kc_final"],
            etapas["dias_inicial"], etapas["dias_desarrollo"],
            etapas["dias_media"], etapas["dias_final"],
        )
    return round(suma / dias_del_mes, 4)


def calcular_deficit_hidrico(
    et0_mm: float,
    kc: float,
    precipitacion_mm: float,
    area_ha: float,
    eficiencia_riego: float,
    lluvia_efectiva: float,
    fraccion_riego: float = 1.0,
) -> tuple[float, float, float]:
    """Balance hídrico del mes. `deficit_mm = max(0, ETc − Pe)`.

    `eficiencia_riego` y `lluvia_efectiva` son OBLIGATORIOS a propósito.
    Los dos tenían valor por defecto —0.85 y un 0.50 escrito dentro— y ese
    0.85 era una tercera copia de la eficiencia del método de riego, que
    ya vive en `parcelas.metodo_riego.aprovechamiento`. Un valor por
    defecto aquí es una copia esperando a divergir.

    `fraccion_riego` es el criterio: 1.0 repone todo el déficit,
    valores menores son riego de auxilio (ver Parcela.criterio_riego).
    """
    etc_mm = et0_mm * kc
    pe_mm = precipitacion_mm * lluvia_efectiva
    deficit_mm = max(0.0, etc_mm - pe_mm) * fraccion_riego

    area_m2 = area_ha * 10_000.0
    demanda_m3 = (deficit_mm / 1_000.0) * area_m2 / eficiencia_riego

    return round(etc_mm, 2), round(deficit_mm, 2), round(demanda_m3, 2)


def balance_por_cultivo(
    et0_mm: float,
    precipitacion_mm: float,
    mes: int,
    reparto: list,
    *,
    eficiencia_riego: float,
    lluvia_efectiva: float,
    fraccion_riego: float = 1.0,
    fecha_siembra_defecto=None,
    eficiencia_por_metodo: dict | None = None,
    metodo_defecto: str | None = None,
) -> tuple[float, float, float, list[dict]]:
    """Balance del mes con VARIOS cultivos, cada uno con su Kc y su área.

    ── Por qué no basta con promediar el Kc ────────────────────────────

    Es lo que se hacía: un Kc pesado por superficie y una sola llamada a
    `calcular_deficit_hidrico`. Y da un número distinto, porque el clamp
    `max(0, ETc − Pe)` NO es lineal:

        Σ wᵢ·max(0, ETc_i − Pe)  ≥  max(0, Σ wᵢ·ETc_i − Pe)

    Promediar primero deja que un cultivo con Kc bajo —que ese mes no
    necesita riego— "preste" su lluvia sobrante al que sí lo necesita. Y
    esa agua no se mueve de un mecate a otro: cada uno recibe la lluvia
    que le cae encima.

    La diferencia se anula cuando TODOS están en déficit, que es lo que
    pasa en el mes crítico de Yucatán (marzo-mayo, con `Pe ≈ 0`). O sea
    que esto no cambia el equipo propuesto: cambia el desglose de los
    meses de lluvia, donde el promedio devolvía cero y aquí no.

    ── Lo que devuelve ─────────────────────────────────────────────────

    `etc_mm` y `deficit_mm` son medias ponderadas por área, para que el
    desglose mensual siga estando en milímetros interpretables. El que
    manda es `demanda_m3`, que es una SUMA y no un promedio.

    Se acumula sin redondear y se redondea una sola vez al final: sumar N
    valores ya redondeados mete una deriva que rompería la paridad exacta
    con `calcular_deficit_hidrico` cuando el reparto tiene un solo
    cultivo.

    ── Y por qué la EFICIENCIA también va por cultivo ──────────────────

    Cuando la parcela se riega con dos métodos, cada uno tiene su
    aprovechamiento (goteo 0.90, aspersión 0.75). La primera versión
    promediaba las dos por superficie y dividía UNA vez al final, y eso
    está mal por la misma razón que el Kc, en su forma recíproca:

        Σ (Aᵢ·dᵢ / ηᵢ)  ≠  (Σ Aᵢ·dᵢ) / η̄

    El promedio del recíproco no es el recíproco del promedio, y la
    desigualdad va siempre en el mismo sentido: dividir al final da MENOS
    agua de la que hace falta. Medido en la parcela de prueba (0.4 ha de
    maíz por aspersión, 0.2 de calabaza por goteo):

        correcto                       967.49 m³/mes
        una sola eficiencia (η̄ = 0.80) 953.79 m³/mes   −1.42 %

    Un 1.4 % de agua de menos todos los meses no se nota mirando, y es
    justo por eso que había que medirlo. `eficiencia_por_metodo` es
    `{clave: aprovechamiento}`; sin él se usa `eficiencia_riego` para
    todos, que es el camino de una sola técnica y no cambia en nada.
    """
    pe_mm = precipitacion_mm * lluvia_efectiva
    superficie_ha = sum(c.area_ha for c in reparto)
    if superficie_ha <= 0:
        return 0.0, 0.0, 0.0, []

    etc_pesado = 0.0
    deficit_pesado = 0.0
    demanda_m3 = 0.0
    desglose: list[dict] = []

    for c in reparto:
        # La curva de cada cultivo, o su Kc medio si le faltan las
        # duraciones. Se decide POR CULTIVO: se admite maíz con curva y
        # calabaza con Kc fijo en la misma parcela.
        siembra = c.fecha_siembra or fecha_siembra_defecto
        usa_curva = bool(siembra) and bool(c.etapas) and all(
            c.etapas.get(k) for k in
            ("dias_inicial", "dias_desarrollo", "dias_media", "dias_final")
        )
        kc_i = kc_del_mes(mes, siembra, c.etapas) if usa_curva else c.kc_medio

        etc_i = et0_mm * kc_i
        deficit_i = max(0.0, etc_i - pe_mm) * fraccion_riego

        # La eficiencia de SU método, no la media de la parcela. Ver el
        # bloque de la desigualdad recíproca en el docstring.
        metodo_i = getattr(c, "metodo_riego_clave", None) or metodo_defecto
        eta_i = eficiencia_riego
        if eficiencia_por_metodo and metodo_i in eficiencia_por_metodo:
            eta_i = eficiencia_por_metodo[metodo_i]
        demanda_i = (deficit_i / 1_000.0) * (c.area_ha * 10_000.0) / eta_i

        etc_pesado += etc_i * c.area_ha
        deficit_pesado += deficit_i * c.area_ha
        demanda_m3 += demanda_i

        desglose.append({
            "cultivo_id": c.cultivo_id,
            "nombre": c.nombre,
            "area_ha": round(c.area_ha, 4),
            "kc": round(kc_i, 4),
            "origen_kc": "curva" if usa_curva else "kc_medio",
            "etc_mm": round(etc_i, 2),
            "deficit_mm": round(deficit_i, 2),
            "demanda_m3": round(demanda_i, 2),
            # Con qué se riega y qué aprovecha. Va en el desglose para que
            # el agua de cada cultivo se pueda comprobar a mano: sin la
            # eficiencia, `demanda_m3` no se puede reproducir desde
            # `deficit_mm` y `area_ha`.
            "metodo_riego": metodo_i,
            "eficiencia_riego": round(eta_i, 4),
        })

    return (round(etc_pesado / superficie_ha, 2),
            round(deficit_pesado / superficie_ha, 2),
            round(demanda_m3, 2),
            desglose)

# Conducción por omisión, para quien no sepa qué manguera tiene. Son los
# valores de la instalación de Valladolid, que es la única medida que
# tenemos: 24 m de manguera de 2" y una unión tipo "Te". Van marcados como
# supuesto en la propuesta, no como dato.
LONGITUD_TUBERIA_DEFECTO: float = _d.LONGITUD_TUBERIA_DEFECTO
DIAMETRO_TUBERIA_DEFECTO_PULG: float = _d.DIAMETRO_TUBERIA_DEFECTO_PULG
ACCESORIOS_DEFECTO: dict[str, int] = dict(_d.ACCESORIOS_DEFECTO)

# Factor K de pérdida local por accesorio. El 1.7 de la "Te" es el del
# informe; el resto son los valores habituales de manual.
FACTOR_K: dict[str, float] = dict(_d.FACTOR_K)

GRAVEDAD: float = _d.GRAVEDAD
VISCOSIDAD_CINEMATICA: float = _d.VISCOSIDAD_CINEMATICA
PULGADA_EN_M: float = _d.PULGADA_EN_M


def perdidas_por_friccion(
    caudal_m3_h: float,
    longitud_m: float = LONGITUD_TUBERIA_DEFECTO,
    diametro_pulg: float = DIAMETRO_TUBERIA_DEFECTO_PULG,
    accesorios: dict[str, int] | None = None,
    factores_k: dict[str, float] | None = None,
) -> dict:
    """Pérdida de carga por Darcy-Weisbach, con Churchill y accesorios.

    Antes esto era `longitud × 0.05` — un cinco por ciento por metro, sin
    diámetro, sin caudal y sin velocidad. No es una pérdida de carga: es un
    número puesto a mano, y estaba en TODOS los cálculos que ha hecho el
    sistema, porque nadie sobrescribía nunca esos dos valores por defecto.
    Para la tubería real de Valladolid daba 1.20 m donde la física da 0.48.

        v  = Q / A                       velocidad media
        Re = v·D/ν                       Reynolds
        f  = 1.8·[log₁₀(Re/7)]⁻²         Churchill, pared lisa
        hf = f·L·v²/(2·D·g)              Darcy-Weisbach
        hl = Σ K·v²/(2g)                 accesorios

    Churchill en su forma simplificada vale para régimen turbulento en
    pared lisa, que es el caso de la manguera de polietileno del riego.
    Por debajo de Re ≈ 2300 el flujo es laminar y la expresión deja de
    tener sentido; ahí se usa f = 64/Re, que es la solución exacta.

    Devuelve el desglose, no un número: la propuesta tiene que poder decir
    de dónde salió cada metro.
    """
    if caudal_m3_h <= 0 or diametro_pulg <= 0:
        return {"friccion_m": 0.0, "accesorios_m": 0.0, "total_m": 0.0,
                "velocidad_ms": 0.0, "reynolds": 0.0, "factor_friccion": 0.0}

    diametro_m = diametro_pulg * PULGADA_EN_M
    area_m2 = math.pi * (diametro_m / 2.0) ** 2
    velocidad = (caudal_m3_h / 3600.0) / area_m2
    reynolds = velocidad * diametro_m / VISCOSIDAD_CINEMATICA

    if reynolds < 2300:
        factor = 64.0 / reynolds if reynolds > 0 else 0.0
    else:
        # OJO CON EL PARÉNTESIS: el 1.8 va DENTRO, multiplicando al
        # logaritmo. La forma de Churchill/Swamee-Jain para pared lisa es
        #
        #     1/√f = 1.8·log₁₀(Re/7)      →      f = [1.8·log₁₀(Re/7)]⁻²
        #
        # Esto estuvo escrito como `1.8 * log₁₀(Re/7)**-2`, con el 1.8
        # FUERA, que es como venía transcrita la fórmula en el resumen del
        # informe que se usó de referencia. Da un factor ~5.8 veces mayor:
        # a Re = 18 615 daba f = 0.1535 donde la física da 0.0263.
        #
        # Se detectó contrastando contra Blasius (0.316·Re^-0.25), válida
        # para pared lisa entre Re 4·10³ y 10⁵, que es una fuente
        # independiente:
        #
        #     Re = 18 615   esta fórmula 0.0263   Blasius 0.0271
        #     Re = 100 000  esta fórmula 0.0179   Blasius 0.0178
        #
        # Con el 1.8 fuera, a Re = 10⁵ daba 0.1043 contra 0.0178 de
        # Blasius — un orden de magnitud, imposible de sostener.
        factor = (1.8 * math.log10(reynolds / 7.0)) ** -2

    carga_velocidad = velocidad ** 2 / (2 * GRAVEDAD)
    hf = factor * longitud_m * velocidad ** 2 / (2 * diametro_m * GRAVEDAD)
    tabla_k = factores_k if factores_k is not None else FACTOR_K
    k_total = sum(
        tabla_k.get(tipo, 0.0) * cantidad
        for tipo, cantidad in (accesorios if accesorios is not None
                               else ACCESORIOS_DEFECTO).items()
    )
    hl = k_total * carga_velocidad

    return {
        "friccion_m": round(hf, 3),
        "accesorios_m": round(hl, 3),
        "total_m": round(hf + hl, 3),
        "velocidad_ms": round(velocidad, 3),
        "reynolds": round(reynolds, 0),
        "factor_friccion": round(factor, 4),
    }


def calcular_cdt(
    profundidad_pozo_m: float,
    presion_riego_m: float,
    abatimiento_m: float = 0.0,
    perdidas_m: float = 0.0,
) -> float:
    """Carga Dinámica Total (m.c.a).

        CDT = nivel estático + abatimiento + presión de riego + pérdidas

    Los cuatro términos entran como número. El abatimiento —cuánto baja el
    espejo de agua con la bomba trabajando— faltaba por completo; las
    pérdidas ahora vienen de `perdidas_por_friccion`, no de un porcentaje.

    Medido sobre el caso de Valladolid: el nivel estático y la presión de
    riego son el 96 % de la CDT. El abatimiento y la fricción, el 4 %
    restante — que es rigor, no impacto.
    """
    return round(
        profundidad_pozo_m + abatimiento_m + presion_riego_m + perdidas_m, 2
    )


def calcular_potencia_bombeo(
    demanda_m3_mes: float,
    cdt_m: float,
    hsp: float,
    eta_bomba: float,
    eta_transporte: float,
    eta_panel: float,
    dias_mes: int = _d.DIAS_MES,
) -> tuple[float, float]:
    """Potencia hidráulica (W) y fotovoltaica (kWp) del mes.

    Las tres eficiencias entran como argumento; ver la cabecera del módulo.
    """
    if hsp <= 0 or dias_mes <= 0:
        return 0.0, 0.0

    vol_diario_m3 = demanda_m3_mes / dias_mes

    # Eh (kWh) = (V * CDT) / (3.6e6/(ρ·g) * η_bomba * η_transporte)
    eh_kwh = (vol_diario_m3 * cdt_m) / (
        _FACTOR_CONVERSION_KWH * eta_bomba * eta_transporte
    )

    # Pfv (kWp) = Eh / (HSP * η_panel)
    pfv_kwp = eh_kwh / (hsp * eta_panel)

    # Ph (W) = (Pfv * 1000) * η_panel — potencia de diseño en la entrada
    # del conjunto, que es la que el selector compara contra el catálogo.
    ph_w = (pfv_kwp * 1_000.0) * eta_panel

    return round(ph_w, 2), round(pfv_kwp, 3)
