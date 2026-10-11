"""
Orquestador Brain SIMDES — Inteligencia de Diseño.
Capa de composición que gestiona el flujo de dimensionamiento y selección de hardware.
"""
from __future__ import annotations

import logging
from typing import Optional

from app.calculos.queries import (
    obtener_clima_municipio, obtener_clima_coordenadas,
    obtener_profundidad_pozo, obtener_profundidad_coordenadas
)
from app.calculos.engine import (
    ACCESORIOS_DEFECTO,
    DIAMETRO_TUBERIA_DEFECTO_PULG,
    LONGITUD_TUBERIA_DEFECTO,
    ResultadoAgronomico,
    calcular_cdt,
    balance_por_cultivo,
    calcular_deficit_hidrico,
    calcular_potencia_bombeo,
    kc_del_mes,
    fechas_de_temporada,
    perdidas_por_friccion,
)
# La conversión volumen·carga → kWh, de una sola fuente. Estaba escrita a
# mano abajo (`367.0`) y esa copia era el problema de verdad: al derivar el
# factor en `data/fisica.py` esta se habría quedado con el valor viejo sin
# que nada fallara.
#
# `dias_del_mes` sustituye al viejo `DIAS_MES = 30`: ahora el motor trabaja
# en TASAS DIARIAS de principio a fin y el calendario solo aparece al
# convertir una tasa en el volumen de un mes concreto — ver
# `gis.models.ClimatologiaET0`.
from app.data import FACTOR_CONVERSION_KWH, dias_del_mes
from app import data as _d
from app.calculos.parametros import (
    cargar as cargar_parametros, eficiencia_panel, factores_k,
)
from app.calculos.queries import profundidad_de_municipio
from app.calculos.reparto import area_sembrada_ha
from app.calculos import estimacion
from app.calculos import incertidumbre as _incert
from app.calculos.selector import equipo_que_cumple

logger = logging.getLogger(__name__)
from app.calculos.tuberia import (
    candidatas as tuberias_candidatas, cotizar as cotizar_tuberia,
    distribucion as calcular_distribucion,
    estructura as calcular_estructura, VELOCIDAD_MAX_DEFECTO,
)
from app.catalogo.models import Bomba, PanelSolar, Controlador, Tuberia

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
# Ahora se lee de la tabla, y SOLO de la tabla. Hubo aquí un `_RESPALDO_METODO`
# con presiones "por si el método no estaba sembrado": fue exactamente lo
# que dejó a producción dimensionando con 10 m de presión durante dos
# semanas sin que nada lo dijera (fila sembrada sin desglose → respaldo
# silencioso). Pedido explícito: "no debería haber un caso base, nada de
# fallos silenciosos". Un método sin sembrar, o sin su desglose de presión,
# o sin emisor con ficha, es un ERROR que se ve en la respuesta.


# Qué filas del catálogo son los EMISORES de cada método.
_MATERIAL_EMISOR = {"goteo": "cinta_goteo", "aspersion": "aspersor"}


def presion_emisor_del_catalogo(clave: str, alta: bool = False,
                                pesada: bool = False) -> tuple[float | None, list[str]]:
    """A qué presión trabajan los emisores ACTIVOS de este método, según su
    ficha (`catalogo.tuberia.presion_operacion_m`).

    La mediana de los que hay, no "el elegido": la presión se decide ANTES
    de repartir emisores (`dimensionar_proyecto` la necesita para el CDT y
    la bomba), y es el mismo criterio con el que la distribución toma su
    caudal — `estimacion.mediana` de los que cumplen (tuberia.py). Con un
    solo emisor activo, la mediana es él.

    Devuelve (presión en m.c.a. o None si ninguno trae el dato, modelos
    que la aportaron) — los modelos van al desglose para que la propuesta
    diga de QUÉ producto salió el número.
    """
    material = _MATERIAL_EMISOR.get(clave)
    if not material:
        return None, []
    from app.catalogo.models import Tuberia
    from app.calculos import estimacion
    from app.calculos.tuberia import al_punto_alto
    # `alta` (la alternativa a más presión, solo aspersión): cada aspersor a
    # su punto ALTO de la ficha, y entran los `solo_alternativa`. Sin ella,
    # esos no cuentan: la propuesta de siempre no los ve.
    alta = alta and clave == "aspersion"
    # `pesada` ("aspersores pesados": cañones y aspersores grandes): SOLO
    # esos, a su punto bajo de la ficha —el de menos energía—. Fuera de ese
    # modo nunca cuentan: ni en la propuesta de siempre ni a más presión.
    pesada = pesada and clave == "aspersion"
    consulta = (Tuberia.query
                .filter_by(activo=True, material=material)
                .filter(Tuberia.deleted_at.is_(None),
                        Tuberia.descontinuado.is_(False),
                        Tuberia.presion_operacion_m.isnot(None),
                        Tuberia.pesado.is_(pesada)))
    if pesada:
        alta = False
    elif not alta:
        consulta = consulta.filter(Tuberia.solo_alternativa.is_(False))
    filas = consulta.order_by(Tuberia.id).all()
    if not filas:
        return None, []
    presiones = [float(al_punto_alto({"presion_operacion_m": f.presion_operacion_m,
                                      "curva_operacion": f.curva_operacion}
                                     )["presion_operacion_m"]) if alta
                 else float(f.presion_operacion_m) for f in filas]
    return round(estimacion.mediana(presiones), 2), [f.modelo for f in filas]


def caracteristicas_riego(clave: str, alta: bool = False, pesada: bool = False) -> dict:
    """Aprovechamiento y presión del método, LEÍDOS DE LA BASE.

    La presión es emisor + filtrado + distribución. El EMISOR la pone el
    producto del catálogo (ver `presion_emisor_del_catalogo`); filtrado y
    distribución son del método (`parcelas.metodo_riego`). Solo si ningún
    emisor del catálogo trae su presión se usa la del método como respaldo
    — así el gotero o el aspersor que de verdad se compra es el que fija la
    bomba, que es lo que se pidió: "la presión y todo eso va agarrado de los
    componentes que hay en la base de datos".

    Sin respaldos: un método sin desglose sembrado, o sin ningún emisor con
    presión en su ficha, es un `ValueError` con el motivo — llega al cliente
    como 400 en vez de dimensionar en silencio con un supuesto.
    """
    from app.parcelas.models import MetodoRiego

    # Sin filtrar por `activo` en la consulta A PROPÓSITO: hay que distinguir
    # "no está dado de alta" de "existe pero lo retiraron". Filtrando aquí,
    # un método desactivado caía al respaldo hardcodeado de abajo y el
    # cálculo seguía funcionando con él — o sea, desactivarlo no servía de
    # nada. Ahora retirado es retirado.
    fila = MetodoRiego.query.filter_by(clave=clave).first()
    if fila is None or not fila.activo or fila.deleted_at is not None:
        # No dado de alta, o retirado: quien llama decide qué decir (ver
        # `dimensionar_proyecto`, que lista los disponibles).
        return {}
    if fila.aprovechamiento is None or fila.perdida_filtrado_m is None or fila.perdida_distribucion_m is None:
        raise ValueError(
            f"El método de riego '{fila.nombre}' está sembrado sin su desglose de presión "
            "(filtrado y distribución) o sin aprovechamiento: corre el seed o complétalo en la base. "
            "No se dimensiona con valores supuestos."
        )
    emisor_m, modelos = presion_emisor_del_catalogo(clave, alta, pesada)
    if emisor_m is None:
        raise ValueError(
            f"Ningún {'gotero' if clave == 'goteo' else 'aspersor' if clave == 'aspersion' else 'emisor'} "
            f"activo del catálogo trae su presión de operación (ficha del fabricante). "
            "Agrégala en el catálogo antes de dimensionar con este método: la bomba se "
            "calcula con la presión del producto real, no con una constante."
        )
    filtrado_m = float(fila.perdida_filtrado_m)
    distribucion_m = float(fila.perdida_distribucion_m)
    return {
        "aprovechamiento": float(fila.aprovechamiento),
        # El total SALE del desglose: emisor del catálogo + pérdidas del
        # método. No hay otro camino.
        "presion_m": round(emisor_m + filtrado_m + distribucion_m, 2),
        "desglose_presion": {
            "emisor_m": emisor_m,
            "filtrado_m": filtrado_m,
            "distribucion_m": distribucion_m,
            "origen_emisor": "catalogo",
            "emisores": modelos,
        },
        "nombre": fila.nombre,
        # La clave viaja dentro: quien recibe la ficha la necesita para
        # comparar métodos entre sí (una parcela puede tener dos) y
        # tenía que llevarla aparte.
        "clave": clave,
        "origen": "bd",
    }



def _costo_por_kwp(paneles: list[dict], parametros: dict) -> float:
    """Lo que cuesta instalar un kWp, sacado del catálogo.

    Es el precio que le pone valor a la fricción: cada metro de carga que
    la tubería añade se paga en paneles, y sin un $/kWp no hay forma de
    comparar un tubo más grueso contra un arreglo más grande.
    """
    montaje = float(parametros.get("costo_montaje_por_panel_mxn") or 0.0)
    mejor = None
    for p in paneles:
        precio, potencia = p.get("precio_mxn"), p.get("potencia_w")
        if not precio or not potencia:
            continue
        por_kwp = (float(precio) + montaje) / (float(potencia) / 1000.0)
        if mejor is None or por_kwp < mejor:
            mejor = por_kwp
    return mejor or 0.0


def _precio_por_metro_estimado(tuberias: list[dict], diametro_mm: float) -> float:
    """Cuánto costaría el metro de un diámetro que no tiene precio.

    Hizo falta porque el criterio de costo tiene un sesgo obvio: una
    tubería sin precio parece gratis y gana siempre. El primer parche fue
    imputarle el metro más caro del catálogo, y no alcanzó — con ese
    número, un tubo de 4" salía a $46/m y ganaba por goleada.

    Se estima por física en vez de por tope: a clase de presión constante
    (RD-26 fija la razón diámetro/espesor), la pared crece con el
    diámetro, así que el material por metro va con el CUADRADO del
    diámetro. Se ancla en el diámetro con precio verificado más cercano:

        precio_m(d) = precio_m(ancla) x (d / d_ancla)^2

    Con el ancla de 2" a $46.32/m eso da unos $184/m para 4", que es el
    orden correcto en el mercado mexicano. Es una estimación declarada,
    no un precio: viaja marcada para que la propuesta lo diga.
    """
    con_precio = [(float(t["diametro_interior_mm"]), float(t["precio_por_metro_mxn"]))
                  for t in tuberias
                  if t.get("precio_por_metro_mxn") and t.get("diametro_interior_mm")]
    if not con_precio:
        return 0.0
    d_ancla, p_ancla = min(con_precio, key=lambda c: abs(c[0] - float(diametro_mm)))
    return p_ancla * (float(diametro_mm) / d_ancla) ** 2


def dimensionar_proyecto(
    kc: float,
    area_ha: float,
    tipo_riego: str = "goteo",
    municipio_id: Optional[int] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    profundidad_pozo_m: Optional[float] = None,
    escenario: Optional[str] = None,
    fraccion_riego: float = 1.0,
    # Las DOS piezas de `fraccion_riego`, por separado y SOLO para poder
    # contarlas: no entran en ningún cálculo, el producto ya viene hecho
    # en `fraccion_riego`. Van aquí porque el origen de la mojada —si se
    # midió con cinta o se estimó del catálogo— es lo que decide cuánto
    # creerle al número, y hasta ahora se calculaba y se tiraba.
    fraccion_mojada: Optional[float] = None,
    origen_fraccion_mojada: Optional[str] = None,
    # El suelo declarado, con su nombre maya y su unidad internacional.
    # Descriptivo: no entra en ningún cálculo, pero es de donde sale el
    # ancho de banda húmeda y el documento tiene que poder citarlo.
    suelo: Optional[str] = None,
    longitud_tuberia_m: Optional[float] = None,
    # De dónde salió `longitud_tuberia_m`: 'medido' (lo capturó una
    # persona), 'marcado'/'supuesto' (se calculó de la geometría real —
    # ver `desde_parcela._longitud_conduccion_real`), o `None` cuando
    # `longitud_tuberia_m` también es `None` y el cálculo va a caer al
    # respaldo fijo de siempre. Solo para que la respuesta pueda decirlo;
    # no cambia ningún número.
    origen_longitud_tuberia: Optional[str] = None,
    # Los metros que el AGUA recorre hasta el punto más lejano, que NO son
    # los que se compran: la red entera se compra, pero el agua no la
    # recorre seguida. Ver `desde_parcela._longitud_hidraulica`. Si viene
    # `None` se usa la longitud de compra, que es el comportamiento de
    # siempre y la cota conservadora.
    longitud_hidraulica_m: Optional[float] = None,
    origen_longitud_hidraulica: Optional[str] = None,
    diametro_tuberia_pulg: Optional[float] = None,
    accesorios: Optional[dict] = None,
    separacion_cintas_m: Optional[float] = None,
    # Cada cuánto trae gotero la cinta (la que eligió el agricultor). De ella
    # sale el caudal por metro de cinta y, con él, los turnos. Sin ella, el
    # supuesto de siempre (`CAUDAL_CINTA_DEFECTO_LPH_M`).
    separacion_goteros_m: Optional[float] = None,
    fecha_siembra=None,
    etapas_cultivo: Optional[dict] = None,
    # CUÁNDO se siembra, como ventana (`TemporadaSiembra.ventana()`). Sin
    # fecha exacta, se prueba cada fecha de la ventana y se dimensiona con
    # la PEOR. None = «no sé / todo el año»: Kc medio los doce meses.
    temporada_siembra: Optional[dict] = None,
    # El reparto real de mecates: una lista de `CultivoEnParcela`. Va al
    # final y por palabra clave a propósito — con None el camino escalar
    # de siempre (`kc` y `area_ha`) corre idéntico y ninguna llamada
    # existente cambia. Ver app/calculos/reparto.py.
    reparto: Optional[list] = None,
    # La parcela misma, solo para el TRAZADO: necesita la geometría de sus
    # celdas y el punto del equipo, que no caben en escalares. El cálculo
    # no la toca — si es None todo lo demás funciona igual.
    parcela_obj=None,
    # De qué ZONA es este cálculo — un `ZonaVista` (parcelas/models.py) o
    # None para la parcela entera. Como `parcela_obj`, solo lo usa el
    # TRAZADO: dibuja el equipo en el pozo de esta zona y sus emisores
    # sobre los mecates que esta bomba riega, en vez de sobre la parcela
    # completa. Sin él, con dos pozos las dos zonas devolvían el mismo
    # dibujo y al fundirlas todo salía duplicado y superpuesto.
    zona=None,
    # La alternativa a más presión: los aspersores a su punto ALTO de la
    # ficha (y los `solo_alternativa`). Falso, el cálculo de siempre. Ver
    # `desde_parcela.calcular_escenario`, que lo lee de la zona.
    aspersion_alta: bool = False,
    # "Aspersores pesados" (cañones): solo esos aspersores, en su punto bajo.
    # Manda sobre `aspersion_alta`. Ver `presion_emisor_del_catalogo`.
    aspersion_pesada: bool = False,
    # Parámetros que se SUSTITUYEN solo en este cálculo, sin tocar la base:
    # la vista previa del panel ("así cambiaría tu parcela con este valor",
    # POST /api/calculos/parametros/simular). None, los de siempre.
    ajustes: Optional[dict] = None,
) -> dict:
    """Dimensionamiento completo: agronomía → mes crítico → ingeniería → equipo.

    `escenario` elige el juego de parámetros ('neutro' o 'estudio', ver
    calculos/parametros.py). `fraccion_riego` es SOLO manejo: 1.0 repone
    todo el déficit, menos es riego de auxilio (`Parcela.criterio_riego`).

    Era el producto de esa fracción por la MOJADA, y multiplicaba la
    demanda los doce meses. Ya no: la mojada corrige la curva de Kc y solo
    donde FAO-56 dice que corrige — ver `engine.factor_mojado_del_dia`.
    El nombre vuelve a ser cierto.

    Los tres últimos describen la conducción de la parcela. Sin ellos se
    usan los valores por omisión de `engine.py`, marcados como supuesto.
    """
    parametros = {**cargar_parametros(escenario), **(ajustes or {})}
    eta_panel = eficiencia_panel(parametros)
    tabla_k = factores_k()

    # 1. Datos Ambientales (Municipio o Coordenadas)
    origen_profundidad = "parametro" if profundidad_pozo_m is not None else None
    if lat is not None and lng is not None:
        datos_clima = obtener_clima_coordenadas(lat, lng)
        if profundidad_pozo_m is None:
            profundidad_pozo_m = obtener_profundidad_coordenadas(lat, lng)
            origen_profundidad = "interpolado" if profundidad_pozo_m else None
    elif municipio_id is not None:
        datos_clima = obtener_clima_municipio(municipio_id)
        if profundidad_pozo_m is None:
            profundidad_pozo_m, origen_profundidad = profundidad_de_municipio(municipio_id)
    else:
        raise ValueError("Se requiere municipio_id o coordenadas (lat, lng)")

    # La altitud, SOLO para saber si la celda de clima es costera: ahí la
    # precipitación de satélite no se sostiene y la banda de
    # incertidumbre tiene que ser más ancha. No entra en ningún cálculo.
    # Ver `services/lluvia_observada.py`.
    altitud_climatologia = next(
        (d.altitud_m for d in datos_clima if getattr(d, "altitud_m", None) is not None),
        None)

    if not datos_clima:
        raise ValueError("No se pudieron obtener datos climáticos para la ubicación")

    metodo = caracteristicas_riego(tipo_riego, aspersion_alta, aspersion_pesada)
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
    # La del método (parcelas.metodo_riego.aprovechamiento) salvo que el
    # escenario imponga otra. El del estudio impone 1.00 porque el informe
    # de Valladolid no divide entre la eficiencia del riego: mete el volumen
    # neto del cultivo directo en la energía hidráulica. Es un error suyo,
    # pero el escenario existe para reproducir SU modelo — con la corrección
    # puesta no estaríamos contrastando lo que calcularon.
    eficiencia_riego = parametros.get("eficiencia_riego") or metodo["aprovechamiento"]

    # ── Cuando la parcela no se riega toda igual ──────────────────────
    #
    # Cada cultivo puede declarar su propio método (parcela_cultivo). Sigue
    # siendo UN sistema —una bomba, un arreglo, una conducción— pero hay
    # dos familias de emisores, y eso mueve dos números:
    #
    #   · la PRESIÓN, que es la mayor de las presentes: la bomba tiene que
    #     poder con el turno más exigente (aspersión 30.00 m sobre goteo
    #     21.12 m);
    #   · la EFICIENCIA, que es la media pesada por superficie. Un
    #     promedio simple mentiría en cuanto las áreas no fueran iguales.
    #
    # Los sectores no mezclan método (ver `distribucion` en tuberia.py),
    # así que cada turno recibe la presión que le toca sin reguladores.
    # A cambio el riego tarda más — el mismo intercambio que ya se acepta
    # al sectorizar por caudal.
    metodos_de_la_parcela = [metodo["clave"]]
    presion_riego_m = metodo["presion_m"]
    # De qué se compone esa presión (emisor + filtrado + distribución) —
    # sigue al MISMO método que decide `presion_riego_m` arriba, para que
    # nunca cuenten dos historias distintas.
    desglose_presion = metodo.get("desglose_presion")
    avisos_metodo: list[dict] = []
    # {clave: aprovechamiento} de los métodos presentes. `None` mientras no
    # haya reparto: entonces hay una sola técnica y la eficiencia global
    # basta, que es el camino de siempre.
    eficiencia_por_metodo: dict | None = None
    if reparto:
        # Cada cultivo pintado en mecates tiene que traer SU PROPIO
        # método — ya no se cae al de la parcela en silencio. Antes un
        # cultivo sin override heredaba de `parcela.metodo_riego_id`, que
        # ni siquiera existe en 3 de 7 parcelas activas (comprobado
        # contra la base), y encima esa parcela no tiene por qué tener
        # UN método propio: puede sembrar dos cultivos con dos métodos
        # distintos desde el principio. Reportado tal cual: "no hay un
        # método base por parcela [...] un método de riego no está
        # asociado a una parcela". Se valida aquí y no antes porque es
        # el primer punto donde `reparto` (la lista real de cultivos
        # pintados) ya está disponible.
        sin_metodo = [c.nombre for c in reparto if not c.metodo_riego_clave]
        if sin_metodo:
            raise ValueError(
                "Falta el método de riego de: " + ", ".join(sin_metodo)
                + ". Asígnalo por cultivo antes de dimensionar."
            )
        from app.calculos.reparto import (
            avisos_de_metodo, eficiencia_ponderada, metodos_presentes)
        metodos_de_la_parcela = metodos_presentes(reparto)
        fichas = {clave: caracteristicas_riego(clave, aspersion_alta, aspersion_pesada)
                  for clave in metodos_de_la_parcela}
        ficha_mayor_presion = max(fichas.values(), key=lambda f: f["presion_m"])
        presion_riego_m = ficha_mayor_presion["presion_m"]
        desglose_presion = ficha_mayor_presion.get("desglose_presion")
        # `not`, no `is None`: el escenario neutro guarda 0.00 para decir
        # "no la impongo" —así lo lee la línea de arriba con su `or`— y
        # comparar contra None dejaba fuera justo el caso normal.
        if not parametros.get("eficiencia_riego"):
            # Por cultivo: es lo que de verdad usa el balance.
            eficiencia_por_metodo = {k: f["aprovechamiento"]
                                     for k, f in fichas.items()}
            # Y la media ponderada, SOLO para poder enseñar un número en
            # `supuestos`. El cálculo no pasa por ella —pasar por ella era
            # justo el defecto—, pero "¿con qué eficiencia se calculó
            # esto?" necesita una respuesta y esta es la honesta.
            eta_mezcla = eficiencia_ponderada(
                reparto, {k: f["aprovechamiento"] for k, f in fichas.items()})
            if eta_mezcla is not None:
                eficiencia_riego = eta_mezcla
        # Con el escenario imponiendo la eficiencia (el del estudio pone
        # 1.00 porque el informe no divide por ella), `eficiencia_por_metodo`
        # se queda en None y manda la impuesta. Ese escenario existe para
        # reproducir SU modelo: meterle la eficiencia por método sería
        # corregirlo, y entonces ya no estaríamos contrastando lo que
        # calcularon.
        # Dónde el método usado no le conviene al cultivo. No bloquea ni
        # cambia el cálculo: el agricultor sabe de su tierra más que la
        # tabla. Es para que la decisión sea suya y esté tomada a sabiendas.
        avisos_metodo = avisos_de_metodo(reparto)

    if profundidad_pozo_m is None:
        # Último recurso: ni pozos en el municipio ni vecinos que interpolar.
        # Es un número inventado y la respuesta lo dice.
        profundidad_pozo_m = 18.0
        origen_profundidad = "respaldo"

    # 2. Análisis agronómico mensual
    #
    # La CDT se calcula DENTRO del bucle porque la fricción depende del
    # caudal, y el caudal del volumen del mes: en el mes de más demanda el
    # agua va más rápido por la misma manguera y pierde más carga. Antes la
    # CDT era un solo número para los doce meses porque la fricción era un
    # porcentaje fijo que no dependía de nada.
    # ¿Kc fijo o curva fenológica? Con fecha de siembra y las duraciones de
    # las etapas se usa la curva de FAO-56; sin ellas, el kc_medio los doce
    # meses, que es lo que hacía el sistema. Sin este respaldo, una parcela
    # ya trazada cambiaría de resultado sin que nadie tocara nada.
    def _con_fenologia(etapas) -> bool:
        return bool(etapas) and all(
            etapas.get(c) for c in
            ("dias_inicial", "dias_desarrollo", "dias_media", "dias_final"))

    usa_curva = bool(fecha_siembra) and _con_fenologia(etapas_cultivo)

    # ── Qué superficie manda ──────────────────────────────────────
    #
    # `area_ha` es el TRAZO de la parcela. Con reparto, lo que se riega es
    # la suma de los mecates PINTADOS, que es menos: los que quedaron sin
    # cultivo están en barbecho y no piden agua.
    #
    # Se estaba calculando el agua sobre el trazo entero mientras el Kc
    # solo pesaba las celdas con cultivo. Con 25 % sin pintar eso son 33 %
    # de agua de más, y propaga a caudal, a fricción y a paneles.
    area_sembrada = area_sembrada_ha(reparto) if reparto else None
    area_efectiva_ha = area_sembrada if area_sembrada else area_ha

    # Cuántas Te se asumen si la parcela no lista sus accesorios.
    accesorios_por_defecto = {"te": int(
        parametros.get("accesorios_te") or ACCESORIOS_DEFECTO.get("te", 1))}

    longitud_conduccion_m = (
        longitud_tuberia_m if longitud_tuberia_m is not None
        else float(parametros.get("longitud_tuberia_m") or LONGITUD_TUBERIA_DEFECTO))
    # Si `longitud_tuberia_m` venía en None, ninguno de los dos orígenes
    # reales (medido/marcado/supuesto) aplicó — cayó al respaldo fijo.
    origen_longitud_conduccion = (
        origen_longitud_tuberia if longitud_tuberia_m is not None else "respaldo")

    # Lo que se compra y lo que roza son dos cosas. `longitud_conduccion_m`
    # sigue siendo la red entera —es lo que se cotiza— y la fricción pasa a
    # usar el camino que el agua recorre de verdad. Sin dato, las dos
    # valen lo mismo que antes: ninguna parcela empeora.
    longitud_friccion_m = (
        longitud_hidraulica_m if longitud_hidraulica_m is not None
        else longitud_conduccion_m)
    origen_longitud_friccion = (
        origen_longitud_hidraulica if longitud_hidraulica_m is not None
        else origen_longitud_conduccion)
    diametro_supuesto_pulg = (
        diametro_tuberia_pulg if diametro_tuberia_pulg is not None
        else float(parametros.get("diametro_tuberia_pulg")
                   or DIAMETRO_TUBERIA_DEFECTO_PULG))

    tuberias = [t.to_dict() for t in Tuberia.query.filter_by(activo=True).filter(
        Tuberia.deleted_at.is_(None), Tuberia.descontinuado.is_(False)).all()]
    # La misma regla que `presion_emisor_del_catalogo`: a más presión, cada
    # aspersor con su punto alto y entran los `solo_alternativa`; si no,
    # esos se quedan fuera.
    # Los pesados solo en su modo, y en su modo solo ellos (de aspersores).
    if aspersion_pesada:
        tuberias = [t for t in tuberias
                    if t.get("material") != "aspersor" or t.get("pesado")]
    elif aspersion_alta:
        from app.calculos.tuberia import al_punto_alto
        tuberias = [al_punto_alto(t) if t.get("material") == "aspersor" else t
                    for t in tuberias if not t.get("pesado")]
    else:
        tuberias = [t for t in tuberias
                    if not t.get("solo_alternativa") and not t.get("pesado")]
    # Los paneles se cargan aquí y no más abajo porque la elección de
    # tubería necesita saber cuánto cuesta un kWp.
    paneles = [p.to_dict() for p in PanelSolar.query.filter_by(activo=True).filter(
        PanelSolar.deleted_at.is_(None), PanelSolar.descontinuado.is_(False)).all()]

    # ── El piso de caudal de un turno ─────────────────────────────────
    #
    # Con aspersión la bomba no puede dar menos de lo que pide UN aspersor:
    # ver `tuberia.caudal_minimo_de_turno`. Cuando el volumen repartido en
    # las horas de sol queda por debajo, la bomba trabaja a ese caudal y
    # termina antes — y eso sube la potencia y la fricción del diseño.
    from app.calculos.tuberia import caudal_minimo_de_turno
    caudal_minimo_m3h = caudal_minimo_de_turno(tuberias, metodos_de_la_parcela)

    # ── El agua se calcula UNA vez; la hidráulica, una por diámetro ──
    #
    # Estas dos cosas estaban juntas y no debían estarlo. La fricción
    # depende del diámetro y el diámetro depende del caudal, así que hay
    # un lazo que obliga a recorrer los diámetros candidatos (ver más
    # abajo). Pero el BALANCE HÍDRICO —cuánta agua pide el cultivo cada
    # mes— no depende del diámetro en absoluto, y se estaba recalculando
    # en cada vuelta.
    #
    # Medido: con cuatro diámetros candidatos eran 1 825 evaluaciones de
    # `kc_del_dia`, de las cuales 1 460 devolvían lo mismo que la vuelta
    # anterior. Sacarlo del bucle no cambia ningún resultado y quita el
    # 80 % de ese trabajo.
    def _serie_hidrica(siembra) -> list[dict]:
        """Lo que pide el cultivo cada mes. Independiente de la tubería.

        Dos ramas: con `reparto` cada cultivo aporta su propia demanda y
        se suman; sin él, el camino escalar de siempre. La rama del
        reparto NO promedia el Kc antes del balance — ver el docstring de
        `engine.balance_por_cultivo` para por qué eso da otro número.
        """
        serie: list[dict] = []
        for d in datos_clima:
            if reparto:
                etc, deficit, demanda, por_cultivo = balance_por_cultivo(
                    d.et0_mm_dia, d.precipitacion_mm_dia, d.mes, reparto,
                    eficiencia_riego=eficiencia_riego,
                    lluvia_efectiva=parametros["lluvia_efectiva"],
                    fraccion_riego=fraccion_riego,
                    fecha_siembra_defecto=siembra,
                    # Cada cultivo divide por el aprovechamiento de SU
                    # método. Con uno solo esto es el mismo número para
                    # todos y nada cambia; con dos, promediar y dividir al
                    # final daba 1.4 % de agua de menos — ver el bloque de
                    # la desigualdad recíproca en `balance_por_cultivo`.
                    eficiencia_por_metodo=eficiencia_por_metodo,
                    metodo_defecto=metodo.get("clave") or tipo_riego,
                    # La de la parcela, para los cultivos que no traigan
                    # geometría propia. Entra en la CURVA de cada uno, no
                    # en el déficit — ver `factor_mojado_del_dia`.
                    fraccion_mojada_defecto=fraccion_mojada,
                )
                # Derivado, solo para la respuesta: el cálculo nunca pasa
                # por él. Si se usara como entrada volvería el sesgo.
                superficie = sum(c.area_ha for c in reparto) or 1.0
                kc_mes = round(
                    sum(x["kc"] * x["area_ha"] for x in por_cultivo)
                    / superficie, 4)
            else:
                por_cultivo = None
                kc_mes = (
                    kc_del_mes(d.mes, siembra, etapas_cultivo,
                               fraccion_mojada=fraccion_mojada)
                    if siembra and _con_fenologia(etapas_cultivo) else kc
                )
                etc, deficit, demanda = calcular_deficit_hidrico(
                    d.et0_mm_dia, kc_mes, d.precipitacion_mm_dia,
                    area_efectiva_ha,
                    eficiencia_riego=eficiencia_riego,
                    lluvia_efectiva=parametros["lluvia_efectiva"],
                    fraccion_riego=fraccion_riego,
                )
            caudal = demanda / d.hsp if d.hsp else 0.0
            if caudal_minimo_m3h and demanda > 0:
                caudal = max(caudal, caudal_minimo_m3h)
            serie.append({
                "mes": d.mes,
                "et0_mm_dia": d.et0_mm_dia,
                "kc_mes": kc_mes,
                "etc_mm_dia": etc,
                "precipitacion_mm_dia": d.precipitacion_mm_dia,
                "precipitacion_mm_mes": round(
                    d.precipitacion_mm_dia * dias_del_mes(d.mes), 2),
                "deficit_mm_dia": deficit,
                "demanda_m3_dia": demanda,
                # El volumen de ESTE mes, con sus días de calendario. Es
                # para el documento y para el total anual; el que dimensiona
                # es el de arriba.
                "demanda_m3_mes": round(demanda * dias_del_mes(d.mes), 2),
                "por_cultivo": por_cultivo,
                "hsp": d.hsp,
                # El volumen del día repartido en las horas de sol, o el
                # piso del turno si es mayor. Sale aquí porque tampoco
                # depende del diámetro: es lo que hay que mover, no lo que
                # cuesta moverlo.
                "caudal_m3_h": caudal,
                # Cuántas horas trabaja la bomba ese día. Igual a las HSP
                # salvo cuando manda el piso del aspersor.
                "horas_bombeo": round(demanda / caudal, 2) if caudal else 0.0,
            })
        return serie

    agua = _serie_hidrica(fecha_siembra)

    # ── Dos pasadas sobre la hidráulica, y hacen falta ────────────
    #
    # La primera con el diámetro supuesto, solo para saber cuánto caudal
    # hay que mover y poder elegir el tubo; la segunda ya con el diámetro
    # del tubo elegido.
    #
    # No es un refinamiento cosmético. Sin esto el motor proponía comprar
    # una tubería de 1" y calculaba la fricción sobre 2" — y la pérdida va
    # con la quinta potencia inversa del diámetro, así que la subestimaba
    # groseramente, que es el lado peligroso del error: una bomba que no
    # llega.
    def _correr(diametro_pulg: float) -> list[dict]:
        filas: list[dict] = []
        for fila in agua:
            caudal_m3_h = fila["caudal_m3_h"]
            # Precedencia: lo que diga la parcela > la tabla de parámetros >
            # la constante del código. Los tres valores vivían solo en
            # `engine.py` y ninguna parcela los declaraba, así que TODO el
            # estado se dimensionaba con la tubería de Valladolid sin que se
            # pudiera cambiar sin desplegar.
            perdidas = perdidas_por_friccion(
                caudal_m3_h,
                longitud_m=longitud_friccion_m,
                diametro_pulg=diametro_pulg,
                accesorios=accesorios if accesorios else accesorios_por_defecto,
                factores_k=tabla_k,
            )
            cdt_mes = calcular_cdt(
                profundidad_pozo_m,
                presion_riego_m=presion_riego_m,
                abatimiento_m=parametros["abatimiento_pozo_m"],
                perdidas_m=perdidas["total_m"],
            )
            ph_mes, pfv_mes = calcular_potencia_bombeo(
                fila["demanda_m3_dia"], cdt_mes, fila["hsp"],
                eta_bomba=parametros["eta_bomba"],
                eta_transporte=parametros["eta_transporte"],
                eta_panel=eta_panel,
                caudal_m3h=caudal_m3_h,
            )
            filas.append({
                **fila,
                "caudal_m3_h": round(caudal_m3_h, 3),
                "ph_w": ph_mes,
                "pfv_kwp": pfv_mes,
                "cdt_m": cdt_mes,
                "perdidas": perdidas,
            })
        return filas

    def _exigencia(r):
        """Qué mes le exige más al arreglo. Con el piso del aspersor varios
        meses pueden pedir la MISMA potencia (manda el caudal, no el
        volumen); ahí desempata el de más agua, que es el que más horas
        tiene a la bomba trabajando."""
        return (r["pfv_kwp"], r["demanda_m3_dia"])

    # ── La temporada: la PEOR siembra de la ventana ─────────────────────
    #
    # Sin fecha exacta pero con temporada, cada fecha de la ventana da otra
    # curva de Kc y otro mes crítico. Se dimensiona con la que más le exige
    # al arreglo (mismo criterio que el mes crítico, `_exigencia`, con el
    # diámetro supuesto) y se usa SU serie entera, no una envolvente: así el
    # agua de la temporada y el mes crítico salen de una siembra posible.
    #
    # Solo cambia algo si hay curva que mover: un cultivo sin duraciones de
    # etapa, o uno con su propia fecha, sigue igual.
    temporada_usada = None
    if temporada_siembra and not fecha_siembra:
        aplica = (any(_con_fenologia(c.etapas) and not c.fecha_siembra for c in reparto)
                  if reparto else _con_fenologia(etapas_cultivo))
        temporada_usada = {"clave": temporada_siembra.get("clave"),
                           "nombre": temporada_siembra.get("nombre"),
                           "aplica": aplica}
        if aplica:
            peor = None
            fechas = fechas_de_temporada(temporada_siembra)
            for f in fechas:
                serie = _serie_hidrica(f)
                agua = serie  # `_correr` lee `agua`
                exige = max(_exigencia(x) for x in _correr(diametro_supuesto_pulg))
                if peor is None or exige > peor[0]:
                    peor = (exige, f, serie)
            _, fecha_siembra, agua = peor
            usa_curva = _con_fenologia(etapas_cultivo)
            temporada_usada.update(
                peor_fecha=fecha_siembra.strftime("%m-%d"),
                fechas_probadas=len(fechas))

    # Pasada 1: con el diámetro supuesto, solo para conocer el caudal.
    tanteo = _correr(diametro_supuesto_pulg)
    caudal_critico = max(tanteo, key=_exigencia)["caudal_m3_h"]

    velocidad_max = float(parametros.get("velocidad_max_m_s")
                          or VELOCIDAD_MAX_DEFECTO)
    posibles = tuberias_candidatas(tuberias, caudal_critico, velocidad_max)

    # Cuánto cuesta cada kWp de más que la fricción obligue a instalar.
    # Se saca del propio catálogo: el panel más barato por watt, con su
    # montaje. Si no hay paneles con precio, la energía se valora en 0 y
    # el criterio degenera al tubo más barato, que es lo que había antes.
    costo_por_kwp = _costo_por_kwp(paneles, parametros)

    # ── Se decide el DIÁMETRO, no la marca ──────────────────────────────
    #
    # El diámetro sí hay que decidirlo, y es una decisión de ingeniería, no
    # comercial: un tubo más angosto cuesta menos y roza más, y esa fricción
    # se paga en paneles. Hay un óptimo y el cálculo lo tiene que encontrar,
    # porque de él sale la CDT y con ella el sistema entero.
    #
    # Lo que antes se colaba en esa decisión era el precio de UN producto
    # concreto: se cotizaba la primera tubería de cada calibre y con ese
    # número se comparaban los calibres entre sí. Así, dos marcas del mismo
    # diámetro con precios distintos podían cambiar el diseño hidráulico
    # según cuál se hubiera mirado primero.
    #
    # Ahora cada calibre se representa por la MEDIANA de lo que cuestan las
    # tuberías de ese calibre. El diámetro se compara contra un precio de
    # mercado, no contra el de un proveedor, y el resultado no depende de
    # qué marca esté en el catálogo esta semana.
    por_calibre: dict[float, list] = {}
    for cand in posibles:
        por_calibre.setdefault(cand[0], []).append(cand)

    conduccion = None
    diametro_real_pulg = diametro_supuesto_pulg
    mejor = None
    for interior_mm, grupo in por_calibre.items():
        d_pulg = interior_mm / 25.4
        filas = _correr(d_pulg)
        pfv = max(filas, key=_exigencia)["pfv_kwp"]
        cotizadas = [cotizar_tuberia(c, caudal_critico, longitud_conduccion_m,
                                     velocidad_max) for c in grupo]
        # Una tubería sin precio no se puede comparar por costo; se le
        # imputa el precio por metro del más caro que sí lo tenga, para
        # que no gane por el solo hecho de no tener número.
        costos = []
        for cot in cotizadas:
            costos.append(cot["costo_mxn"] if cot["costo_mxn"] is not None
                          else (_precio_por_metro_estimado(tuberias, interior_mm)
                                * cot["metros_comprados"]))
        costo_tubo = estimacion.mediana(costos) or 0.0
        total = costo_tubo + pfv * costo_por_kwp
        if mejor is None or total < mejor[0]:
            # Se guarda la cotización de la PRIMERA como referencia de las
            # magnitudes del calibre (tramos, metros, velocidad real): son
            # las mismas para todas las de ese diámetro, que es de lo que
            # dependen. El precio no sale de ahí, sale de `cumplen`.
            mejor = (total, cotizadas[0], filas, d_pulg, pfv, costo_tubo,
                     cotizadas)

    if mejor is not None:
        (total, conduccion, temp_resultados, diametro_real_pulg, pfv_m,
         costo_tubo, cotizadas) = mejor
        conduccion["origen_diametro"] = "catalogo"
        # TODAS las del calibre elegido, cada una con sus tramos. Es lo que
        # sube a la propuesta: el cálculo dice qué diámetro hace falta, y
        # estas son las del catálogo que lo tienen.
        # `costo_total_mxn` y no sólo el precio del tramo: lo que se paga son
        # los N tramos que hacen falta para llegar del pozo a la parcela, y es
        # ese número el que entra en la estimación (ver
        # `_PRECIO_DE_CATEGORIA` en selector.py). Sin él, el presupuesto
        # cotizaba UN tramo de tubería para 24 m de zanja.
        conduccion["cumplen"] = [
            {**c["tuberia"], "piezas": c["tramos"],
             "metros_comprados": c["metros_comprados"],
             "costo_total_mxn": c["costo_mxn"]}
            for c in cotizadas
        ]
        # Por qué ganó: el tubo solo, la energía que su fricción pide, y
        # la suma. Sin esto la elección es una caja negra.
        conduccion["costo_evaluado"] = {
            "tuberia_mxn": round(costo_tubo, 2),
            "energia_mxn": round(pfv_m * costo_por_kwp, 2),
            "total_mxn": round(total, 2),
            "costo_por_kwp_mxn": round(costo_por_kwp, 2),
            "precio_imputado": conduccion["sin_precio"],
        }
    else:
        temp_resultados = tanteo

    # 3. Mes crítico: el que más le exige al arreglo, no el de más déficit.
    # Comprobado en los 106 municipios que hoy coinciden; se elige por
    # potencia igual, que es la condición que de verdad hay que cubrir.
    res_critico = max(temp_resultados, key=_exigencia)
    ph_w = res_critico["ph_w"]
    pfv_kwp = res_critico["pfv_kwp"]
    cdt = res_critico["cdt_m"]

    # 4. Balance mensual con el sistema ya dimensionado
    resultados_mensuales = []
    for r in temp_resultados:
        e_disp = pfv_kwp * r["hsp"] * eta_panel
        eh_req = (r["demanda_m3_dia"] * r["cdt_m"]) / (
            FACTOR_CONVERSION_KWH * parametros["eta_bomba"]
            * parametros["eta_transporte"]
        )
        balance = e_disp - eh_req

        resultados_mensuales.append(ResultadoAgronomico(
            mes=r["mes"],
            et0_mm_dia=r["et0_mm_dia"],
            kc_mes=r["kc_mes"],
            etc_mm_dia=r["etc_mm_dia"],
            precipitacion_mm_dia=r["precipitacion_mm_dia"],
            precipitacion_mm_mes=r["precipitacion_mm_mes"],
            deficit_mm_dia=r["deficit_mm_dia"],
            demanda_m3_dia=r["demanda_m3_dia"],
            demanda_m3_mes=r["demanda_m3_mes"],
            hsp=r["hsp"],
            potencia_hidraulica_w=r["ph_w"],
            potencia_fv_kwp=r["pfv_kwp"],
            balance_kwh=round(balance, 3),
            energia_requerida_kwh=round(eh_req, 3),
            energia_disponible_kwh=round(e_disp, 3),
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
    controladores = [c.to_dict() for c in Controlador.query.filter_by(activo=True).filter(Controlador.deleted_at.is_(None), Controlador.descontinuado.is_(False)).all()]


    # La distribución dentro de la parcela: la cinta. Va después del
    # mes crítico porque necesita el caudal, y antes de la selección
    # porque su costo entra al total.
    separacion = (separacion_cintas_m if separacion_cintas_m is not None
                  else float(parametros.get("separacion_cintas_defecto_m") or 0.75))
    traslape_asp = float(parametros.get("traslape_aspersion") or 0.60)
    from app.data import CAUDAL_CINTA_DEFECTO_LPH_M, CAUDAL_GOTERO_DEFECTO_LPH
    caudal_cinta = (CAUDAL_GOTERO_DEFECTO_LPH / float(separacion_goteros_m)
                    if separacion_goteros_m and float(separacion_goteros_m) > 0
                    else CAUDAL_CINTA_DEFECTO_LPH_M)
    # Cuántos aspersores caben de verdad sobre los mecates (bloque por
    # bloque), con la misma colocación que el trazado. Ver
    # `trazado.contador_de_aspersores`.
    contar_aspersores = None
    if parcela_obj is not None and "aspersion" in metodos_de_la_parcela:
        try:
            from app.calculos.trazado import contador_de_aspersores
            contar_aspersores = contador_de_aspersores(
                parcela_obj, reparto, zona_numero=getattr(zona, "numero", None),
                sin_tuberia=(zona.celdas_sin_tuberia() if zona is not None else None))
        except Exception:
            logger.exception("No se pudo contar aspersores sobre la geometría de %s",
                             getattr(parcela_obj, "id", None))
            contar_aspersores = None
    # ── Solo los emisores que TRABAJAN a la presión de diseño ─────────
    #
    # La presión del emisor que fijó la bomba es la mediana de las fichas
    # de los candidatos (`presion_emisor_del_catalogo`). Un emisor que pide
    # más que eso se aparta antes de repartir y cotizar: el plan solo
    # propone lo que funciona con la bomba que propone. Ver
    # tuberia.py::emisores_a_la_presion.
    from app.calculos.tuberia import emisores_a_la_presion
    _fichas_metodos = ({metodo["clave"]: metodo} if len(metodos_de_la_parcela) <= 1
                       else {k: caracteristicas_riego(k, aspersion_alta, aspersion_pesada) for k in metodos_de_la_parcela})
    _presion_emisor = {k: (f.get("desglose_presion") or {}).get("emisor_m")
                       for k, f in _fichas_metodos.items()}
    tuberias, emisores_apartados = emisores_a_la_presion(tuberias, _presion_emisor)
    for e in emisores_apartados:
        producto = f"{(e.get('marca') or '').strip()} {e.get('modelo')}".strip()
        # En el MENSAJE (lo lee el agricultor y va al documento) sin marca:
        # nombrarla desde una plataforma pública es señalar mercancía. El
        # producto exacto queda en `producto` para quien lo administra.
        _pulg = e.get("diametro_nominal_pulg")
        generico = (f'Un {e.get("material") or "emisor"} de {float(_pulg):g}" del catálogo' if _pulg
                    else f'Un {e.get("material") or "emisor"} del catálogo')
        if e.get("motivo") == "sin_presion_en_ficha":
            avisos_metodo.append({
                "tipo": "emisor_sin_presion_en_ficha",
                "producto": producto,
                "presion_diseno_m": e.get("presion_diseno_m"),
                "mensaje": (f"{generico} no tiene presión de operación en su ficha: "
                            "no se propone hasta que se capture."),
            })
            continue
        avisos_metodo.append({
            "tipo": "emisor_fuera_de_presion",
            "producto": producto,
            "presion_ficha_m": float(e["presion_operacion_m"]),
            "presion_diseno_m": e["presion_diseno_m"],
            "mensaje": (f"{generico} pide {float(e['presion_operacion_m']):.1f} m de presión y el "
                        f"sistema se dimensiona a {e['presion_diseno_m']:.1f} m: no se propone."),
        })

    if len(metodos_de_la_parcela) > 1:
        # Cada método contra SU propia superficie. Cotizar los dos contra
        # el área entera sería pagar dos veces la misma tierra: cinta para
        # lo que va por aspersión y aspersores para lo que va por goteo.
        from app.calculos.reparto import area_por_metodo, separaciones_por_metodo
        from app.calculos.tuberia import distribucion_mixta
        reparto_riego = distribucion_mixta(
            tuberias,
            areas_por_metodo=area_por_metodo(reparto),
            separacion_cintas_m=separacion,
            caudal_bomba_m3h=res_critico["caudal_m3_h"],
            caudal_cinta_lph_m=caudal_cinta,
            traslape=traslape_asp,
            separaciones_por_metodo=separaciones_por_metodo(reparto),
            contar_aspersores=contar_aspersores)
    else:
        reparto_riego = calcular_distribucion(
            # La cinta se compra para lo SEMBRADO, no para el barbecho.
            tuberias, area_ha=area_efectiva_ha, separacion_cintas_m=separacion,
            caudal_bomba_m3h=res_critico["caudal_m3_h"],
            caudal_cinta_lph_m=caudal_cinta,
            metodo_riego=metodo.get("clave") or tipo_riego,
            traslape=traslape_asp,
            contar_aspersores=contar_aspersores)

    # ── Qué goteros lleva la cinta, dicho en la propuesta ──────────────
    #
    # La separación que eligió el agricultor ya mueve el caudal por metro
    # (arriba); aquí se publica junto con cuántos goteros son y QUÉ eligió,
    # para que la previa, el detalle y el mapa lo digan. Antes solo lo
    # anotaba `por_zona._detallar_goteo` en un camino, y la vista previa
    # nunca decía la separación (reportado: "no dice mira, seleccionaste
    # esto").
    _partes_riego = ((reparto_riego or {}).get("partes")
                     or ({"goteo": reparto_riego} if (reparto_riego or {}).get("metodo") == "goteo" else {}))
    _goteo = _partes_riego.get("goteo")
    if isinstance(_goteo, dict) and separacion_goteros_m and _goteo.get("metros_necesarios"):
        from app.calculos.desde_parcela import EJE_GOTEROS, separacion_con_origen
        _origen = separacion_con_origen(parcela_obj, EJE_GOTEROS)[1] if parcela_obj is not None else None
        _preset = getattr(parcela_obj, "gotero_preset", None) if _origen == "preset" else None
        _goteo.update(
            separacion_goteros_m=round(float(separacion_goteros_m), 3),
            origen_separacion_goteros=_origen,
            nombre_separacion_goteros=getattr(_preset, "nombre", None),
            goteros=int(round(float(_goteo["metros_necesarios"]) / float(separacion_goteros_m))))

    # ── Los aspersores en su sitio, ANTES de elegir equipo ──────────────
    #
    # Su posición no depende del equipo (solo los sprites de paneles y
    # bomba lo necesitan), y de ella salen los LATERALES: la manguera que
    # une cada fila de aspersores con la tubería principal. Esos metros se
    # cotizan con el poliducto del catálogo, y el plano del documento los
    # dibuja con la MISMA cuenta (`trazado.laterales_de_aspersores`).
    emisores_riego = None
    laterales = None
    if parcela_obj is not None:
        try:
            from app.calculos.trazado import laterales_de_aspersores, trazado_riego
            from app.calculos.tuberia import laterales_que_cumplen
            emisores_riego = trazado_riego(
                parcela_obj, reparto, metodo.get("clave") or tipo_riego,
                reparto_riego, separacion,
                zona_numero=getattr(zona, "numero", None),
                # Sin emisores donde no llega la tubería: el agricultor
                # quitó esa conexión a mano (paso 4).
                sin_tuberia=(zona.celdas_sin_tuberia()
                             if zona is not None else None))
            red = ((zona.red_conduccion if zona is not None
                    else parcela_obj.red_conduccion) or {})
            tendido = laterales_de_aspersores(
                (emisores_riego or {}).get("features") or [], red.get("tramos") or [],
                float((parcela_obj.rejilla_meta or {}).get("angulo") or 0.0))
            # ── La MANGUERA de la red, con los laterales ────────────────
            #
            # Lo que la red tiende entre mecates del mismo bloque no es
            # tubería de conducción: es manguera dentro de la siembra, como
            # los laterales (ver `trazado.partir_red`). La conducción ya se
            # cotiza solo hasta la orilla de cada bloque
            # (`desde_parcela._longitud_conduccion_real(solo_tuberia=True)`),
            # así que estos metros se suman aquí y no se pierden.
            from app.calculos.trazado import partir_red
            sin_tub = (zona.celdas_sin_tuberia() if zona is not None
                       else set(red.get("sin_tuberia") or ()))
            partes_red = partir_red(parcela_obj, red, getattr(zona, "numero", None), sin_tub)
            manguera_red_m = (partes_red or {}).get("manguera_m") or 0.0
            metros_laterales = (tendido or {}).get("longitud_m") or 0.0
            if tendido or manguera_red_m > 0:
                # Lo que lleva UN lateral: los aspersores que abren a la vez.
                partes = (reparto_riego or {}).get("partes") or {
                    (reparto_riego or {}).get("metodo"): reparto_riego}
                asp = (partes or {}).get("aspersion") or {}
                q_asp = estimacion.mediana([float(a["caudal_lph"]) for a in asp.get("cumplen") or []
                                            if a.get("caudal_lph")])
                caudal_lateral = (q_asp / 1000.0 * float(asp.get("aspersores_por_turno") or 1)
                                  if q_asp else None)
                if manguera_red_m > 0:
                    # La manguera de la red lleva el agua de TODO el turno
                    # que entra al bloque, no la de una fila de aspersores.
                    # ponytail: un solo diámetro para laterales y red interna
                    # (el mayor); separarlos si el costo de los laterales pesa.
                    caudal_lateral = max(caudal_lateral or 0.0, float(res_critico["caudal_m3_h"] or 0)) or None
                laterales = laterales_que_cumplen(metros_laterales + manguera_red_m, tuberias,
                                                  caudal_lateral, velocidad_max)
                if laterales:
                    laterales.update(
                        filas=(tendido or {}).get("filas"), cabezales=(tendido or {}).get("cabezales"),
                        # El desglose, para que el documento diga de dónde
                        # sale cada metro.
                        metros_laterales_aspersion=round(metros_laterales, 1),
                        metros_manguera_red=round(manguera_red_m, 1))
        except Exception:
            logger.exception("No se pudieron calcular los laterales de la parcela %s",
                             getattr(parcela_obj, "id", None))

    propuesta = equipo_que_cumple(
        bombas=bombas,
        paneles=paneles,
        controladores=controladores,
        potencia_hidraulica_w=ph_w,
        potencia_fv_kwp=pfv_kwp,
        # La CDT, no la profundidad del pozo: lo que la bomba tiene que
        # vencer es la carga completa —pozo, abatimiento, presión del riego
        # y pérdidas—, no solo lo que hay que subir el agua. Con la
        # profundidad se aprobaban bombas que no llegan.
        carga_requerida_m=cdt,
        caudal_requerido_m3h=res_critico["caudal_m3_h"],
        profundidad_pozo_m=profundidad_pozo_m,
        # Para que la propuesta pueda publicar la lectura SIN BOMBA cuando
        # los metros de tubería salieron del respaldo fijo y no del terreno.
        origen_longitud_conduccion=origen_longitud_conduccion,
        # El costo de montaje por módulo entra en el costo del ARREGLO de
        # cada panel: ocho paneles chicos salen más caros que cinco grandes
        # aunque el chico cueste menos por watt, y la comparación tiene que
        # verlo. Ya no sirve para elegir; sirve para cotizar cada opción.
        costo_montaje_por_panel_mxn=float(
            parametros.get("costo_montaje_por_panel_mxn") or 0.0),
        conduccion=conduccion,
        distribucion=reparto_riego,
        laterales=laterales,
        # Se pasa la FUNCIÓN, no el resultado: los metros de riel dependen
        # del ancho de los módulos, así que la estructura no se puede
        # calcular hasta saber qué paneles cumplen, y eso lo sabe el motor.
        estructura_de_paneles=lambda cumplen: calcular_estructura(
            tuberias, cumplen,
            rieles_por_fila=float(parametros.get("rieles_por_fila") or 2.0)),
    )
    # El cálculo ENTERO (metros de riel, origen, costo), no sólo la lista de
    # perfiles: `proyecto.materiales` y el documento necesitan el "cuánto".
    # Coger `cumplen["estructura"]` dejaba aquí una LISTA donde el resto del
    # código esperaba un dict, y `guardar_proyecto` reventaba con 500 al
    # llamar `.get("metros_necesarios")` sobre ella.
    soporte = propuesta.get("estructura")

    # Dónde va cada cosa sobre el mapa. Va al final porque necesita la
    # selección hecha: los sprites del equipo se colocan según cuántos
    # paneles salieron y qué ancho tiene el módulo elegido.
    trazado = None
    if parcela_obj is not None:
        try:
            from app.calculos.trazado import sprites_equipo, trazado_riego
            # Los mismos de arriba (los de los laterales); solo se rehacen
            # si allí fallaron.
            emisores = emisores_riego if emisores_riego is not None else trazado_riego(
                parcela_obj, reparto, metodo.get("clave") or tipo_riego,
                reparto_riego, separacion,
                zona_numero=getattr(zona, "numero", None),
                sin_tuberia=(zona.celdas_sin_tuberia()
                             if zona is not None else None))
            # El plano se dibuja con magnitudes REPRESENTATIVAS, no con
            # las de un equipo elegido: cuántos módulos y de qué ancho sale
            # de la mediana de los paneles que cumplen. Un plano previo a
            # comprar es indicativo por definición, y así lo dice la
            # leyenda.
            cumple_panel = (propuesta.get("cumplen") or {}).get("paneles") or []
            equipo = sprites_equipo(
                parcela_obj, propuesta,
                estimacion.mediana([p["piezas"] for p in cumple_panel
                                    if p.get("piezas")]),
                {"ancho_mm": estimacion.mediana(
                    [p.get("ancho_mm") for p in cumple_panel])},
                zona=zona)
            if emisores or equipo:
                trazado = {"emisores": emisores, "equipo": equipo}
        except Exception:
            # El trazado es para VER lo que ya se calculó. Si falla, la
            # propuesta sigue sirviendo y no se cae la pantalla por un
            # dibujo — pero se REGISTRA: un except mudo aquí ya escondió
            # un fallo durante toda una sesión de depuración.
            logger.exception("No se pudo armar el trazado de la parcela %s",
                             getattr(parcela_obj, "id", None))
            trazado = None

    # 6. Estructura de Respuesta Unificada
    mes_critico = max(resultados_mensuales,
                      key=lambda r: (r.potencia_fv_kwp, r.demanda_m3_dia))

    # Qué aporta cada cultivo al año, para poder enseñar el reparto en vez
    # de un solo número. Se arma de la serie mensual que ya se calculó: no
    # hay un segundo recorrido.
    resumen_cultivos = None
    if reparto:
        acumulado: dict[int, dict] = {}
        for fila in temp_resultados:
            for x in (fila.get("por_cultivo") or []):
                r = acumulado.setdefault(x["cultivo_id"], {
                    "cultivo_id": x["cultivo_id"],
                    "nombre": x["nombre"],
                    "area_ha": x["area_ha"],
                    "origen_kc": x["origen_kc"],
                    "volumen_anual_m3": 0.0,
                    "kc_por_mes": {},
                })
                # Tasa diaria por los días QUE TIENE ese mes. Antes se
                # sumaban doce totales de un mes de 30, o sea un año de
                # 360 días: el agua anual salía 1.4 % corta.
                r["volumen_anual_m3"] += (
                    x["demanda_m3_dia"] * dias_del_mes(fila["mes"]))
                r["kc_por_mes"][fila["mes"]] = x["kc"]
        superficie = sum(c.area_ha for c in reparto) or 1.0
        resumen_cultivos = []
        for r in acumulado.values():
            r["volumen_anual_m3"] = round(r["volumen_anual_m3"], 2)
            r["fraccion_superficie"] = round(r["area_ha"] / superficie, 4)
            resumen_cultivos.append(r)
        resumen_cultivos.sort(key=lambda r: r["area_ha"], reverse=True)
    
    return {
        # Con qué forma de regar se calculó: la de siempre o la alternativa
        # a más presión que eligió la zona.
        "aspersion_alta": bool(aspersion_alta),
        "aspersion_pesada": bool(aspersion_pesada),
        "hidraulica": {
            "cdt_calculada_m": cdt,
            "profundidad_estimada_m": profundidad_pozo_m,
            "origen_profundidad": origen_profundidad,
            "abatimiento_m": parametros["abatimiento_pozo_m"],
            "presion_riego_m": presion_riego_m,
            # De qué se compone `presion_riego_m` — emisor, filtrado,
            # distribución (parcelas.metodo_riego) — o `None` si a ese
            # método le falta alguno de los tres en la base. Informativo:
            # los tres YA suman `presion_riego_m`, no cambia ningún número
            # del cálculo, solo lo explica.
            "desglose_presion": desglose_presion,
            "perdidas": res_critico["perdidas"],
            "caudal_diseno_m3h": res_critico["caudal_m3_h"],
            "caudal_diseno_lpm": round(res_critico["caudal_m3_h"] * 1000 / 60, 2),
            # De dónde sale ese caudal: del volumen repartido en las horas de
            # sol, o del piso que pone el aspersor más chico. Con el piso la
            # bomba trabaja MENOS horas que las HSP (ver `horas_bombeo_dia`).
            "caudal_minimo_turno_m3h": caudal_minimo_m3h,
            "origen_caudal_diseno": (
                "aspersor" if caudal_minimo_m3h and res_critico["hsp"]
                and caudal_minimo_m3h > res_critico["demanda_m3_dia"] / res_critico["hsp"] + 1e-9
                else "volumen_hsp"),
            "horas_bombeo_dia": res_critico.get("horas_bombeo"),
            "tipo_riego": tipo_riego,
            "longitud_conduccion_m": longitud_conduccion_m,
            "origen_longitud_conduccion": origen_longitud_conduccion,
            # La que entró en Darcy-Weisbach. Se publica aparte porque es
            # OTRO número: la red entera se compra, pero el agua recorre
            # solo el camino más largo hasta la hoja.
            "longitud_friccion_m": longitud_friccion_m,
            "origen_longitud_friccion": origen_longitud_friccion,
        },
        "agronomia": {
            "mes_critico": mes_critico._asdict(),
            # Cuánto se puede creer el número de agua, derivado del ORIGEN
            # de lo que entró en él. No es un intervalo de confianza —no
            # hay con qué— y NO corrige nada: se publica al lado. Ver
            # `calculos/incertidumbre.py`.
            "banda_demanda": _incert.rango(
                mes_critico.demanda_m3_dia,
                _incert.banda_del_agua(origen_fraccion_mojada, tipo_riego,
                                       altitud_m=altitud_climatologia)),
            "desglose_mensual": [r._asdict() for r in resultados_mensuales],
            # Con qué temporada de siembra se calculó y qué fecha de ella
            # resultó la peor. None = «no sé / todo el año» (Kc medio los
            # doce meses). `aplica` falso: ningún cultivo tiene curva que
            # mover, y el resultado es el de todo el año.
            "temporada_siembra": temporada_usada,
            # Qué pide cada cultivo. None cuando no hay mecates pintados y
            # el cálculo corrió con un solo Kc, que es el caso de siempre.
            "reparto": resumen_cultivos,
            # Los métodos que de verdad se usan. Una sola clave en el caso
            # normal; dos cuando el agricultor asignó riego por cultivo.
            "metodos_riego": metodos_de_la_parcela,
            "riego_mixto": len(metodos_de_la_parcela) > 1,
            # Dónde el método usado no le conviene al cultivo, con el
            # motivo. Vacío si no hay nada que decir. No bloquea: es para
            # que la decisión sea del agricultor y esté tomada a sabiendas.
            "avisos_metodo": avisos_metodo,
            # Cuando la geometría declarada dice que el goteo moja casi
            # toda la superficie. No corrige nada —el número sale de la
            # parcela y ese es el que manda— pero lo dice, porque una
            # fracción de 0.94 en goteo describe una aspersión, y el
            # propio documento dibuja franjas secas entre cintas. Uno de
            # los dos está mal y hace falta ir a mirar.
            "aviso_fraccion_mojada": (
                {
                    "codigo": "fw_alta_para_goteo",
                    "valor": fraccion_mojada,
                    "origen": origen_fraccion_mojada,
                    "rango_fao": [_d.FW_GOTEO_FAO_MIN, _d.FW_GOTEO_FAO_MAX],
                }
                if (tipo_riego == "goteo"
                    and fraccion_mojada is not None
                    and fraccion_mojada >= _d.FW_GOTEO_AVISO)
                else None
            ),
        },
        "ingenieria": {
            "potencia_hidraulica_w": round(ph_w, 2),
            "potencia_fv_kwp": round(pfv_kwp, 3),
            "demanda_max_m3_dia": round(mes_critico.demanda_m3_dia, 2),
            "eficiencia_panel": round(eta_panel, 4),
            # Los arreglos POSIBLES, no uno. Los módulos vienen en piezas
            # enteras, así que cada panel del catálogo da una potencia
            # instalada distinta: 0.49 kWp requeridos se cubren con 0.50
            # usando módulos de 250 W y con 0.55 usando los de 550 W. Sin
            # panel elegido no hay un número, hay un conjunto.
            "potencia_fv_instalada_kwp": (
                propuesta.get("requisitos", {}).get("arreglos_posibles_kwp") or None),
        },
        # Qué conducción hace falta y cuánto cuesta. La fricción ya se
        # calculaba, pero la tubería no era algo que se pudiera comprar.
        "conduccion": conduccion,
        # La cinta dentro de la parcela, y en cuántos sectores
        # hay que regarla para que la bomba alcance.
        "distribucion": reparto_riego,
        # GeoJSON de dónde va cada emisor y cada pieza del equipo. None si
        # la parcela no tiene mecates pintados o no ha marcado el pozo.
        "trazado": trazado,
        # El soporte del arreglo: metros de riel, superficie y peso.
        "estructura": soporte,
        # Con qué supuestos se calculó todo esto. Sin este bloque, dos
        # resultados distintos del mismo caso no se pueden explicar.
        "supuestos": {
            "escenario": parametros["escenario"],
            "origen_parametros": parametros["origen"],
            "lluvia_efectiva": parametros["lluvia_efectiva"],
            "perdida_suciedad": parametros["perdida_suciedad"],
            "eta_bomba": parametros["eta_bomba"],
            "eta_transporte": parametros["eta_transporte"],
            "costo_montaje_por_panel_mxn": parametros.get(
                "costo_montaje_por_panel_mxn"),
            "inclinacion_arreglo_grados": parametros.get(
                "inclinacion_arreglo_grados"),
            # Las tres superficies, porque no son la misma y la diferencia
            # entre ellas se ve en el presupuesto. `parcela_ha` es el
            # trazo; `sembrada_ha` la suma de los mecates pintados; la que
            # se usó para el agua es `efectiva_ha`.
            "area": {
                "parcela_ha": round(area_ha, 4),
                "sembrada_ha": round(area_sembrada, 4) if area_sembrada else None,
                "efectiva_ha": round(area_efectiva_ha, 4),
                "origen": "reparto" if area_sembrada else "trazo",
                "cultivos": len(reparto) if reparto else 0,
            },
            "area_mecate_m2": parametros.get("area_mecate_m2"),
            # Dónde está, para lo que depende de la hora del sol (ver
            # `calculos/horario_riego.py`). `None` en un cálculo por municipio.
            "ubicacion": ({"lat": round(float(lat), 6), "lng": round(float(lng), 6)}
                          if lat is not None and lng is not None else None),
            # La conducción con la que se calculó la fricción, y de dónde
            # salió: sin esto no se puede saber si son los metros de la
            # parcela o el supuesto por omisión.
            "tuberia": {
                "longitud_m": (longitud_tuberia_m if longitud_tuberia_m is not None
                               else parametros.get("longitud_tuberia_m")),
                "diametro_pulg": round(diametro_real_pulg, 3),
                "diametro_supuesto_pulg": diametro_supuesto_pulg,
                "accesorios": accesorios if accesorios else accesorios_por_defecto,
                "origen": ("parcela" if longitud_tuberia_m is not None
                           else "supuesto"),
                "origen_diametro": ("catalogo" if conduccion else "supuesto"),
            },
            "fraccion_riego": fraccion_riego,
            # Con reparto, el Kc no es una entrada sino una consecuencia:
            # cada cultivo tiene el suyo y lo que se suma son volúmenes.
            "kc": (f"reparto por cultivo ({len(reparto)})" if reparto
                   else "curva fenológica" if usa_curva else f"fijo {kc}"),
            "eficiencia_riego": eficiencia_riego,
            # La mojada aparte del producto: `fraccion_riego` es
            # `mojada × auxilio` y con solo verlo no se sabe cuál de las
            # dos lo movió.
            "fraccion_mojada": fraccion_mojada,
            "origen_fraccion_mojada": origen_fraccion_mojada,
            "suelo": suelo,
            "origen_eficiencia_riego": (
                "escenario" if parametros.get("eficiencia_riego") else "metodo_riego"
            ),
        },
        # Se llamaba `seleccion` cuando había algo seleccionado.
        "propuesta": propuesta,
    }
