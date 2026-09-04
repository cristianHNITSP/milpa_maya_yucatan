"""
Lo que el dimensionamiento necesita saber de una parcela — SIMDES.

`/api/calculos/dimensionar` nació pidiéndolo todo por la query string:
área, Kc, método de riego, municipio. Funciona, pero deja fuera lo que la
parcela YA sabe de sí misma y nadie estaba leyendo — su criterio de
riego, su fecha de siembra, su conducción. Tres columnas guardadas que no
hacían nada, que es peor que no tenerlas: parece que el sistema las
respeta, y no.

Esto las junta. Con `?parcela_id=`, el cálculo sale de la parcela; lo que
llegue explícito en la query string sigue mandando, para que ningún
llamador existente cambie de comportamiento.
"""
from __future__ import annotations

import logging

from app import data as _d

from app import db
from app.calculos.trazado import accesorios_de_red
from app.parcelas.models import Cultivo, Parcela

logger = logging.getLogger(__name__)


def kc_ponderado(parcela: Parcela) -> tuple[float | None, Cultivo | None]:
    """Kc de la parcela, pesando cada cultivo por la superficie que ocupa.

    Una milpa no es un monocultivo: en la misma parcela hay mecates de
    maíz y de calabaza, con Kc distintos. El frontend ya pondera así
    (utils/dimensionamiento.js::kcPonderado); esto es lo mismo del lado
    del servidor, para que un cliente que no sea la app obtenga el mismo
    número y no uno inventado.

    Devuelve además el cultivo DOMINANTE —el de más superficie—, que es de
    donde salen las etapas fenológicas cuando el cálculo usa un solo Kc.

    ── Por qué esto ahora es un envoltorio ─────────────────────────────

    Antes agregaba por su cuenta, fila a fila. Ahora se apoya en
    `reparto.reparto_por_cultivo`, que hace la misma suma en Postgres.
    No es solo por eficiencia: eran DOS agregaciones sobre los mismos
    datos, y dos caminos hacia el mismo número acaban divergiendo. Este
    se conserva porque la API y el frontend lo consumen; el que manda es
    el otro.
    """
    from app.calculos.reparto import kc_medio_ponderado, reparto_por_cultivo

    reparto = reparto_por_cultivo(parcela)
    if not reparto:
        # Sin reparto por mecate, el cultivo de la parcela entera.
        if parcela.cultivo_id:
            cultivo = db.session.get(Cultivo, parcela.cultivo_id)
            if cultivo and cultivo.kc_medio is not None:
                return float(cultivo.kc_medio), cultivo
        return None, None

    # `reparto_por_cultivo` ya devuelve de mayor a menor superficie, así
    # que el dominante es el primero.
    dominante = db.session.get(Cultivo, reparto[0].cultivo_id)
    return kc_medio_ponderado(reparto), dominante


def etapas_de(cultivo: Cultivo | None) -> dict | None:
    """Las cuatro duraciones y los tres Kc, o None si al cultivo le faltan."""
    if cultivo is None or cultivo.kc_medio is None:
        return None
    return {
        "kc_inicial": float(cultivo.kc_inicial or cultivo.kc_medio),
        "kc_medio": float(cultivo.kc_medio),
        "kc_final": float(cultivo.kc_final or cultivo.kc_medio),
        "dias_inicial": cultivo.dias_inicial,
        "dias_desarrollo": cultivo.dias_desarrollo,
        "dias_media": cultivo.dias_media,
        "dias_final": cultivo.dias_final,
    }



# Rango que FAO-56 documenta para la fracción de superficie mojada en
# riego localizado. Fuera de él, o el dato está mal medido o el sistema
# no es goteo — en los dos casos conviene que salte, no que se use.
FW_MIN, FW_MAX = _d.FW_MIN, _d.FW_MAX


def fraccion_mojada(parcela) -> float | None:
    """Qué parte de la superficie moja el goteo, medida en la parcela.

    En goteo no se riega toda la superficie: se moja una banda a lo largo
    de cada cinta y entre banda y banda el suelo queda seco. La planta
    solo evapotranspira de lo que se mojó, así que la demanda real es una
    fracción de la que da el balance de superficie completa.

    La fracción tiene una definición física, no una convención:

        fw = ancho de la banda húmeda / separación entre cintas

    Los dos se miden con una cinta métrica. Por eso se guardan esos dos
    en la parcela y este número se calcula: un valor tecleado a mano en
    `fraccion_riego` no dice de dónde salió, y este parámetro es
    demasiado sensible para eso — es el que reconcilia nuestro modelo con
    el informe de Valladolid, y ajustarlo a ojo sería hacer que el
    resultado cuadre en vez de calcularlo.

    ── Y cuando todavía NO hay riego que medir ─────────────────────────

    Los dos números son del sistema de goteo que se va a INSTALAR, no del
    terreno. Pedírselos a quien todavía no tiene riego es pedirle que mida
    algo que no existe, y la pantalla lo hacía: dos campos vacíos que
    decían "sin medir" y una propuesta calculada como si se regara la
    superficie entera —lo más caro posible— sin decir por qué.

    Así que se estiman de lo que sí se sabe, y en este orden:

        1. lo MEDIDO en la parcela, si lo hay. Siempre manda.
        2. la separación del marco de siembra del cultivo dominante
           (`cultivo.separacion_cintas_sugerida_m`: una cinta por hilera) y
           el ancho de banda de la textura del suelo declarada
           (`textura_suelo.ancho_mojado_m`).
        3. nada: reposición sobre la superficie entera, como antes.

    `origen_fraccion_mojada` dice cuál de los tres se usó, porque una
    estimación y una medida no valen lo mismo y la propuesta tiene que
    poder distinguirlas.
    """
    return _fraccion_mojada_con_origen(parcela)[0]


def _fraccion_mojada_con_origen(parcela) -> tuple[float | None, str]:
    """`(fw, origen)` — 'medida', 'estimada' o 'sin_dato'."""
    sep = parcela.separacion_cintas_m
    ancho = parcela.ancho_mojado_m
    origen = "medida"

    if not sep:
        # Del marco de siembra del cultivo con MÁS superficie: es una cinta
        # por hilera, y la hilera la fija el cultivo.
        sep = _separacion_sugerida(parcela)
        origen = "estimada"
    if not ancho:
        textura = getattr(parcela, "textura_suelo", None)
        ancho = textura.ancho_mojado_m if textura else None
        origen = "estimada"

    if not sep or not ancho or float(sep) <= 0:
        return None, "sin_dato"
    fw = float(ancho) / float(sep)
    # Más ancho que la separación significa que las bandas se tocan: se
    # moja todo, y la fracción es 1.0, no más.
    return round(min(max(fw, FW_MIN), FW_MAX), 4), origen


def _separacion_sugerida(parcela):
    """La del cultivo dominante. `None` si no se puede resolver.

    Consulta la base, así que devuelve `None` en vez de reventar cuando no
    hay con qué consultar: una parcela sin `id` (todavía sin guardar) o un
    objeto de prueba fuera del contexto de la aplicación. Estimar es una
    AYUDA — que falle no debe tumbar un cálculo que sin ella funcionaba.
    """
    if getattr(parcela, "id", None) is None:
        return None
    try:
        from app.calculos.reparto import reparto_por_cultivo
        reparto = reparto_por_cultivo(parcela)
        claves = [c.cultivo_id for c in reparto] or (
            [parcela.cultivo_id] if getattr(parcela, "cultivo_id", None) else [])
        if not claves:
            return None
        # `reparto_por_cultivo` ya viene ordenado de mayor a menor superficie.
        dominante = db.session.get(Cultivo, claves[0])
        return dominante.separacion_cintas_sugerida_m if dominante else None
    except Exception:
        logger.debug("No se pudo estimar la separación de cintas", exc_info=True)
        return None


def _longitud_conduccion_real(parcela: Parcela) -> tuple[float | None, str | None]:
    """Distancia real del equipo al borde de la parcela, en metros.

    El sistema YA sabe dónde está el equipo (`punto_equipo`, si se marcó
    en el mapa) y el polígono trazado — solo faltaba cruzarlos. Antes
    esto era SIEMPRE el respaldo fijo de 24 m (`LONGITUD_TUBERIA_DEFECTO`,
    el mismo número del estudio de Valladolid), sin importar qué tan
    grande o lejos estuviera la parcela de verdad.

    SOLO se calcula con `punto_equipo` marcado — no con el respaldo de
    dibujo (`trazado.py::_esquina_para_el_equipo`, el vértice más cercano
    al centro): un vértice del polígono está, por construcción, SIEMPRE
    sobre su propio borde, así que esa distancia daría 0.00 m siempre,
    no porque el pozo esté ahí de verdad sino por geometría pura.
    Comprobado en vivo con una parcela real. Sin `punto_equipo`, mejor
    devolver `None` y dejar que caiga al respaldo fijo de siempre —
    "no lo sé" en vez de "cero metros", que sería peor.

    ── En ESCUADRA, no en línea recta ──────────────────────────────────

    Esto medía `ST_Distance`, o sea la diagonal del pozo al borde. Pero la
    tubería no se tiende en diagonal: se abre recta y se gira en la
    esquina, y así es como el plano la DIBUJA y la rotula
    (`trazado.py::sprites_equipo`). Los dos números salían de la misma
    parcela y nunca coincidían — el mapa decía una cosa y la bomba se
    dimensionaba con otra, siempre menor, porque la diagonal es el camino
    más corto entre esos dos puntos.

    Quedarse corto de longitud es quedarse corto de fricción, y eso es
    quedarse corto de bomba. Ahora las dos salen del mismo sitio
    (`longitud_tuberia_en_escuadra`), así que lo que se compra, lo que se
    dibuja y lo que aguanta la bomba hablan del mismo tendido.

    Devuelve `(distancia_m, 'marcado')`, o `(None, None)` si no hay
    `punto_equipo` o la parcela no tiene polígono.
    """
    from app.calculos.trazado import longitud_tuberia_en_escuadra

    # Primero, el tendido que trazó la interfaz y que el agricultor VIO
    # dibujado (validado al guardarse, ver `_validar_red_conduccion` en
    # gis/routes.py). Recalcularlo aquí daría otro número para el mismo
    # dibujo, y el que manda tiene que ser el que se enseñó.
    red = parcela.red_conduccion or {}
    if isinstance(red, dict) and red.get("longitud_m"):
        return float(red["longitud_m"]), "marcado"

    # Sin red guardada —una parcela de antes de que existiera, o un pozo
    # marcado por API— se cae al cálculo propio del motor, que llega al
    # mismo sitio por su cuenta.
    metros = longitud_tuberia_en_escuadra(parcela)
    if metros is None:
        return None, None
    return metros, "marcado"


def _metodo_de(reparto) -> tuple[str | None, bool]:
    """(Método de riego representativo, si hay goteo entre los cultivos).

    ── El método es del MECATE, no de la parcela ───────────────────────

    Una parcela es geometría: una delimitación del terreno. No siembra
    nada por sí misma, así que no puede tener un método de riego. Quien
    lo tiene es el mecate, por el cultivo que lleva pintado
    (`ParcelaCultivo.metodo_riego_id`). Reportado más de una vez, con
    estas palabras: "una parcela no puede tener un método de cultivo
    porque solo es geometría, una delimitación; el que está arraigado es
    básicamente el mecate".

    Por eso el método sale SOLO del reparto. `Parcela.metodo_riego_id`
    llegó a existir como atajo de "regar todos los cultivos igual" y
    acabó compitiendo con el reparto real: una parcela con el atajo viejo
    en 'goteo' y sus mecates en aspersión se calculaba como goteo. Ya no
    existe (ver la migración que la quita); el atajo escribe los
    overrides de cada cultivo, que es lo que siempre debió hacer.
    `brain.py` ya resolvía así la presión y la eficiencia (ver
    `metodos_presentes`/`ficha_mayor_presion`); esto deja el resto del
    contexto con el mismo criterio.

    ── Con dos métodos gana EL MÁS EXIGENTE ────────────────────────────

    No el de más superficie. La parcela es UN sistema con UNA bomba, y la
    bomba tiene que poder con el turno que pide más presión: si sobra
    para ese, sobra para los demás. Dimensionar por el dominante dejaría
    corta la bomba en cuanto el método exigente fuera el del pedazo
    chico. Es el mismo criterio con el que `brain.py` elige
    `ficha_mayor_presion`, leído de la misma tabla (`parcelas.
    metodo_riego`, vía `caracteristicas_riego`) para que no puedan
    discrepar.

    Sin mecates pintados no hay de dónde sacarlo y se devuelve `None`:
    quien llama corta con "falta decir con qué se riega cada cultivo", que
    es exactamente lo que falta. Antes se caía a la parcela, y eso dejaba
    calcular con un método que nadie había elegido para ningún cultivo.
    """
    claves = [c.metodo_riego_clave for c in reparto if c.metodo_riego_clave]
    if claves:
        # Import tardío: `brain` importa medio motor y a nivel de módulo
        # cerraría un ciclo con quien importa este archivo.
        from app.calculos.brain import caracteristicas_riego

        def _presion(clave):
            # Un método retirado devuelve {} y se queda sin presión; que
            # pese 0 y no gane es justo lo correcto, porque no debería
            # estar dimensionando nada.
            return (caracteristicas_riego(clave) or {}).get("presion_m") or 0.0

        return max(claves, key=_presion), ("goteo" in claves)

    return None, False


def contexto(parcela: Parcela) -> dict:
    """Todo lo que el motor puede sacar de la parcela, ya resuelto.

    Las claves coinciden con los argumentos de `dimensionar_proyecto`, así
    que la ruta las pasa tal cual y no hay una tercera traducción donde
    equivocarse.
    """
    # Local y no arriba: `reparto` importa `etapas_de` de este módulo,
    # así que a nivel de módulo sería un ciclo. Mismo motivo que en
    # `kc_ponderado`.
    from app.calculos.reparto import reparto_por_cultivo

    kc, dominante = kc_ponderado(parcela)

    # El criterio: reponer todo el déficit o dar un riego de auxilio. La
    reparto = reparto_por_cultivo(parcela)

    # ── Dos fracciones que se MULTIPLICAN, no que se sustituyen ────
    #
    # La mojada es física: en goteo se moja una franja por cinta y entre
    # banda y banda el suelo queda seco. Pasa siempre.
    #
    # La de auxilio es una decisión: dar a propósito solo parte del
    # déficit.
    #
    # Estaban en un solo campo y condicionadas a `criterio_riego ==
    # 'auxilio'`, así que el caso más común —reposición total en goteo—
    # ignoraba la geometría medida y capturarla no servía de nada.
    # El método puede estar solo en los cultivos, no en la parcela. Ver
    # `_metodo_de`: `hay_goteo` es lo que decide si aplica lo de abajo,
    # porque con reparto mixto la parcela no tiene UNA clave.
    clave_riego, hay_goteo = _metodo_de(reparto)

    # Solo en GOTEO: en aspersión no hay bandas, se moja todo.
    #
    # Con reparto se pondera por superficie, porque cada cultivo puede
    # tener su propio marco (`parcelas.parcela_cultivo`). Sin reparto, la
    # geometría de la parcela entera, como siempre.
    mojada = None
    origen_mojada = "sin_dato"
    if hay_goteo:
        if reparto:
            from app.calculos.reparto import fraccion_mojada_ponderada
            mojada = fraccion_mojada_ponderada(
                reparto,
                float(parcela.separacion_cintas_m) if parcela.separacion_cintas_m else None,
                float(parcela.ancho_mojado_m) if parcela.ancho_mojado_m else None,
            )
            origen_mojada = "medida" if mojada is not None else "sin_dato"
        if mojada is None:
            # Sin medida (o sin reparto que la resuelva) se ESTIMA del marco
            # de siembra y del suelo. Antes se caía a "se riega todo", que es
            # el supuesto más caro de todos y no decía por qué.
            mojada, origen_mojada = _fraccion_mojada_con_origen(parcela)

    auxilio = 1.0
    if parcela.criterio_riego == "auxilio" and parcela.fraccion_auxilio:
        auxilio = float(parcela.fraccion_auxilio)

    fraccion = round((mojada if mojada is not None else 1.0) * auxilio, 4)
    origen_fraccion = "-".join(filter(None, [
        "geometria" if mojada is not None else None,
        "auxilio" if auxilio < 1.0 else None,
    ])) or "reposicion_total"

    # Mismo criterio que arriba, no una segunda lectura que se pueda
    # desincronizar: `clave_riego` ya resolvió parcela o cultivos.
    metodo = clave_riego

    # Coordenadas del centroide, porque `municipio_id` viene vacío en las
    # parcelas: `gis.municipio.geom` está NULO en los 106 municipios, así
    # que el trazado no puede resolver dentro de cuál cae. Con el centroide
    # el cálculo usa la ruta por coordenadas, que además interpola clima y
    # profundidad de los puntos más cercanos en vez de promediar un
    # municipio entero — es la mejor de las dos.
    lat = lng = None
    if parcela.centroide is not None:
        from sqlalchemy import text
        punto = db.session.execute(
            text("SELECT ST_Y(centroide::geometry) AS lat, "
                 "       ST_X(centroide::geometry) AS lon "
                 "  FROM parcelas.parcela WHERE id = :id"),
            {"id": parcela.id},
        ).first()
        if punto and punto.lat is not None:
            lat, lng = float(punto.lat), float(punto.lon)

    # Separación de cinta: medida a mano manda; sin medida, el preset que
    # se haya elegido (`SeparacionCintaPreset`, cuando ni el cultivo trae
    # una sugerida — ver `separaciones_por_metodo` en reparto.py para el
    # caso CON cultivo); sin ninguno de los dos, `None` cae al respaldo
    # fijo de siempre (`parametros.separacion_cintas_defecto_m`) en
    # `brain.py`, mismo comportamiento que antes de este preset.
    if parcela.separacion_cintas_m is not None:
        separacion_cintas_m = float(parcela.separacion_cintas_m)
    elif parcela.separacion_preset_id is not None:
        separacion_cintas_m = (
            float(parcela.separacion_preset.separacion_m)
            if parcela.separacion_preset else None)
    else:
        separacion_cintas_m = None

    # Medida a mano SIEMPRE manda — el tendido real rara vez es línea
    # recta (rodea un camino, un cerco), así que nunca se sobreescribe con
    # el estimado. Sin medida, se calcula de la geometría real en vez de
    # caer directo al respaldo fijo de siempre.
    if parcela.longitud_tuberia_m is not None:
        longitud_tuberia_m = float(parcela.longitud_tuberia_m)
        origen_longitud_tuberia = "medido"
    else:
        longitud_tuberia_m, origen_longitud_tuberia = _longitud_conduccion_real(parcela)

    return {
        "lat": lat,
        "lng": lng,
        "area_ha": (float(parcela.area_m2) / 10_000.0) if parcela.area_m2 else None,
        "kc": kc,
        "tipo_riego": metodo,
        "municipio_id": parcela.municipio_id,
        "fecha_siembra": parcela.fecha_siembra,
        "etapas_cultivo": etapas_de(dominante),
        # El reparto real de mecates. Es lo que el motor usa para calcular
        # por cultivo y para saber cuánta superficie se sembró de verdad;
        # `kc` y `area_ha` se quedan como respaldo y para `fuentes`.
        "reparto": reparto,
        "fraccion_riego": fraccion,
        "origen_fraccion_riego": origen_fraccion,
        "fraccion_mojada": mojada,
        # 'medida' (la midieron), 'estimada' (del marco de siembra y el
        # suelo) o 'sin_dato'. Una estimación y una medida NO valen lo
        # mismo, y la propuesta tiene que poder distinguirlas: sin esto,
        # un número estimado se lee como un número medido.
        "origen_fraccion_mojada": origen_mojada,
        "fraccion_auxilio": auxilio,
        "separacion_cintas_m": separacion_cintas_m,
        "ancho_mojado_m": (float(parcela.ancho_mojado_m)
                           if parcela.ancho_mojado_m else None),
        "longitud_tuberia_m": longitud_tuberia_m,
        "origen_longitud_tuberia": origen_longitud_tuberia,
        "diametro_tuberia_pulg": (float(parcela.diametro_tuberia_pulg)
                                  if parcela.diametro_tuberia_pulg else None),
        # Por orden de qué sabe más del terreno:
        #
        #   1. Los que el agricultor listó a mano. Nadie le discute lo que
        #      tiene en su parcela.
        #   2. Los que se DEDUCEN del tendido dibujado: si marcó el pozo,
        #      las vueltas están medidas una a una y no hay que preguntar
        #      por ellas (`accesorios_de_red`).
        #   3. El preset que eligió, en sus propios términos ("derecho",
        #      "con una vuelta"). Es la respuesta buena cuando NO hay dibujo
        #      —se saltó el paso del pozo—, no un empate con el punto 2.
        #   4. `None`: el supuesto fijo de `brain.py`, como antes de todo.
        #
        # Misma precedencia que la separación de cinta, unas líneas arriba.
        "accesorios": (parcela.accesorios
                       or accesorios_de_red(parcela.red_conduccion)
                       or (parcela.accesorios_preset.accesorios
                           if parcela.accesorios_preset else None)
                       or None),
        # Para que la respuesta pueda decir de dónde salió cada cosa.
        "_origen": {
            "parcela_id": parcela.id,
            "cultivo_dominante": dominante.clave if dominante else None,
            "criterio_riego": parcela.criterio_riego,
            "conduccion": origen_longitud_tuberia or "valores por omisión",
        },
    }


def calcular_escenario(escenario: str, *, municipio_id, lat, lng, kc, area_ha,
                       tipo_riego, fraccion_riego, fecha_siembra, etapas_cultivo,
                       de_parcela: dict, reparto, parcela_obj=None) -> dict:
    """`dimensionar_proyecto()` para UN escenario, con el resto de los
    argumentos ya armados — el mismo bloque de kwargs que antes vivía
    escrito DOS VECES en `calculos/routes.py` (una para el escenario
    pedido, otra para su "contrario"), y una tercera vez, ligeramente
    distinta, en `guardar_proyecto`.

    Esa duplicación es justo cómo `comparacion` se quedó rota sin que
    nadie lo notara: dos caminos que debían decir lo mismo dejaron de
    estar sincronizados, y ninguna prueba lo notó porque los dos
    COMPILABAN. Un solo sitio no puede desincronizarse de sí mismo.

    No sabe de "el contrario" ni de un binario neutro/estudio — solo
    calcula la clave que se le pida. Quien llama decide cuántas veces
    llamarlo y con qué claves (ver `/dimensionar` y `guardar_proyecto`).
    """
    from app.calculos.brain import dimensionar_proyecto

    return dimensionar_proyecto(
        municipio_id=municipio_id, lat=lat, lng=lng, kc=kc, area_ha=area_ha,
        tipo_riego=tipo_riego, escenario=escenario,
        fraccion_riego=fraccion_riego, fecha_siembra=fecha_siembra,
        etapas_cultivo=etapas_cultivo,
        longitud_tuberia_m=de_parcela.get("longitud_tuberia_m"),
        origen_longitud_tuberia=de_parcela.get("origen_longitud_tuberia"),
        diametro_tuberia_pulg=de_parcela.get("diametro_tuberia_pulg"),
        accesorios=de_parcela.get("accesorios"),
        separacion_cintas_m=de_parcela.get("separacion_cintas_m"),
        reparto=reparto, parcela_obj=parcela_obj,
    )
