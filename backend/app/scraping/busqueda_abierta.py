"""Descubrimiento de productos NUEVOS por especificación, en la web abierta.

Distinto de `tiendas.py`: aquello verifica tiendas conocidas para un
producto que YA está en el catálogo. Esto busca en TODA la web (vía ddgs —
DuckDuckGo sin API de pago ni servicio propio, ver requirements.txt) algo
que ni siquiera se sabe si existe todavía en el catálogo — una bomba, panel
o controlador que nadie había registrado.

Lo que devuelve no se mete directo al catálogo real (Bomba/PanelSolar/
Controlador): esos datos alimentan el motor de dimensionamiento, así que
una especificación mal leída de una página ajena ahí sería un sistema de
riego real mal dimensionado, no un dato de catálogo equivocado. Se guarda
como `ProductoCandidato` (app/catalogo/models.py), en 'pendiente' hasta
que alguien lo revise — ver `descubrir_productos_candidatos` en
app/tasks.py, que es quien usa este módulo.

Mismas reglas de `cliente.py` que ya respeta `tiendas.py`: robots.txt
manda, pausa entre peticiones, sin evadir bloqueos.
"""
from __future__ import annotations

import logging
import re

logger = logging.getLogger(__name__)

# Categorías amplias y no combinaciones exactas de specs: el motor de
# dimensionamiento (app/calculos) resuelve contra un RANGO continuo de
# potencia/carga por proyecto, no contra un catálogo de tallas fijas — no
# existe "la" especificación a buscar. Se busca por categoría + el rango de
# potencias que de verdad aparece en el catálogo actual (ver
# docs/estudios/catalogo-componentes-solares/README.md), dejando que
# `clasificar_ubicacion` y la revisión humana hagan el resto.
CONSULTAS_POR_TIPO = {
    "bomba": [
        "bomba solar sumergible pozo riego",
        "bomba agua solar DC brushless 1 HP 2 HP",
        "bomba solar superficie riego agrícola",
        "bomba solar sumergible ficha técnica pdf",
    ],
    "panel_solar": [
        "panel solar monocristalino 450W 550W",
        "panel solar fotovoltaico venta",
        "panel solar monocristalino datasheet ficha técnica pdf",
    ],
    "controlador": [
        "controlador MPPT bomba solar",
        "variador de frecuencia VFD solar bomba",
        "inversor solar para bomba de agua",
        "controlador MPPT bomba solar datasheet ficha técnica pdf",
    ],
    # 'tuberia' cubre tubería, manguera y cinta de goteo — es un solo
    # modelo en el catálogo (Tuberia, distinguido por `material`), no
    # tres tipos de producto separados. Ver catalogo/models.py.
    "tuberia": [
        "tubería PVC riego agrícola",
        "manguera riego agrícola",
        "cinta de goteo riego agrícola",
        "poliducto riego agrícola",
    ],
    # 'estructura' es donde va montado el arreglo de paneles —
    # `calculos/tuberia.py::estructura()` ya calcula cuánto hace falta
    # desde la geometría real del panel, pero el catálogo casi no tiene
    # perfiles con precio (ver el comentario grande en tasks.py sobre por
    # qué este tipo NO pasa por la cola de revisión de candidatos). Las
    # consultas apuntan a lo que de verdad se consigue en la península —
    # perfil de ferretería/herrería, no rieles solares de marca — y no a
    # "riel de montaje solar", que casi nadie vende aquí.
    "estructura": [
        "PTR perfil tubular precio Mérida Yucatán",
        "ángulo de acero estructural precio por tramo",
        "perfil metálico acero precio ferretería Yucatán",
        "canal estructural acero precio Mérida",
    ],
}

# Cuántos candidatos como mucho se procesan por tipo en una corrida — no
# por ahorrar, sino porque cada uno implica bajar la página completa
# (`obtener_html`, con su propia pausa/robots.txt) y el servidor donde
# corre esto anda justo de CPU (2 vCPU medidos en el droplet real). Una
# corrida mensual no necesita barrer la web entera de una sentada.
#
# Subido de 15 a 30 al sumar más motores de búsqueda (`motores.py`) y
# consultas por marca conocida — antes 15 topaba casi siempre solo con lo
# que DuckDuckGo por sí solo devolvía; con varios motores combinados hay
# más candidatos reales que vale la pena procesar por corrida. El techo
# real de peticiones lo pone el backoff adaptativo de cada motor
# (`MotorBusquedaEstado`), no este número.
LIMITE_POR_TIPO = 30

# ── Ubicación ────────────────────────────────────────────────────────────
#
# Ninguna de las dos listas es un hecho verificado — son señas de texto.
# El candidato de todas formas queda 'pendiente' de revisión humana; esto
# solo ordena qué mirar primero.
_ESTADOS_PENINSULA = (
    "yucatán", "yucatan", "mérida", "merida", "campeche", "quintana roo",
    "cancún", "cancun", "chetumal", "valladolid, yuc", "progreso, yuc",
)
_FRASES_ENVIO_AMPLIO = (
    "envío a toda la república", "envio a toda la republica",
    "envíos a todo méxico", "envios a todo mexico",
    "cobertura nacional", "paquetería a nivel nacional",
    "paqueteria a nivel nacional", "zona rural", "zonas rurales",
    "área rural", "areas rurales", "envío a todo el país",
    "envio a todo el pais",
)


def clasificar_ubicacion(html: str | None, url: str) -> tuple[bool, bool, str | None]:
    """(en_peninsula, envia_zona_rural, señas) a partir del texto de la
    página y del dominio. Ninguna certeza — ver el docstring del módulo."""
    if not html:
        return False, False, None
    bajo = html.lower()
    señas: list[str] = []

    en_peninsula = any(estado in bajo for estado in _ESTADOS_PENINSULA)
    if en_peninsula:
        señas.append("menciona un estado de la Península en la página")

    envia_rural = any(frase in bajo for frase in _FRASES_ENVIO_AMPLIO)
    if envia_rural:
        señas.append("declara envíos amplios/zona rural")

    dominio = re.sub(r"^https?://(www\.)?", "", url).split("/")[0]
    if any(estado.split(",")[0] in dominio for estado in _ESTADOS_PENINSULA):
        en_peninsula = True
        señas.append(f"dominio sugiere la Península ({dominio})")

    return en_peninsula, envia_rural, ("; ".join(señas) if señas else None)


def _marca_modelo_de(titulo: str) -> tuple[str | None, str | None]:
    """Mejor esfuerzo, NO autoritativo — quien revisa el candidato es quien
    de verdad decide marca/modelo. Toma la primera palabra como marca
    (mayúsculas suelen serlo en un título de ficha) y el resto como
    modelo/descripción; falla hacia (None, título completo)."""
    palabras = (titulo or "").split()
    if not palabras:
        return None, None
    primera = palabras[0]
    if primera.isupper() and len(primera) > 2:
        return primera, " ".join(palabras[1:]) or None
    return None, titulo or None


_MODELOS_POR_TIPO = None  # se resuelve perezoso, import tardío evita el ciclo


def _marcas_conocidas(tipo_producto: str | None) -> list[str]:
    """Marcas ya en el catálogo real para este tipo de producto — la
    referencia contra la que se contrasta lo adivinado de un título de
    búsqueda. Import tardío (mismo motivo que el resto del módulo): evita
    el ciclo si algo importara `busqueda_abierta` a nivel de módulo."""
    global _MODELOS_POR_TIPO
    if not tipo_producto:
        return []
    if _MODELOS_POR_TIPO is None:
        from app.catalogo.models import Bomba, Controlador, PanelSolar, Tuberia
        _MODELOS_POR_TIPO = {
            "bomba": Bomba, "panel_solar": PanelSolar,
            "controlador": Controlador, "tuberia": Tuberia,
            # Mismo modelo que 'tuberia' (Tuberia, distinguido por
            # `material`), no una tabla aparte. La lista de marcas sale
            # de TODO Tuberia y no solo de `material='estructura'` —
            # aceptable: solo decide si una marca "suena" conocida, no
            # el resultado final.
            "estructura": Tuberia,
        }
    Modelo = _MODELOS_POR_TIPO.get(tipo_producto)
    if Modelo is None:
        return []
    filas = Modelo.query.with_entities(Modelo.marca).distinct().all()
    return sorted({m for (m,) in filas if m})


def _marca_confiable(marca_adivinada: str | None, tipo_producto: str | None) -> bool:
    """¿La marca que se adivinó del título coincide (con margen de error de
    tipeo/mayúsculas) con una marca que YA existe en el catálogo real?

    Sin este contraste, la heurística de `_marca_modelo_de` —primera
    palabra en mayúsculas del SNIPPET de búsqueda, que muchas veces es el
    nombre de la CATEGORÍA y no del producto— dejaba candidatos con
    marca/modelo sin sentido: reportado tal cual, "productos mal llenados
    que dicen un nombre como paneles merida solar, eso no tiene sentido".
    Mejor vacío y honesto que un dato que parece correcto y no lo es.
    """
    if not marca_adivinada:
        return False
    import difflib
    conocidas = _marcas_conocidas(tipo_producto)
    return bool(difflib.get_close_matches(marca_adivinada, conocidas, n=1, cutoff=0.8))


def buscar_ficha_tecnica(marca: str | None, modelo: str | None,
                         tipo_producto: str | None = None) -> dict | None:
    """Busca el PDF de ficha técnica de un producto YA existente en el
    catálogo, sin importar de qué sitio salga — el fabricante, un
    distribuidor, un foro que la re-subió, lo que sea. No es DESCUBRIR un
    producto nuevo (`buscar_candidatos`): es completar un dato que falta
    de uno que ya se sabe que existe.

    Devuelve `{"url": ..., "specs": {...}}` (specs puede venir vacío) o
    `None` si no se encontró nada. Si `tipo_producto` se pasa, ADEMÁS
    intenta leer la ficha encontrada (PDF o página) y sacarle las specs
    que de verdad usa el motor de dimensionamiento — no basta con
    encontrar el link, el punto de buscar una ficha es lo que dice
    adentro.
    """
    if not modelo:
        return None
    from app.scraping.motores import buscar_multi_motor
    from app.scraping.tiendas import EXCLUIDAS

    consulta = f"{marca or ''} {modelo} ficha técnica pdf".strip()
    resultados = buscar_multi_motor(consulta, max_resultados_por_motor=6)

    candidatas = [
        r.get("href") for r in resultados
        if r.get("href") and not any(excl in r["href"] for excl in EXCLUIDAS)
    ]
    if not candidatas:
        return None
    # Un enlace que termina en .pdf es la seña más fuerte que hay de que
    # ES la ficha y no una página HABLANDO de ella — se prioriza sobre
    # cualquier otro resultado.
    url = next((u for u in candidatas if u.lower().endswith(".pdf")), candidatas[0])

    specs: dict = {}
    if tipo_producto:
        specs = _leer_specs_de(url, tipo_producto)
    return {"url": url, "specs": specs}


def _leer_specs_de(url: str, tipo_producto: str) -> dict:
    """Descarga `url` (PDF o página normal, según cómo responda) y le saca
    las specs de `tipo_producto`. Nunca lanza — sin texto legible, specs
    vacías, y quien llama sigue teniendo la URL de todas formas."""
    from app.scraping.extraccion_specs import extraer_specs

    try:
        if url.lower().endswith(".pdf"):
            from app.scraping.cliente import obtener_bytes
            from app.tasks import _texto_de_pdf  # import tardío: evita el ciclo tasks→busqueda_abierta→tasks
            crudo, error = obtener_bytes(url)
            texto = _texto_de_pdf(crudo) if crudo is not None else None
            if texto is None:
                logger.info("Ficha técnica sin texto legible (%s): %s", error, url)
                return {}
        else:
            from app.scraping.cliente import obtener_html
            html, error = obtener_html(url)
            if not html:
                logger.info("Ficha técnica no accesible (%s): %s", error, url)
                return {}
            texto = _texto_visible(html)
        return extraer_specs(texto, tipo_producto)
    except Exception as exc:  # noqa: BLE001 — mejor sin specs que romper la corrida
        logger.warning("No se pudieron leer specs de %s: %s", url, exc)
        return {}


def buscar_candidatos(tipo_producto: str) -> list[dict]:
    """Busca en la web abierta candidatos NUEVOS para `tipo_producto`.

    Devuelve una lista de dicts listos para `ProductoCandidato` (sin
    guardar nada — quien llama decide el upsert, ver app/tasks.py). Cada
    resultado se visita UNA vez (bajar la página, sacar precio y
    ubicación); resultados repetidos entre consultas de la misma corrida
    se descartan por URL.
    """
    consultas = list(CONSULTAS_POR_TIPO.get(tipo_producto, []))
    if not consultas:
        return []
    # Una consulta más por cada marca YA en el catálogo real — el mismo
    # producto de una marca conocida, en una tienda que las 3-4 consultas
    # genéricas de categoría no necesariamente encuentran. Sirve además de
    # semilla para el cruce candidato↔catálogo: encontrar más tiendas de
    # una marca que YA se sabe que vendemos.
    consultas.extend(
        f"{marca} {tipo_producto.replace('_', ' ')} riego solar precio"
        for marca in _marcas_conocidas(tipo_producto)
    )

    vistos: set[str] = set()
    candidatos: list[dict] = []
    # Links a "otros productos" que fueron apareciendo en las páginas ya
    # visitadas — se procesan DESPUÉS de agotar las consultas de texto, no
    # gastan cupo de ningún motor (ver `_expandir_por_relacionados`).
    relacionados: list[str] = []

    for consulta in consultas:
        if len(candidatos) >= LIMITE_POR_TIPO:
            break
        for candidato in _buscar_y_procesar(
            consulta, vistos, tipo_producto=tipo_producto, relacionados_out=relacionados,
        ):
            candidatos.append(candidato)
            if len(candidatos) >= LIMITE_POR_TIPO:
                break

    candidatos.extend(_expandir_por_relacionados(relacionados, tipo_producto, vistos))
    return candidatos


def _texto_visible(html: str) -> str:
    """HTML → solo el texto que un lector vería — sin esto, un `<td>Carga
    máxima</td><td>60 m</td>` no es "Carga máxima ... 60 m" para el regex
    de extraer_specs (la ventana entre etiqueta y valor se llena de
    marcado, no de las pocas palabras que de verdad las separan en
    pantalla)."""
    from bs4 import BeautifulSoup
    try:
        return BeautifulSoup(html, "lxml").get_text(separator=" ")
    except Exception:  # noqa: BLE001 — HTML raro: sin texto, no sin candidato
        return ""


# Cuánto texto queda a cada lado del modelo confirmado — bastante para una
# tabla de specs completa, poco para cruzar a la ficha de OTRO producto en
# una página de catálogo con varios.
_VENTANA_MODELO = 1500


def _texto_cerca_de(texto: str, modelo: str | None) -> str | None:
    """El trozo de `texto` alrededor de donde aparece `modelo` — o `None`
    si no aparece.

    Existe por un fallo real, comprobado en vivo: una página de CATÁLOGO
    (varios productos, no una ficha) traía el título correcto arriba pero
    ningún dato del producto buscado en el cuerpo — y `extraer_specs`
    sobre la página ENTERA se quedó con la potencia de OTRO panel que sí
    aparecía más abajo (550 W del buscado, 460 W de uno ajeno — se
    reportó "550W" en el título y "460W" en la especificación leída,
    contradicción que delató el error). Sin encontrar el modelo cerca, no
    hay manera de saber si un número pertenece al producto correcto —
    mismo criterio que `confirma_modelo` en tiendas.py: sin confirmar el
    modelo, no se confía en la página.

    Separadores flexibles ("UL-550M-144" también calza con "UL 550M
    144" o "UL550M144"): los guiones de un modelo casi nunca sobreviven
    igual entre el catálogo y la página de la tienda.
    """
    if not modelo or not modelo.strip():
        return None

    def _buscar(cadena: str):
        # Se arma por partes (split + escape + join) y no con un `re.sub`
        # sobre el propio patrón ya escapado: los backslashes de
        # `re.escape` chocan con la sintaxis de reemplazo de `re.sub`
        # (\s no es un escape válido ahí). Separar por espacios/guiones y
        # volver a unir con un separador flexible evita ese lío.
        fragmentos = [re.escape(f) for f in re.split(r"[\s\-]+", cadena.strip()) if f]
        if not fragmentos:
            return None
        return re.search(r"[\s\-]*".join(fragmentos), texto, re.I)

    m = _buscar(modelo)
    if not m:
        # La frase completa casi nunca calza tal cual cuando `modelo` es
        # un título entero adivinado ("Panel solar X 450W Monocristalino
        # alta eficiencia"), no el código real del fabricante — se
        # intenta con el TOKEN más largo que tenga pinta de código de
        # modelo (mezcla letras y dígitos, como "UL-550M-144"), que es lo
        # que de verdad se repite en la página del producto.
        candidatos_token = sorted(
            (t for t in re.split(r"\s+", modelo) if re.search(r"[a-zA-Z]", t) and re.search(r"\d", t)),
            key=len, reverse=True,
        )
        for token in candidatos_token:
            m = _buscar(token)
            if m:
                break
    if not m:
        return None
    inicio = max(0, m.start() - _VENTANA_MODELO)
    fin = min(len(texto), m.end() + _VENTANA_MODELO)
    return texto[inicio:fin]


def _procesar_pagina(url: str, titulo: str, consulta_etiqueta: str,
                     tipo_producto: str | None = None, modelo_objetivo: str | None = None,
                     relacionados_out: list[str] | None = None) -> dict | None:
    """Una URL → un candidato listo, o `None` si se descarta.

    Extraída de lo que antes era el cuerpo del bucle de `_buscar_y_procesar`
    — se necesitaba la misma lógica exacta (puntaje, specs, marca/modelo
    confiable, precio por metro de tubería) para procesar una URL que NO
    viene de una consulta de texto, sino de los "productos relacionados"
    de una ficha ya visitada (`enlaces_relacionados`, ver
    `_expandir_por_relacionados`) — dos fuentes de URLs, un solo camino de
    extracción, para que un arreglo en uno no se desincronice del otro.

    `relacionados_out`: si se pasa una lista, cada link "relacionado" que
    se encuentre en la página (cuando SÍ resultó ser una ficha de
    producto) se agrega ahí, para que quien llama decida si los sigue.
    """
    from app.scraping.cliente import obtener_html
    from app.scraping.extraccion_specs import _precio_es_por_metro, extraer_specs
    from app.scraping.extractor import (
        enlaces_relacionados, extraer_precio, nombre_marca_desde_jsonld,
        parece_perfil_metalico_con_precio, puntaje_pagina_producto,
    )

    es_pdf = url.lower().split("?")[0].endswith(".pdf")
    marca, modelo = _marca_modelo_de(titulo)
    marca_de_jsonld = False

    if es_pdf:
        # Ficha técnica en PDF — mismas consultas nuevas de
        # CONSULTAS_POR_TIPO ("... ficha técnica pdf"). Se lee como
        # `buscar_ficha_tecnica` ya hace para productos que YA están
        # en el catálogo: bytes, no HTML (`obtener_html` sobre un PDF
        # no da texto legible). No hay precio que extraer de una
        # ficha —eso no es lo que se le pide— así que `precio` queda
        # en None a propósito, y `clasificar_ubicacion` casi nunca va
        # a encontrar nada tampoco: la ficha de un fabricante no dice
        # a qué región envía una tienda cualquiera.
        from app.scraping.cliente import obtener_bytes
        from app.tasks import _texto_de_pdf  # import tardío: evita el ciclo tasks→busqueda_abierta→tasks
        crudo, error = obtener_bytes(url)
        texto = _texto_de_pdf(crudo) if crudo is not None else None
        if not texto:
            logger.info("Candidato descartado (PDF sin texto legible, %s): %s", error, url)
            return None
        precio = None
        en_peninsula, envia_rural, señas = False, False, None
        specs = {}
        if tipo_producto:
            # Sin ventana alrededor del modelo: una ficha técnica es
            # de UN producto, no un catálogo con varios — el riesgo
            # que `_texto_cerca_de` evita (mezclar specs de otro
            # producto de la misma página) no aplica aquí.
            specs = extraer_specs(texto, tipo_producto)
    else:
        html, error = obtener_html(url)
        if not html:
            logger.info("Candidato descartado (%s): %s", error, url)
            return None

        precio, _metodo = extraer_precio(html)
        en_peninsula, envia_rural, señas = clasificar_ubicacion(html, url)

        # Antes bastaba con CUALQUIER precio extraído para saltarse por
        # completo el chequeo de si la página se declara Product — así
        # colaba una página de categoría con un precio suelto (el del
        # primer resultado listado, o un precio de otro producto de la
        # misma página) como si fuera la ficha de un producto concreto.
        # Reportado tal cual: "algunos ponen un link pero es simplemente
        # la página y dice que es posible que exista un producto, eso no
        # tiene sentido al abrir" — y también "el link manda a la home o
        # landing, no al producto específico".
        #
        # Ahora se combinan tres señales (`puntaje_pagina_producto`:
        # JSON-LD/og:type, botón de compra, forma de la URL) en vez de
        # una sola exigencia binaria — una tienda chica sin JSON-LD
        # pero con precio Y botón de compra Y URL de ficha sigue
        # entrando; una página de categoría con un precio suelto y
        # ninguna otra seña, ya no.
        puntaje = puntaje_pagina_producto(html, url)
        pasa_filtro_normal = puntaje >= 2 or (precio is not None and puntaje >= 1)

        # ── Vía alterna, SOLO para estructura ────────────────────────
        #
        # El perfil metálico de una parcela se compra en una ferretería
        # de barrio, un grupo de compraventa o un hilo de foro — ninguno
        # se declara `Product` ni trae botón de "agregar al carrito", así
        # que el filtro normal los descarta siempre. Aquí basta con que
        # el texto traiga, a la vez, un precio, un término de perfil
        # metálico y una unidad de largo — ver el porqué en
        # `extractor.py::parece_perfil_metalico_con_precio`.
        vino_por_via_alterna = False
        if not pasa_filtro_normal and tipo_producto == "estructura":
            if parece_perfil_metalico_con_precio(_texto_visible(html), precio):
                vino_por_via_alterna = True
            else:
                logger.info("Candidato de estructura descartado (sin precio+perfil+largo): %s", url)
                return None
        elif not pasa_filtro_normal:
            logger.info("Candidato descartado (puntaje %s, no parece ficha de un producto): %s",
                        puntaje, url)
            return None

        if relacionados_out is not None:
            # Pistas gratis de otros productos que esta misma tienda
            # vende — no gastan cupo de ningún motor de búsqueda. Solo
            # cuando la página SÍ resultó ser la ficha de un producto:
            # una página de categoría rechazada arriba no tiene "otros
            # productos", tiene el listado entero.
            relacionados_out.extend(enlaces_relacionados(html, url))

        if puntaje >= 2:
            # La página se declara Product: preferir lo que la propia
            # tienda estructuró (`Product.name`/`brand.name`) sobre la
            # heurística de "primera palabra en mayúsculas del título
            # de búsqueda", que confunde categoría con marca.
            from bs4 import BeautifulSoup
            marca_jsonld, nombre_jsonld = nombre_marca_desde_jsonld(BeautifulSoup(html, "lxml"))
            if marca_jsonld:
                marca, marca_de_jsonld = marca_jsonld, True
            if nombre_jsonld:
                modelo = nombre_jsonld

        specs = {}
        cerca = None
        if tipo_producto:
            texto_pagina = _texto_visible(html)
            if puntaje >= 2 or vino_por_via_alterna:
                # La página se declara Product Y trae otra seña más
                # (botón de compra o URL de ficha): es la ficha de UN
                # solo producto, sin la ambigüedad de una página de
                # catálogo con varios — el riesgo que `_texto_cerca_de`
                # existe para evitar no aplica aquí, así que se lee la
                # página completa en vez de solo la ventana de ±1500
                # caracteres alrededor del modelo. Recupera specs que
                # antes se perdían por estar más lejos en la página.
                #
                # `vino_por_via_alterna` entra por el mismo camino:
                # `parece_perfil_metalico_con_precio` ya exigió precio +
                # término de perfil + unidad de largo juntos, que es
                # tanta certeza sobre "esta página es de ESTE perfil"
                # como el marcado `Product` de cualquier otra.
                specs = extraer_specs(texto_pagina, tipo_producto)
            else:
                # Ancla: el modelo EXACTO si se conoce de antemano, si
                # no el adivinado del título. Sin encontrarlo cerca en
                # el cuerpo de la página, no se extrae nada — ver el
                # docstring de `_texto_cerca_de` sobre por qué (página
                # de catálogo con varios productos, no la ficha de
                # este).
                cerca = _texto_cerca_de(texto_pagina, modelo_objetivo or modelo)
                if cerca:
                    specs = extraer_specs(cerca, tipo_producto)

        # `catalogo.tuberia.precio_mxn` es el TRAMO/ROLLO completo, no
        # el metro — pero una tienda de manguera/riego casi siempre
        # publica su precio por metro. Metido tal cual en `precio_mxn`
        # desinflaría el precio del catálogo por el largo del rollo
        # (con frecuencia 50-100×). Se detecta y se manda como
        # sugerencia aparte, no como el precio del enlace — ver
        # _precio_es_por_metro.
        # Mismo caso en 'estructura': una ferretería vende perfil por
        # metro casi siempre ("$45/m"), y `Tuberia.precio_mxn` significa
        # lo mismo para las dos: el TRAMO completo.
        if tipo_producto in ("tuberia", "estructura") and _precio_es_por_metro(_texto_visible(html), precio):
            specs = {**specs, "precio_referencia_por_metro_mxn": precio}
            tramo = specs.get("longitud_tramo_m")
            if tramo:
                # Con las dos piezas (precio/m Y largo del rollo) sí
                # se puede dar un estimado del tramo completo — se
                # calcula aquí para no dejarle la multiplicación al
                # técnico, pero SIGUE siendo un estimado (el rollo
                # real que vende la tienda podría no ser exactamente
                # de este largo): se marca aparte para que se vea
                # como cálculo, no como el precio que la página
                # mostró tal cual.
                specs["precio_calculado_de_por_metro"] = True
                precio = round(precio * float(tramo), 2)
            else:
                precio = None

    # Dato estructurado que la propia tienda publica (JSON-LD, solo en
    # el camino no-PDF): se confía tal cual, aunque sea una marca que
    # el catálogo todavía no conoce — de eso se trata descubrir un
    # producto nuevo. Lo que NO se confía a ciegas es la heurística de
    # "primera palabra en mayúsculas del título de búsqueda" (usada
    # siempre en PDFs, y en HTML cuando la página no trae JSON-LD)
    # cuando no coincide con ninguna marca ya conocida del catálogo —
    # mejor vacío y honesto que "paneles merida solar".
    if marca and not marca_de_jsonld and not _marca_confiable(marca, tipo_producto):
        marca, modelo = None, titulo or None

    return {
        "marca": marca,
        "modelo": modelo,
        "titulo_pagina": titulo[:300] or None,
        "specs_detectadas": specs or None,
        "tienda": re.sub(r"^https?://(www\.)?", "", url).split("/")[0],
        "url": url,
        "precio_mxn": precio,
        "en_peninsula": en_peninsula,
        "envia_zona_rural": envia_rural,
        "señas_ubicacion": señas,
        "consulta_busqueda": consulta_etiqueta,
    }


def _buscar_y_procesar(consulta: str, vistos: set[str],
                       max_resultados: int = 8, tipo_producto: str | None = None,
                       modelo_objetivo: str | None = None,
                       relacionados_out: list[str] | None = None) -> list[dict]:
    """Una consulta → candidatos listos (visita cada URL nueva, saca precio,
    ubicación y specs vía `_procesar_pagina`). Compartido por
    `buscar_candidatos` (categoría amplia) y `buscar_mas_tiendas` (una
    consulta dirigida a un producto puntual) para no duplicar el
    filtrado/extracción entre las dos.

    `modelo_objetivo`: el modelo EXACTO del catálogo a buscar en la página
    (lo pasa `buscar_mas_tiendas`, que sí lo conoce de antemano). Sin él,
    se usa el modelo que se adivine del título del resultado — peor
    ancla, pero es lo único que hay cuando ni siquiera se sabe si el
    producto existe en el catálogo (`buscar_candidatos`)."""
    from app.scraping.motores import buscar_multi_motor
    from app.scraping.tiendas import EXCLUIDAS

    # `buscar_multi_motor` ya combina DuckDuckGo con los motores que estén
    # configurados (SearXNG/Brave/Google CSE) y aplica el backoff
    # adaptativo por su cuenta — un fallo de un motor no tumba la
    # consulta entera, solo ese motor se queda sin aportar esta vez.
    resultados = buscar_multi_motor(consulta, max_resultados_por_motor=max_resultados)

    candidatos = []
    for r in resultados:
        url = r.get("href")
        titulo = r.get("title") or ""
        if not url or url in vistos:
            continue
        vistos.add(url)

        # Mismas exclusiones que `tiendas.py`: no es una lista que solo
        # aplique a la búsqueda dirigida — Amazon bloquea scraping y
        # evadirlo va contra sus términos sin importar por qué camino se
        # llegó a su URL. Contra la URL completa y no solo el dominio:
        # alguna clave de EXCLUIDAS lleva ruta ("enertik.com/mx").
        if any(excl in url for excl in EXCLUIDAS):
            continue

        candidato = _procesar_pagina(
            url, titulo, consulta, tipo_producto=tipo_producto,
            modelo_objetivo=modelo_objetivo, relacionados_out=relacionados_out,
        )
        if candidato:
            candidatos.append(candidato)
    return candidatos


def _expandir_por_relacionados(
    urls: list[str], tipo_producto: str | None, vistos: set[str],
    tope: int = 20, profundidad: int = 2,
) -> list[dict]:
    """Sigue los links "productos relacionados" que fueron apareciendo
    durante la búsqueda, y los procesa igual que un resultado de búsqueda
    normal — son pistas GRATIS (no gastan cupo de ningún motor), de
    productos que una tienda real vende junto al que ya se encontró.

    Iterativo, no recursivo: cada nivel de profundidad procesa la lista de
    URLs que dejó el nivel anterior (los relacionados de los relacionados),
    hasta `profundidad` niveles o hasta `tope` candidatos nuevos, lo que
    llegue primero — un producto real no tiene una cadena infinita de
    "relacionados" distintos, así que el tope casi siempre corta antes de
    llegar a la profundidad máxima.
    """
    from app.scraping.tiendas import EXCLUIDAS

    encontrados: list[dict] = []
    cola = list(dict.fromkeys(urls))  # dedup preservando orden

    for _nivel in range(profundidad):
        if not cola or len(encontrados) >= tope:
            break
        siguiente_cola: list[str] = []
        for url in cola:
            if len(encontrados) >= tope:
                break
            if url in vistos or any(excl in url for excl in EXCLUIDAS):
                continue
            vistos.add(url)
            relacionados_de_este: list[str] = []
            candidato = _procesar_pagina(
                url, "", "recomendado desde una ficha visitada",
                tipo_producto=tipo_producto, relacionados_out=relacionados_de_este,
            )
            if candidato:
                encontrados.append(candidato)
                siguiente_cola.extend(relacionados_de_este)
        cola = siguiente_cola

    return encontrados


# Cuántas tiendas nuevas como mucho se buscan por producto — mismo motivo
# que LIMITE_POR_TIPO: cada una implica bajar páginas completas y el
# servidor anda justo de CPU.
LIMITE_TIENDAS_POR_PRODUCTO = 3


def buscar_mas_tiendas(marca: str | None, modelo: str | None,
                       tipo_producto: str | None = None) -> list[dict]:
    """Busca, en la web ABIERTA (no solo `tiendas.py::TIENDAS`), más
    tiendas para un producto que YA está en el catálogo — a diferencia de
    `buscar_candidatos` (categoría amplia, puede o no tocar un producto
    conocido), esta busca DIRIGIDO por su marca+modelo exacto.

    Complementa a `buscar_tiendas_catalogo` (que ya hace esto, pero solo
    contra la lista fija de tiendas conocidas): esta cubre cualquier
    tienda que ese buscador dirigido no tiene motivo para conocer.

    `tipo_producto`, si se pasa, también intenta leer specs del producto
    en cada página nueva — útil para completar datos que le faltaban al
    producto real, no solo para encontrarle una tienda más.
    """
    if not modelo:
        return []

    consulta = f"{marca or ''} {modelo} comprar precio México".strip()
    vistos: set[str] = set()
    return _buscar_y_procesar(
        consulta, vistos,
        max_resultados=LIMITE_TIENDAS_POR_PRODUCTO * 2, tipo_producto=tipo_producto,
    )[:LIMITE_TIENDAS_POR_PRODUCTO]
