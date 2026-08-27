"""
Orquestador Brain SIMDES — Inteligencia de Diseño.
Capa de composición que gestiona el flujo de dimensionamiento y selección de hardware.
"""
from __future__ import annotations
from typing import Optional

from app.calculos.queries import (
    obtener_clima_municipio, obtener_clima_coordenadas,
    obtener_profundidad_pozo, obtener_profundidad_coordenadas
)
from app.calculos.engine import (
    calcular_deficit_hidrico, 
    calcular_cdt, 
    calcular_potencia_bombeo,
    ResultadoAgronomico
)
from app.calculos.selector import seleccionar_componentes
from app.catalogo.models import Bomba, PanelSolar, Controlador

# Cómo se comporta cada método de riego. Antes esto era un diccionario
# escrito aquí —{"goteo": 0.85, "aspersion": 0.70}— y era un problema doble:
#
#   · Contradecía a la base. `parcelas.metodo_riego.aprovechamiento` dice
#     goteo 0.90 y aspersión 0.75. Como el cálculo usaba estos números, la
#     tabla estaba de adorno: alguien podía corregirla desde el panel y el
#     dimensionamiento seguiría con el valor viejo, sin avisar.
#   · Solo conocía dos métodos. La app ofrece cuatro, así que dimensionar
#     con microaspersión o manual reventaba con "Tipo de riego no
#     soportado" — dos de las cuatro opciones que el usuario puede elegir.
#
# Ahora se lee de la tabla. Estos valores quedan SOLO como red para el caso
# en que el método no esté dado de alta (base recién creada, clave nueva
# que todavía nadie sembró): son los de la propia tabla, no los viejos.
_RESPALDO_METODO = {
    "goteo":          {"aprovechamiento": 0.90, "presion_m": 10.0},
    "aspersion":      {"aprovechamiento": 0.75, "presion_m": 25.0},
    "microaspersion": {"aprovechamiento": 0.85, "presion_m": 15.0},
    "manual":         {"aprovechamiento": 0.60, "presion_m": 2.0},
}


def caracteristicas_riego(clave: str) -> dict:
    """Aprovechamiento y presión del método, LEÍDOS DE LA BASE.

    Devuelve además `origen` ('bd' o 'respaldo') para que el resultado del
    dimensionamiento pueda decir de dónde salieron los números: si un día
    vuelven a divergir, se ve en la respuesta y no hay que deducirlo.
    """
    from app.parcelas.models import MetodoRiego

    # Sin filtrar por `activo` en la consulta A PROPÓSITO: hay que distinguir
    # "no está dado de alta" de "existe pero lo retiraron". Filtrando aquí,
    # un método desactivado caía al respaldo hardcodeado de abajo y el
    # cálculo seguía funcionando con él — o sea, desactivarlo no servía de
    # nada. Ahora retirado es retirado.
    fila = MetodoRiego.query.filter_by(clave=clave).first()
    if fila is not None and (not fila.activo or fila.deleted_at is not None):
        return {}
    if fila is not None and fila.aprovechamiento is not None:
        return {
            "aprovechamiento": float(fila.aprovechamiento),
            # La presión puede faltar en una fila antigua; ahí sí se cae al
            # respaldo, que es mejor que sumarle cero metros al pozo y
            # proponer una bomba que no levanta la presión del emisor.
            "presion_m": (
                float(fila.presion_m) if fila.presion_m is not None
                else _RESPALDO_METODO.get(clave, {}).get("presion_m", 10.0)
            ),
            "nombre": fila.nombre,
            "origen": "bd",
        }
    if clave in _RESPALDO_METODO:
        return {**_RESPALDO_METODO[clave], "nombre": clave, "origen": "respaldo"}
    return {}


def dimensionar_proyecto(
    kc: float,
    area_ha: float,
    tipo_riego: str = "goteo",
    municipio_id: Optional[int] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    profundidad_pozo_m: Optional[float] = None,
) -> dict:
    """
    Orquestación de dimensionamiento:
    1. Agronomía Mensual -> 2. Búsqueda Mes Crítico -> 3. Ingeniería de Diseño -> 4. Selección Hardware.
    """
    
    # 1. Datos Ambientales (Municipio o Coordenadas)
    if lat is not None and lng is not None:
        datos_clima = obtener_clima_coordenadas(lat, lng)
        if profundidad_pozo_m is None:
            profundidad_pozo_m = obtener_profundidad_coordenadas(lat, lng)
    elif municipio_id is not None:
        datos_clima = obtener_clima_municipio(municipio_id)
        if profundidad_pozo_m is None:
            profundidad_pozo_m = obtener_profundidad_pozo(municipio_id)
    else:
        raise ValueError("Se requiere municipio_id o coordenadas (lat, lng)")

    if not datos_clima:
        raise ValueError("No se pudieron obtener datos climáticos para la ubicación")

    metodo = caracteristicas_riego(tipo_riego)
    if not metodo:
        from app.parcelas.models import MetodoRiego
        disponibles = [
            m.clave for m in MetodoRiego.query.filter_by(activo=True).filter(
                MetodoRiego.deleted_at.is_(None),
            ).all()
        ]
        raise ValueError(
            f"Tipo de riego '{tipo_riego}' no está dado de alta. "
            f"Disponibles: {', '.join(disponibles) or 'ninguno'}."
        )
    eficiencia_riego = metodo["aprovechamiento"]

    if profundidad_pozo_m is None:
        profundidad_pozo_m = 18.0  # Fallback final

    # 2. Análisis Agronómico Mensual (Paradigma Funcional)
    # La presión va como NÚMERO, no como clave: así `calcular_cdt` sigue
    # siendo una función pura de ingeniería y deja de tener su propia tabla
    # de métodos, que era la tercera copia del mismo dato.
    cdt = calcular_cdt(profundidad_pozo_m, presion_riego_m=metodo["presion_m"])
    temp_resultados: list[dict] = []
    for d in datos_clima:
        etc, deficit, demanda = calcular_deficit_hidrico(
            d.et0_mm_mes, kc, d.precipitacion_mm_mes, area_ha, eficiencia_riego
        )
        ph_mes, pfv_mes = calcular_potencia_bombeo(demanda, cdt, d.hsp)
        temp_resultados.append({
            "mes": d.mes,
            "et0_mm": d.et0_mm_mes,
            "etc_mm": etc,
            "precipitacion_mm": d.precipitacion_mm_mes,
            "deficit_mm": deficit,
            "demanda_m3": demanda,
            "hsp": d.hsp,
            "ph_w": ph_mes,
            "pfv_kwp": pfv_mes
        })

    # 3. Identificación del Mes Crítico (Punto de Diseño)
    res_critico = max(temp_resultados, key=lambda r: r["pfv_kwp"])
    ph_w = res_critico["ph_w"]
    pfv_kwp = res_critico["pfv_kwp"]

    # 4. Cálculo final de balance mensual con el sistema dimensionado
    from app.calculos.engine import _ETA_PANEL
    resultados_mensuales = []
    for r in temp_resultados:
        e_disp = pfv_kwp * r["hsp"] * _ETA_PANEL
        # Eh_req = (demanda * CDT) / (367 * n_b * n_t)
        eh_req = (r["demanda_m3"] / 30 * cdt) / (367.0 * 0.30 * 0.80)
        balance = e_disp - eh_req
        
        resultados_mensuales.append(ResultadoAgronomico(
            mes=r["mes"],
            et0_mm=r["et0_mm"],
            etc_mm=r["etc_mm"],
            precipitacion_mm=r["precipitacion_mm"],
            deficit_mm=r["deficit_mm"],
            demanda_m3=r["demanda_m3"],
            hsp=r["hsp"],
            potencia_hidraulica_w=r["ph_w"],
            potencia_fv_kwp=r["pfv_kwp"],
            balance_kwh=round(balance, 3)
        ))

    # 5. Selección de Hardware (Motor Lógico)
    # descontinuado.is_(False): un producto que ya no se fabrica ni se
    # vende no puede recomendarse — la propuesta diría "compra esto" de
    # algo que nadie surte. Es distinto de `activo` (decisión nuestra de
    # no ofrecerlo) y de `deleted_at` (baja del catálogo): aquí el
    # producto existió y sigue siendo válido como historia, solo que el
    # fabricante lo descatalogó.
    #
    # deleted_at.is_(None): un ítem soft-eliminado del catálogo (ver
    # catalogo/routes.py) nunca debe llegar a proponerse, aunque siga
    # `activo=True` en la fila (activo es otro campo, "disponible ahora
    # mismo" — deleted_at es "ya no existe en el catálogo").
    bombas = [b.to_dict() for b in Bomba.query.filter_by(activo=True).filter(Bomba.deleted_at.is_(None), Bomba.descontinuado.is_(False)).all()]
    paneles = [p.to_dict() for p in PanelSolar.query.filter_by(activo=True).filter(PanelSolar.deleted_at.is_(None), PanelSolar.descontinuado.is_(False)).all()]
    controladores = [c.to_dict() for c in Controlador.query.filter_by(activo=True).filter(Controlador.deleted_at.is_(None), Controlador.descontinuado.is_(False)).all()]


    seleccion = seleccionar_componentes(
        bombas=bombas,
        paneles=paneles,
        controladores=controladores,
        potencia_hidraulica_w=ph_w,
        potencia_fv_kwp=pfv_kwp,
        profundidad_pozo_m=profundidad_pozo_m
    )

    # 6. Estructura de Respuesta Unificada
    mes_critico = max(resultados_mensuales, key=lambda r: r.potencia_fv_kwp)
    
    return {
        "hidraulica": {
            "cdt_calculada_m": cdt,
            "profundidad_estimada_m": profundidad_pozo_m,
            "tipo_riego": tipo_riego
        },
        "agronomia": {
            "mes_critico": mes_critico._asdict(),
            "desglose_mensual": [r._asdict() for r in resultados_mensuales]
        },
        "ingenieria": {
            "potencia_hidraulica_w": round(ph_w, 2),
            "potencia_fv_kwp": round(pfv_kwp, 3),
            "demanda_max_m3_dia": round(mes_critico.demanda_m3 / 30, 2)
        },
        "seleccion": seleccion
    }
