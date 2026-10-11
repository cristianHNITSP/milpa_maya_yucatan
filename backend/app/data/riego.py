"""Valores de respaldo del riego y la hidráulica.

TODOS tienen su gemelo en `calculos.parametro`, que es de donde el motor
los toma de verdad. Esto es el último recurso: cuando no hay base
—una prueba unitaria, una instalación antes de su primera migración— el
cálculo sigue dando un número en vez de reventar.

Si un valor de aquí es el que está mandando en producción, algo está
mal: significa que su fila no llegó a la tabla.
"""

# ── Conducción por omisión ──────────────────────────────────────────
# Son las medidas de la instalación de Valladolid, la única conducción
# medida que existe. Van marcadas como SUPUESTO en la propuesta, nunca
# como dato de la parcela.
LONGITUD_TUBERIA_DEFECTO: float = 24.0
DIAMETRO_TUBERIA_DEFECTO_PULG: float = 2.0
ACCESORIOS_DEFECTO: dict[str, int] = {"te": 1}

# Coeficientes de pérdida local. La tabla viva es `calculos.accesorio_k`.
# El 1.7 de la "te" es el que usa el informe de Valladolid.
FACTOR_K: dict[str, float] = {
    "te": 1.7,
    "codo_90": 0.9,
    "codo_45": 0.4,
    "valvula_compuerta": 0.2,
    "valvula_globo": 10.0,
    "check": 2.5,
}

# m/s dentro de la conducción. Por encima de 1.5 el golpe de ariete al
# cerrar deja de ser despreciable.
VELOCIDAD_MAX_DEFECTO: float = 1.5

# L/h por metro de cinta. 1 L/h cada 30 cm es el formato más común en
# México y es el caudal que cita el informe de Valladolid.
CAUDAL_CINTA_DEFECTO_LPH_M: float = 3.33

# L/h de UN gotero: el mismo formato de arriba (1 L/h). Con la separación
# entre goteros que eligió el agricultor, el caudal por metro de cinta es
# este ÷ esa separación (un gotero cada 50 cm → 2 L/h por metro).
CAUDAL_GOTERO_DEFECTO_LPH: float = 1.0

# Fracción del diámetro mojado que se usa como separación entre
# aspersores. Respaldo: el traslape real es del EMISOR y vive en
# `catalogo.tuberia.traslape`.
TRASLAPE_DEFECTO: float = 0.60

# m entre cintas de goteo, cuando la parcela no la ha medido.
SEPARACION_CINTAS_DEFECTO_M: float = 0.75

# Cuánto de la superficie debe mojar la franja de goteo cuando la separación
# entre cintas se ESTIMA de la tierra: una cinta cada `ancho mojado / esto`.
# En tierra arenosa el agua casi no se abre a los lados, así que las cintas
# van más juntas; en barrosa se abre más y pueden ir más separadas (nunca
# más que las hileras del cultivo: ver `desde_parcela.separacion_con_origen`).
# La mitad: el borde de lo que FAO-56 da como típico del goteo lineal sobre
# hileras (ver FW_GOTEO_FAO_* abajo) con margen para la raíz.
FW_OBJETIVO_GOTEO: float = 0.50


def separacion_por_tierra(ancho_mojado_m) -> float | None:
    """Cada cuánto conviene una cinta en esta tierra (m), o None."""
    if not ancho_mojado_m:
        return None
    return round(float(ancho_mojado_m) / FW_OBJETIVO_GOTEO, 2)


# Rango admisible para la fracción de superficie mojada. Fuera de él, o
# el dato está mal medido o el sistema no es goteo.
FW_MIN: float = 0.20
FW_MAX: float = 1.00


# ── Lo que FAO-56 tabula para el goteo (Tabla 20) ───────────────────────
#
# La fracción de superficie mojada típica del riego por goteo. Sirve de
# CONTRASTE, no de sustituto: nuestra fracción sale de la geometría real
# de cada parcela y esa es la que se usa. Pero cuando la geometría dice
# 0.94 —«prácticamente no queda franja seca», que es la descripción de la
# aspersión— hay que decirlo, porque uno de los dos números está mal y no
# se sabe cuál.
#
# Que estemos por encima tiene una parte legítima: la Tabla 20 describe
# emisores PUNTUALES cuyos bulbos no se tocan, en cultivos de marco ancho.
# Una cinta con goteros cada 0.30 m es una fuente LINEAL y produce banda
# continua; sobre hileras a 0.80 m la geometría prohíbe que dé 0.30-0.40.
# Y FAO define su fracción a 0.15 m de PROFUNDIDAD, no en superficie.
#
# Y una parte que no lo es: el ancho de banda del que sale nuestro número
# no tiene fuente comprobada (ver `TexturaSuelo.fuente`).
FW_GOTEO_FAO_MIN: float = 0.30
FW_GOTEO_FAO_MAX: float = 0.40

# Desde dónde vale la pena avisar. 2× el techo de FAO deja pasar la
# diferencia explicable por la fuente lineal y caza el caso en que la
# fracción dice, en la práctica, «se moja todo».
FW_GOTEO_AVISO: float = 0.80


def fraccion_mojada(ancho_mojado_m, separacion_m) -> float | None:
    """`fw = ancho de la banda húmeda / separación entre líneas`, acotada.

    Qué parte de la superficie moja de verdad el goteo. Devuelve `None`
    cuando falta cualquiera de los dos datos: quien llama tiene que poder
    decir "no lo sé" en vez de inventar un 1.0 que se leería como medido.

    ── Por qué vive AQUÍ y no en quien la usa ──────────────────────────

    Estaba escrita tres veces: en `calculos/desde_parcela.py`, en
    `calculos/reparto.py` y —traducida a JS— en el panel de riego del
    frontend. Tres copias de una fórmula de dos líneas no parecen un
    problema hasta que una de las tres cambia; y este número escala la
    demanda de agua, así que divergir aquí es dimensionar dos bombas
    distintas para la misma parcela según por dónde entre el cálculo.
    Las dos de Python quedan resueltas con esta función. La de JS es un
    GEMELO declarado (ver `RiegoMedidoPanel.jsx`): calcula lo mismo para
    poder enseñarlo mientras se escribe, sin ir al servidor.

    Que las bandas se toquen (ancho ≥ separación) significa que se moja
    todo: la fracción es 1.0 y no más, de ahí el tope.
    """
    if ancho_mojado_m is None or separacion_m is None:
        return None
    ancho = float(ancho_mojado_m)
    separacion = float(separacion_m)
    if ancho <= 0 or separacion <= 0:
        return None
    return round(min(max(ancho / separacion, FW_MIN), FW_MAX), 4)

# m². Un mecate son 20 × 20 m. En Yucatán la tierra se mide así: la
# parcela de Valladolid son 4 mecates y media hectárea son 12.5.
AREA_MECATE_M2: float = 400.0

# ── Los días del mes, donde de verdad hacen falta ───────────────────────
#
# Aquí vivía `DIAS_MES = 30`, la mitad de un par: la ingesta multiplicaba la
# ET0 diaria por 30 (`tasks.py`) y el motor volvía a dividir entre 30 con esta
# constante. Se cancelaban, así que el dimensionamiento salía bien — pero los
# dos extremos estaban en archivos distintos y nada los ataba. Arreglar UNO
# solo dejaba febrero 6.7 % corto y los meses de 31 días 3.3 % largos, y eso
# no es cosmético: medido, 7 de los 106 municipios tienen menos de 7 % de
# margen entre su mes crítico y el segundo, o sea dentro de la banda en que
# ese sesgo VOLTEA cuál es el mes que dimensiona el sistema.
#
# La corrección no fue "usar días reales" sino quitar el par de en medio: la
# climatología guarda TASAS DIARIAS (`gis.climatologia_et0_municipio.
# et0_mm_dia`) y el motor trabaja en tasas de principio a fin. Así el
# calendario aparece UNA sola vez, aquí, y solo donde de verdad significa
# algo: convertir una tasa en un volumen de un periodo concreto.
def dias_del_mes(mes: int, anio: int | None = None) -> int:
    """Días que tiene ESE mes, del calendario y no de una convención.

    `anio` opcional porque solo cambia algo en febrero. Sin él se asume un
    año común (28), que es el lado prudente: un febrero bisiesto pediría un
    metro cúbico más de agua al mes, no uno menos.

    Mismo criterio que `engine.kc_del_mes`, que ya promedia el Kc sobre los
    días reales en vez de suponer treinta.
    """
    import calendar
    return calendar.monthrange(anio or 2001, mes)[1]

# Cuánto puede sobrar una bomba para seguir mereciendo estar en la lista.
#
# Las reglas de compatibilidad solo miran si el equipo ALCANZA: una bomba de
# 150 m de carga "cumple" para un pozo que pide 36. Y así el documento
# listaba, junto a una propuesta de $21,033, bombas de $45,630 con cuatro
# veces la carga necesaria y cinco veces el caudal.
#
# Eso no son alternativas: es ruido que hace desconfiar del documento entero
# —"¿por qué me recomienda algo de 45 mil si mi sistema cuesta 21?"— y además
# es mal consejo. Una bomba tan sobrada trabaja lejos de su punto de mejor
# rendimiento: gasta más energía por litro, así que pide más paneles, y el
# arranque en las horas flojas del día le cuesta más.
#
# 2.5 deja sitio de sobra para crecer o para un pozo que baje, sin llegar al
# disparate. No afecta a la ELECCIÓN —que ya toma la más barata que cumple—
# solo a lo que se enseña como alternativa.
HOLGURA_MAXIMA: float = 2.5

# Cuánto más caro puede ser un equipo para seguir siendo una ALTERNATIVA.
#
# `HOLGURA_MAXIMA` acota lo sobredimensionado; esto acota lo desproporcionado
# en precio, que no es lo mismo. Un panel de 465 W entra de sobra en las
# reglas técnicas, pero si cuesta $45,521 frente a los $2,805 del elegido, el
# arreglo pasa de $5,611 a $136,565 — veinticuatro veces.
#
# Enseñarlo como "alternativa" es una broma, y de las que hacen desconfiar
# del documento entero: quien lo lee no sabe si el sistema le va a costar
# 21 mil o 136 mil.
#
# Se compara el COSTO DEL CONJUNTO y no el precio unitario, porque es lo que
# de verdad se paga: un panel caro pero muy potente puede salir a cuenta si
# hacen falta menos. Tres veces deja sitio a la marca de prestigio o al
# equipo con mejor garantía, sin llegar al disparate.
HOLGURA_COSTO: float = 3.0

# Cuántas alternativas enseñar por tipo de equipo.
#
# El documento listaba las 20 que pasan el filtro, y una lista de veinte no
# se compara: se hojea. Ocupaba una página entera de paneles y empujaba el
# resto del documento sin ayudar a decidir nada.
#
# Seis es lo que cabe de un vistazo, y como la lista viene ordenada por lo
# que cuesta el CONJUNTO, las seis primeras son las que de verdad compiten
# con la elegida. Quien quiera el catálogo completo lo tiene en la app.
MAX_ALTERNATIVAS: int = 6
