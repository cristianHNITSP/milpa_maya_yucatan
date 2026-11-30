"""El diccionario del bot: UNA fuente de datos para todo lo que sabe leer.

Qué magnitud y unidad canónica tiene cada campo, con qué palabras se
etiqueta (español, inglés y portugués), qué rango se toma y qué límites son
razonables. Las unidades y sus factores viven en `unidades.py`. De aquí
salen la extracción (`extraccion_specs.py`), la pantalla «Reglas del bot»
(`diccionario_publico()`, serializable a JSON) y lo que el bot aprende de las
correcciones de un técnico (`aprender_de_texto`).

Las etiquetas van en minúsculas y sin acentos; entre palabras se toleran
espacios, puntos y guiones ("altura máx." calza con "altura max").
"""
from __future__ import annotations

import copy
import json
import logging
import re
from pathlib import Path

from app.scraping import unidades as u
from app.scraping.dimensiones_tubo import tablas_publicas

logger = logging.getLogger(__name__)

# ── Etiquetas ────────────────────────────────────────────────────────────

# Los idiomas son DATOS: un grupo guarda `terminos` {código de idioma: [frases]}
# y `simbolos` (abreviaturas que no son de un idioma: "vmp", "p2"). Cualquier
# idioma nuevo (es-MX, de, zh, tr...) se suma con `cargar_glosario`, sin tocar
# código. Los de aquí son los de partida.

def _g(descripcion: str, es=(), en=(), pt=(), sim=()) -> dict:
    return {"descripcion": descripcion, "terminos": {"es": list(es), "en": list(en), "pt": list(pt)},
            "simbolos": list(sim)}


def _frases(grupo: dict) -> list[str]:
    return [u.limpiar(f).strip() for terminos in (*grupo["terminos"].values(), grupo["simbolos"])
            for f in terminos if u.limpiar(f).strip()]


def regex_de_frase(frase: str) -> str:
    """Regex de una etiqueta ya limpia. Las de una sola letra ("q", "h") solo
    valen seguidas de ":", "=" o un paréntesis; las cortas exigen frontera."""
    palabras = frase.split()
    rx = r"[\s.\-]*".join(re.escape(p) for p in palabras)
    previo = r"(?<![a-z0-9])" if frase[0].isascii() and frase[0].isalnum() else ""
    if len(frase) == 1 and frase.isascii() and frase.isalpha():
        return previo + rx + r"(?=\s*[:=(\[])"
    corta = len(frase.replace(" ", "")) <= 4 and frase[-1].isascii() and frase[-1].isalnum()
    return previo + rx + (r"(?![a-z0-9])" if corta else "")


def regex_de_grupo(frases: list[str]) -> str:
    # Las más largas primero: "carga maxima" antes que "carga".
    return "|".join(regex_de_frase(f) for f in sorted(set(frases), key=len, reverse=True))


# ── Campos numéricos ─────────────────────────────────────────────────────

CAMPOS: dict[tuple[str, str], dict] = {}


def _campo(tipo, campo, nombre, descripcion, magnitud, unidad, grupos, rango="max", decimales=3,
           minimo=0.0, maximo=None, respaldo=None, sin_digitos=False, grupo_general=0, extrae=True):
    CAMPOS[(tipo, campo)] = {
        "tipo_producto": tipo, "campo": campo, "nombre": nombre, "descripcion": descripcion,
        "magnitud": magnitud, "unidad": unidad, "grupos": grupos, "rango": rango, "decimales": decimales,
        "minimo": minimo, "maximo": maximo, "respaldo": respaldo, "sin_digitos": sin_digitos,
        # En qué grupo caen los términos del glosario que no dicen cuál (el genérico).
        "grupo_general": grupo_general,
        # False: el catálogo tiene la columna pero el bot todavía no la lee (solo muestra sus sinónimos).
        "extrae": extrae,
    }


_SOLO_HP = ["hp", "cv", "bhp", "horsepower", "caballo", "caballos", "cavalo", "cavalos"]

# Bomba ───────────────────────────────────────────────────────────────────
_campo("bomba", "potencia_hp", "Potencia", "Potencia del motor, en HP. Se acepta HP, CV, kW o W; manda la potencia útil (P2) sobre la que toma de la red (P1). Sin etiqueta, se toma una cifra en HP o CV del título.",
       "potencia", "hp", [
           _g("Potencia útil en el eje (P2)",
              es=["potencia util", "potencia nominal", "potencia de salida", "potencia al eje", "potencia en el eje",
                  "potencia hidraulica", "potencia del motor"],
              en=["rated power", "rated output power", "output power", "shaft power", "motor power"],
              pt=["potencia do motor", "potencia nominal", "potencia util"], sim=["p2"]),
           _g("Potencia", es=["potencia"], en=["power"], pt=["potencia"]),
           _g("Potencia que toma de la red (P1)",
              es=["potencia absorbida", "potencia de entrada", "potencia consumida"],
              en=["input power", "power input"], sim=["p1"]),
       ], decimales=2, respaldo=_SOLO_HP, grupo_general=1)
_campo("bomba", "carga_max_m", "Carga máxima", "Altura a la que la bomba empuja el agua, en metros. También se acepta en pies, bar, kPa o kg/cm2.",
       "carga", "m", [_g("Carga",
                         es=["altura manometrica total", "altura manometrica", "altura maxima", "altura total",
                             "altura de bombeo", "carga maxima", "carga dinamica", "carga total", "elevacion maxima",
                             "columna de agua maxima", "altura de elevacion", "columna maxima", "prevalencia maxima", "prevalenza massima",
                             "prevalencia", "prevalenza", "carga"],
                         en=["total dynamic head", "total head", "max head", "maximum head", "discharge head",
                             "manometric head", "maximum lift", "max lift", "max. lift", "head"],
                         pt=["altura manometrica", "altura maxima"], sim=["cdt", "tdh", "hmax", "h"])])
_campo("bomba", "caudal_max_m3h", "Caudal máximo", "Agua que entrega la bomba, en m3/h. Se acepta l/min, l/s, l/h y gpm. El volumen por día (m3/día) no se toma: no es un caudal.",
       "caudal", "m3/h", [_g("Caudal",
                             es=["caudal maximo", "caudal nominal", "rango operacion q", "rango de operacion q", "caudal",
                                 "capacidad"],
                             en=["maximum flow", "max flow", "max. flow", "flow rate", "flow", "capacity"],
                             pt=["vazao maxima", "vazao", "capacidade"], sim=["qmax", "q"])])
_campo("bomba", "profundidad_max_m", "Profundidad máxima", "Profundidad a la que puede trabajar sumergida, en metros (también pies).",
       "largo", "m", [_g("Profundidad",
                         es=["profundidad de instalacion", "profundidad de inmersion", "inmersion maxima", "sumersion maxima", "sumersion",
                             "profundidad de sumergencia", "profundidad maxima", "profundidad", "sumergencia"],
                         en=["installation depth", "immersion depth", "max immersion depth", "maximum immersion depth",
                             "submersion depth", "maximum depth", "max depth", "borehole depth", "depth", "submergence"],
                         pt=["profundidade maxima", "profundidade de imersao", "profundidade de instalacao",
                             "profundidade"]),
                     _g("Succión (bombas de superficie)",
                         es=["altura de aspiracion", "aspiracion maxima", "altura de succion", "succion maxima", "altura maxima de succion", "lift de succion",
                             "profundidad de succion", "profundidad de aspiracion"],
                         en=["max suction lift", "maximum suction lift", "suction lift", "max suction height",
                             "suction height", "max suction head", "suction head", "self priming height"],
                         pt=["altura de succao", "altura de sucção", "altura maxima de succao", "succao maxima"])])
_campo("bomba", "diametro_descarga_pulg", "Diámetro de descarga", "Diámetro de la salida de la bomba, en pulgadas. Se acepta pulgadas, mm y cm (se convierten).",
       "diametro", "pulg", [_g("Descarga",
                               es=["diametro de descarga", "diametro de salida", "salida de agua", "lumbrera de escape",
                                   "conector dentado", "puerto de salida", "conexion de impulsion", "impulsion",
                                   "descarga", "salida", "conexion", "rosca", "boca de salida", "boca de descarga"],
                               en=["outlet diameter", "outlet size", "discharge diameter", "discharge size", "discharge port",
                                   "outlet", "discharge", "connection", "port"],
                               pt=["diametro de saida", "diametro de descarga", "saida", "conexao", "rosca"])],
       decimales=2, minimo=0.25, maximo=12)

# Panel solar ─────────────────────────────────────────────────────────────
_campo("panel_solar", "potencia_w", "Potencia", "Potencia pico del panel, en W. Se acepta W, Wp, kW o vatios. Sin etiqueta, se toma la primera cifra en W del texto.",
       "potencia", "w", [_g("Potencia máxima",
                            es=["potencia maxima", "potencia nominal", "potencia pico", "potencia de pico", "potencia"],
                            en=["maximum power", "max power", "rated power", "peak power", "power at stc", "power"],
                            pt=["potencia maxima", "potencia nominal", "potencia de pico"],
                            sim=["pmax", "pmpp", "p max", "pmp"])],
       decimales=1, minimo=5, maximo=2000, respaldo=["w", "wp", "watt", "watts", "vatio", "vatios"])
_campo("panel_solar", "voltaje_mpp_v", "Voltaje en máxima potencia (Vmp)", "Voltaje al que el panel entrega su potencia máxima, en volts.",
       "voltaje", "v", [_g("Vmp",
                           es=["voltaje mpp", "tension en maxima potencia", "tension mpp", "voltaje nominal",
                               "tension de potencia maxima", "tension punto maxima potencia", "tension maxima potencia",
                               "voltaje de potencia maxima", "voltaje maximo", "voltaje de operacion"],
                           en=["voltage at pmax", "voltage at maximum power", "maximum power voltage", "max power voltage",
                               "max. power voltage", "operating voltage", "rated voltage", "voltage mpp"],
                           pt=["tensao de maxima potencia", "tensao mpp"],
                           sim=["vmp", "vmpp", "v mp", "v mpp", "vpm", "vpmax"])], decimales=2)
_campo("panel_solar", "corriente_mpp_a", "Corriente en máxima potencia (Imp)", "Corriente a máxima potencia, en amperes.",
       "corriente", "a", [_g("Imp",
                             es=["corriente mpp", "corriente en maxima potencia", "corriente nominal",
                                 "corriente de potencia maxima", "corriente punto maxima potencia",
                                 "corriente maxima potencia", "corriente de operacion", "corriente maxima"],
                             en=["current at pmax", "current at maximum power", "maximum power current",
                                 "max power current", "max. power current", "operating current", "rated current"],
                             pt=["corrente de maxima potencia", "corrente mpp"],
                             sim=["imp", "impp", "i mp", "i mpp", "ipm", "ipmax"])], decimales=2, maximo=25)  # un panel no pasa de 25 A: «4,825A» no es 4825
_campo("panel_solar", "voltaje_oc_v", "Voltaje de circuito abierto (Voc)", "Voltaje del panel sin carga, en volts.",
       "voltaje", "v", [_g("Voc",
                           es=["voltaje de circuito abierto", "voltaje circuito abierto", "tension de circuito abierto",
                               "tension circuito abierto", "voltaje abierto", "tension abierta"],
                           en=["open circuit voltage"],
                           pt=["tensao de circuito aberto", "tensao circuito aberto"],
                           sim=["voc", "v oc", "uoc"])], decimales=2)
_campo("panel_solar", "corriente_sc_a", "Corriente de cortocircuito (Isc)", "Corriente del panel en cortocircuito, en amperes.",
       "corriente", "a", [_g("Isc",
                             es=["corriente de cortocircuito", "corriente de corto circuito", "corriente corto circuito",
                                 "corriente cortocircuito"],
                             en=["short circuit current"],
                             pt=["corrente de curto circuito", "corrente curto circuito"],
                             sim=["isc", "i sc"])], decimales=2, maximo=25)
_campo("panel_solar", "eficiencia_pct", "Eficiencia", "Eficiencia del módulo, en por ciento.",
       "porcentaje", "%", [_g("Eficiencia", es=["eficiencia del modulo", "eficiencia", "rendimiento"],
                              en=["module efficiency", "efficiency"], pt=["eficiencia"])], decimales=2, minimo=10, maximo=25)  # la eficiencia de un panel vive en 10-25 %

# Controlador ─────────────────────────────────────────────────────────────
_campo("controlador", "potencia_max_w", "Potencia máxima", "Potencia que maneja el controlador, en W. Se acepta W, kW, HP o CV. Sin etiqueta, se toma la primera cifra con esas unidades.",
       "potencia", "w", [_g("Potencia",
                            es=["potencia maxima", "potencia nominal", "potencia de salida", "potencia", "capacidad"],
                            en=["maximum output power", "max power", "output power", "rated power", "power"],
                            pt=["potencia maxima", "potencia nominal"])],
       decimales=0, respaldo=[])

# Tubería, cinta y emisores ───────────────────────────────────────────────
_campo("tuberia", "caudal_lph", "Caudal del emisor", "Agua que entrega un gotero, aspersor o cañón, en l/h. Se acepta l/min, l/s, gpm y m3/h. Una tubería lisa solo acepta l/h.",
       "caudal", "l/h", [_g("Caudal",
                            es=["caudal nominal", "caudal del gotero", "caudal del emisor", "caudal por gotero",
                                "caudal por emisor", "caudal de descarga", "caudal por aspersor", "caudal del aspersor",
                                "gasto", "caudal", "emisor", "gotero", "goteo", "consumo", "descarga"],
                            en=["flow rate", "discharge rate", "nozzle flow", "water flow", "flow per emitter", "flow",
                                "dripper", "emitter", "discharge"],
                            pt=["vazao nominal", "vazao do emissor", "vazao do aspersor", "vazao do gotejador", "vazao"])],
       decimales=2, respaldo=None)
_campo("tuberia", "alcance_m", "Alcance", "Radio que moja un aspersor o cañón, en metros (también pies).",
       "largo", "m", [_g("Alcance",
                         es=["alcance maximo", "alcance", "radio de alcance", "radio de riego", "radio de mojado",
                             "radio de cobertura", "radio de accion", "radio"],
                         en=["throw radius", "radius of throw", "wetted radius", "coverage radius", "spray radius",
                             "radius", "throw"],
                         pt=["raio de alcance", "raio de cobertura", "raio molhado", "alcance do jato", "raio", "alcance"])],
       decimales=2)
# Un aspersor a veces anuncia el DIÁMETRO que moja: el alcance es la mitad (solo lo usa extraccion_specs).
_campo("tuberia", "alcance_diametro_m", "Diámetro de cobertura", "Diámetro que moja un aspersor, en metros (también pies). El alcance es la mitad; no es una columna del catálogo.",
       "largo", "m", [_g("Diámetro de cobertura",
                         es=["diametro de cobertura", "diametro de riego", "diametro de mojado", "diametro mojado",
                             "diametro de alcance"],
                         en=["coverage diameter", "wetted diameter", "throw diameter", "spray diameter",
                             "diameter of coverage"],
                         pt=["diametro de cobertura", "diametro de alcance", "diametro molhado"])], decimales=2)
_campo("tuberia", "longitud_tramo_m", "Largo del rollo o tramo", "Largo que completa el precio de un rollo o tramo, en metros (también pies).",
       "largo", "m", [_g("Rollo o tramo",
                         es=["rollos", "rollo", "tramo", "bobina", "carrete", "longitud", "largo", "metraje"],
                         en=["roll of", "roll", "spool", "coil", "reel", "length"],
                         pt=["rolo", "comprimento", "bobina"])], decimales=2)
_campo("tuberia", "presion_operacion_m", "Presión de operación", "Presión a la que trabaja el emisor, en m.c.a. Se acepta psi, bar, kPa, MPa, atm, kg/cm2 y m.c.a. Con un rango se toma el mínimo; si dice «nominal», manda esa.",
       "presion", "mca", [
           _g("Presión nominal", es=["presion nominal"], en=["nominal pressure"], pt=["pressao nominal"]),
           _g("Presión de trabajo",
              es=["presion de trabajo", "presion de operacion", "presion de servicio", "presion de funcionamiento",
                  "presion recomendada", "presion optima", "presion de riego", "presion de entrada",
                  "presion minima de trabajo"],
              en=["working pressure", "operating pressure", "recommended pressure", "inlet pressure",
                  "optimum pressure", "pressure range", "operating pressure range"],
              pt=["pressao de trabalho", "pressao de servico", "pressao de operacao", "pressao recomendada",
                  "pressao de entrada", "pressao minima"]),
       ], rango="min", decimales=2, minimo=0.1, maximo=200, sin_digitos=True, grupo_general=1)
_campo("tuberia", "diametro_nominal_mm", "Diámetro en mm", "Diámetro nominal en milímetros: 16 mm, Ø16, DN50.",
       "diametro_mm", "mm", [_g("Diámetro",
                                es=["diametro nominal", "diametro exterior", "diametro"],
                                en=["diameter", "outside diameter"], pt=["diametro"],
                                sim=["diam", "dia", "dn", "ø", "⌀"])],
       decimales=1, minimo=8, maximo=400)
_campo("tuberia", "diametro_nominal_pulg", "Diámetro en pulgadas", "Diámetro nominal en pulgadas: 2\", 1 1/2\", 1-1/2 in, 3/4 pulg. No necesita etiqueta.",
       "pulgadas", "pulg", [], decimales=3, respaldo=None)

# Estructura ──────────────────────────────────────────────────────────────
_campo("estructura", "longitud_tramo_m", "Largo del tramo", "Largo de la pieza de perfil, en metros (también pies).",
       "largo", "m", [_g("Tramo", es=["tramo", "tira", "pieza", "barra", "longitud", "largo"],
                         en=["length"], pt=["comprimento"])], decimales=2)

# Campos que el bot lee con su propio patrón (extraccion_specs.py) o que aún no lee: tienen grupo de etiquetas para
# que los sinónimos del glosario (en todos los idiomas) se vean y sirvan de respaldo al patrón.
_campo("bomba", "alimentacion", "Alimentación", "Tensión y tipo de corriente: 110 VDC, 24 volts dc, 220 VAC, 110 VCD (CD, CC y DC son corriente directa; CA y AC, alterna). El tipo sale del sufijo de la unidad o de «corriente directa/alterna», nunca de «corriente continua» sola (en fichas Lorentz es la corriente sostenida).",
       "voltaje", "v", [_g("Tensión de alimentación", es=["alimentacion", "voltaje nominal", "tension nominal"],
                           en=["supply voltage", "nominal voltage"], pt=["tensao nominal"])], decimales=1)
_campo("controlador", "voltaje_entrada_v", "Voltaje de entrada", "Rango o valor de la entrada del controlador, en volts: «30-300 V». Si no dice «entrada», se toma el rango MPPT.",
       "voltaje", "v", [_g("Ventana MPPT", es=["rango de voltaje mppt", "rango de tension mppt", "rango mppt"],
                           en=["recommended mppt voltage", "recommended mpp voltage", "mppt voltage range",
                               "mpp voltage range", "mppt range"], pt=["faixa de tensao mppt"]),
                       _g("Entrada",
                           es=["voltaje de alimentacion cd", "voltaje de alimentacion dc", "tension de alimentacion cd",
                               "voltaje de entrada", "tension de entrada", "rango de voltaje",
                               "rango de tension de entrada"],
                           en=["rated voltage dc", "input voltage range dc", "input voltage range", "dc input voltage",
                               "pv input voltage", "input voltage"],
                           pt=["tensao de entrada", "faixa de tensao de entrada"]),
                       _g("Voc máximo de entrada",
                           es=["voc maxima de entrada", "voc max de entrada", "voltaje maximo de entrada",
                               "tension maxima de entrada", "voltaje maximo fv", "tension maxima fv"],
                           en=["max pv input voltage", "max dc input voltage", "maximum input voltage",
                               "max input voltage", "maximum pv voltage"],
                           pt=["tensao maxima de entrada", "tensao maxima fv"])], decimales=1, grupo_general=1)
_campo("tuberia", "separacion_emisores_m", "Separación entre goteros", "Distancia entre emisores, en metros. Se acepta cm, mm y pulgadas cuando la etiqueta lo dice («espaciamiento entre goteros 30 cm»).",
       "separacion", "m", [_g("Separación", es=["separacion entre goteros", "espaciamiento entre goteros"],
                         en=["emitter spacing"], pt=["espacamento entre gotejadores"])], decimales=3)
_campo("tuberia", "clase_presion", "Clase de presión", "RD-26, cédula 40, SCH 80. Se lee con un patrón propio; las etiquetas son solo de consulta.",
       None, "", [_g("Clase", es=["clase de presion", "presion nominal"], en=["pressure class", "pressure rating"],
                     pt=["classe de pressao"])])
_campo("tuberia", "diametro_interior_mm", "Diámetro interior", "Diámetro interior en milímetros. Si la página lo escribe, ese manda; si no, en PVC y PEAD con diámetro nominal y clase (RD, cédula, clase) sale de la tabla oficial del fabricante (ver «tablas_tubo»).",
       "diametro_mm", "mm", [_g("Interior", es=["diametro interior"], en=["inner diameter", "inside diameter"],
                                pt=["diametro interno"])], decimales=1, minimo=4, maximo=400)


# ── Lo que antes no se leía: potencia FV de la bomba, panel completo, controlador y tubería ─────────────
# Los que tienen `magnitud` los lee `medir`; los demás (None) los lee un patrón propio de extraccion_specs.py y sus
# etiquetas son de consulta y de respaldo al cargar el glosario.

# Bomba: potencia fotovoltaica recomendada, en kW (= kWp). El mínimo y el máximo comparten las etiquetas genéricas.
_FV_GENERICA = _g("Potencia FV (recomendada o sin mín/máx)",
                  es=["potencia fv recomendada", "potencia fotovoltaica recomendada", "potencia solar recomendada",
                      "potencia fotovoltaica", "potencia fv", "potencia del generador fv",
                      "potencia del generador fotovoltaico", "potencia del generador solar", "potencia de paneles",
                      "potencia de los paneles", "potencia de modulos", "potencia del arreglo", "potencia del panel recomendada",
                      "arreglo fv", "arreglo fotovoltaico", "generador fv", "campo fotovoltaico", "potencia de entrada fv"],
                  en=["recommended pv power", "recommended solar power", "recommended pv array", "pv array power", "pv array",
                      "pv input power", "solar input power", "pv power", "pv generator power", "solar panel power",
                      "solar array", "recommended solar array"],
                  pt=["potencia fotovoltaica recomendada", "potencia fotovoltaica", "potencia do painel", "potencia dos paineis",
                      "potencia do gerador fotovoltaico", "potencia fv", "arranjo fotovoltaico", "potencia recomendada do painel"])
_campo("bomba", "fv_min_kwp", "Potencia FV mínima", "Potencia fotovoltaica mínima que mueve la bomba, en kWp. Se acepta W, Wp, kW y kWp; «4 × 400 W» o «4 paneles de 400 W» se multiplican. Un solo valor «recomendada» es mínimo y máximo a la vez.",
       "potencia", "kw", [_g("Potencia FV mínima",
                             es=["potencia fv minima", "potencia fotovoltaica minima", "potencia minima fv",
                                 "potencia minima fotovoltaica", "potencia minima de paneles", "potencia minima del generador fv",
                                 "potencia minima de entrada fv"],
                             en=["min pv power", "minimum pv power", "min pv input power", "minimum pv input power",
                                 "min solar input power", "pv power min", "min pv array"],
                             pt=["potencia fotovoltaica minima", "potencia minima do painel", "potencia fv minima",
                                 "potencia minima fotovoltaica"]),
                          copy.deepcopy(_FV_GENERICA)],
       rango="min", decimales=2, minimo=0.05, maximo=100, grupo_general=1)
_campo("bomba", "fv_max_kwp", "Potencia FV máxima", "Potencia fotovoltaica máxima que admite la bomba, en kWp (mismas unidades que la mínima).",
       "potencia", "kw", [_g("Potencia FV máxima",
                             es=["potencia fv maxima", "potencia fotovoltaica maxima", "potencia maxima fv",
                                 "potencia maxima fotovoltaica", "potencia maxima de paneles", "potencia maxima del generador fv",
                                 "potencia maxima de entrada fv"],
                             en=["max pv power", "maximum pv power", "max pv input power", "maximum pv input power",
                                 "max solar input power", "max pv array power", "max pv array", "pv power max"],
                             pt=["potencia fotovoltaica maxima", "potencia maxima do painel", "potencia fv maxima",
                                 "potencia maxima fotovoltaica", "potencia maxima dos paineis"]),
                          copy.deepcopy(_FV_GENERICA)],
       rango="max", decimales=2, minimo=0.05, maximo=100, grupo_general=1)

# La garantía, en años (las columnas existen en bomba, panel, controlador y tubería).
for _tipo in ("bomba", "panel_solar", "controlador", "tuberia"):
    _campo(_tipo, "garantia_anios", "Garantía", "Años de garantía del producto: «garantía de 2 años», «2 years warranty», «garantia: 24 meses» (se pasan a años enteros). Una garantía sin cifra («garantía de satisfacción») o la de rendimiento del panel (25 años de potencia lineal) no cuentan.",
           None, "", [_g("Garantía", es=["garantia", "garantia del fabricante", "garantia de fabrica", "garantia limitada"],
                         en=["warranty", "limited warranty", "manufacturer warranty", "product warranty"],
                         pt=["garantia", "garantia do fabricante", "garantia limitada"])], decimales=0, minimo=1, maximo=30)

# Panel solar
_campo("panel_solar", "num_celdas", "Número de celdas", "Celdas del módulo: «144 celdas», «cells: 144 (6×24)», «half-cut 144», «6 × 24 celdas» (se multiplica).",
       None, "", [_g("Celdas", es=["numero de celdas", "numero de celulas", "cantidad de celdas", "celdas", "celulas"],
                     en=["number of cells", "cell count", "no of cells", "cells"],
                     pt=["numero de celulas", "quantidade de celulas", "celulas"])], decimales=0, minimo=20, maximo=300)
_dimensiones = [_g("Dimensiones", es=["dimensiones", "medidas", "tamano del modulo", "dimensiones del modulo"],
                   en=["dimensions", "module dimensions", "size", "module size", "dimensions l x w x h"],
                   pt=["dimensoes", "dimensoes do modulo", "medidas"])]
_campo("panel_solar", "largo_mm", "Largo", "Lado mayor del módulo, en mm, de «2278 × 1134 × 35 mm» (también cm y pulgadas). Solo si parece un panel: largo de 300 a 3000 mm y espesor de 5 a 60 mm; las medidas de una caja de envío no cuentan.",
       None, "mm", copy.deepcopy(_dimensiones), decimales=0, minimo=300, maximo=3000)
_campo("panel_solar", "ancho_mm", "Ancho", "El segundo lado del módulo, en mm.", None, "mm", copy.deepcopy(_dimensiones), decimales=0, minimo=200, maximo=2000)
_campo("panel_solar", "espesor_mm", "Espesor", "El lado menor del módulo (el marco), en mm.", None, "mm", copy.deepcopy(_dimensiones), decimales=0, minimo=2, maximo=60)
_campo("panel_solar", "peso_kg", "Peso", "Peso neto del módulo, en kg (también lb). El peso bruto o de envío no cuenta.",
       "masa", "kg", [_g("Peso", es=["peso neto", "peso liquido", "peso del modulo", "peso del panel", "peso"],
                         en=["net weight", "module weight", "panel weight", "weight"],
                         pt=["peso liquido", "peso do modulo", "peso"], sim=["маса", "вага"])],
       decimales=2, minimo=0.5, maximo=100)
_campo("panel_solar", "coef_temp_pmax_pct", "Coeficiente de temperatura de Pmax", "Cuánto baja la potencia por cada °C sobre 25 °C, en %/°C. Se guarda negativo. Solo el de Pmax: el de Voc o Isc no cuenta.",
       None, "%/°C", [_g("γ (Pmax)",
                         es=["coeficiente de temperatura de pmax", "coeficiente de temperatura pmax", "coef de temperatura pmax",
                             "coef temp pmax"],
                         en=["temperature coefficient of pmax", "temperature coefficient pmax", "temp coefficient of pmax",
                             "temp coefficient pmax", "temperature coefficient (pmax)"],
                         pt=["coeficiente de temperatura de pmax", "coeficiente de temperatura pmax"],
                         sim=["γ pmax", "γ(pmax)", "γ pmp", "γ_pmp", "gamma pmax", "tc pmax"])], decimales=3, minimo=0.05, maximo=1.5)

# Controlador
_campo("controlador", "corriente_max_a", "Corriente máxima", "Corriente de salida del controlador, en amperes.",
       "corriente", "a", [_g("Corriente de salida",
                             es=["maxima corriente de la bomba", "maxima corriente", "corriente de salida maxima",
                                 "corriente maxima de salida", "corriente maxima",
                                 "corriente de salida", "corriente nominal", "corriente del motor"],
                             en=["max output current", "maximum output current", "max current", "maximum current",
                                 "max continuous current", "rated current", "output current"],
                             pt=["corrente maxima de saida", "corrente maxima", "corrente de saida", "corrente nominal"])],
       decimales=2, minimo=0.1, maximo=1000)
_campo("controlador", "eficiencia_pct", "Eficiencia", "Eficiencia del controlador, en por ciento. Manda la de conversión o la máxima sobre la de seguimiento MPPT.",
       "porcentaje", "%", [_g("Eficiencia nominal", es=["eficiencia nominal"],
                              en=["rated output efficiency", "rated efficiency"], pt=["eficiencia nominal"]),
                           _g("Eficiencia máxima o de conversión",
                              es=["eficiencia maxima de conversion", "eficiencia de conversion", "eficiencia maxima", "eficiencia max"],
                              en=["max conversion efficiency", "maximum conversion efficiency", "conversion efficiency",
                                  "maximum efficiency", "max efficiency", "peak efficiency"],
                              pt=["eficiencia maxima", "eficiencia de conversao", "eficiencia max"]),
                           _g("Eficiencia MPPT", es=["eficiencia mppt", "eficiencia de seguimiento"],
                              en=["mppt efficiency", "tracking efficiency"], pt=["eficiencia mppt"]),
                           _g("Eficiencia", es=["eficiencia", "rendimiento"], en=["efficiency"], pt=["eficiencia"])],
       decimales=2, minimo=50, maximo=100)
_campo("controlador", "proteccion_ip", "Protección IP", "Grado de protección: «IP65», «grado de protección IP66», «ingress protection IP54». Se guarda como «IP65».",
       None, "", [_g("Protección", es=["grado de proteccion", "proteccion ip", "grado ip", "clasificacion ip"],
                     en=["ingress protection", "protection degree", "protection class", "ip rating", "enclosure rating"],
                     pt=["grau de protecao", "classe de protecao"])])
_campo("controlador", "fases", "Fases del motor", "«monofásico», «1 fase», «1PH», «single phase» dan 1; «trifásico», «3 fases», «3PH», «three phase» dan 3. Si la página nombra las dos, no se toma ninguna.",
       None, "", [_g("Fases", es=["monofasico", "trifasico", "fases"], en=["single phase", "three phase", "phase"],
                     pt=["monofasico", "trifasico", "fases"])])

# Tubería: lo que AGUANTA (no la presión a la que trabaja un emisor).
_campo("tuberia", "presion_max_kg_cm2", "Presión máxima", "Presión que aguanta el tubo, en kg/cm2. Se acepta bar, psi, kPa, MPa; «PN10» son 10 bar, «clase 7» en PVC son 7 kg/cm2 y el RD o SDR del PVC se pasa por su tabla. Un emisor solo la da con «máxima».",
       "presion", "kg/cm2", [_g("Presión máxima", es=["presion maxima", "presion maxima de trabajo", "presion de rotura", "presion maxima admisible"],
                                en=["maximum pressure", "max pressure", "maximum working pressure", "max working pressure"],
                                pt=["pressao maxima", "pressao maxima de trabalho"]),
                             _g("Presión de trabajo del tubo", es=["presion de trabajo", "presion nominal", "presion de servicio"],
                                en=["working pressure", "pressure rating", "nominal pressure"],
                                pt=["pressao de trabalho", "pressao nominal"])],
       decimales=2, minimo=0.5, maximo=100, sin_digitos=True)


# Campos que el bot lee solo para derivar otro (el alcance es la mitad del diámetro de cobertura): no son del catálogo.
_SOLO_AUXILIARES = {"alcance_diametro_m"}


def campo_de(tipo_producto: str, campo: str) -> dict | None:
    return CAMPOS.get((tipo_producto, campo))


# ── Campos de texto y por patrón ─────────────────────────────────────────

CATEGORIAS: dict[tuple[str, str], dict] = {
    ("bomba", "tipo_bomba"): {"nombre": "Tipo de bomba", "descripcion": "Sumergible o de superficie, según las palabras que use la página.",
                              "valores": {
                                  "sumergible": ["sumergible", "sumergibles", "sumergida", "submersible", "submerged",
                                                 "pozo profundo", "bomba de pozo", "bomba para pozo", "bombas de pozo",
                                                 "bomba lapicero", "deep well", "deep-well", "borehole", "bore hole",
                                                 "bomba de inmersion", "submersivel", "submersa", "bomba de poco",
                                                 "poco profundo"],
                                  "superficie": ["de superficie", "periférica", "periferica", "perifer", "centrífuga de superficie",
                                                 "surface pump", "centrifugal surface", "booster pump", "booster",
                                                 "bomba jet", "jet pump", "autocebante", "autocebada", "self-priming",
                                                 "self priming", "surface mounted", "above ground", "above-ground",
                                                 "bomba superficial", "presurizadora", "pozo somero", "shallow well",
                                                 "autoaspirante", "autoescorvante", "poco raso", "bomba de superficie"]}},
    ("panel_solar", "tipo_celda"): {"nombre": "Tipo de celda", "descripcion": "Tecnología de la celda, con el nombre que usa el catálogo. Half-cut y bifacial no son un tipo de celda: no se mapean solos. El primero de la lista que aparezca gana.",
                                    "valores": {
                                        "Monocristalino TOPCon": ["topcon", "top con", "n-type topcon", "tipo n topcon"],
                                        "Monocristalino HJT": ["hjt", "heterojunction", "heterounion", "heterojuncao"],
                                        "Monocristalino PERC": ["perc", "mono perc", "monoperc"],
                                        "Policristalino": ["policristalino", "policristalina", "policristalinos", "policristalinas",
                                                           "multicristalino", "multicristalina", "polycrystalline",
                                                           "poly-crystalline", "multicrystalline", "multi-crystalline",
                                                           "poly crystalline", "poly", "multi-si", "poli-si"],
                                        "Película delgada": ["pelicula delgada", "película delgada", "thin film", "thin-film",
                                                             "filme fino", "cdte", "cigs", "silicio amorfo", "amorfo"],
                                        "Monocristalino": ["monocristalino", "monocristalina", "monocristalinos", "monocristalinas",
                                                           "monocrystalline", "mono-crystalline", "mono crystalline",
                                                           "mono-si", "mono si", "mono"]}},
    ("controlador", "tipo"): {"nombre": "Tipo de controlador", "descripcion": "Variador, MPPT, acople directo o inversor.",
                              "valores": {
                                  "vfd": ["vfd", "variador de frecuencia", "variable frequency drive", "frequency inverter",
                                          "variador de frequencia", "inversor de frequencia"],
                                  "mppt": ["mppt"],
                                  "directo_dc": ["directo dc", "dc directo", "acople directo", "direct dc",
                                                 "direct coupling"],
                                  "inversor": ["inversor", "inverter"]}},
    ("tuberia", "material"): {"nombre": "Material", "descripcion": "Material o tipo de producto. Manda lo que diga el nombre del producto; el primero de la lista que aparezca gana.",
                              "valores": {
                                  # PRIMERO: el anuncio de un cañón o aspersor casi siempre menciona la manguera o el
                                  # PVC al que se conecta, y con esas antes salía clasificado como tubería.
                                  "aspersor": ["aspersor", "cañón de riego", "cañon de riego", "cañón aspersor",
                                               "cañon aspersor", "mini cañón", "mini cañon", "big gun", "rain gun"],
                                  # Antes que "manguera": la manguera CON gotero integrado es el emisor del goteo.
                                  "cinta_goteo": ["cinta de goteo", "cinta goteo", "cinta de riego", "cinta riego", "manguera de goteo", "manguera goteo",
                                                  "manguera con gotero", "gotero integrado", "c/gotero", "con gotero",
                                                  "goteo", "drip tape", "drip line", "drip irrigation"],
                                  "pvc": ["pvc"],
                                  "pead": ["pead", "polietileno de alta densidad", "hdpe", "high density polyethylene",
                                           "pe 100", "pe100", "pe 80", "pe80", "pe-100", "pe-80", "pe-ad"],
                                  "poliducto": ["poliducto", "poly pipe", "polytube", "pe 32", "pe32", "pe 40", "pe40",
                                                "polietileno de baja densidad", "ldpe"],
                                  "manguera": ["manguera", "hose", "tuberia plana", "tubería plana", "manguera plana", "layflat", "lay flat", "lay-flat"]}},
    ("estructura", "forma_perfil"): {"nombre": "Forma del perfil", "descripcion": "PTR, ángulo, canal o solera.",
                                     "valores": {
                                         "ptr": ["ptr", "tubo cuadrado", "tubo rectangular"],
                                         "angulo": ["ángulo", "angulo"],
                                         "canal": ["canal c", "canal estructural", "canal "],
                                         "solera": ["solera"]}},
}

PATRONES: list[dict] = [
    {"tipo_producto": "controlador", "campo": "voltaje_salida_v", "nombre": "Voltaje de salida",
     "descripcion": "Valor que sigue a «salida», «output voltage» o «tensão de saída»."},
]

REGLAS_GENERALES = [
    {"clave": "sin_unidad", "descripcion": "Una cifra sin unidad no cuenta: «caudal 6» no dice nada."},
    {"clave": "rango", "descripcion": "Con un rango («30-300 V», «20 a 60 m») se toma el máximo, salvo la presión de trabajo, donde se toma el mínimo."},
    {"clave": "decimales", "descripcion": "«0,24» es 0.24 y «1.234,56» es 1234.56; un punto con tres cifras después de un entero («1.500 m») son miles."},
    {"clave": "acentos", "descripcion": "Se comparan sin acentos, sin mayúsculas y tolerando espacios y puntos: «m.c.a.», «H.P.» y «m 3 / h» valen."},
    {"clave": "barra", "descripcion": "La barra de una unidad puede escribirse «/», «por» o «per»: «litros por hora»."},
    {"clave": "ventana", "descripcion": "El número debe aparecer a menos de 25 caracteres de la etiqueta."},
]


# ── Lo que se aprendió de las correcciones ───────────────────────────────

def _vigentes(aprendidas, tipo, campo, clase):
    for a in aprendidas or []:
        if (a.get("tipo_producto") == tipo and a.get("campo") == campo and a.get("clase") == clase
                and a.get("estado") != "rechazada" and a.get("forma")):
            yield a


def grupos_de_etiquetas(tipo: str, campo: str, aprendidas=None) -> list[str]:
    """Una regex por grupo de etiquetas, en orden de prioridad. Lo aprendido
    va primero: lo corrigió una persona."""
    d = CAMPOS[(tipo, campo)]
    grupos = []
    nuevas = [u.limpiar(a["forma"]).strip() for a in _vigentes(aprendidas, tipo, campo, "etiqueta")]
    nuevas = [f for f in nuevas if len(f) >= 3]
    if nuevas:
        grupos.append(regex_de_grupo(nuevas))
    grupos.extend(regex_de_grupo(_frases(g)) for g in d["grupos"])
    return grupos


def unidades_aprendidas(tipo: str, campo: str, aprendidas=None) -> dict[str, float]:
    """{grafía: factor a la unidad base de la magnitud} de las unidades que el
    bot aprendió para este campo. El factor aprendido es respecto a la unidad
    del campo."""
    d = CAMPOS[(tipo, campo)]
    if not d["magnitud"]:
        return {}
    destino = u.MAGNITUDES[d["magnitud"]].get(d["unidad"])
    extra = {}
    for a in _vigentes(aprendidas, tipo, campo, "unidad"):
        try:
            factor = float(a.get("factor"))
        except (TypeError, ValueError):
            continue
        if factor > 0 and destino:
            extra[re.sub(r"[\s.]+", "", u.limpiar(a["forma"]))] = factor * destino
    return extra


def medir(texto: str, tipo: str, campo: str, aprendidas=None, magnitud: str | None = None) -> float | None:
    """Lee un campo numérico: las etiquetas en su orden de prioridad y, si
    ninguna da nada, el respaldo (la primera cifra con unidad del texto).
    `magnitud` fuerza otra tabla de unidades (una tubería lisa solo acepta l/h)."""
    d = CAMPOS[(tipo, campo)]
    t = u.limpiar(texto)
    mag = magnitud or d["magnitud"]
    extra = unidades_aprendidas(tipo, campo, aprendidas) or None

    def valido(v):
        if d["maximo"] is not None and v > d["maximo"]:
            return False
        return v >= d["minimo"] if d["minimo"] else v > 0

    for rx in grupos_de_etiquetas(tipo, campo, aprendidas):
        v = u.medida(t, rx, mag, d["unidad"], rango=d["rango"], solo_sin_digitos=d["sin_digitos"],
                     valido=valido, decimales=d["decimales"], extra=extra)
        if v is not None:
            return v
    if d["respaldo"] is not None:
        return u.primera_medida(t, mag, d["unidad"], solo=set(d["respaldo"]) or None, valido=valido,
                                decimales=d["decimales"], extra=extra)
    return None


def medir_rango(texto: str, tipo: str, campo: str, aprendidas=None) -> tuple[float, float] | None:
    """(mínimo, máximo) de lo que sigue a las etiquetas del campo: «30-300 V» da (30, 300); un valor solo da el
    mismo dos veces. Para campos como la ventana MPPT del controlador."""
    d = CAMPOS[(tipo, campo)]
    t = u.limpiar(texto)
    extra = unidades_aprendidas(tipo, campo, aprendidas) or None
    for rx in grupos_de_etiquetas(tipo, campo, aprendidas):
        lo = u.medida(t, rx, d["magnitud"], d["unidad"], rango="min", decimales=d["decimales"], extra=extra)
        hi = u.medida(t, rx, d["magnitud"], d["unidad"], rango="max", decimales=d["decimales"], extra=extra)
        if lo is not None and hi is not None:
            return lo, hi
    return None


# ── Para la pantalla «Reglas del bot» ────────────────────────────────────

def diccionario_publico() -> dict:
    """Todo el diccionario como datos JSON: magnitudes con sus grafías y
    factores, campos con sus etiquetas por idioma, categorías y patrones."""
    magnitudes = []
    for clave, (nombre, base, descripcion, grupos) in u._DEFINICION.items():
        magnitudes.append({
            "clave": clave, "nombre": nombre, "unidad_base": base, "descripcion": descripcion,
            "unidades": [{"descripcion": d, "factor": f, "grafias": list(g)} for d, f, g, _p in grupos],
        })
    campos = []
    for (tipo, campo), d in CAMPOS.items():
        if campo in _SOLO_AUXILIARES:
            continue
        campos.append({
            "tipo_producto": tipo, "campo": campo, "nombre": d["nombre"], "descripcion": d["descripcion"],
            "magnitud": d["magnitud"], "unidad": d["unidad"], "extrae": d["extrae"],
            "rango": {"max": "el máximo", "min": "el mínimo"}.get(d["rango"], "el primero"),
            "minimo": d["minimo"] or None, "maximo": d["maximo"],
            "respaldo": (None if d["respaldo"] is None else
                         ("cualquier unidad de la magnitud" if not d["respaldo"] else ", ".join(d["respaldo"]))),
            "etiquetas": [{"grupo": i, "descripcion": g["descripcion"],
                           "terminos": {k: list(v) for k, v in g["terminos"].items() if v},
                           "simbolos": list(g["simbolos"])} for i, g in enumerate(d["grupos"])],
        })
    categorias = [{"tipo_producto": t, "campo": c, "nombre": d["nombre"], "descripcion": d["descripcion"],
                   "valores": [{"valor": v, "palabras": list(p),
                                "por_idioma": {k: list(x) for k, x in d.get("idiomas", {}).get(v, {}).items()}}
                               for v, p in d["valores"].items()]}
                  for (t, c), d in CATEGORIAS.items()]
    idiomas = sorted({k for d in CAMPOS.values() for g in d["grupos"] for k in g["terminos"]}
                     | {k for d in CATEGORIAS.values() for x in d.get("idiomas", {}).values() for k in x})
    return {"version": 1, "tablas_tubo": tablas_publicas(), "idiomas": idiomas, "magnitudes": magnitudes, "campos": campos, "categorias": categorias,
            "patrones": [dict(p) for p in PATRONES], "reglas": [dict(r) for r in REGLAS_GENERALES],
            # Lo que el glosario trae y el bot no extrae: se muestra, no se lee (cada uno con su motivo).
            "solo_lectura": [dict(v) for v in SOLO_LECTURA.values()],
            "unidades_solo_lectura": [dict(v) for v in SOLO_LECTURA_UNIDADES]}


# ── Aprender de una corrección ───────────────────────────────────────────

_PALABRAS_VACIAS = {"de", "del", "la", "el", "los", "las", "en", "es", "y", "con", "por", "para", "a", "al",
                    "the", "of", "and", "is", "at", "max", "hasta", "un", "una", "tiene", "son", "to"}
_NO_SON_UNIDADES = _PALABRAS_VACIAS | {"x", "pza", "pzas", "pz", "unidad", "unidades", "piezas", "pieza", "mod", "no"}


def _cerca(valor: float, objetivo: float, tolerancia: float = 0.02) -> bool:
    return abs(valor - objetivo) <= max(abs(objetivo) * tolerancia, 0.005)


def _etiqueta_antes(t: str, pos: int) -> str | None:
    """Las palabras justo antes de la cifra, hasta tres, sin las vacías."""
    previo = re.split(r"[\n|;]", t[max(0, pos - 70):pos])[-1]
    previo = re.split(r"\d", previo)[-1]  # lo que va después del último número
    palabras = re.findall(r"[a-z][a-z0-9]*", previo)
    while palabras and palabras[-1] in _PALABRAS_VACIAS and palabras[-1] != "max":
        palabras.pop()
    palabras = palabras[-3:]
    while palabras and palabras[0] in _PALABRAS_VACIAS and palabras[0] != "max":
        palabras.pop(0)
    forma = " ".join(palabras)
    return forma if len(forma.replace(" ", "")) >= 3 else None


def _factores_conocidos(magnitud: str, destino: str) -> list[float]:
    tabla = u.MAGNITUDES[magnitud]
    d = tabla.get(destino)
    return sorted({round(f / d, 9) for f in tabla.values()}) if d else []


def aprender_de_texto(texto: str, tipo_producto: str, campo: str, valor_correcto, aprendidas=None) -> list[dict]:
    """Un técnico corrigió `campo` a `valor_correcto`: ¿cómo lo escribe esta
    página? Busca ese valor en el texto, en cualquier unidad de su magnitud.

    Devuelve lo NUEVO, como lista de dicts `{clase, campo, tipo_producto,
    forma, factor, ejemplo}`:
      · clase "etiqueta": las palabras justo antes de la cifra que aún no son
        sinónimo del campo («altura max» para carga_max_m); `factor` es None.
      · clase "unidad": un símbolo junto a la cifra que no está en el
        diccionario, con el factor deducido (valor correcto / cifra leída),
        solo si cae cerca (2 %) de un factor conocido de la magnitud (se
        ajusta a ese) o es exacto (1).
    Si el valor no aparece en ninguna unidad, o el campo no es una medida,
    devuelve [] (no se aprende de lo que no se vio).
    """
    d = CAMPOS.get((tipo_producto, campo))
    if not d or not d["magnitud"] or not texto:
        return []
    try:
        objetivo = float(valor_correcto)
    except (TypeError, ValueError):
        return []
    if objetivo <= 0:
        return []
    mag, destino = d["magnitud"], d["unidad"]
    fr = mag in u._CON_FRACCIONES
    t = u.limpiar(texto[:200_000])
    extra = unidades_aprendidas(tipo_producto, campo, aprendidas) or None
    ya = re.compile("|".join(f"(?:{g})" for g in grupos_de_etiquetas(tipo_producto, campo, aprendidas)) or "(?!)")
    conocidos = _factores_conocidos(mag, destino)
    encontrados: list[dict] = []
    vistos: set[tuple] = set()

    def anotar(clase, forma, factor, pos, fin):
        if (clase, forma) in vistos:
            return
        vistos.add((clase, forma))
        fuente = texto if len(texto) == len(t) else t
        encontrados.append({
            "clase": clase, "campo": campo, "tipo_producto": tipo_producto, "forma": forma,
            "factor": factor, "ejemplo": fuente[max(0, pos - 100):fin + 60].strip()[:300],
        })

    for mn in u._RX_NUM[fr].finditer(t):
        numero = u._valor(mn.group())
        if not numero or numero <= 0:
            continue
        unidad = u._unidad_en(t, mn.end(), mag, extra)
        factor_nuevo = None
        if unidad:
            v = u.convertir(numero, unidad[0], mag, destino, extra)
            if v is None or not _cerca(v, objetivo):
                continue
            fin = unidad[1]
        else:
            m = re.match(r"\s*([a-z][a-z0-9]{0,5}(?:/[a-z][a-z0-9]{0,5})?)(?![a-z0-9])", t[mn.end():mn.end() + 16])
            if not m or m.group(1) in _NO_SON_UNIDADES:
                continue
            c = objetivo / numero
            cercano = next((f for f in conocidos if abs(f - c) <= 0.02 * f), None)
            if cercano is None and abs(c - 1) > 1e-9:
                continue
            factor_nuevo = cercano if cercano is not None else 1.0
            simbolo = m.group(1)
            fin = mn.end() + m.end()
            anotar("unidad", simbolo, factor_nuevo, mn.start(), fin)
        forma = _etiqueta_antes(t, mn.start())
        if forma and not ya.search(forma):
            anotar("etiqueta", forma, None, mn.start(), fin)
        if len(encontrados) >= 6:
            break
    return encontrados


# ── Glosario cargado de un archivo (idiomas y tecnicismos como DATOS) ────
#
# `glosario.json` junto a este archivo (mismo formato que el que arma el equipo): los nombres del glosario NO se
# cambian; aquí abajo solo se dice a qué campo del bot corresponde cada uno.
#
#   "campos":   {nombre: {tipo_producto, terminos: {idioma: [{t, ...}]}, abreviaturas: [{t, ...}], ...}}
#   "unidades": {"caudal (canónica m3/h)": [{grafias, factor_a_canonica, ...}]}
#   "valores":  {"material": {valor_del_glosario: {idioma: [{t}]}}}
#
# También se acepta el formato corto de las pruebas: «tipo.campo» con `terminos` de texto suelto.

# Tipo de producto del glosario → tipo del bot.
_TIPOS_GLOSARIO = {"bomba": "bomba", "panel": "panel_solar", "controlador": "controlador", "tuberia_riego": "tuberia"}

# Campos del glosario que en el bot se llaman distinto: nombre → (tipo, campo).
_CAMPO_DEL_BOT = {
    "diametro_descarga": ("bomba", "diametro_descarga_pulg"),
    "potencia_controlador_w": ("controlador", "potencia_max_w"),
    "rango_mppt_v": ("controlador", "voltaje_entrada_v"),
    "diametro_nominal": ("tuberia", "diametro_nominal_mm"),
    "caudal_emisor_lph": ("tuberia", "caudal_lph"),
    "separacion_emisores_cm": ("tuberia", "separacion_emisores_m"),
    "presion_operacion_bar": ("tuberia", "presion_operacion_m"),
    "longitud_rollo_m": ("tuberia", "longitud_tramo_m"),
}

# Motivo por el que un campo del glosario no se extrae: se guarda como dato de solo lectura y se muestra.
_MOTIVO_SOLO_LECTURA = {
    "eficiencia_bomba_pct": "el catálogo no tiene columna de eficiencia de la bomba",
    "npsh_m": "el catálogo no guarda NPSH ni el cálculo lo usa",
    "grado_ip": "el catálogo no guarda el grado IP",
    "etapas": "el catálogo no guarda las etapas de la bomba",
    "coef_temp": "el cálculo no usa coeficientes de temperatura",
    "noct_c": "el cálculo no usa la temperatura NOCT",
    "dimensiones_peso": "el catálogo guarda ancho y largo del panel por separado; el peso no se guarda",
    "tension_max_sistema_v": "el catálogo no guarda la tensión máxima del sistema",
    "fusible_serie_a": "el catálogo no guarda el fusible en serie",
    "tipo_celda": "el catálogo no guarda el tipo de celda",
    "voltaje_entrada_max_v": "es un límite del controlador (Voc máximo) y el cálculo solo lee la ventana MPPT",
    "corriente_controlador_a": "el cálculo no lee la corriente del controlador",
    "protecciones": "el catálogo no guarda las protecciones",
    "eficiencia_controlador_pct": "el cálculo no lee la eficiencia del controlador",
    "tipo_bomba": "sus palabras se cargan como valores de «tipo de bomba» (valores.tipo_bomba)",
    "tipo_controlador": "sus palabras se cargan como valores de «tipo de controlador» (valores.tipo_controlador)",
    "material_tuberia": "solo da la palabra «material»; los valores se leen de valores.material",
    "espesor": "el catálogo no guarda el espesor",
    "autocompensado": "el catálogo no guarda si el gotero es autocompensado; ver es_autocompensado()",
}

# Unidades del glosario → (magnitud del bot, factor para pasar de la canónica del glosario a la base del bot).
# Las magnitudes del bot tienen otra base: presión en m.c.a. (1 bar = 10.19716 m.c.a.), potencia en W (1 HP =
# 745.69987 W), caudal en m3/h aunque el glosario de emisores use l/h (× 0.001), separación en m (cm × 0.01).
_UNIDADES_DEL_BOT = {
    "caudal": ("caudal", 1.0),
    "caudal_emisor": ("caudal", 0.001),
    "carga": ("carga", 1.0),
    "presion": ("presion", 10.19716),
    "potencia": ("potencia", 745.69987),
    "potencia_panel": ("potencia", 1.0),
    "tension": ("voltaje", 1.0),
    "corriente": ("corriente", 1.0),
    "longitud_diametro": ("diametro", 1.0),
    "separacion": ("separacion", 0.01),
    "longitud_rollo": ("largo", 1.0),
}
_MOTIVO_UNIDAD = {
    "espesor": "ningún campo del bot lee espesores",
    "temperatura": "ningún campo del bot lee temperaturas",
    "coef_temp": "ningún campo del bot lee coeficientes de temperatura",
}
# La carga se da en metros, pies o en presión (bar, psi, kg/cm2, m.c.a.): cada grupo va a la magnitud donde cabe.
_ES_PRESION = re.compile(r"^(?:mca|m ?c\.?a|mh2o|m ?h2o|mws|m ?ws|mce|m\.c\.e|mss|bar|psi|kpa|mpa|kg|at$|ft ?h2o|ft of|米水柱)",
                         re.I)

SOLO_LECTURA: dict[str, dict] = {}            # campo del glosario → dato para mostrar
SOLO_LECTURA_UNIDADES: list[dict] = []         # grupos de unidades que no se convierten
_PALABRAS_AUTOCOMPENSADO: dict[str, list[str]] = {"si": [], "no": []}

# Un término como «Q (m3/h)» es «Q» con su unidad; «tensión máx. (Voc)» es «tensión máx.» y el símbolo «Voc».
_RX_PARENTESIS = re.compile(r"\s*[(\[]([^)\]]*)[)\]]?\s*")
_RX_SIMBOLO = re.compile(r"[A-Za-z][A-Za-z0-9]{0,5}")
_RX_NUMERICO = re.compile(r"\d")
_RX_CON_CIFRA_VALIDA = re.compile(r"[A-Za-z]+[ -]?\d{1,2}")  # P1, P2, Q-100: se quedan; «1~», «1 x 90-240 V», no.


def _txt(termino) -> str:
    """El texto de un término del glosario: suelto o `{"t": texto, "fuente": ...}`."""
    return str(termino.get("t") or "") if isinstance(termino, dict) else str(termino or "")


def _variantes(termino) -> list[str]:
    """Las etiquetas que salen de un término: lo de fuera del paréntesis y, si lo de dentro es un símbolo
    («Voc», «Vmp»), ese también. «Q (m3/h)» da solo «Q»: m3/h es la unidad, no una etiqueta."""
    t = _txt(termino).strip()
    m = _RX_PARENTESIS.search(t)
    fuera = (t[:m.start()] + " " + t[m.end():]).strip() if m else t
    salida = [fuera]
    if m and _RX_SIMBOLO.fullmatch(m.group(1).strip()) and not _es_unidad(m.group(1)):
        salida.append(m.group(1).strip())
    return [v for v in salida if v and (not _RX_NUMERICO.search(v) or _RX_CON_CIFRA_VALIDA.fullmatch(v))]


def _es_unidad(texto: str) -> bool:
    clave = u.limpiar_unidad(texto)
    return bool(clave) and any(clave in tabla for tabla in u.MAGNITUDES.values())


def _sumar_terminos(destinos, por_idioma: dict, abreviaturas: list, resumen: dict) -> None:
    for d in destinos:
        grupo = d["grupos"][d["grupo_general"] if d["grupo_general"] < len(d["grupos"]) else 0]
        conocidos = set(_ya_conocidos(grupo))
        for idioma, terminos in por_idioma.items():
            for termino in terminos or []:
                for forma in _variantes(termino):
                    f = u.limpiar(forma).strip()
                    if f and f not in conocidos:
                        conocidos.add(f)
                        grupo["terminos"].setdefault(idioma, []).append(forma)
                        resumen["terminos"] += 1
        for termino in abreviaturas or []:
            for forma in _variantes(termino):
                f = u.limpiar(forma).strip()
                # Una abreviatura que es una UNIDAD («kW», «cm», «psi») no es etiqueta de nada.
                if f and f not in conocidos and not _es_unidad(forma):
                    conocidos.add(f)
                    grupo["simbolos"].append(forma)
                    resumen["terminos"] += 1


def _ya_conocidos(grupo: dict) -> set[str]:
    return set(_frases(grupo))


def _destinos_del_campo(nombre: str, entrada: dict) -> tuple[list[dict], str | None]:
    """(campos del bot que lo leen, motivo si ninguno)."""
    if nombre in _CAMPO_DEL_BOT:
        pares = [_CAMPO_DEL_BOT[nombre]]
    elif "." in nombre:  # formato corto: «bomba.carga_max_m»
        tipo, _, campo = nombre.rpartition(".")
        pares = [(tipo, campo)]
    else:
        tipos = [_TIPOS_GLOSARIO[t] for t in str(entrada.get("tipo_producto") or "").split("/") if t in _TIPOS_GLOSARIO]
        pares = [(t, nombre) for t in tipos]
    destinos = [CAMPOS[p] for p in pares if p in CAMPOS and CAMPOS[p]["grupos"]]
    if destinos:
        return destinos, None
    return [], _MOTIVO_SOLO_LECTURA.get(nombre) or f"el bot no tiene un campo «{nombre}»"


def _cargar_campos(campos: dict, resumen: dict) -> None:
    for nombre, entrada in campos.items():
        destinos, motivo = _destinos_del_campo(nombre, entrada)
        por_idioma = {k: v for k, v in (entrada.get("terminos") or {}).items() if k != "simbolos"}
        abreviaturas = [*(entrada.get("abreviaturas") or []), *((entrada.get("terminos") or {}).get("simbolos") or [])]
        if destinos:
            _sumar_terminos(destinos, por_idioma, abreviaturas, resumen)
            continue
        if nombre in _MOTIVO_SOLO_LECTURA or entrada.get("tipo_producto"):
            SOLO_LECTURA[nombre] = {
                "campo": nombre, "tipo_producto": entrada.get("tipo_producto"), "unidad": entrada.get("unidad_canonica"),
                "descripcion": entrada.get("magnitud"), "nota": entrada.get("nota"), "motivo": motivo,
                "terminos": {k: [_txt(t) for t in v] for k, v in por_idioma.items() if v},
                "abreviaturas": [_txt(t) for t in abreviaturas],
            }
            resumen["solo_lectura"].append(nombre)
        else:
            resumen["omitidos"].append(f"campo {nombre}: {motivo}")
        if nombre == "autocompensado":
            _PALABRAS_AUTOCOMPENSADO["si"] = sorted({u.limpiar(_txt(t)).strip() for v in por_idioma.values() for t in v
                                                     if not _es_negacion(_txt(t))})
            _PALABRAS_AUTOCOMPENSADO["no"] = sorted({u.limpiar(_txt(t)).strip() for v in [*por_idioma.values(), abreviaturas]
                                                     for t in v if _es_negacion(_txt(t))})


def _es_negacion(termino: str) -> bool:
    return bool(re.search(r"non[ -]?pc|非|ayarsiz|ayarsız|niet|sin |no ", u.limpiar(termino) + " ") or "非" in termino)


def _magnitud_de_carga(grupo: dict) -> str:
    return "presion" if _ES_PRESION.match(u.limpiar(str(grupo["grafias"][0]))) else "largo"


def _cargar_unidades(unidades: dict, resumen: dict) -> None:
    for clave, grupos in unidades.items():
        nombre = clave.split(" (")[0].strip()
        for g in grupos or []:
            grafias = [re.sub(r"\s*\(.*$", "", str(x)).strip() for x in g.get("grafias") or []]
            grafias = [x for x in grafias if x]
            factor = g["factor_a_canonica"] if "factor_a_canonica" in g else g.get("factor")
            primera = grafias[0] if grafias else "?"
            if nombre == "caudal" and factor is None:  # m3/día: se guarda como caudal diario, nunca como horario
                omitidas = u.registrar_unidades("caudal_diario", "caudal diario del glosario", 1.0, grafias)
                resumen["unidades"] += len(grafias) - len(omitidas)
                resumen["omitidos"].extend(omitidas)
                continue
            if nombre in _MOTIVO_UNIDAD or nombre not in _UNIDADES_DEL_BOT:
                SOLO_LECTURA_UNIDADES.append({"magnitud": nombre, "grafias": grafias, "factor": factor,
                                              "nota": g.get("nota"), "motivo": _MOTIVO_UNIDAD.get(nombre, "magnitud desconocida")})
                resumen["omitidos"].append(f"unidades {nombre} ({primera}): {_MOTIVO_UNIDAD.get(nombre, 'magnitud desconocida')}")
                continue
            if factor is None:
                resumen["omitidos"].append(f"unidades {nombre} ({primera}): sin factor multiplicativo, no se convierte")
                continue
            if "POR LONGITUD" in (g.get("nota") or "").upper():
                resumen["omitidos"].append(f"unidades {nombre} ({primera}): es caudal por longitud de cinta, no por emisor")
                continue
            if nombre == "longitud_diametro" and "m" in [x.lower() for x in grafias] and factor == 1000:
                resumen["omitidos"].append("unidades longitud_diametro (m): nadie anota un diámetro en metros; se confundiría con un largo")
                continue
            magnitud, escala = _UNIDADES_DEL_BOT[nombre]
            if magnitud == "carga":
                magnitud = _magnitud_de_carga({"grafias": grafias})
            if magnitud == "diametro":
                magnitud = "pulgadas" if abs(factor - 25.4) < 1e-9 else "diametro_mm"
                escala = 1 / 25.4 if magnitud == "pulgadas" else 1.0
            omitidas = u.registrar_unidades(magnitud, f"{primera} (glosario)", factor * escala, grafias)
            resumen["unidades"] += len(grafias) - len(omitidas)
            resumen["omitidos"].extend(omitidas)


# valor del glosario → valor del bot (None: el bot no tiene ese valor y se explica por qué)
_VALOR_DEL_BOT = {
    ("material", "cinta_goteo"): ("tuberia", "material", "cinta_goteo"),
    ("material", "tuberia_gotero_integrado"): ("tuberia", "material", "cinta_goteo"),
    ("material", "gotero"): ("tuberia", "material", "cinta_goteo"),
    ("material", "aspersor"): ("tuberia", "material", "aspersor"),
    ("material", "canon"): ("tuberia", "material", "aspersor"),
    ("material", "pvc"): ("tuberia", "material", "pvc"),
    ("material", "pead_pe"): ("tuberia", "material", "pead"),
    ("material", "manguera"): ("tuberia", "material", "manguera"),
    ("tipo_bomba", "sumergible"): ("bomba", "tipo_bomba", "sumergible"),
    ("tipo_bomba", "superficie"): ("bomba", "tipo_bomba", "superficie"),
    ("tipo_bomba", "periferica"): ("bomba", "tipo_bomba", "superficie"),
    ("tipo_controlador", "mppt"): ("controlador", "tipo", "mppt"),
    ("tipo_controlador", "vfd_variador"): ("controlador", "tipo", "vfd"),
}
_MOTIVO_VALOR = {
    ("tipo_bomba", "centrifuga"): "una bomba centrífuga puede ser sumergible o de superficie: la palabra sola no decide",
    ("tipo_bomba", "helicoidal_tornillo"): "una bomba de tornillo puede ser sumergible o de superficie: la palabra sola no decide",
    ("tipo_controlador", "pwm"): "el bot no distingue controladores PWM (solo vfd, mppt, directo_dc, inversor)",
}


def _cargar_valores(valores: dict, resumen: dict) -> None:
    for clave, grupo in valores.items():
        if clave == "tipo_celda":
            SOLO_LECTURA["tipo_celda"] = {**SOLO_LECTURA.get("tipo_celda", {}), "campo": "tipo_celda", "tipo_producto": "panel",
                                          "motivo": _MOTIVO_SOLO_LECTURA["tipo_celda"],
                                          "valores": {v: {i: [_txt(t) for t in ts] for i, ts in (idi or {}).items()}
                                                      for v, idi in grupo.items()}}
            continue
        # Un término que ya es de otro valor de la misma categoría se queda donde estaba (el primero manda).
        categorias = {(t, c): v for (t, c), v in CATEGORIAS.items()}
        for valor, por_idioma in (grupo or {}).items():
            destino = _VALOR_DEL_BOT.get((clave, valor))
            if destino is None:
                resumen["omitidos"].append(f"valor {clave}.{valor}: " + _MOTIVO_VALOR.get(
                    (clave, valor), "el bot no tiene ese valor"))
                continue
            cat = categorias[(destino[0], destino[1])]
            en_uso = {u.limpiar(p) for palabras in cat["valores"].values() for p in palabras}
            if isinstance(por_idioma, list):
                por_idioma = {"es": por_idioma}
            for idioma, palabras in por_idioma.items():
                for palabra in map(_txt, palabras or []):
                    palabra = re.sub(r"\s*\(.*$", "", palabra).strip()
                    if palabra and u.limpiar(palabra) not in en_uso:
                        en_uso.add(u.limpiar(palabra))
                        cat["valores"][destino[2]].append(palabra)
                        cat.setdefault("idiomas", {}).setdefault(destino[2], {}).setdefault(idioma, []).append(palabra)
                        resumen["valores"] += 1


def cargar_glosario(datos: dict) -> dict:
    """Suma el glosario al diccionario. Devuelve el resumen: términos, unidades y valores nuevos, los campos que
    quedaron de solo lectura y `omitidos` (cada uno con su motivo)."""
    resumen = {"terminos": 0, "unidades": 0, "valores": 0, "solo_lectura": [], "omitidos": []}
    _cargar_campos(datos.get("campos") or {}, resumen)
    _cargar_unidades(datos.get("unidades") or {}, resumen)
    _cargar_valores(datos.get("valores") or {}, resumen)
    return resumen


def cargar_glosario_de_archivo(ruta: str | Path) -> dict:
    return cargar_glosario(json.loads(Path(ruta).read_text(encoding="utf-8")))


def es_autocompensado(texto: str) -> bool | None:
    """¿El gotero o la cinta dice ser autocompensado? True, False o None si no lo dice. La NEGACIÓN va pegada a
    la palabra («Non-PC», «非压力补偿», «basınç ayarsız»): se busca ANTES de marcar True."""
    t = u.limpiar(texto)
    for forma in _PALABRAS_AUTOCOMPENSADO["no"]:
        if forma and re.search(r"(?<![a-z0-9])" + re.escape(forma) + r"(?![a-z0-9])", t):
            return False
    for forma in _PALABRAS_AUTOCOMPENSADO["si"]:
        if len(forma) >= 4 and re.search(r"(?<![a-z0-9])" + re.escape(forma) + r"(?![a-z0-9])", t):
            # «no compensado», «sin autocompensación», «nicht druckkompensiert»: la negación va justo antes.
            if re.search(r"(?<![a-z0-9])(?:non|sin|no|nicht|kein\w*|niet|sans)[ -]+" + re.escape(forma), t):
                return False
            return True
    return None


GLOSARIO_RUTA = Path(__file__).with_name("glosario.json")
RESUMEN_GLOSARIO: dict = {}

if GLOSARIO_RUTA.exists():  # un glosario.json junto a este archivo se carga solo
    try:
        RESUMEN_GLOSARIO = cargar_glosario_de_archivo(GLOSARIO_RUTA)
    except (OSError, ValueError, KeyError, AttributeError) as exc:  # nunca debe tumbar el import
        logger.warning("No se pudo cargar el glosario: %s", exc)
