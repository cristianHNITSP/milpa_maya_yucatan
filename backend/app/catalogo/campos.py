"""Los campos del catalogo, con la unidad en que se guardan y que hace el
motor de calculo con ellos. Lo consume `GET /api/catalogo/diccionario`.

`CAMPOS_DEL_MOTOR`: tipo_producto -> campo -> dict con
  usa_el_calculo  bool, si el motor lee el campo
  unidad          str | None
  indispensable   bool | str, si sin el campo el producto no entra al calculo.
                  Un texto es la condicion («en conduccion»).
  para            frase en espanol: para que lo usa el calculo
  aplica          solo tuberia: los materiales donde cuenta (lista)

Lo que dice el mapa sale de `calculos/selector.py` y `calculos/tuberia.py`
(verificado por la sesion principal). Un campo que no esta aqui sale con
todo en null: «sin definir», nunca inventado. El test
`test_formas_aprendidas.py` exige que todo lo declarado exista como columna.
"""
from __future__ import annotations


def _c(unidad, indispensable, para, **extra):
    return {"usa_el_calculo": True, "unidad": unidad, "indispensable": indispensable, "para": para, **extra}


def _no_lo_lee(unidad=None):
    return {"usa_el_calculo": False, "unidad": unidad, "indispensable": False,
            "para": "El calculo no lo usa; solo se muestra."}


_CONDUCCION = ["pvc", "pead", "poliducto"]

CAMPOS_DEL_MOTOR: dict[str, dict[str, dict]] = {
    "bomba": {
        "carga_max_m": _c("m", "sí, salvo en sumergible con profundidad máxima",
                          "Se compara con la carga que pide el pozo; sin ella la bomba se descarta."),
        "profundidad_max_m": _c("m", "sí en bomba de superficie cuando se conoce el pozo",
                                "Carga de respaldo en sumergible; límite de succión en superficie."),
        "caudal_max_m3h": _c("m3/h", False, "Debe alcanzar el caudal que pide la parcela."),
        "tipo_bomba": _c(None, False, "Decide la regla de succión."),
        "fv_min_kwp": _c("kWp", False, "Rango de paneles que acepta la bomba."),
        "fv_max_kwp": _c("kWp", False, "Rango de paneles que acepta la bomba."),
        "controlador_id": _c(None, False, "Liga la bomba con su controlador."),
        "precio_mxn": _c("MXN", False, "Costo."),
        "potencia_hp": _no_lo_lee("HP"),
        "diametro_descarga_pulg": _no_lo_lee("pulg"),
        "alimentacion": _no_lo_lee(),
        "tipo_motor": _no_lo_lee(),
    },
    "panel_solar": {
        "potencia_w": _c("W", True, "Cuántos paneles cubren la potencia."),
        "ancho_mm": _c("mm", "sí para la estructura", "Riel de la estructura."),
        "largo_mm": _c("mm", False, "Plano del arreglo."),
        "voltaje_oc_v": _c("V", False, "Aviso de la ventana MPPT."),
        "precio_mxn": _c("MXN", False, "Costo."),
        "voltaje_mpp_v": _no_lo_lee("V"),
        "corriente_mpp_a": _no_lo_lee("A"),
        "corriente_sc_a": _no_lo_lee("A"),
        "eficiencia_pct": _no_lo_lee("%"),
    },
    "controlador": {
        "tipo": _c(None, False, "Solo un controlador MPPT pasa la prueba de voltaje."),
        "voltaje_entrada_v": _c("rango «mín–máx» VDC", False,
                                "Ventana MPPT frente al voltaje de los paneles en serie."),
        "potencia_max_w": _no_lo_lee("W"),
        "corriente_max_a": _no_lo_lee("A"),
        "eficiencia_pct": _no_lo_lee("%"),
        "voltaje_salida_v": _no_lo_lee("V"),
    },
    "tuberia": {
        "material": _c(None, True, "Qué tipo de pieza es."),
        "diametro_interior_mm": _c("mm", "sí en conducción", "Caudal admisible y fricción; sin él el tubo se salta.",
                                   aplica=_CONDUCCION),
        "longitud_tramo_m": _c("m", "sí en conducción, cinta y estructura",
                               "Cuántos tramos o rollos hacen falta y su costo.",
                               aplica=_CONDUCCION + ["cinta", "estructura"]),
        "alcance_m": _c("m", "sí en aspersor", "Separación y número de aspersores.", aplica=["aspersor"]),
        "presion_operacion_m": _c("m.c.a.", "sí en aspersor y cinta", "Presión de diseño y carga total.",
                                  aplica=["aspersor", "cinta"]),
        "caudal_lph": _c("l/h", False, "Caudal por aspersor (la cinta usa una constante).", aplica=["aspersor"]),
        "traslape": _c("0.3 a 1", False, "Separación entre aspersores.", aplica=["aspersor"]),
        "precio_mxn": _c("MXN por tramo o rollo; por pieza en aspersor", False, "Costo."),
        "rugosidad_mm": _no_lo_lee("mm"),
        "clase_presion": _no_lo_lee(),
        "presion_max_kg_cm2": _no_lo_lee("kg/cm2"),
        "diametro_nominal_pulg": _no_lo_lee("pulg"),
    },
}

# Columnas que no son datos del producto.
_NO_SON_DATOS = {
    "id", "created_at", "updated_at", "deleted_at", "activo", "descontinuado",
    "ficha_tecnica_url", "specs_fuente", "specs_verificadas_en", "riesgo_stock",
    "visitas_agotado", "nota_stock", "proveedor", "proveedor_telefono", "proveedor_url",
}


def _modelos() -> dict:
    from app.catalogo.models import Bomba, Controlador, PanelSolar, Tuberia
    return {"bomba": Bomba, "panel_solar": PanelSolar, "controlador": Controlador, "tuberia": Tuberia}


def campos_del_catalogo() -> list[dict]:
    """Uno por campo de dato: `{tipo_producto, campo, usa_el_calculo, unidad,
    indispensable, para, aplica}`. Lo que el mapa del motor no declara sale en
    null."""
    salida = []
    for tipo, modelo in _modelos().items():
        declarados = CAMPOS_DEL_MOTOR.get(tipo, {})
        nombres = [c.name for c in modelo.__table__.columns if c.name not in _NO_SON_DATOS]
        nombres += [c for c in declarados if c not in nombres]
        for campo in nombres:
            d = declarados.get(campo, {})
            fila = {"tipo_producto": tipo, "campo": campo,
                    **{k: d.get(k) for k in ("usa_el_calculo", "unidad", "indispensable", "para")}}
            if tipo == "tuberia":
                fila["aplica"] = d.get("aplica")
            salida.append(fila)
    return salida
