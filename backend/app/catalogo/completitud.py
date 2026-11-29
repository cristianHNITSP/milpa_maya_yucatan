"""Qué datos debe tener cada producto del catálogo para dimensionar bien, y qué
le falta. Los que usa el motor (`campos.CAMPOS_DEL_MOTOR`) más las
especificaciones físicas de dimensionamiento. Lo que no es dato de
dimensionamiento (garantía, teléfono, notas, protecciones, curva, traslape,
controlador_id) no es objetivo.

Anotado: `separacion_emisores_m` (cinta de goteo) NO existe como columna de
`Tuberia`; no se pide.
"""
from __future__ import annotations

_CONDUCCION = ["diametro_nominal_pulg", "diametro_interior_mm", "presion_max_kg_cm2",
               "longitud_tramo_m", "rugosidad_mm"]

CAMPOS_OBJETIVO: dict[str, list[str] | dict[str, list[str]]] = {
    "bomba": ["tipo_bomba", "potencia_hp", "carga_max_m", "caudal_max_m3h", "profundidad_max_m",
              "diametro_descarga_pulg", "alimentacion", "fv_min_kwp", "fv_max_kwp"],
    "panel_solar": ["potencia_w", "voltaje_mpp_v", "corriente_mpp_a", "voltaje_oc_v", "corriente_sc_a",
                    "eficiencia_pct", "tipo_celda", "num_celdas", "largo_mm", "ancho_mm", "espesor_mm",
                    "peso_kg", "area_m2", "coef_temp_pmax_pct"],
    "controlador": ["tipo", "voltaje_entrada_v", "voltaje_salida_v", "potencia_max_w", "corriente_max_a",
                    "eficiencia_pct", "proteccion_ip", "fases", "marca"],
    "tuberia": {
        "pvc": _CONDUCCION + ["clase_presion"],
        "pead": _CONDUCCION,
        "poliducto": _CONDUCCION,
        "manguera": _CONDUCCION,
        "aspersor": ["caudal_lph", "alcance_m", "presion_operacion_m"],
        "cinta_goteo": ["caudal_lph", "presion_operacion_m", "longitud_tramo_m"],
        "estructura": ["longitud_tramo_m"],
    },
}


def _vacio(v) -> bool:
    return v is None or (isinstance(v, str) and not v.strip())


def campos_de(tipo: str, producto: dict) -> list[str]:
    obj = CAMPOS_OBJETIVO.get(tipo, [])
    if isinstance(obj, dict):
        return obj.get(producto.get("material"), [])
    return obj


def faltantes(tipo: str, producto: dict) -> list[str]:
    return [c for c in campos_de(tipo, producto) if _vacio(producto.get(c))]


def derivados(tipo: str, producto: dict) -> dict:
    """Solo cálculos exactos sobre datos presentes, para campos vacíos."""
    salida = {}
    if tipo == "panel_solar" and _vacio(producto.get("area_m2")):
        try:
            l, a = float(producto["largo_mm"]), float(producto["ancho_mm"])
        except (KeyError, TypeError, ValueError):
            return salida
        if l > 0 and a > 0:
            salida["area_m2"] = round(l * a / 1e6, 2)
    return salida


_DEDUCIBLES = {
    "tuberia": ("presion_max_kg_cm2", "diametro_nominal_pulg", "clase_presion"),
    "panel_solar": ("potencia_w",),
    "bomba": ("potencia_hp",),
}


def deducidos_del_nombre(tipo: str, producto: dict) -> dict:
    """Lo que el NOMBRE del producto ya dice por norma o rotulado (RD-26, «550W», «1 HP»):
    no es una estimación. Solo campos vacíos y coherentes con el resto del producto."""
    from app.scraping.extraccion_specs import extraer_specs

    texto = " ".join(str(producto.get(k) or "") for k in ("nombre", "marca", "modelo")).strip()
    leidos = extraer_specs(texto, tipo) if texto else {}
    salida = {}
    for campo in _DEDUCIBLES.get(tipo, ()):
        v = leidos.get(campo)
        if v is not None and _vacio(producto.get(campo)) and coherente(tipo, campo, v, producto):
            salida[campo] = v
    return salida


# ───────────── coherencia física ─────────────

def _n(v):
    try:
        return None if _vacio(v) else float(v)
    except (TypeError, ValueError):
        return None


def _en(x, lo, hi) -> bool:
    return lo <= x <= hi


def _area_panel(p):
    a = _n(p.get("area_m2"))
    l, w = _n(p.get("largo_mm")), _n(p.get("ancho_mm"))
    return a if a else (l * w / 1e6 if l and w else None)


_CELDAS = {32, 36, 40, 48, 54, 60, 66, 72, 78, 96, 108, 110, 112, 120, 128, 132, 144, 150, 156}


def coherente(tipo: str, campo: str, valor, producto: dict) -> bool:
    """¿`valor` cuadra con lo que el producto YA tiene? Si falta el dato de cruce, pasa.
    `producto` debe traer también los valores nuevos ya aceptados de la misma fuente."""
    p = {**producto, campo: valor}
    v = _n(valor)
    if v is None:
        return True
    if tipo == "bomba":
        hp, q, h = _n(p.get("potencia_hp")), _n(p.get("caudal_max_m3h")), _n(p.get("carga_max_m"))
        if campo in ("potencia_hp", "caudal_max_m3h", "carga_max_m") and hp and q and h:
            # Tope por tipo, medido en el catálogo real: periféricas y presurizadoras chicas llegan a 8
            # (poco eficientes); en sumergibles más de 5 es otra bomba (10 HP de una serie en una de 2 HP).
            tope = 10 if p.get("tipo_bomba") == "superficie" else 5
            return _en(hp * 0.746 / (q * h / 367), 0.08, tope)
        if campo == "diametro_descarga_pulg":  # una descarga de más de 8" es una medida del equipo, no la salida
            if not _en(v, 0.25, 8):
                return False
            if q:  # velocidad del agua en la descarga a caudal máximo: 5" en una bomba de diafragma de 0.3 m³/h es el pozo
                area = 3.1416 * (v * 0.0254) ** 2 / 4
                return _en(q / 3600 / area, 0.25, 7)
            return True
        if campo in ("fv_min_kwp", "fv_max_kwp"):
            # Piso 0.4: Evans 5 HP acepta desde 1.7 kWp (ficha «Potencia de entrada 1700-5100 W»).
            if hp and not _en(v / (hp * 0.746), 0.4, 4):
                return False
            lo, hi = _n(p.get("fv_min_kwp")), _n(p.get("fv_max_kwp"))
            return not (lo is not None and hi is not None and lo > hi)
    elif tipo == "panel_solar":
        w, n, area = _n(p.get("potencia_w")), _n(p.get("num_celdas")), _area_panel(p)
        if campo == "num_celdas" and int(v) not in _CELDAS:  # 166 celdas no se fabrica: salió de otra columna
            return False
        if campo == "num_celdas" and w and n:
            return _en(w / n, 2.5, 10)
        vmp, imp = _n(p.get("voltaje_mpp_v")), _n(p.get("corriente_mpp_a"))
        if campo in ("voltaje_mpp_v", "corriente_mpp_a") and w and vmp and imp and not _en(vmp * imp / w, 0.94, 1.06):
            return False  # una ficha de varias potencias: Vmp×Imp de otra columna (CSUN 460 W con 525 W)
        voc, isc = _n(p.get("voltaje_oc_v")), _n(p.get("corriente_sc_a"))
        if campo in ("voltaje_oc_v", "voltaje_mpp_v") and voc and vmp and not voc > vmp:
            return False
        if campo in ("corriente_sc_a", "corriente_mpp_a") and isc and imp and not isc > imp:
            return False
        if campo in ("largo_mm", "ancho_mm", "area_m2") and w:
            l, a = _n(p.get("largo_mm")), _n(p.get("ancho_mm"))
            ar = (l * a / 1e6 if l and a else None) if campo != "area_m2" else v
            if ar:
                return _en(w / (ar * 1000), 0.10, 0.26)
        if campo == "peso_kg" and area:  # un panel flexible pesa 2-3 kg/m², uno rígido 10-13
            flexible = "flexib" in f"{p.get('modelo') or ''} {p.get('nombre') or ''}".lower()
            return _en(v / area, 1.5 if flexible else 5, 20)
    elif tipo == "controlador" and campo == "corriente_max_a":
        P, V = _n(p.get("potencia_max_w")), _n(p.get("voltaje_salida_v"))
        if P and V:
            return _en(v / (P / (V * (1.73 if ("3" in str(p.get("fases")) or "trif" in str(p.get("fases")).lower()) else 1))), 0.3, 3)
    elif tipo == "tuberia" and campo == "presion_max_kg_cm2":
        return _en(v, 2, 40)
    return True
