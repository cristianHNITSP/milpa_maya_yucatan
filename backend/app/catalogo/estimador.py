"""Estima los datos que le faltan a un producto o candidato, con su método.

Función pura (sin BD): la ruta le pasa el catálogo como lista de dicts (el
`to_dict()` de cada producto). Solo propone campos VACÍOS que el motor lee o
que la tabla exige; sin base suficiente no propone nada (nunca inventa).
"""
from __future__ import annotations

import math
import re
import unicodedata
from collections import Counter
from statistics import median, quantiles

from app.calculos.electrico import rango_voltaje_de
from app.catalogo.campos import CAMPOS_DEL_MOTOR
from app.scraping.dimensiones_tubo import diametro_interior_mm

_CONDUCCION = {"pvc", "pead", "poliducto"}
_LISA = {"pvc", "pead", "poliducto", "manguera"}

MIN_VECINOS = 3
_MEDIDAS_PULG = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8]

# NOT NULL en la tabla aunque el motor no los lea.
_NOT_NULL = {
    "bomba": ("marca", "alimentacion", "tipo_motor"),
    "panel_solar": ("marca", "potencia_w"),
    "controlador": ("tipo",),
    "tuberia": ("material", "diametro_interior_mm", "longitud_tramo_m"),
}
_NOMBRES = {"bomba": "bombas", "panel_solar": "paneles", "controlador": "controladores", "tuberia": "tuberías"}


def _vacio(v) -> bool:
    return v is None or (isinstance(v, str) and not v.strip())


def _num(v):
    try:
        return None if _vacio(v) else float(v)
    except (TypeError, ValueError):
        return None


def _g(x: float) -> str:
    return f"{x:g}"


def _redondea(valores: list[float], x: float):
    return int(round(x)) if all(float(v).is_integer() for v in valores) else round(x, 2)


def _a_estimar(tipo: str, datos: dict) -> list[str]:
    campos = [c for c, d in CAMPOS_DEL_MOTOR.get(tipo, {}).items()
              if d.get("usa_el_calculo") and ("aplica" not in d or datos.get("material") in d["aplica"])]
    campos += [c for c in _NOT_NULL.get(tipo, ()) if c not in campos]
    if tipo == "bomba":
        campos += [c for c in ("diametro_descarga_pulg", "potencia_hp") if c not in campos]
    if tipo == "tuberia" and datos.get("material") in _LISA:
        campos.append("rugosidad_mm")  # el cálculo usa una constante; se guarda el dato para mostrarlo
    return [c for c in campos if _vacio(datos.get(c))]


def _vecinos(catalogo, campo, **iguales):
    """Productos con el campo lleno, NO estimado, y los mismos valores en `iguales`."""
    return [p for p in catalogo
            if all(p.get(k) == v for k, v in iguales.items())
            and campo not in (p.get("estimados") or {}) and not _vacio(p.get(campo))]


def _mediana(vec, campo, que, ref=None, centro=None, tol=None, unidad=""):
    """Mediana del campo entre vecinos cuyo `ref` está a ±tol de `centro`."""
    if ref is not None:
        vec = [p for p in vec if (r := _num(p.get(ref))) is not None
               and abs(r - centro) <= tol * centro + 1e-9]
    vals = [x for p in vec if (x := _num(p.get(campo))) is not None]
    if len(vals) < MIN_VECINOS:
        return None
    m = _redondea(vals, median(vals))
    criterio = f" de {_g(min(_num(p[ref]) for p in vec))} a {_g(max(_num(p[ref]) for p in vec))}{unidad}" if ref else ""
    return {"valor": m, "n": len(vals),
            "metodo": f"mediana de {len(vals)} {que}{criterio} del catálogo"}


def _por_potencia(catalogo, datos, campo, que, ref, tol, unidad, **iguales):
    centro = _num(datos.get(ref))
    if not centro or any(_vacio(v) for v in iguales.values()):
        return None
    return _mediana(_vecinos(catalogo, campo, **iguales), campo, que, ref, centro, tol, unidad)


def _sin_acentos(t) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", str(t or "").lower()) if not unicodedata.combining(c))


def _marca(datos, catalogo):
    """Una marca conocida del catálogo que aparezca en el nombre; si no, «Sin marca publicada»."""
    texto = _sin_acentos(" ".join(str(datos.get(k) or "") for k in ("nombre", "modelo")))
    conocidas = sorted({p["marca"].strip() for p in catalogo if not _vacio(p.get("marca"))}, key=len, reverse=True)
    for m in conocidas:
        if re.search(rf"(?<!\w){re.escape(_sin_acentos(m))}(?!\w)", texto):
            return {"valor": m, "n": None, "metodo": "marca tomada del nombre del producto"}
    return {"valor": "Sin marca publicada", "n": None, "metodo": "la tienda no publica la marca"}


def _panel(campo, datos, catalogo):
    if campo == "marca":
        return _marca(datos, catalogo)
    mpp = _num(datos.get("voltaje_mpp_v"))
    if campo == "voltaje_oc_v" and mpp:
        return {"valor": round(mpp * 1.2, 2), "n": None, "metodo": "voltaje de máxima potencia por 1.2 (relación típica)"}
    return _por_potencia(catalogo, datos, campo, "paneles", "potencia_w", 0.15, " W")


def _bomba(campo, datos, catalogo):
    if campo == "marca":
        return _marca(datos, catalogo)
    if campo in ("alimentacion", "tipo_motor"):
        return {"valor": "por confirmar", "n": None, "metodo": "sin dato en la ficha; por confirmar"}
    # No se estiman: la profundidad de una sumergible es su CARGA en el cálculo (selector._carga_de), y
    # una mediana la haría alcanzar pozos que no alcanza; el caudal por potencia cambia 10 veces entre
    # una helicoidal o de diafragma y una centrífuga (SQFlex 1.4 m³/h contra 6 de la mediana).
    if campo in ("profundidad_max_m", "caudal_max_m3h"):
        return None
    tb = datos.get("tipo_bomba")
    est = datos.get("estimados") or {}
    if campo == "diametro_descarga_pulg":
        r = _por_potencia(catalogo, datos, campo, f"bombas {tb}s", "caudal_max_m3h", 0.25, " m³/h", tipo_bomba=tb)
        q = _num(datos.get("caudal_max_m3h"))
        if r is None and q and "caudal_max_m3h" not in est:
            d_pulg = math.sqrt(4 * (q / 3600) / (math.pi * 2.5)) / 0.0254
            return {"valor": next((m for m in _MEDIDAS_PULG if m >= d_pulg - 1e-9), _MEDIDAS_PULG[-1]), "n": None,
                    "metodo": "caudal máximo a 2.5 m/s (velocidad recomendada en la descarga, 1.5 a 3 m/s), medida comercial siguiente"}
        return r
    if campo == "potencia_hp":
        # sin fórmula: no se inventa potencia; solo vecinos de caudal y carga parecidos
        q, h = _num(datos.get("caudal_max_m3h")), _num(datos.get("carga_max_m"))
        if not q or not h or _vacio(tb):
            return None
        vec = [p for p in _vecinos(catalogo, campo, tipo_bomba=tb)
               if all((x := _num(p.get(k))) is not None and abs(x - c) <= 0.25 * c + 1e-9
                      for k, c in (("caudal_max_m3h", q), ("carga_max_m", h)))]
        return _mediana(vec, campo, f"bombas {tb}s de caudal {_g(q)} m³/h y carga {_g(h)} m (±25 %)")
    r = _por_potencia(catalogo, datos, campo, f"bombas {tb}s", "potencia_hp", 0.25, " HP", tipo_bomba=tb)
    hp = _num(datos.get("potencia_hp"))
    if r is None and campo in ("fv_min_kwp", "fv_max_kwp") and hp and "potencia_hp" not in (datos.get("estimados") or {}):
        k = 1.3 if campo == "fv_min_kwp" else 2.0
        return {"valor": round(k * hp * 0.746, 2), "n": None,
                "metodo": "potencia del motor por 1.3 (Dayliff, ficha sunflo-X) a 2.0 (Instituto Aragonés del Agua, guía de bombeo FV)"}
    return r


def _tipo_de_controlador(datos):
    """Solo por el nombre/modelo. Sin pista se asume MPPT: solo afecta la revisión de voltaje, que avisa y no bloquea."""
    t = " ".join(str(datos.get(k) or "") for k in ("nombre", "modelo")).lower()
    palabra = lambda w: re.search(rf"\b{w}\b", t)  # noqa: E731
    if re.search(r"variador|\bvfd\b|inversor de bomba|frequency|frecuencia", t):
        tipo, por = "vfd", "el nombre dice variador, VFD, inversor de bomba o frecuencia"
    elif palabra("mppt"):
        tipo, por = "mppt", "el nombre dice MPPT"
    elif palabra("directo") and (palabra("dc") or palabra("cd")):
        tipo, por = "directo_dc", "el nombre dice directo DC"
    else:
        return {"valor": "mppt", "n": None, "metodo": "controlador de bombeo solar sin tipo publicado: se asume MPPT, "
                "el más común; solo afecta la revisión de voltaje, que avisa y no bloquea"}
    return {"valor": tipo, "n": None, "metodo": f"por el nombre del producto: {por}"}


def _controlador(campo, datos, catalogo):
    if campo == "tipo":
        return _tipo_de_controlador(datos)
    if campo != "voltaje_entrada_v" or _vacio(datos.get("tipo")):
        return None
    pot = _num(datos.get("potencia_max_w"))
    vec, rangos = _vecinos(catalogo, "voltaje_entrada_v", tipo=datos["tipo"]), []
    for p in vec:
        r = rango_voltaje_de(p["voltaje_entrada_v"])
        if r is None:
            continue
        if pot:
            pp = _num(p.get("potencia_max_w"))
            if pp is None or not 0.5 * pot <= pp <= 2 * pot:
                continue
        rangos.append(r)
    if len(rangos) < MIN_VECINOS:
        return None
    vmin = median(r[0] for r in rangos)
    vmax = quantiles([r[1] for r in rangos], n=4, method="inclusive")[0]
    if vmin >= vmax:
        return None
    return {"valor": f"{_g(vmin)}-{_g(vmax)} VDC", "n": len(rangos),
            "metodo": (f"mediana de los mínimos y percentil 25 de los máximos de {len(rangos)} controladores "
                       f"{datos['tipo']} del catálogo; el tope es bajo a propósito porque un sobrevoltaje quema el equipo")}


def _tuberia(campo, datos, catalogo):
    mat, nominal = datos.get("material"), datos.get("diametro_nominal_pulg")
    if _vacio(mat):
        return None
    if campo == "rugosidad_mm":
        return {"valor": 0.0015, "n": None,
                "metodo": "rugosidad absoluta de tubo plástico liso nuevo (tablas Darcy-Weisbach de Bentley HAMMER y Neutrium)"} \
            if mat in _LISA else None
    if campo == "diametro_interior_mm":
        t = diametro_interior_mm(mat, datos.get("clase_presion"), nominal)
        if t:
            return {"valor": t["interior_mm"], "n": None,
                    "metodo": f"tabla del fabricante ({t['tabla']}, clase {t['clase']}, nominal {nominal})"}
        if _num(nominal) is not None:
            vec = [p for p in _vecinos(catalogo, campo, material=mat) if _num(p.get("diametro_nominal_pulg")) == _num(nominal)]
            r = _mediana(vec, campo, f"tuberías {mat} de {_g(_num(nominal))} pulg")
            if r:
                return r
        # En conducción el interior define la fricción: sin nominal no se adivina. En las demás piezas (aspersor,
        # cinta, manguera, estructura) el cálculo no lo lee y solo lo pide la base de datos: basta su material.
        if mat in _CONDUCCION:
            return None
        return _mediana(_vecinos(catalogo, campo, material=mat), campo,
                        f"piezas {mat} del catálogo (en esta pieza el cálculo no lo usa; solo lo pide la base de datos)")
    if campo == "longitud_tramo_m":
        vals = [_num(p[campo]) for p in _vecinos(catalogo, campo, material=mat)]
        if len(vals) < MIN_VECINOS:
            return None
        n_veces = Counter(vals).most_common()
        valor = min(v for v, c in n_veces if c == n_veces[0][1])
        return {"valor": valor, "n": len(vals), "metodo": f"el largo más frecuente entre {len(vals)} productos {mat} del catálogo"}
    if mat == "aspersor" and campo in ("alcance_m", "presion_operacion_m", "caudal_lph"):
        vec, q = _vecinos(catalogo, campo, material="aspersor"), _num(datos.get("caudal_lph"))
        if q is not None and campo != "caudal_lph":
            con_q = [p for p in vec if _num(p.get("caudal_lph")) is not None]
            if len(con_q) >= MIN_VECINOS:
                cerca = sorted(con_q, key=lambda p: abs(_num(p["caudal_lph"]) - q))[:MIN_VECINOS]
                vals = [_num(p[campo]) for p in cerca]
                return {"valor": _redondea(vals, median(vals)), "n": len(cerca),
                        "metodo": f"mediana de los {len(cerca)} aspersores del catálogo más cercanos en caudal ({_g(q)} l/h)"}
        return _mediana(vec, campo, "aspersores")
    return None


_REGLAS = {"bomba": _bomba, "panel_solar": _panel, "controlador": _controlador, "tuberia": _tuberia}


def estimar(tipo_producto: str, datos: dict, catalogo: list[dict]) -> dict[str, dict]:
    """`{campo: {valor, metodo, n}}` solo de los campos vacíos con base suficiente."""
    regla = _REGLAS.get(tipo_producto)
    if regla is None:
        return {}
    salida = {}
    for campo in _a_estimar(tipo_producto, datos):
        e = regla(campo, datos, catalogo)
        if e:
            salida[campo] = {"valor": e["valor"], "metodo": e["metodo"], "n": e["n"]}
    return salida


# De qué dato depende cada estimado por vecinos: (dato base, datos que deben coincidir).
# Un campo que no aparece aquí no tiene regla: «no_se_estima».
_BASE = {
    "panel_solar": {c: ("potencia_w", ()) for c in (
        "voltaje_oc_v", "voltaje_mpp_v", "corriente_mpp_a", "corriente_sc_a", "eficiencia_pct", "largo_mm", "ancho_mm")},
    "bomba": {
        "diametro_descarga_pulg": ("caudal_max_m3h", ("tipo_bomba",)),
        "potencia_hp": ("caudal_max_m3h", ("tipo_bomba",)),
        **{c: ("potencia_hp", ("tipo_bomba",)) for c in (
            "carga_max_m", "fv_min_kwp", "fv_max_kwp")},  # profundidad y caudal no se estiman (ver _bomba)
    },
    "controlador": {"voltaje_entrada_v": ("tipo", ("tipo",))},
    "tuberia": {"diametro_interior_mm": ("material", ("material",)), "longitud_tramo_m": ("material", ("material",)),
                **{c: ("material", ("material",)) for c in ("alcance_m", "presion_operacion_m", "caudal_lph")}},
}


def sin_estimar(tipo_producto: str, datos: dict, catalogo: list[dict], estimados: dict) -> dict[str, dict]:
    """Por qué NO se pudo estimar cada campo vacío que `estimar` dejó sin valor:
    `{campo: {motivo, n, minimo, falta}}`; motivo = pocos_vecinos | falta_dato_base | no_se_estima."""
    est = datos.get("estimados") or {}
    salida = {}
    for campo in _a_estimar(tipo_producto, datos):
        if campo in estimados:
            continue
        regla = _BASE.get(tipo_producto, {}).get(campo)
        if regla is None:
            salida[campo] = {"motivo": "no_se_estima", "n": 0, "minimo": MIN_VECINOS, "falta": None}
            continue
        base, iguales = regla
        if _vacio(datos.get(base)) or base in est:
            salida[campo] = {"motivo": "falta_dato_base", "n": 0, "minimo": MIN_VECINOS, "falta": base}
            continue
        n = len(_vecinos(catalogo, campo, **{k: datos.get(k) for k in iguales}))
        salida[campo] = {"motivo": "pocos_vecinos", "n": n, "minimo": MIN_VECINOS, "falta": None}
    return salida
