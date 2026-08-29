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

# Fracción del diámetro mojado que se usa como separación entre
# aspersores. Respaldo: el traslape real es del EMISOR y vive en
# `catalogo.tuberia.traslape`.
TRASLAPE_DEFECTO: float = 0.60

# m entre cintas de goteo, cuando la parcela no la ha medido.
SEPARACION_CINTAS_DEFECTO_M: float = 0.75

# Rango admisible para la fracción de superficie mojada. Fuera de él, o
# el dato está mal medido o el sistema no es goteo.
FW_MIN: float = 0.20
FW_MAX: float = 1.00

# m². Un mecate son 20 × 20 m. En Yucatán la tierra se mide así: la
# parcela de Valladolid son 4 mecates y media hectárea son 12.5.
AREA_MECATE_M2: float = 400.0

# Días con los que se convierte la demanda mensual en diaria. Es una
# aproximación: 104 de los 106 municipios tienen su mes crítico en abril
# (30 días, exacto) y los 2 restantes en marzo, donde el volumen diario
# sale 3.33 % ALTO — el lado seguro.
DIAS_MES: int = 30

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
