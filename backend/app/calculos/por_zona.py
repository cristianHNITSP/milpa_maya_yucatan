"""Una parcela = N zonas. El cálculo, su resumen, la compra y el precálculo.

── Por qué existe ─────────────────────────────────────────────────────

Una parcela con dos pozos no tiene UN sistema: tiene dos bombas, dos
arreglos, dos tuberías. Hasta aquí convivían dos cálculos:

  · el de "la parcela entera", una sola bomba imaginaria regando todo desde
    el pozo de la zona 1 — lo que enseñaba la pestaña "Total" y lo que se
    guardaba en el proyecto;
  · el de cada zona, que solo se guardaba con el escenario prudente y que la
    pantalla recalculaba al vuelo en cada apertura.

Aquí hay uno solo: cada zona se calcula con SU contexto (`contexto_de_zona`)
y los dos escenarios; una parcela de un pozo es simplemente la zona 1. Lo
que antes era "Total" pasa a ser lo que de verdad es: la LISTA DE COMPRA
—qué lleva cada zona y cuánto suman—, no el dimensionamiento de un sistema
que no existe.

── El precálculo ──────────────────────────────────────────────────────

Calcular no guarda; guardar es aparte. Pero cerrar la pantalla perdía el
cálculo y había que rehacerlo. El resultado se deja en Redis con la FIRMA de
todo lo que entró (parcela, zonas, mecates, cultivos, parámetros y versión
del motor): si algo cambia, la firma no casa y el precálculo deja de valer
solo, sin que nadie tenga que invalidarlo. Guardar lo toma de ahí en vez de
correr el motor otra vez.
"""
from __future__ import annotations

import hashlib
import json
import logging
import math
import zlib
from datetime import datetime, timezone

from app import db

log = logging.getLogger(__name__)

TTL_PRECALCULO_S = 14 * 24 * 3600


# ─────────────────────────────────────────────────────────────
# Firma de entradas
# ─────────────────────────────────────────────────────────────

# Las columnas de la PARCELA que entran en el dimensionamiento. Sale de lo
# que de verdad lee el motor (`desde_parcela.py::contexto` y sus llamadas),
# no de "todas las columnas": el nombre, el estado o la clave no cambian
# ningún número, y meterlos aquí haría que renombrar una parcela invalidara
# su propuesta.
CAMPOS_DE_ENTRADA = (
    "cultivo_id", "ciclo_riego", "fecha_siembra", "temporada_siembra_id", "criterio_riego",
    "fraccion_auxilio", "separacion_cintas_m", "ancho_mojado_m",
    "textura_suelo_id", "separacion_preset_id", "separacion_goteros_m",
    "gotero_preset_id", "longitud_tuberia_m", "diametro_tuberia_pulg",
    "accesorios", "accesorios_preset_id",
    "municipio_id", "estado_id", "pozo_id",
    "area_m2", "perimetro_m", "orientacion_equipo_grados",
)


def _sin_derivados(zona: dict) -> dict:
    """La zona sin lo que se DEDUCE de la red y no la cambia: la marca de
    qué ramal es manguera (`trazado.marcar_manguera`). Sin quitarla, marcar
    las redes ya guardadas daba por vencidas todas las propuestas."""
    # `pozo_existente` es del sitio (estadística), no del cálculo: cambiarlo no
    # puede dar por vencida una propuesta guardada.
    zona = {k: v for k, v in zona.items() if k != "pozo_existente"}
    red = zona.get("red_conduccion")
    if not isinstance(red, dict) or not red.get("ramales"):
        return zona
    ramales = [{k: v for k, v in r.items() if k != "manguera"} if isinstance(r, dict) else r
               for r in red["ramales"]]
    return {**zona, "red_conduccion": {**red, "ramales": ramales}}


def firma_de_instalacion(parcela) -> str:
    """Huella POR CONTENIDO de las entradas del dimensionamiento.

    ── Para qué, y en qué se diferencia de `firma_de_entradas` ──────────

    `firma_de_entradas` (abajo) sirve al PRECÁLCULO: es una huella barata
    hecha con marcas de tiempo (`parcela.updated_at`, `zona.updated_at`,
    `ParcelaCultivo.updated_at`). Para una caché eso está bien: si duda,
    recalcula, y lo peor que pasa es una pasada de más del motor.

    Para decidir si una propuesta GUARDADA sigue valiendo no sirve: como
    cualquier escritura sobre la parcela mueve `updated_at`, cambiarle el
    NOMBRE bastaría para tirar a la basura un dimensionamiento entero.

    Esta compara el CONTENIDO de lo que el cálculo lee:

      · el trazo (los vértices) y la superficie;
      · cada zona, tal como la ve quien calcula (`ZonaVista.to_dict()`):
        su pozo, su orientación y su tubería, con los mecates que el
        agricultor dejó sin conexión ya podados;
      · cada mecate: qué cultivo lleva, de qué zona es y cuánto mide;
      · los ajustes por cultivo (separaciones, ancho mojado, fecha de
        siembra y MÉTODO DE RIEGO);
      · las columnas de la parcela que entran al motor
        (`CAMPOS_DE_ENTRADA`);
      · la versión del motor.

    Se apoya en `ZonaVista.to_dict()` a propósito y no en las columnas
    sueltas: es la MISMA forma que consume el motor y que viaja al
    frontend, así que no puede desincronizarse de lo que se calculó.

    ── Qué arregla ────────────────────────────────────────────────────

    Mover el pozo, girar el equipo, redibujar la tubería, anexar o quitar
    una zona, repartir los mecates entre bombas o repintar los cultivos
    cambiaban el cálculo y NO invalidaban la propuesta guardada: la
    pantalla seguía enseñando la bomba, el CDT y el costo viejos como si
    valieran, y con ellos vigentes los paneles de entrada seguían
    bloqueados. Solo el cambio de TRAZO marcaba obsoleto
    (`gis/routes.py::actualizar_parcela`). Reportado tal cual: "al momento
    de editar los pozos los cálculos anteriores se invalidan y ya no deben
    mostrarse, hasta que ya nuevamente calcule".
    """
    from app.calculos.modelos_parametro import VERSION_CAPACIDADES_ACTUAL
    from app.parcelas.models import ParcelaCelda, ParcelaCultivo

    def num(v):
        """Decimal/float a un número comparable. `Decimal('0.30')` y
        `0.3` son el mismo dato y no pueden dar firmas distintas."""
        return None if v is None else round(float(v), 6)

    partes = {
        "v": VERSION_CAPACIDADES_ACTUAL,
        # El trazo, redondeado a ~1 cm: por debajo de eso es ruido de
        # coma flotante al ir y volver de la base, no un trazo movido.
        "trazo": [[round(c, 7) for c in v] for v in (parcela._vertices_lnglat() or [])],
        "zonas": [_sin_derivados(z.to_dict()) for z in parcela.todas_las_zonas()],
        # La tierra AUTOMÁTICA (la del mapa de suelos, cuando nadie eligió): si
        # cambia, el cálculo guardado ya no vale. La elegida ya va en
        # `parcela.textura_suelo_id`, y sin esta clave las huellas de antes
        # (con tierra elegida) no cambian.
        **({"textura_auto": t[0].id} if (t := parcela.textura_efectiva())[1] == "mapa" else {}),
        "celdas": sorted(
            (c, cult, zona, num(area))
            for c, cult, zona, area in db.session.query(
                ParcelaCelda.clave_celda, ParcelaCelda.cultivo_id,
                ParcelaCelda.zona_numero, ParcelaCelda.area_m2,
            ).filter(ParcelaCelda.parcela_id == parcela.id)),
        "cultivos": sorted(
            (o.cultivo_id, o.metodo_riego_id, num(o.separacion_cintas_m),
             num(o.separacion_goteros_m), num(o.ancho_mojado_m),
             str(o.fecha_siembra) if o.fecha_siembra else None)
            for o in ParcelaCultivo.query.filter_by(parcela_id=parcela.id)),
        # La VENTANA de la temporada, no solo su id: corregir sus fechas en
        # el catálogo cambia el cálculo de las parcelas que la eligieron.
        "temporada": (parcela.temporada_siembra.ventana()
                      if getattr(parcela, "temporada_siembra", None) else None),
        "parcela": {c: num(getattr(parcela, c, None))
                    if isinstance(getattr(parcela, c, None), (int, float))
                    else getattr(parcela, c, None)
                    for c in CAMPOS_DE_ENTRADA},
    }
    crudo = json.dumps(partes, sort_keys=True, default=str).encode()
    return hashlib.sha256(crudo).hexdigest()[:32]



def firma_de_entradas(parcela) -> str:
    """Un hash de todo lo que decide el cálculo de esta parcela."""
    from app.calculos.modelos_parametro import (
        ParametroIngenieria, VERSION_CAPACIDADES_ACTUAL)
    from app.parcelas.models import ParcelaCelda, ParcelaCultivo

    partes = {
        "v": VERSION_CAPACIDADES_ACTUAL,
        "parcela": parcela.updated_at.isoformat() if parcela.updated_at else None,
        "zonas": sorted(
            (z.numero, z.updated_at.isoformat() if z.updated_at else None)
            for z in parcela.zonas_extra),
        "celdas": sorted(
            (c, cult, zona, float(area or 0))
            for c, cult, zona, area in db.session.query(
                ParcelaCelda.clave_celda, ParcelaCelda.cultivo_id,
                ParcelaCelda.zona_numero, ParcelaCelda.area_m2,
            ).filter(ParcelaCelda.parcela_id == parcela.id)),
        "cultivos": sorted(
            (o.cultivo_id, o.updated_at.isoformat() if o.updated_at else None)
            for o in ParcelaCultivo.query.filter_by(parcela_id=parcela.id)),
        "parametros": str(db.session.query(
            db.func.max(ParametroIngenieria.actualizado_en),
            db.func.count(ParametroIngenieria.id)).one()),
    }
    crudo = json.dumps(partes, sort_keys=True, default=str).encode()
    return hashlib.sha256(crudo).hexdigest()[:32]


# ─────────────────────────────────────────────────────────────
# El cálculo
# ─────────────────────────────────────────────────────────────

def _escenarios():
    from app.calculos.modelos_parametro import ESCENARIOS
    # 'neutro' primero: es el que persiste en las columnas del proyecto.
    return ["neutro"] + sorted(set(ESCENARIOS) - {"neutro"})


def calcular_zonas(parcela, ajustes: dict | None = None, escenarios: list | None = None,
                   con_alternativa: bool = True) -> dict:
    """Cada zona, con los dos escenarios completos.

    Una zona sin mecates sembrados (`vacia`) o sin lo mínimo para calcular
    (`incompleta`) no rompe a las demás: se reporta y se sigue.
    """
    from app.calculos.desde_parcela import calcular_escenario, contexto_de_zona
    from app.calculos.reparto import reparto_por_cultivo

    zonas = []
    for z in parcela.todas_las_zonas():
        sin_tuberia = z.celdas_sin_tuberia()
        fila = {
            "numero": z.numero,
            "sin_pozo": z.punto_equipo is None,
            "mecates_sin_tuberia": len(sin_tuberia),
            "vacia": False,
            "incompleta": False,
            "falta": None,
            "resultados": {},
        }
        reparto_z = reparto_por_cultivo(parcela, zona_numero=z.numero, excluir=sin_tuberia)
        if not reparto_z:
            fila["vacia"] = True
            zonas.append(fila)
            continue
        ctx = contexto_de_zona(parcela, z, reparto_z)
        if not ctx.get("tipo_riego"):
            fila.update(incompleta=True, falta="metodo_riego")
        elif not ctx.get("kc") or not ctx.get("area_ha"):
            fila.update(incompleta=True, falta="cultivo")
        if fila["incompleta"]:
            zonas.append(fila)
            continue
        fila["area_ha"] = round(float(ctx["area_ha"]), 4)
        for clave in escenarios or _escenarios():
            fila["resultados"][clave] = calcular_escenario(
                clave, municipio_id=ctx["municipio_id"], lat=ctx["lat"], lng=ctx["lng"],
                kc=ctx["kc"], area_ha=ctx["area_ha"], tipo_riego=ctx["tipo_riego"],
                fraccion_riego=ctx["fraccion_riego"], fecha_siembra=ctx["fecha_siembra"],
                etapas_cultivo=ctx["etapas_cultivo"], de_parcela=ctx, reparto=reparto_z,
                parcela_obj=parcela, zona=z, ajustes=ajustes,
                con_alternativa=con_alternativa,
            )
            detallar_equipo(fila["resultados"][clave])
            _detallar_goteo(fila["resultados"][clave], ctx)
            _avisar_pozo_lejos(fila["resultados"][clave], z.red_conduccion, z.numero)
        fila["tuberia_hasta_cultivo_m"] = tuberia_hasta_cultivo_m(z.red_conduccion)
        zonas.append(fila)
    return {
        "parcela_id": parcela.id,
        "firma": firma_de_entradas(parcela),
        "calculado_en": datetime.now(timezone.utc).isoformat(),
        "zonas": zonas,
    }


def tuberia_hasta_cultivo_m(red: dict | None) -> float | None:
    """Metros de tubería del pozo al PRIMER mecate sembrado.

    La red guarda sus ramales en el orden en que se tendieron: primero el
    tronco que sale del pozo (`bloque` None) y después, del más cercano al
    más lejano, el ramal que llega a cada bloque sembrado. Tronco + primer
    ramal es la tubería que el agua recorre antes de regar nada.
    """
    ramales = (red or {}).get("ramales") or []
    if not ramales:
        return None
    total, i = 0.0, 0
    if ramales[0].get("bloque") is None:
        total += float(ramales[0].get("longitud_m") or 0)
        i = 1
    if i < len(ramales):
        total += float(ramales[i].get("longitud_m") or 0)
    return round(total, 1)


def _detallar_goteo(resultado: dict, ctx: dict) -> None:
    """Pone en la parte de goteo cada cuánto va un gotero y cuántos son.

    El contexto de la zona ya sabía la separación entre goteros (la de la
    manguera que eligió el agricultor, o la más común), pero no llegaba al
    resultado: el detalle y el documento decían "4,010 m de cinta" y nada
    de cuántos goteros ni a qué distancia van, que es lo que se revisa en
    la tienda y en el terreno.
    """
    dist = resultado.get("distribucion") or {}
    partes = dist.get("partes") or ({dist.get("metodo"): dist} if dist.get("metodo") else {})
    got = partes.get("goteo")
    sep = ctx.get("separacion_goteros_m")
    if not isinstance(got, dict) or not sep or not got.get("metros_necesarios"):
        return
    got["separacion_goteros_m"] = round(float(sep), 3)
    got["origen_separacion_goteros"] = ctx.get("origen_separacion_goteros")
    got["goteros"] = int(round(float(got["metros_necesarios"]) / float(sep)))


def _avisar_pozo_lejos(resultado: dict, red: dict | None, numero: int) -> None:
    """El aviso de "tu pozo queda lejos del cultivo", en la PROPUESTA.

    Vivía solo en el paso de marcar el pozo, al tocar el mapa: no se volvía a
    ver al reabrir, ni al arrastrar el marcador, ni en el detalle, ni en el
    documento. Y medía a la orilla de la parcela, así que un pozo dentro del
    trazo pero lejos de lo sembrado nunca avisaba. Aquí se mide la tubería de
    verdad hasta el primer mecate sembrado y se dice lo que cuesta.
    """
    from app.data import DISTANCIA_POZO_LEJOS_M

    hasta = tuberia_hasta_cultivo_m(red)
    if hasta is None or hasta <= DISTANCIA_POZO_LEJOS_M:
        return
    cond = resultado.get("conduccion") or {}
    total = float((red or {}).get("longitud_m") or 0) or None
    costo = cond.get("costo_mxn")
    parte = (f" Esa parte de la tubería cuesta unos ${round(costo * hasta / total):,} MXN"
             if costo and total else "")
    propuesta = resultado.setdefault("propuesta", {})
    propuesta.setdefault("avisos", [])
    propuesta["avisos"] = [a for a in propuesta["avisos"]
                           if not (isinstance(a, dict) and a.get("codigo") == "pozo_lejos")]
    propuesta["avisos"].append({
        "codigo": "pozo_lejos",
        "zona": numero,
        "tuberia_hasta_cultivo_m": hasta,
        "mensaje": (
            f"El pozo de la Zona {numero} queda a {hasta:.0f} m de tubería del primer "
            f"mecate sembrado. Esos metros no riegan nada: se compran, se entierran y "
            f"le quitan presión a la bomba.{parte}. Si hay un pozo o un punto de agua "
            f"más cerca del cultivo, el sistema sale más barato."
        ),
    })


def zonas_con_datos(calculo: dict) -> list[dict]:
    return [z for z in calculo.get("zonas", []) if z.get("resultados")]


# ─────────────────────────────────────────────────────────────
# Lecturas: resumen de zona, lista de compra
# ─────────────────────────────────────────────────────────────

def _f(v, nd=2):
    try:
        return None if v is None else round(float(v), nd)
    except (TypeError, ValueError):
        return None


def materiales_de(resultado: dict) -> dict:
    """Cuánto de cada cosa, en unidades de compra. Misma lectura que
    `materialesDe` en el frontend y que `_materiales_de_riego` del proyecto."""
    cond = resultado.get("conduccion") or {}
    dist = resultado.get("distribucion") or {}
    estr = resultado.get("estructura") or {}
    partes = dist.get("partes") or ({dist.get("metodo"): dist} if dist.get("metodo") else {})
    asp = partes.get("aspersion") or {}
    got = partes.get("goteo") or {}
    return {
        "tuberia_m": _f(cond.get("metros_comprados"), 1),
        "tuberia_tramos": cond.get("tramos"),
        "tuberia_diametro_mm": _f(cond.get("diametro_interior_mm"), 1),
        "aspersores": asp.get("piezas"),
        "aspersores_por_turno": asp.get("aspersores_por_turno"),
        "marco_m": _f(asp.get("marco_m"), 2),
        "marco_min_m": _f(asp.get("marco_min_m"), 1),
        "marco_max_m": _f(asp.get("marco_max_m"), 1),
        "alcance_m": _f(asp.get("alcance_m"), 1),
        # Cuántos aspersores del catálogo cumplen: el alcance es la MEDIANA
        # de ellos, y el documento lo dice para que no se lea como el de uno.
        "aspersores_compatibles": len(asp.get("cumplen") or []) or None,
        "traslape": _f(asp.get("traslape"), 2),
        "cinta_m": _f(got.get("metros_necesarios"), 0),
        "cinta_rollos": got.get("rollos"),
        "separacion_cintas_m": _f(got.get("separacion_cintas_m"), 2),
        "separacion_goteros_m": _f(got.get("separacion_goteros_m"), 2),
        # De dónde sale esa separación ('medida', 'preset'): el documento la
        # dice, porque no vale lo mismo una elegida que una medida en campo.
        "origen_separacion_goteros": got.get("origen_separacion_goteros"),
        "nombre_separacion_goteros": got.get("nombre_separacion_goteros"),
        "goteros": got.get("goteros"),
        "caudal_cinta_lph_m": _f(got.get("caudal_cinta_lph_m"), 2),
        # La MANGUERA dentro de los mecates (laterales de aspersión + red
        # entre mecates del mismo bloque, ver `trazado.partir_red`): aparte
        # de la tubería, que solo llega a la orilla.
        "manguera_m": _f(((resultado.get("propuesta") or {}).get("laterales") or {})
                         .get("metros_necesarios"), 1),
        "turnos": dist.get("sectores"),
        "riel_m": _f(estr.get("metros_necesarios"), 1),
    }


def resumen_de_resultado(resultado: dict) -> dict:
    """Las cifras de una zona en un escenario, sin el peso del catálogo."""
    ing = resultado.get("ingenieria") or {}
    hid = resultado.get("hidraulica") or {}
    agr = resultado.get("agronomia") or {}
    prop = resultado.get("propuesta") or {}
    costo = prop.get("costo_estimado") or {}
    tipico = prop.get("costo_tipico") or {}
    meses = agr.get("desglose_mensual") or []
    mes_critico = agr.get("mes_critico") or {}
    return {
        "escenario": (resultado.get("supuestos") or {}).get("escenario"),
        "deficit_m3_dia": _f(ing.get("demanda_max_m3_dia")),
        "potencia_fv_kwp": _f(ing.get("potencia_fv_kwp"), 3),
        "potencia_hidraulica_w": _f(ing.get("potencia_hidraulica_w"), 1),
        "cdt_m": _f(hid.get("cdt_calculada_m")),
        "caudal_m3h": _f(hid.get("caudal_diseno_m3h"), 3),
        "origen_caudal": hid.get("origen_caudal_diseno"),
        "horas_bombeo_dia": _f(hid.get("horas_bombeo_dia")),
        "presion_riego_m": _f(hid.get("presion_riego_m")),
        "profundidad_pozo_m": _f(hid.get("profundidad_estimada_m")),
        "origen_profundidad": hid.get("origen_profundidad"),
        "longitud_conduccion_m": _f(hid.get("longitud_conduccion_m")),
        "origen_longitud_conduccion": hid.get("origen_longitud_conduccion"),
        "tipo_riego": hid.get("tipo_riego"),
        "hsp_promedio": _f(sum(m.get("hsp") or 0 for m in meses) / len(meses)) if meses else None,
        "precipitacion_mm_mes": (
            _f(sum(m.get("precipitacion_mm_mes") or 0 for m in meses) / len(meses), 1)
            if meses else None),
        "mes_critico": mes_critico.get("mes"),
        "costo_total_mxn": _f(costo.get("total_mxn")),
        "costo_sigma_mxn": _f(costo.get("sigma_mxn")),
        "costo_rango_bajo_mxn": _f(costo.get("rango_bajo_mxn")),
        "costo_rango_alto_mxn": _f(costo.get("rango_alto_mxn")),
        "costo_tipico_mxn": _f(tipico.get("total_mxn")),
        "categorias_sin_datos": costo.get("categorias_sin_datos") or [],
        "requisitos": prop.get("requisitos") or {},
        "avisos": len(prop.get("avisos") or []),
        "materiales": materiales_de(resultado),
        "cultivos": [{"cultivo_id": c.get("cultivo_id"), "nombre": c.get("nombre"),
                      "area_ha": c.get("area_ha")} for c in (agr.get("reparto") or [])],
    }


def compra_consolidada(zonas_resumen: list[dict], escenario: str) -> dict | None:
    """Qué se compra para CADA zona y cuánto suman. No es un sistema: son N.

    El costo se suma con la misma propagación de error que usa el costo de
    una zona (`estimacion.sumar`): √Σσ² y no la suma de los rangos, que
    supondría que todas las zonas salen caras a la vez.
    """
    lineas = []
    for z in zonas_resumen:
        r = (z.get("escenarios") or {}).get(escenario)
        if not r:
            continue
        req = r.get("requisitos") or {}
        mat = r.get("materiales") or {}
        lineas.append({
            "numero": z["numero"],
            "area_ha": z.get("area_ha"),
            "bomba_caudal_min_m3h": req.get("caudal_min_m3h"),
            "bomba_carga_min_m": req.get("carga_min_m"),
            "potencia_fv_kwp": r.get("potencia_fv_kwp"),
            "tuberia_m": mat.get("tuberia_m"),
            "tuberia_diametro_mm": mat.get("tuberia_diametro_mm"),
            "aspersores": mat.get("aspersores"),
            "cinta_m": mat.get("cinta_m"),
            "riel_m": mat.get("riel_m"),
            "turnos": mat.get("turnos"),
            "costo_total_mxn": r.get("costo_total_mxn"),
            "costo_sigma_mxn": r.get("costo_sigma_mxn"),
        })
    if not lineas:
        return None

    def _suma(clave, nd=2):
        vals = [x[clave] for x in lineas if x.get(clave) is not None]
        return round(sum(vals), nd) if vals else None

    total = _suma("costo_total_mxn")
    sigma = math.sqrt(sum((x.get("costo_sigma_mxn") or 0) ** 2 for x in lineas))
    return {
        "escenario": escenario,
        "zonas": lineas,
        "totales": {
            "bombas": len(lineas),
            "controladores": len(lineas),
            "potencia_fv_kwp": _suma("potencia_fv_kwp", 3),
            "tuberia_m": _suma("tuberia_m", 1),
            "aspersores": _suma("aspersores", 0),
            "cinta_m": _suma("cinta_m", 0),
            "riel_m": _suma("riel_m", 1),
            "area_ha": _suma("area_ha", 4),
            "costo_total_mxn": total,
            "costo_rango_bajo_mxn": round(max(0.0, total - sigma), 2) if total is not None else None,
            "costo_rango_alto_mxn": round(total + sigma, 2) if total is not None else None,
            "incompleto": any(x.get("costo_total_mxn") is None for x in lineas),
        },
    }


def resumen_de_calculo(calculo: dict, *, origen: str) -> dict:
    """Lo que la pantalla necesita para pintar las pestañas, el mapa y la
    compra, sin los kilobytes del catálogo ni la memoria. El detalle de cada
    zona se pide aparte, cuando se abre su pestaña."""
    escenarios = _escenarios()
    zonas = []
    for z in calculo.get("zonas", []):
        fila = {k: z.get(k) for k in ("numero", "sin_pozo", "mecates_sin_tuberia",
                                      "vacia", "incompleta", "falta", "area_ha")}
        fila["escenarios"] = {}
        fila["trazado"] = {}
        for clave, res in (z.get("resultados") or {}).items():
            fila["escenarios"][clave] = resumen_de_resultado(res)
            fila["trazado"][clave] = res.get("trazado")
        zonas.append(fila)
    return {
        "origen": origen,
        "parcela_id": calculo.get("parcela_id"),
        "proyecto_id": calculo.get("proyecto_id"),
        "firma": calculo.get("firma"),
        "calculado_en": calculo.get("calculado_en"),
        "escenarios": escenarios,
        "zonas": zonas,
        "compra": {clave: compra_consolidada(zonas, clave) for clave in escenarios},
    }


def calculo_de_proyecto(proyecto) -> dict:
    """Un proyecto guardado con la MISMA forma que `por_zona.calcular_zonas`,
    para que la pantalla lea igual lo guardado y lo precalculado. Los
    proyectos de antes de `proyecto_zona` para todas las parcelas se leen
    como su zona 1."""
    zonas = []
    filas = sorted(proyecto.zonas, key=lambda z: z.numero)
    if filas:
        for zf in filas:
            zonas.append({"numero": zf.numero, "area_ha": float(zf.area_ha) if zf.area_ha else None,
                          "sin_pozo": False, "mecates_sin_tuberia": 0,
                          "vacia": False, "incompleta": False, "falta": None,
                          "resultados": {k: v for k, v in (zf.escenarios_calculados or {}).items()
                                         if isinstance(v, dict)}})
    else:
        guardados = {k: v for k, v in (proyecto.escenarios_calculados or {}).items()
                     if isinstance(v, dict) and not v.get("_agregado")}
        zonas.append({"numero": 1, "area_ha": float(proyecto.area_ha) if proyecto.area_ha else None,
                      "sin_pozo": False, "mecates_sin_tuberia": 0, "vacia": not guardados,
                      "incompleta": False, "falta": None, "resultados": guardados})
    # Lo que la parcela dice HOY de cada zona (pozo, mecates sin tubería):
    # no es parte de lo guardado, pero sí de lo que hay que avisar.
    parcela = proyecto.parcela
    if parcela is not None:
        por_numero = {z.numero: z for z in parcela.todas_las_zonas()}
        for z in zonas:
            zv = por_numero.get(z["numero"])
            if zv is not None:
                z["sin_pozo"] = zv.punto_equipo is None
                z["mecates_sin_tuberia"] = len(zv.celdas_sin_tuberia())
    return {"parcela_id": proyecto.parcela_id, "proyecto_id": proyecto.id,
            "firma": None, "calculado_en": (proyecto.updated_at or proyecto.created_at).isoformat(),
            "zonas": zonas}


def detalle_de_resultado(resultado: dict, *, lat=None, lng=None) -> dict:
    """El detalle perezoso de UNA zona en UN escenario: el resultado entero,
    su memoria de cálculo y su horario de riego."""
    from app.calculos.horario_riego import horario_de_riego
    from app.calculos.memoria import construir as memoria

    detallar_equipo(resultado)
    return {
        "resultado": resultado,
        "memoria": memoria(resultado),
        "horario": horario_de_riego(resultado, lat=lat, lng=lng),
    }


# ─────────────────────────────────────────────────────────────
# Lo que dice cada pieza al pasar por encima (mapa)
# ─────────────────────────────────────────────────────────────

def _num(v, nd=2):
    if v is None:
        return None
    s = f"{float(v):,.{nd}f}"
    return s.rstrip("0").rstrip(".") if "." in s else s


def detallar_equipo(resultado: dict) -> dict:
    """Pone en cada pieza del trazado un `detalle`: los números del cálculo
    que le tocan, en renglones. Idempotente; sirve para resultados viejos."""
    trazado = (resultado or {}).get("trazado") or {}
    equipo = (trazado.get("equipo") or {}).get("features") or []
    if not equipo:
        return resultado
    ing = resultado.get("ingenieria") or {}
    hid = resultado.get("hidraulica") or {}
    agr = resultado.get("agronomia") or {}
    req = (resultado.get("propuesta") or {}).get("requisitos") or {}
    cond = resultado.get("conduccion") or {}
    dist = resultado.get("distribucion") or {}
    perdidas = hid.get("perdidas") or {}
    mes = agr.get("mes_critico") or {}
    meses = agr.get("desglose_mensual") or []
    kwp = ing.get("potencia_fv_kwp")
    energia_dia = mes.get("energia_disponible_kwh")
    energia_anio = sum((m.get("energia_requerida_kwh") or 0) *
                       [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][int(m["mes"]) - 1]
                       for m in meses) if meses else None

    arreglo = [
        f"Arreglo de {_num(kwp, 3)} kWp" if kwp else None,
        (f"Da hasta {_num(ing.get('potencia_hidraulica_w'), 0)} W a la bomba"
         if ing.get("potencia_hidraulica_w") else None),
        (f"{_num(energia_dia)} kWh al día en el mes que dimensiona"
         if energia_dia is not None else None),
        f"{_num(energia_anio, 0)} kWh al año para regar" if energia_anio else None,
    ]
    bomba = [
        (f"{_num(hid.get('caudal_diseno_m3h'))} m³/h "
         f"({_num(hid.get('caudal_diseno_lpm'), 1)} L/min)" if hid.get("caudal_diseno_m3h") else None),
        f"Empuja contra {_num(hid.get('cdt_calculada_m'))} m de carga" if hid.get("cdt_calculada_m") else None,
        (f"Pozo a {_num(hid.get('profundidad_estimada_m'), 1)} m, "
         f"riego a {_num(hid.get('presion_riego_m'), 1)} m de presión"
         if hid.get("profundidad_estimada_m") is not None else None),
        f"Necesita {_num(ing.get('potencia_hidraulica_w'), 0)} W" if ing.get("potencia_hidraulica_w") else None,
        (f"Bombea {_num(hid.get('horas_bombeo_dia'), 1)} h en el mes que dimensiona"
         if hid.get("horas_bombeo_dia") else None),
        (f"Comprar una que dé al menos {_num(req.get('caudal_min_m3h'))} m³/h a "
         f"{_num(req.get('carga_min_m'))} m" if req.get("caudal_min_m3h") else None),
    ]
    controlador = [
        f"Entre un arreglo de {_num(kwp, 3)} kWp y una bomba de "
        f"{_num(ing.get('potencia_hidraulica_w'), 0)} W" if kwp else None,
    ]
    tuberia = [
        (f"{_num(cond.get('metros_comprados'), 1)} m de "
         f"{_num(cond.get('diametro_interior_mm'), 1)} mm por dentro"
         if cond.get("metros_comprados") else None),
        (f"El agua va a {_num(perdidas.get('velocidad_ms'))} m/s y pierde "
         f"{_num(perdidas.get('total_m'))} m" if perdidas.get("velocidad_ms") else None),
    ]
    # La tubería solo llega a la orilla de cada bloque; dentro de los
    # mecates el agua sigue por manguera (`trazado.partir_red`).
    lat = (resultado.get("propuesta") or {}).get("laterales") or {}
    tuberia.append("Llega a la orilla de cada bloque sembrado; dentro de los mecates "
                   "el agua sigue por manguera")
    manguera = [
        "Reparte el agua entre los mecates del mismo bloque: dentro de la siembra "
        "va manguera, no tubería",
        (f"Se cotiza con los laterales: {_num(lat.get('metros_necesarios'), 0)} m de "
         f"{_num(lat.get('diametro_nominal_pulg'), 2)}\" en total" if lat.get("metros_necesarios")
         and lat.get("diametro_nominal_pulg") else None),
    ]
    riego = [
        (f"{dist.get('sectores')} turnos, "
         f"{dist.get('aspersores_por_turno') or 1} aspersor(es) por turno"
         if dist.get("sectores") and dist.get("metodo") == "aspersion" else None),
    ]
    por_tipo = {
        "panel": arreglo, "estructura": arreglo, "bomba": bomba,
        "controlador": controlador, "tuberia": tuberia, "tuberia_total": tuberia,
        "manguera_red": manguera,
        "cable_cc": [f"Lleva hasta {_num(ing.get('potencia_hidraulica_w'), 0)} W"]
        if ing.get("potencia_hidraulica_w") else [],
        "cable_bomba": [f"Lleva hasta {_num(ing.get('potencia_hidraulica_w'), 0)} W"]
        if ing.get("potencia_hidraulica_w") else [],
        "zona_equipo": riego,
    }
    for f in equipo:
        props = f.setdefault("properties", {})
        renglones = [x for x in por_tipo.get(props.get("tipo"), []) if x]
        if renglones:
            props["detalle"] = "\n".join(renglones)
    return resultado


# ─────────────────────────────────────────────────────────────
# Precálculo en Redis
# ─────────────────────────────────────────────────────────────

_cliente = None


def _redis():
    global _cliente
    if _cliente is None:
        try:
            import redis
            from app.common.eventos import REDIS_URL
            _cliente = redis.from_url(REDIS_URL, socket_timeout=2)
        except Exception:  # noqa: BLE001
            log.warning("Sin Redis para el precálculo", exc_info=True)
            return None
    return _cliente


def _clave(parcela_id: int) -> str:
    from flask import current_app
    # Solo para que dos bases (dev/prod, o dos ramas de prueba) no se pisen
    # la misma clave de Redis — no es un hash de seguridad, así que
    # `usedforsecurity=False` (Bandit B324 lo marca por el algoritmo, no
    # por el uso real).
    base = hashlib.sha1(  # nosec B324
        str(current_app.config.get("SQLALCHEMY_DATABASE_URI")).encode(),
        usedforsecurity=False,
    ).hexdigest()[:8]
    return f"simdes:precalculo:{base}:{parcela_id}"


def guardar_precalculo(calculo: dict) -> bool:
    cliente = _redis()
    if cliente is None:
        return False
    try:
        crudo = zlib.compress(json.dumps(calculo, default=str).encode(), 6)
        cliente.set(_clave(calculo["parcela_id"]), crudo, ex=TTL_PRECALCULO_S)
        return True
    except Exception:  # noqa: BLE001
        log.warning("No se pudo guardar el precálculo", exc_info=True)
        return False


def leer_precalculo(parcela, *, exigir_vigente: bool = True) -> dict | None:
    """El precálculo guardado, o `None` si no hay o ya no casa la firma."""
    cliente = _redis()
    if cliente is None:
        return None
    try:
        crudo = cliente.get(_clave(parcela.id))
    except Exception:  # noqa: BLE001
        log.warning("No se pudo leer el precálculo", exc_info=True)
        return None
    if not crudo:
        return None
    try:
        calculo = json.loads(zlib.decompress(crudo))
    except Exception:  # noqa: BLE001
        return None
    if exigir_vigente and calculo.get("firma") != firma_de_entradas(parcela):
        return None
    return calculo


def borrar_precalculo(parcela_id: int) -> None:
    cliente = _redis()
    if cliente is None:
        return
    try:
        cliente.delete(_clave(parcela_id))
    except Exception:  # noqa: BLE001
        log.debug("No se pudo borrar el precálculo", exc_info=True)


def con_zona(features, numero) -> list:
    """Las piezas de UNA zona, marcadas con su `zona_numero` (copias: el cálculo no se toca). Al juntar
    varias zonas en un solo dibujo, el mapa necesita saber de qué pozo es cada una para girarla con el
    rumbo de SU equipo (antes todas salían con el de la zona 1)."""
    return [{**f, "properties": {**(f.get("properties") or {}), "zona_numero": numero}} for f in (features or [])]


def resumen_para_lista(calculo: dict) -> dict:
    """Lo que la LISTA de parcelas necesita de un precálculo: sus cifras
    (escenario prudente, sumadas entre zonas) y el dibujo del equipo.

    Sin esto, un cálculo hecho y sin guardar solo existía dentro del
    detalle: la tarjeta decía "Falta calcular" junto a "Tienes un cálculo
    sin guardar", y el mapa grande enseñaba los mecates sin bomba ni
    paneles — el caso del invitado, que no puede guardar, era permanente
    (reportado con capturas).
    """
    costo = kwp = deficit = 0.0
    hay_costo = hay_kwp = hay_deficit = False
    capas = {"equipo": [], "emisores": []}
    for z in calculo.get("zonas", []):
        res = (z.get("resultados") or {}).get("neutro")
        if not isinstance(res, dict):
            continue
        r = resumen_de_resultado(res)
        if r["costo_total_mxn"] is not None:
            costo += r["costo_total_mxn"]
            hay_costo = True
        if r["potencia_fv_kwp"] is not None:
            kwp += r["potencia_fv_kwp"]
            hay_kwp = True
        if r["deficit_m3_dia"] is not None:
            deficit += r["deficit_m3_dia"]
            hay_deficit = True
        for nombre in capas:
            capas[nombre].extend(con_zona(((res.get("trazado") or {}).get(nombre) or {}).get("features"), z.get("numero")))
    return {
        "calculado_en": calculo.get("calculado_en"),
        "costo_total_mxn": round(costo, 2) if hay_costo else None,
        "potencia_fv_kwp": round(kwp, 3) if hay_kwp else None,
        "deficit_m3_dia": round(deficit, 2) if hay_deficit else None,
        "trazado": ({n: {"type": "FeatureCollection", "features": f} for n, f in capas.items()}
                    if capas["equipo"] or capas["emisores"] else None),
    }


def precalculos_vigentes(parcelas: list) -> dict[int, dict]:
    """`{parcela_id: precálculo}` de las que tienen uno vigente (su firma
    casa con las entradas de hoy). Para la lista de parcelas: una consulta
    a Redis por página, no por fila."""
    cliente = _redis()
    if cliente is None or not parcelas:
        return {}
    try:
        crudos = cliente.mget([_clave(p.id) for p in parcelas])
    except Exception:  # noqa: BLE001
        return {}
    salida = {}
    for p, crudo in zip(parcelas, crudos):
        if not crudo:
            continue
        try:
            calculo = json.loads(zlib.decompress(crudo))
        # Un precálculo corrupto o de un formato viejo: se salta ESE y se
        # sigue con los demás, mismo criterio que `leer_precalculo` arriba.
        except Exception:  # noqa: BLE001  # nosec B112
            continue
        if calculo.get("firma") == firma_de_entradas(p):
            salida[p.id] = calculo
    return salida
