"""Reglas puras para decidir qué hacer con un candidato por su NOMBRE.

Compartidas por `busqueda_abierta._procesar_pagina` y por
`scripts/reclasificar_candidatos.py`. Nunca se descarta por no tener la
palabra del tipo (un panel puede llamarse solo «LR5-72HTH 560~580M LONGi»):
solo se actúa cuando el nombre dice claramente otra cosa.
"""
from __future__ import annotations

import re
import unicodedata


def _norm(texto: str | None) -> str:
    t = unicodedata.normalize("NFD", (texto or "").lower())
    return "".join(c for c in t if unicodedata.category(c) != "Mn")


_ARTICULO = re.compile(
    r"\bvs\b|¿|\bque es\b|\bcomo (elegir|funciona|instalar)\b|\bguia\b|\bresults for\b|"
    r"\bresultados para\b|\bwhat is\b|difference between|\bhow to\b|\bhow\b.*\bcan\b|\bguide\b|\bordenar por\b|tipos y caracteristicas|precios y medidas|todo lo que\b|\bcuanto cuesta\b|\bprecios \d{4}\b|\bmanual de instalacion\b")
_PLURALES = re.compile(r"\b(bombas|paneles|placas|modulos|controladores|inversores|variadores|"
                       r"baterias|tuberias|mangueras|aspersores)\b")
_SINGULAR = re.compile(r"\b(bomba|motobomba|electrobomba|panel|modulo|controlador|inversor|variador|tuberia|tubo|manguera|aspersor)\b")
# Código de modelo: una palabra con letras y números juntos («KOR2», «SQF-2», «11SQF», «550W»).
_CODIGO = re.compile(r"\b(?=[a-z0-9-]*[a-z])(?=[a-z0-9-]*\d)[a-z0-9-]{3,}\b")
_BATERIAS = re.compile(r"carga solar|de carga|bateria|\bpwm\b|regulador de carga|charge controller")
_DE_BOMBEO = re.compile(r"bomba|variador|\bvfd\b|pump|inversor de bombeo")
_KIT = re.compile(r"\bkit\b|equipo de (riego|bombeo)|sistema de bombeo")
_KIT_SOLO = re.compile(r"sistema de bombeo|kit de bombeo")
# R4/R3 no aplican: es algo que no es ninguno de los equipos.
_OTRA_COSA = re.compile(r"panel tactil|\bhmi\b|compresor|conector|\bmc4\b|\bcable\b|bateria|sistema ahorro|ecoflow")
_SENAL_BOMBA = re.compile(r"\b(hp|cv|lpm)\b|l/min|bomba|sumergible")
_VOCABULARIO = {
    "bomba": re.compile(r"\bbomba|\bmotobomba|\belectrobomba|\bpump\b|sqflex"),
    "controlador": re.compile(r"\bcontrolador|\bvariador|\binversor|\bvfd\b|\bdrive|cuadro de bombeo|"
                              r"\bregulador|\bmppt\b|\bconvertidor|unidad de control|control de bombeo|\binverter\b|\bcu ?200|presscontrol|gestor de presion|control de presion"),
    "panel_solar": re.compile(r"\bpanel|modulo fotovoltaico|placa solar"),
    "tuberia": re.compile(r"\btubo|\btuberia|\bmanguera|\bcinta\b|\bgotero|\baspersor|\bcanon|"
                          r"\bpoliducto|\bpvc\b|\bpead\b|\bperfil|\bptr\b|\briel|\bestructura|\bmontaje|\bsoporte"),
}


def clasificar(nombre: str | None, tipo: str | None) -> dict:
    """`{"accion": descartar|kit|reclasificar|nada, "motivo", "tipo"}` (R1-R4)."""
    n = _norm(nombre).strip()
    nada = {"accion": "nada", "motivo": None, "tipo": tipo}
    if not n:
        return nada
    if n == "productos" or _ARTICULO.search(n):
        return {"accion": "descartar", "motivo": "articulo_o_listado", "tipo": tipo}
    # R1b: nombra en plural dos o más equipos distintos = listado. Salvo que nombre UN equipo (sustantivo en
    # singular o código de modelo): «Bomba Evans SOLAR-POWER-100 - Bombas de superficie» trae pegada la categoría
    # de la tienda y es un producto, no un listado.
    if (len({m.replace("variadores", "controladores").replace("inversores", "controladores")
             for m in _PLURALES.findall(n)}) >= 2
            and not _SINGULAR.search(n) and not _CODIGO.search(n)):
        return {"accion": "descartar", "motivo": "articulo_o_listado", "tipo": tipo}
    if tipo == "controlador" and _BATERIAS.search(n) and not _DE_BOMBEO.search(n):
        return {"accion": "descartar", "motivo": "controlador_de_baterias", "tipo": tipo}
    otra = _OTRA_COSA.search(n)
    if not otra and (_KIT_SOLO.search(n) or (_KIT.search(n) and _SENAL_BOMBA.search(n))):  # R3 antes que R4
        return {"accion": "kit", "motivo": "kit", "tipo": "bomba"}
    presentes = {t for t, rx in _VOCABULARIO.items() if rx.search(n)}
    if not otra and tipo in _VOCABULARIO and tipo not in presentes and len(presentes) == 1:
        return {"accion": "reclasificar", "motivo": "tipo_por_nombre", "tipo": next(iter(presentes))}
    return nada


def _num_json(v):
    return float(v) if v is not None else None


def como_kit(candidato: dict) -> None:
    """R3 sobre el dict de un candidato: sin precio, el de referencia a specs."""
    specs = dict(candidato.get("specs_detectadas") or {})
    specs["kit"] = True
    if candidato.get("precio_mxn") is not None or candidato.get("precio_original") is not None:
        # float(): de la base llegan como Decimal y el JSON de specs no los acepta (falló al aplicar en prod).
        specs["precio_kit_referencia_mxn"] = _num_json(candidato.get("precio_mxn"))
        if candidato.get("precio_original") is not None:
            specs["precio_kit_original"] = _num_json(candidato["precio_original"])
            specs["precio_kit_moneda"] = candidato.get("moneda")
    candidato.update(specs_detectadas=specs, precio_mxn=None, precio_original=None,
                     moneda=None, tipo_cambio=None)
