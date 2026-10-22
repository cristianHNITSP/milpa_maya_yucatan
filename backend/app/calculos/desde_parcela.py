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
    de cada cinta y entre banda y banda el suelo queda seco.

    La fracción tiene una definición física, no una convención:

        fw = ancho de la banda húmeda / separación entre cintas

    Los dos se miden con una cinta métrica. Por eso se guardan esos dos en
    la parcela y este número se calcula, en vez de teclearse: un valor a
    mano no dice de dónde salió, y este parámetro es demasiado sensible
    para eso.

    ── QUÉ reduce, exactamente ─────────────────────────────────────────

    Reduce la EVAPORACIÓN del suelo, no la transpiración de la planta: la
    raíz bebe del bulbo húmedo tenga o no mojado el pasillo de al lado.
    Por eso entra en la CURVA de Kc y solo en la etapa inicial y el
    desarrollo (FAO-56 ec. 60; ver `engine.factor_mojado_del_dia`), y no
    multiplicando la demanda de los doce meses como hacía antes.

    Ese "antes" tenía un efecto secundario que conviene decir: era la
    pieza que hacía que nuestro número se pareciera al del informe de
    Valladolid. Al ponerla en su sitio, esa coincidencia se pierde. No se
    recalibra para recuperarla — la diferencia se atribuye a lo que sí es
    atribuible (la lluvia efectiva y la eficiencia de riego del escenario
    'estudio', que el informe no divide) o se publica como diferencia.
    Hacer que el resultado cuadre no es calcularlo.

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
        3. nada: se dimensiona como si se mojara todo, que es lo
           prudente, y la propuesta lo dice.

    `origen_fraccion_mojada` dice cuál de los tres se usó, porque una
    estimación y una medida no valen lo mismo y la propuesta tiene que
    poder distinguirlas.
    """
    return _fraccion_mojada_con_origen(parcela)[0]


EJE_CINTAS = "entre_cintas"
EJE_GOTEROS = "entre_goteros"


def separacion_con_origen(parcela, eje: str = EJE_CINTAS) -> tuple[float | None, str]:
    """`(metros, origen)` de la separación pedida, con una sola precedencia.

    Los dos ejes se resuelven igual y por eso comparten función:

        1. medida a mano en la parcela      → 'medida'
        2. el preset que eligió el agricultor → 'preset'
        3. solo el eje de CINTAS: lo que pide la TIERRA (una cinta cada
           `ancho mojado / FW_OBJETIVO_GOTEO`: en arenosa más juntas), sin
           pasar de las hileras que sugiere el cultivo dominante; o la del
           cultivo si no se dijo la tierra → 'estimada'. (El espaciamiento de
           goteros es propiedad de la manguera, no de la planta.)
        4. nada                             → 'sin_dato'

    ── Por qué el preset va ANTES que el cultivo ───────────────────────

    Porque el preset lo eligió una persona mirando SU parcela, y la
    sugerencia del cultivo es un valor de catálogo igual para todo el
    estado. Una elección explícita no puede perder contra un promedio.

    ── El hueco que esto cierra ────────────────────────────────────────

    La fracción mojada leía `parcela.separacion_cintas_m` a secas y no
    consultaba el preset, mientras que los metros de cinta a comprar sí
    lo hacían. O sea que la misma parcela usaba una separación para
    comprar y otra para calcular el agua. Con 4 de los 7 cultivos sin
    separación sugerida, esas parcelas perdían el dato entero y su
    fracción mojada caía a 'sin_dato' —se riega todo— aunque el
    agricultor hubiera contestado la pregunta.
    """
    if eje == EJE_GOTEROS:
        medida = parcela.separacion_goteros_m
        preset = getattr(parcela, "gotero_preset", None)
    else:
        medida = parcela.separacion_cintas_m
        preset = getattr(parcela, "separacion_preset", None)

    if medida:
        return float(medida), "medida"
    if preset and preset.separacion_m:
        return float(preset.separacion_m), "preset"
    if eje == EJE_CINTAS:
        # La tierra decide cada cuánto va una cinta (pedido: "que la tierra
        # sirva para algo de verdad": antes solo movía la fracción mojada,
        # que con el peor escenario no cambia el agua); el cultivo pone el
        # techo (no más separadas que sus hileras).
        from app.data.riego import separacion_por_tierra
        textura, _ = _textura_de(parcela)
        por_tierra = separacion_por_tierra(textura.ancho_mojado_m if textura else None)
        sugerida = _separacion_sugerida(parcela)
        candidatas = [float(x) for x in (por_tierra, sugerida) if x]
        if candidatas:
            return min(candidatas), "estimada"
    return None, "sin_dato"


def _textura_de(parcela):
    """`(textura, origen)`: la efectiva (elegida o del mapa de suelos) si la
    parcela la sabe dar; si no (un objeto suelto), solo la elegida."""
    if hasattr(parcela, "textura_efectiva"):
        return parcela.textura_efectiva()
    t = getattr(parcela, "textura_suelo", None)
    return t, ("elegida" if t else None)


def _suelo_para_anexo(parcela):
    """El suelo con su nombre maya y su unidad internacional, y de dónde salió:
    elegido por quien trazó, o estimado por el mapa de suelos."""
    textura, origen = _textura_de(parcela)
    if not textura or not textura.nombre_maya:
        return None
    texto = f"{textura.nombre}, en maya {textura.nombre_maya} ({textura.equivalencia_wrb})"
    return texto + (", estimado del mapa de suelos" if origen == "mapa" else "")


def _fraccion_mojada_con_origen(parcela) -> tuple[float | None, str]:
    """`(fw, origen)` — 'medida', 'estimada' o 'sin_dato'."""
    sep, origen_sep = separacion_con_origen(parcela, EJE_CINTAS)

    ancho = parcela.ancho_mojado_m
    origen_ancho = "medida"
    if not ancho:
        textura, _ = _textura_de(parcela)
        ancho = textura.ancho_mojado_m if textura else None
        origen_ancho = "estimada"

    # El origen del CONJUNTO es el más débil de los dos: una medida
    # dividida entre una estimación sigue siendo una estimación, y decir
    # "medida" ahí sería prometer más de lo que hay.
    origen = "medida" if (origen_sep == "medida" and origen_ancho == "medida") \
        else "estimada"

    # La fórmula y su recorte viven en `app.data.riego`, una sola vez.
    # Estaban escritos aquí, en `reparto.py` y en el panel del frontend;
    # tres copias de un número que escala la demanda de agua.
    fw = _d.fraccion_mojada(ancho, sep)
    return (fw, origen) if fw is not None else (None, "sin_dato")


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


def _longitud_conduccion_real(parcela: Parcela, zona=None,
                              solo_tuberia: bool = False) -> tuple[float | None, str | None]:
    """Distancia real del equipo al borde de la parcela, en metros.

    `zona` (un `ZonaVista`) mide desde el pozo de ESA zona; `None` (por
    omisión) sigue siendo la Zona 1 — `parcela.punto_equipo`, sin cambio de
    comportamiento para quien no pasa zona.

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
    red = (zona.red_conduccion if zona is not None else parcela.red_conduccion) or {}
    if isinstance(red, dict) and red.get("longitud_m"):
        if solo_tuberia:
            # Lo que se COMPRA como tubería es solo lo que cruza tierra sin
            # sembrar; lo que corre entre mecates del mismo bloque es
            # manguera y se cotiza aparte (ver `trazado.partir_red`). La
            # fricción sigue usando la red entera: el agua pasa por las dos.
            from app.calculos.trazado import partir_red
            partes = partir_red(
                parcela, red, getattr(zona, "numero", None),
                zona.celdas_sin_tuberia() if zona is not None else set(red.get("sin_tuberia") or ()))
            if partes and partes["tuberia_m"] > 0:
                return partes["tuberia_m"], "marcado"
        return float(red["longitud_m"]), "marcado"

    # Sin red guardada —una parcela de antes de que existiera, o un pozo
    # marcado por API— se cae al cálculo propio del motor, que llega al
    # mismo sitio por su cuenta.
    metros = longitud_tuberia_en_escuadra(parcela, zona=zona)
    if metros is None:
        return None, None
    return metros, "marcado"


def _longitud_hidraulica(parcela: Parcela, zona=None) -> tuple[float | None, str | None]:
    """Los metros que el AGUA recorre, que no son los que se compran.

    Dos números distintos que llevaban un año siendo el mismo:

    | dato                    | de dónde              | para qué  |
    |-------------------------|-----------------------|-----------|
    | `longitud_conduccion_m` | el total de la red    | COMPRAR   |
    | `longitud_hidraulica_m` | el camino más largo   | FRICCIÓN  |

    Cobrarle a la fricción el total de la red suma metros que el agua
    nunca recorre seguidos, y además los cobra todos a caudal completo.
    Ver `trazado.camino_hidraulico_mas_largo` para cómo se reconstruye el
    árbol y por qué no basta con "tronco + una rama".

    Cascada, y en los tres últimos casos el comportamiento es IDÉNTICO al
    de antes: red con dos o más tramos → el camino; un solo tramo → ese
    tramo; sin red → el total de siempre; nada → el respaldo fijo.
    """
    from app.calculos.trazado import camino_hidraulico_mas_largo

    red = (zona.red_conduccion if zona is not None else parcela.red_conduccion) or {}
    camino = camino_hidraulico_mas_largo(red) if isinstance(red, dict) else None
    if camino is None:
        return _longitud_conduccion_real(parcela, zona=zona)

    # ── Guardas EN PRODUCCIÓN, no solo en las pruebas ───────────────────
    #
    # Quedarse corto de fricción es quedarse corto de bomba, así que si la
    # reconstrucción del árbol da algo incoherente se cae al total de
    # siempre y se deja dicho. Las dos cotas salen de la definición: el
    # camino no puede ser menor que el ramal más largo (ese ramal está
    # dentro de algún camino) ni mayor que la red entera.
    total = red.get("longitud_m")
    ramales = red.get("ramales") or []
    mayor_ramal = max(
        (r.get("longitud_m") or 0.0) for r in ramales
    ) if ramales else 0.0

    if total and not (mayor_ramal - 0.5 <= camino <= float(total) + 0.5):
        logger.warning(
            "Camino hidráulico incoherente en la parcela %s: %.2f m fuera de "
            "[%.2f, %.2f]. Se usa el total de la red.",
            getattr(parcela, "id", "?"), camino, mayor_ramal, float(total),
        )
        return _longitud_conduccion_real(parcela, zona=zona)

    return camino, "marcado"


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

    # `fraccion_riego` deja de llevar la MOJADA dentro.
    #
    # Era `mojada × auxilio`, y ese producto multiplicaba la demanda los
    # doce meses. Pero mojar menos superficie reduce la evaporación del
    # suelo, no la transpiración de la planta: FAO-56 aplica la fracción
    # mojada a `Kc ini` (ec. 60) y dice que `Kc mid` apenas se ve afectado.
    # Ahora la mojada viaja aparte y corrige la CURVA
    # (`engine.factor_mojado_del_dia`); aquí queda solo el manejo, que es
    # lo que el nombre siempre dijo.
    fraccion = round(auxilio, 4)
    # `origen_fraccion` describe ahora SOLO lo que queda en
    # `fraccion_riego`. La geometría dejó de estar dentro, así que
    # nombrarla aquí sería decir que participa en un número del que ya
    # salió; su propio origen viaja aparte en `origen_fraccion_mojada`.
    origen_fraccion = "auxilio" if auxilio < 1.0 else "reposicion_total"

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
    # Una sola precedencia para los dos ejes, en `separacion_con_origen`.
    # Antes esto vivía aquí y la fracción mojada resolvía por su cuenta,
    # con lo que la misma parcela podía comprar cinta con una separación y
    # calcular el agua con otra.
    separacion_cintas_m, origen_separacion_cintas = separacion_con_origen(
        parcela, EJE_CINTAS)
    separacion_goteros_m, origen_separacion_goteros = separacion_con_origen(
        parcela, EJE_GOTEROS)

    # Medida a mano SIEMPRE manda — el tendido real rara vez es línea
    # recta (rodea un camino, un cerco), así que nunca se sobreescribe con
    # el estimado. Sin medida, se calcula de la geometría real en vez de
    # caer directo al respaldo fijo de siempre.
    if parcela.longitud_tuberia_m is not None:
        longitud_tuberia_m = float(parcela.longitud_tuberia_m)
        origen_longitud_tuberia = "medido"
        # Una medida a mano es la del tendido que se compró; no dice por
        # dónde va el agua. Se usa para las dos cosas, como hasta ahora.
        longitud_hidraulica_m = longitud_tuberia_m
        origen_longitud_hidraulica = "medido"
    else:
        longitud_tuberia_m, origen_longitud_tuberia = _longitud_conduccion_real(parcela, solo_tuberia=True)
        longitud_hidraulica_m, origen_longitud_hidraulica = _longitud_hidraulica(parcela)

    return {
        "lat": lat,
        "lng": lng,
        "area_ha": (float(parcela.area_m2) / 10_000.0) if parcela.area_m2 else None,
        "kc": kc,
        "tipo_riego": metodo,
        "municipio_id": parcela.municipio_id,
        "fecha_siembra": parcela.fecha_siembra,
        "temporada_siembra": _ventana_de(parcela),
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
        "origen_separacion_cintas": origen_separacion_cintas,
        # El eje de goteros: de él sale el caudal por metro de cinta (ver
        # `brain.dimensionar_proyecto(separacion_goteros_m=...)`).
        "separacion_goteros_m": separacion_goteros_m,
        "origen_separacion_goteros": origen_separacion_goteros,
        "ancho_mojado_m": (float(parcela.ancho_mojado_m)
                           if parcela.ancho_mojado_m else None),
        "longitud_tuberia_m": longitud_tuberia_m,
        "origen_longitud_tuberia": origen_longitud_tuberia,
        "longitud_hidraulica_m": longitud_hidraulica_m,
        "origen_longitud_hidraulica": origen_longitud_hidraulica,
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
            # El suelo con su nombre maya y su unidad internacional, para
            # que el anexo pueda decir de dónde sale la clasificación
            # (Palma-López y Bautista 2019, con mapa de todo el estado).
            "suelo": _suelo_para_anexo(parcela),
            "conduccion": origen_longitud_tuberia or "valores por omisión",
        },
    }


def contexto_de_zona(parcela: Parcela, zona, reparto_zona: list) -> dict:
    """Lo mismo que `contexto()`, pero para UNA ZONA (un pozo, una bomba,
    su tubería) en vez de la parcela entera.

    Lo que es del TERRENO se comparte con las demás zonas, sin recalcular
    — decisión explícita, confirmada con el usuario: "el suelo es
    compartido para toda la parcela". Eso es clima, freático, suelo y
    lat/lng del centroide: exactamente lo que `contexto()` ya resuelve una
    vez y esta función no repite.

    Lo que es de la BOMBA se resuelve para ESTA zona:
    `reparto_zona` (ya filtrado, ver `reparto.reparto_por_cultivo(parcela,
    zona_numero=...)`), el área que riega, el método (el de mayor presión
    ENTRE SUS PROPIOS cultivos — cada zona puede tener un turno distinto),
    la fracción mojada (ponderada sobre sus propios cultivos) y la
    tubería/conducción (desde el pozo de ESTA zona, solo hasta sus propios
    mecates — `_longitud_conduccion_real(parcela, zona=zona)`).

    `brain.dimensionar_proyecto` no sabe que existen las zonas: se le llama
    una vez por cada una con el dict que esto devuelve, igual que antes se
    le llamaba una vez por parcela.
    """
    from app.calculos.reparto import fraccion_mojada_ponderada

    dominante_clave = reparto_zona[0].clave if reparto_zona else None
    dominante_etapas = reparto_zona[0].etapas if reparto_zona else None
    # La fecha del cultivo dominante si la trae propia; si no, la de la
    # PARCELA, que es la que heredan todos. Antes se quedaba en `None` cuando
    # el cultivo no tenía fecha propia, y una parcela con dos pozos perdía la
    # curva de Kc que con uno solo sí usaba.
    dominante_siembra = ((reparto_zona[0].fecha_siembra if reparto_zona else None)
                         or parcela.fecha_siembra)
    # Kc ponderado por SUPERFICIE dentro de esta zona — mismo criterio que
    # `reparto.kc_medio_ponderado`, sin importarlo aparte para no repetir
    # el filtro de `kc_medio is None`.
    con_kc = [c for c in reparto_zona if c.kc_medio is not None and c.area_ha > 0]
    area_kc = sum(c.area_ha for c in con_kc)
    kc = (sum(c.kc_medio * c.area_ha for c in con_kc) / area_kc) if area_kc else None

    clave_riego, hay_goteo = _metodo_de(reparto_zona)

    mojada = None
    origen_mojada = "sin_dato"
    if hay_goteo:
        mojada = fraccion_mojada_ponderada(
            reparto_zona,
            float(parcela.separacion_cintas_m) if parcela.separacion_cintas_m else None,
            float(parcela.ancho_mojado_m) if parcela.ancho_mojado_m else None,
        )
        origen_mojada = "medida" if mojada is not None else "sin_dato"
        if mojada is None:
            # Mismo respaldo que `contexto()`: suelo/marco de la PARCELA
            # (compartido), no de la zona.
            mojada, origen_mojada = _fraccion_mojada_con_origen(parcela)

    auxilio = 1.0
    if parcela.criterio_riego == "auxilio" and parcela.fraccion_auxilio:
        auxilio = float(parcela.fraccion_auxilio)
    fraccion = round(auxilio, 4)
    origen_fraccion = "auxilio" if auxilio < 1.0 else "reposicion_total"

    # Lo compartido de la parcela: clima/freático por el centroide, suelo,
    # separaciones — igual que `contexto()`.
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

    separacion_cintas_m, origen_separacion_cintas = separacion_con_origen(parcela, EJE_CINTAS)
    separacion_goteros_m, origen_separacion_goteros = separacion_con_origen(parcela, EJE_GOTEROS)

    # `parcela.longitud_tuberia_m` (medida a mano) NO se hereda con varias
    # zonas: con dos pozos sería ambiguo de cuál es esa medida, y cada zona
    # mide la suya de su propio tendido. Con UNA sola zona no hay ambigüedad
    # —es la tubería de la única bomba— y manda la medida a mano, igual que
    # en `contexto()`: sin esto, calcular por zonas una parcela de un pozo
    # daba otra CDT que calcularla entera.
    varias_zonas = bool(getattr(parcela, "zonas_extra", None))
    if parcela.longitud_tuberia_m is not None and not varias_zonas:
        longitud_tuberia_m = float(parcela.longitud_tuberia_m)
        origen_longitud_tuberia = "medido"
        longitud_hidraulica_m = longitud_tuberia_m
        origen_longitud_hidraulica = "medido"
    else:
        longitud_tuberia_m, origen_longitud_tuberia = _longitud_conduccion_real(
            parcela, zona=zona, solo_tuberia=True)
        longitud_hidraulica_m, origen_longitud_hidraulica = _longitud_hidraulica(parcela, zona=zona)

    area_ha = sum(c.area_ha for c in reparto_zona) if reparto_zona else None

    return {
        "lat": lat,
        "lng": lng,
        "area_ha": area_ha,
        "kc": kc,
        "tipo_riego": clave_riego,
        "municipio_id": parcela.municipio_id,
        "fecha_siembra": dominante_siembra,
        "temporada_siembra": _ventana_de(parcela),
        "etapas_cultivo": dominante_etapas,
        "reparto": reparto_zona,
        "fraccion_riego": fraccion,
        "origen_fraccion_riego": origen_fraccion,
        "fraccion_mojada": mojada,
        "origen_fraccion_mojada": origen_mojada,
        "fraccion_auxilio": auxilio,
        "separacion_cintas_m": separacion_cintas_m,
        "origen_separacion_cintas": origen_separacion_cintas,
        "separacion_goteros_m": separacion_goteros_m,
        "origen_separacion_goteros": origen_separacion_goteros,
        "ancho_mojado_m": (float(parcela.ancho_mojado_m)
                           if parcela.ancho_mojado_m else None),
        "longitud_tuberia_m": longitud_tuberia_m,
        "origen_longitud_tuberia": origen_longitud_tuberia,
        "longitud_hidraulica_m": longitud_hidraulica_m,
        "origen_longitud_hidraulica": origen_longitud_hidraulica,
        "diametro_tuberia_pulg": (float(parcela.diametro_tuberia_pulg)
                                  if parcela.diametro_tuberia_pulg else None),
        # Con varias zonas manda el tendido de ESTA zona sobre la lista de
        # la parcela: esa lista es una sola para todas las bombas y no dice
        # de cuál es cada codo. Con una zona, la precedencia de `contexto()`.
        "accesorios": ((accesorios_de_red(zona.red_conduccion)
                        or parcela.accesorios
                        or (parcela.accesorios_preset.accesorios
                            if parcela.accesorios_preset else None)
                        or None)
                       if varias_zonas else
                       (parcela.accesorios
                        or accesorios_de_red(zona.red_conduccion)
                        or (parcela.accesorios_preset.accesorios
                            if parcela.accesorios_preset else None)
                        or None)),
        "_origen": {
            "parcela_id": parcela.id,
            "zona_numero": zona.numero,
            "cultivo_dominante": dominante_clave,
            "criterio_riego": parcela.criterio_riego,
            "suelo": _suelo_para_anexo(parcela),
            "conduccion": origen_longitud_tuberia or "valores por omisión",
        },
    }


def _ventana_de(parcela):
    """La temporada de siembra de la parcela, si eligió una (y sigue activa
    en el catálogo). None = «no sé / todo el año», el peor caso."""
    t = getattr(parcela, "temporada_siembra", None)
    return t.ventana() if t is not None and t.activo else None


def calcular_escenario(escenario: str, *, municipio_id, lat, lng, kc, area_ha,
                       tipo_riego, fraccion_riego, fecha_siembra, etapas_cultivo,
                       de_parcela: dict, reparto, parcela_obj=None,
                       zona=None, ajustes: dict | None = None,
                       con_alternativa: bool = True) -> dict:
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

    def calcular(aspersion_alta: bool, aspersion_pesada: bool = False) -> dict:
        return dimensionar_proyecto(
            municipio_id=municipio_id, lat=lat, lng=lng, kc=kc, area_ha=area_ha,
            tipo_riego=tipo_riego, escenario=escenario,
            fraccion_riego=fraccion_riego, fecha_siembra=fecha_siembra,
            etapas_cultivo=etapas_cultivo,
            temporada_siembra=de_parcela.get("temporada_siembra"),
            longitud_tuberia_m=de_parcela.get("longitud_tuberia_m"),
            origen_longitud_tuberia=de_parcela.get("origen_longitud_tuberia"),
            longitud_hidraulica_m=de_parcela.get("longitud_hidraulica_m"),
            origen_longitud_hidraulica=de_parcela.get("origen_longitud_hidraulica"),
            fraccion_mojada=de_parcela.get("fraccion_mojada"),
            origen_fraccion_mojada=de_parcela.get("origen_fraccion_mojada"),
            suelo=(de_parcela.get("_origen") or {}).get("suelo"),
            diametro_tuberia_pulg=de_parcela.get("diametro_tuberia_pulg"),
            accesorios=de_parcela.get("accesorios"),
            separacion_cintas_m=de_parcela.get("separacion_cintas_m"),
            separacion_goteros_m=de_parcela.get("separacion_goteros_m"),
            reparto=reparto, parcela_obj=parcela_obj,
            # Solo para el TRAZADO: que el dibujo salga de esta zona y no de la
            # parcela entera. Ver `dimensionar_proyecto(zona=...)`.
            zona=zona,
            aspersion_alta=aspersion_alta,
            aspersion_pesada=aspersion_pesada,
            ajustes=ajustes,
        )

    # La forma de regar que eligió la zona ("Usar esta" en la tarjeta de la
    # alternativa). Sin zona, la de la parcela, que es la zona 1.
    elige = zona if zona is not None else parcela_obj
    alta = bool(getattr(elige, "aspersion_alta", False))
    # "Usar aspersores pesados" manda sobre la otra elección.
    pesada = bool(getattr(elige, "aspersion_pesada", False))
    resultado = calcular(alta and not pesada, pesada)
    if not con_alternativa:
        return resultado
    superficies = None
    try:
        if parcela_obj is not None:
            from app.calculos.trazado import _union_por_cultivo
            superficies = _union_por_cultivo(
                parcela_obj.id, getattr(zona, "numero", None),
                zona.celdas_sin_tuberia() if zona is not None else None)
        # A más presión con el aspersor de siempre: no mientras se usan los
        # pesados (sería la alternativa de otra forma de regar).
        resultado["alternativa_aspersion"] = (None if pesada else alternativa_aspersion(
            resultado, calcular, alta, escenario, area_ha, superficies))
    except Exception:
        # La alternativa es una sugerencia: si falla, la propuesta sigue.
        logger.exception("No se pudo calcular la alternativa de aspersión")
        resultado["alternativa_aspersion"] = None
    try:
        resultado["aspersores_pesados"] = aspersores_pesados(
            resultado, calcular, pesada, escenario, area_ha, superficies)
    except Exception:
        logger.exception("No se pudo calcular la opción de aspersores pesados")
        resultado["aspersores_pesados"] = None
    _avisar_en_el_mapa(resultado)
    return resultado


def _avisar_en_el_mapa(resultado: dict) -> None:
    """Cada aspersor del trazado lleva lo que dice la tarjeta, para que su
    globo hable de la alternativa solo cuando la hay — antes lo decía con
    un umbral fijo escrito en el mapa, la hubiera o no."""
    alt = resultado.get("alternativa_aspersion")
    emisores = (resultado.get("trazado") or {}).get("emisores") or {}
    for f in emisores.get("features") or []:
        props = f.get("properties") or {}
        if props.get("tipo") != "aspersor":
            continue
        props["usando_alta"] = bool(resultado.get("aspersion_alta"))
        if alt and not alt["usando_alta"]:
            props["alternativa_piezas"] = alt["otra"]["piezas"]


def _parte_aspersion(distribucion: dict | None) -> tuple[dict | None, float | None]:
    """La parte por aspersión de una distribución y su superficie (ha), sea
    de un solo método o mixta. `(None, None)` si no hay aspersión."""
    d = distribucion or {}
    if d.get("metodo") == "aspersion":
        return d, None
    parte = (d.get("partes") or {}).get("aspersion")
    return parte, (d.get("area_por_metodo_ha") or {}).get("aspersion")


def _nombre_aspersor(a: dict) -> str:
    """"Truper ASP-1BR" y no "Truper Aspersor agricola Truper ASP-1BR": la
    marca solo si el modelo no la trae ya (igual que el globo del mapa)."""
    marca, modelo = a.get("marca") or "", a.get("modelo") or ""
    return modelo if marca and marca.lower() in modelo.lower() else f"{marca} {modelo}".strip()


def resumen_aspersion(resultado: dict, area_ha: float | None) -> dict | None:
    """Lo que hace falta para comparar dos formas de regar con aspersión:
    cuántos aspersores, cuántos turnos, qué bomba y cuánto cuesta."""
    parte, area_asp = _parte_aspersion(resultado.get("distribucion"))
    if not parte or not parte.get("piezas"):
        return None
    area = area_asp or area_ha
    hidraulica = resultado.get("hidraulica") or {}
    propuesta = resultado.get("propuesta") or {}
    piezas = int(parte["piezas"])
    return {
        "piezas": piezas,
        "por_ha": round(piezas / float(area), 1) if area else None,
        "turnos": parte.get("sectores"),
        "por_turno": parte.get("aspersores_por_turno"),
        "marco_m": parte.get("marco_m"),
        "presion_emisor_m": (hidraulica.get("desglose_presion") or {}).get("emisor_m"),
        "cdt_m": hidraulica.get("cdt_calculada_m"),
        "caudal_m3h": hidraulica.get("caudal_diseno_m3h"),
        "potencia_fv_kwp": propuesta.get("potencia_fv_kwp"),
        "costo_total_mxn": propuesta.get("costo_total_mxn"),
        "hay_bomba": bool((propuesta.get("cumplen") or {}).get("bombas")),
        "modelos": [_nombre_aspersor(c) for c in parte.get("cumplen") or []],
    }


def motivos_alternativa(resumen: dict, parametros: dict) -> list[dict]:
    """Qué umbral de `calculos.parametro` se pasó. Sin el parámetro en la
    base, ese motivo no cuenta: no hay número escrito aquí que lo supla."""
    motivos = []
    for clave, campo, pasa in (
            ("alternativa_aspersion_turnos", "turnos", lambda v, u: v > u),
            ("alternativa_aspersion_por_turno", "por_turno", lambda v, u: v <= u),
            ("alternativa_aspersion_por_ha", "por_ha", lambda v, u: v > u)):
        umbral, valor = parametros.get(clave), resumen.get(campo)
        if umbral is not None and valor is not None and pasa(float(valor), float(umbral)):
            motivos.append({"motivo": campo, "valor": valor, "umbral": umbral})
    return motivos


def _agua_dentro(res: dict, superficies) -> float | None:
    from app.calculos.trazado import fraccion_mojada_dentro
    return fraccion_mojada_dentro(
        ((res.get("trazado") or {}).get("emisores") or {}).get("features") or [],
        superficies)


def _cabe_en_el_terreno(res_otra, otra, res_actual, actual, superficies, parametros) -> bool:
    """La otra forma de regar deja dentro de lo sembrado al menos
    `alternativa_aspersion_dentro_min` del agua que deja la actual. Anota
    las dos fracciones en los resúmenes. Sin parámetro o sin geometría, sí."""
    dentro, dentro_actual = _agua_dentro(res_otra, superficies), _agua_dentro(res_actual, superficies)
    otra["agua_dentro"], actual["agua_dentro"] = dentro, dentro_actual
    umbral = parametros.get("alternativa_aspersion_dentro_min")
    return not (umbral is not None and dentro is not None and dentro_actual
                and dentro / dentro_actual < float(umbral))


def aspersores_pesados(resultado: dict, calcular, pesada: bool, escenario: str,
                       area_ha: float | None, superficies: dict | None) -> dict | None:
    """"¿Quieres regar más fuerte?": el mismo cálculo con ASPERSORES PESADOS
    (cañones, `catalogo.tuberia.pesado`), para su apartado en el resultado.

    No es una recomendación sino una opción, así que no la disparan los
    umbrales de la otra alternativa. Pero tampoco se ofrece lo imposible o lo
    sobrado: solo si algún equipo del catálogo los mueve (hay bomba) y si
    caben en el terreno (`_cabe_en_el_terreno`: en una parcela chica su
    chorro moja sobre todo fuera, y sería sobredimensionar). Con los pesados
    ya elegidos, siempre se ofrece volver.
    """
    from app.calculos.parametros import cargar as cargar_parametros

    actual = resumen_aspersion(resultado, area_ha)
    if actual is None:
        return None
    if pesada:
        otra = resumen_aspersion(calcular(False, False), area_ha)
        return {"usando": True, "actual": actual, "otra": otra} if otra else None
    res_pesados = calcular(False, True)
    otra = resumen_aspersion(res_pesados, area_ha)
    if otra is None or not otra.get("hay_bomba"):
        return None
    if not _cabe_en_el_terreno(res_pesados, otra, resultado, actual, superficies,
                               cargar_parametros(escenario)):
        return None
    return {"usando": False, "actual": actual, "otra": otra}


def alternativa_aspersion(resultado: dict, calcular, alta: bool, escenario: str,
                          area_ha: float | None, superficies: dict | None = None) -> dict | None:
    """La otra forma de regar por aspersión, para la tarjeta del resultado.

    Con la de siempre: se ofrece a más presión solo si la zona pasa algún
    umbral (ver `motivos_alternativa`) Y la alternativa pide menos
    aspersores. Con la alternativa ya elegida: siempre se ofrece volver.
    `calcular(aspersion_alta)` es el MISMO cálculo con la otra forma — la
    bomba, los paneles y el costo salen de ahí, no de una regla de tres.
    """
    from app.calculos.parametros import cargar as cargar_parametros

    actual = resumen_aspersion(resultado, area_ha)
    if actual is None:
        return None
    parametros = cargar_parametros(escenario)
    motivos = [] if alta else motivos_alternativa(actual, parametros)
    if not alta and not motivos:
        return None
    resultado_otra = calcular(not alta)
    otra = resumen_aspersion(resultado_otra, area_ha)
    if otra is None or (not alta and otra["piezas"] >= actual["piezas"]):
        return None
    # ── Que el aspersor quepa en el terreno ──────────────────────────────
    #
    # Pedido: "para algo chico no debería siquiera recomendarlo, estamos
    # sobredimensionando". En una parcela chica el círculo de un aspersor
    # grande moja sobre todo FUERA del cultivo. Se mide (no se adivina por
    # hectáreas) contra la forma de siempre —los aspersores chicos también
    # mojan algo fuera en los bordes— y, si la alternativa deja dentro menos
    # de `alternativa_aspersion_dentro_min` de lo que deja la actual, no se
    # ofrece. Sin el parámetro en la base, no se filtra.
    if not alta and not _cabe_en_el_terreno(resultado_otra, otra, resultado, actual,
                                            superficies, parametros):
        return None
    return {"usando_alta": alta, "motivos": motivos, "actual": actual, "otra": otra}
