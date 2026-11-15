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


class Bitacora:
    """Qué está haciendo la búsqueda ahora mismo, y por qué descartó cada
    página que descartó.

    Existe porque "No se encontraron tiendas nuevas esta vez" no es una
    respuesta: no dice si los buscadores no contestaron, si todo lo que
    salió era Amazon (que está excluida a propósito), si las páginas eran
    listados de categoría en vez de fichas, o si simplemente ya conocíamos
    todas. Son cuatro problemas distintos y cada uno se arregla de una
    manera distinta — y sin saber cuál es, quien mira la pantalla no puede
    hacer nada más que volver a pulsar el botón.

    Dos trabajos, y van juntos a propósito: el paso a paso EN VIVO
    (`avisar`, que la ruta engancha al bus de eventos) y el recuento del
    final (`motivos`). El primero se olvida en cuanto pasa; el segundo es
    lo que queda para explicar el resultado.

    No se pasa `avisar` en las llamadas del bot nocturno: ahí no hay nadie
    mirando, y una bitácora sin oyente cuesta lo mismo que no tenerla.
    """

    # Cada motivo con su explicación y, cuando la hay, qué hacer al
    # respecto. El texto vive AQUÍ y no en el frontend por el mismo
    # criterio que el resto del proyecto: quien conoce la causa es quien
    # la detecta.
    EXPLICA = {
        "sin_resultados": (
            "Los buscadores no devolvieron ni un resultado para esa consulta.",
            "Suele ser una marca y un modelo demasiado específicos, o el motor "
            "contestando con cupo agotado. Prueba a dejar solo el modelo, "
            "sin la marca, en la ficha del producto."),
        "excluida": (
            "{n} resultado(s) eran de tiendas excluidas a propósito "
            "(Amazon y similares bloquean el scraping).",
            "No es un fallo: esas tiendas se saltan por sus términos de "
            "uso. Si el producto solo se vende ahí, el enlace hay que "
            "capturarlo a mano."),
        "ya_conocida": (
            "{n} resultado(s) eran tiendas que este producto ya tiene.",
            "Es la señal de que la búsqueda funciona y ya está agotada "
            "para ese modelo."),
        "ya_registrada": (
            "{n} tienda(s) ya estaban registradas en el sistema, como "
            "candidatas de otro producto.",
            "Suele pasar con tiendas que venden varios modelos parecidos. "
            "Revísalas en Candidatos: puede que alguna sea en realidad de "
            "este producto."),
        "no_abrio": (
            "{n} página(s) no se pudieron abrir (caídas, bloqueo por "
            "robots.txt o tiempo de espera agotado).",
            "Vuelve a intentarlo más tarde: suele ser pasajero."),
        "pdf_ilegible": (
            "{n} ficha(s) en PDF no traían texto legible (son imágenes "
            "escaneadas).",
            "De un PDF escaneado no se puede sacar la ficha sin OCR. "
            "Habría que capturar esas specs a mano."),
        "no_es_ficha": (
            "{n} página(s) eran listados o buscadores de la tienda, no la "
            "ficha de un producto.",
            "Pasa cuando el modelo se escribe distinto en cada tienda. "
            "Prueba con el modelo tal y como lo imprime el fabricante, sin "
            "guiones ni sufijos de color."),
        "sin_tiempo": (
            "{n} página(s) se quedaron sin abrir porque se agotó el tiempo "
            "de esta búsqueda.",
            "Lo encontrado hasta ahí YA quedó guardado. Vuelve a pulsar "
            "Buscar para seguir donde se quedó: las páginas que ya se "
            "revisaron no se repiten."),
        "url_larguisima": (
            "{n} resultado(s) traían una dirección demasiado larga para "
            "guardarla.",
            "Suele ser un enlace de rastreo con la búsqueda entera dentro. "
            "Busca el producto en esa tienda y captura el enlace limpio a "
            "mano."),
        "sin_precio_perfil": (
            "{n} página(s) hablaban de perfil metálico pero sin precio ni "
            "medida.",
            "La estructura se vende en ferreterías que no publican "
            "precio. Ese enlace hay que capturarlo a mano."),
    }

    def __init__(self, avisar=None, pausa=None):
        # `avisar(pct, paso)` — lo engancha quien tenga a alguien mirando.
        self._avisar = avisar
        # `pausa()` → ¿pidieron pausar? (la base, ver app/catalogo/busquedas.py).
        # Se pregunta antes de abrir cada página, como mucho una vez por
        # segundo, y una vez que dice que sí se queda en sí.
        self._pausa = pausa
        self.pausada = False
        self._mirada = 0.0
        self.motivos: dict[str, int] = {}
        self.encontrados = 0
        self.revisadas = 0
        self.total_a_revisar = 0

    # ── El paso a paso ───────────────────────────────────────────────

    def paso(self, pct: int, texto: str) -> None:
        """Nunca tumba la búsqueda: el resultado importa más que la barra."""
        if self._avisar is None:
            return
        try:
            self._avisar(int(pct), texto)
        except Exception:  # noqa: BLE001
            logger.debug("No se pudo publicar el paso de la búsqueda",
                         exc_info=True)

    def empieza_a_revisar(self, cuantas: int) -> None:
        """Arranca un LOTE nuevo de páginas por revisar.

        `revisadas` se reinicia aquí a propósito: `buscar_candidatos`
        reusa la MISMA bitácora para varias consultas de texto seguidas
        (una barra por categoría, no una por consulta — ver
        `buscar_candidatos_de_categoria_tarea` en app/tasks.py), y sin
        este reinicio el contador seguía subiendo de una consulta a la
        siguiente: medido en vivo, "27 de 14" y el porcentaje pasado de
        237 %, porque la segunda consulta empezaba a contar desde donde
        había dejado la primera. `encontrados` y `motivos` SÍ acumulan
        entre lotes a propósito: son el recuento FINAL de toda la
        categoría, no de una consulta suelta.
        """
        self.total_a_revisar = cuantas
        self.revisadas = 0

    def revisando(self, url: str, es_pdf: bool = False) -> None:
        """Un paso por página, con el dominio y por dónde va la cuenta.

        El porcentaje sale de la cuenta real de páginas, no de un reloj:
        una barra que avanza sola miente cuando la página tarda.
        """
        self.revisadas += 1
        de = _dominio(url)
        if self.total_a_revisar:
            # 15 % para la consulta a los buscadores, el resto repartido
            # entre las páginas. El 100 % lo pone quien termina.
            pct = 15 + int(80 * self.revisadas / max(self.total_a_revisar, 1))
            cuenta = f" ({self.revisadas} de {self.total_a_revisar})"
        else:
            pct, cuenta = 50, ""
        self.paso(pct, (f"Leyendo la ficha en PDF de {de}{cuenta}" if es_pdf
                        else f"Revisando {de}{cuenta}"))

    def pidio_pausa(self) -> bool:
        if self.pausada or self._pausa is None:
            return self.pausada
        import time
        if time.monotonic() - self._mirada < 1.0:
            return False
        self._mirada = time.monotonic()
        try:
            self.pausada = bool(self._pausa())
        except Exception:  # noqa: BLE001 — sin saberlo, se sigue trabajando
            logger.debug("No se pudo mirar la pausa", exc_info=True)
        if self.pausada:
            self.paso(-1, "Pausando: termino esta página y me detengo")
        return self.pausada

    # ── El recuento ──────────────────────────────────────────────────

    # Lo que se dice EN VIVO cuando una página concreta se descarta (los
    # descartes por lote —excluida, sin_resultados, sin_tiempo— solo cuentan).
    EN_VIVO = {
        "pdf_ilegible": "PDF descartado {de}: sin texto legible",
        "no_abrio": "Descartada {de}: no abrió",
        "no_es_ficha": "Descartada {de}: es un listado, no una ficha",
        "sin_precio_perfil": "Descartada {de}: sin precio ni medida",
        "url_larguisima": "Descartada {de}: dirección demasiado larga",
    }

    def descarta(self, motivo: str, url: str | None = None) -> None:
        self.motivos[motivo] = self.motivos.get(motivo, 0) + 1
        if url and motivo in self.EN_VIVO:
            # -1: no mueve la barra, solo el texto (igual que `hallado`).
            self.paso(-1, self.EN_VIVO[motivo].format(de=_dominio(url)))

    def acepta(self) -> None:
        self.encontrados += 1

    def hallado(self, cuantos: int, nombre: str | None = None) -> None:
        """Un producto YA GUARDADO en la base, con el recuento vivo.

        Distinto de `acepta()`: esa cuenta páginas que llegaron a ser un
        candidato válido; esta cuenta filas que ya están escritas y que ya
        no se pierden si la búsqueda se interrumpe. Es la diferencia que
        el usuario ve — "van 7 productos nuevos" contra un porcentaje que
        no dice si está sirviendo de algo.

        Va por `paso` (el mismo canal del paso a paso) a propósito: el
        progreso y los hallazgos son la misma conversación, y partirla en
        dos canales obligaría a la pantalla a mezclarlos otra vez.
        """
        corto = (nombre or "").strip()
        if len(corto) > 60:
            corto = corto[:57] + "…"
        # El porcentaje NO se toca aquí: lo lleva la consulta en curso. Se
        # manda -1 para decir "esto no mueve la barra, solo el texto".
        self.paso(-1, f"Guardado {cuantos}: {corto}" if corto
                  else f"{cuantos} productos nuevos guardados")

    def resumen(self) -> dict:
        """Lo que se le enseña a quien pulsó el botón.

        `explicacion` cuenta qué pasó con TODO lo que se miró, y `consejos`
        solo aparece cuando no se encontró nada: con hallazgos en la mano,
        una lista de sugerencias sobra.
        """
        lineas, consejos = [], []
        for motivo, n in sorted(self.motivos.items(), key=lambda kv: -kv[1]):
            texto, consejo = self.EXPLICA.get(motivo, (motivo, None))
            lineas.append(texto.format(n=n))
            if consejo and not self.encontrados:
                consejos.append(consejo)
        return {
            "encontrados": self.encontrados,
            "revisadas": self.revisadas,
            "motivos": dict(self.motivos),
            "explicacion": lineas,
            "consejos": consejos,
        }


def _dominio(url: str) -> str:
    """El nombre de la tienda tal y como lo reconocería una persona."""
    from urllib.parse import urlparse
    try:
        return (urlparse(url).netloc or url).removeprefix("www.")
    except Exception:  # noqa: BLE001
        return url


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
        # Las que mueven aspersores pesados (cañones): mucha agua a mucha
        # presión. El catálogo tenía tres; sin ellas los pesados no se ofrecen.
        "bomba solar sumergible alta presión 20 m3/h riego",
        "bomba solar sumergible 3 HP 4 HP 5 HP riego agrícola",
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
        # La otra forma del emisor de goteo (el cálculo la trata como cinta).
        "manguera de goteo con gotero integrado 16 mm rollo",
        "poliducto riego agrícola",
        # Entra en la conducción (`tuberia.MATERIALES_CONDUCCION`) y el
        # catálogo no tiene ni una.
        "tubería PEAD polietileno alta densidad riego precio",
        # Aspersores: nunca se buscaban (la categoría era solo tubería y
        # cinta). Los chicos de impacto y los PESADOS (cañones).
        "aspersor agrícola de impacto riego precio",
        "cañón de riego aspersor agrícola precio",
        "cañón de riego Nelson Komet ficha técnica",
        "mini cañón aspersor 1 1/2 pulgadas riego",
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


def _a_la_medida(candidato: dict, bitacora: "Bitacora | None" = None) -> dict | None:
    """Ajusta los textos a lo que cabe en la tabla. `None` si no se puede.

    Un candidato que no cabe reventaba el INSERT, y como todos se insertan
    en el mismo `commit`, se perdía la búsqueda ENTERA: seis páginas
    abiertas, tres candidatos buenos, y ninguno guardado porque uno traía un
    "modelo" de 300 caracteres.

    De dónde salen esos 300: `_marca_modelo_de` es explícitamente un mejor
    esfuerzo sobre el título del resultado, y algunos motores devuelven un
    título que en realidad es la concatenación de varios resultados. Como
    "modelo" eso ya era basura antes de ser demasiado largo — quien revisa
    el candidato es quien decide marca y modelo de verdad—, así que
    recortarlo no pierde nada que sirviera.

    Los anchos se leen del MODELO y no se escriben aquí: dos copias de
    `String(200)` se separan en cuanto alguien amplíe la columna, y la
    avería sería esta misma otra vez.
    """
    from app.catalogo.models import ProductoCandidato

    columnas = ProductoCandidato.__table__.columns
    for campo, valor in list(candidato.items()):
        if not isinstance(valor, str):
            continue
        tope = getattr(columnas[campo].type, "length", None)
        if tope is None or len(valor) <= tope:
            continue
        if campo == "url":
            # Una URL recortada no lleva a ninguna parte: es peor que no
            # tener el candidato, porque parece que sí se puede comprar
            # ahí. Se descarta entero.
            logger.info("Candidato descartado (URL de %d caracteres, no cabe): %s",
                        len(valor), valor[:120])
            if bitacora is not None:
                bitacora.descarta("url_larguisima", valor)
            return None
        candidato[campo] = valor[:tope]
    return candidato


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


def consultas_de(tipo_producto: str) -> list[str]:
    """Las consultas de texto que se le hacen a los buscadores para esta
    categoría: las genéricas de `CONSULTAS_POR_TIPO` más una por cada marca
    que YA está en el catálogo real.

    Expuesta porque el troceado en tareas de Celery
    (`tasks.buscar_categoria_paso`) necesita saber CUÁNTAS son antes de
    empezar: encadena una tarea por consulta y con eso puede decir "3 de
    7". Esta lista se armaba dentro de `buscar_candidatos` y no había forma
    de preguntarla sin lanzar la búsqueda entera.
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
    return consultas


def buscar_candidatos(tipo_producto: str, bitacora: "Bitacora | None" = None,
                      segundos_max: float | None = None, *,
                      solo_indice: int | None = None,
                      vistos: set | None = None,
                      relacionados: list | None = None,
                      con_relacionados: bool = True):
    """Busca en la web abierta candidatos NUEVOS para `tipo_producto`.

    GENERADOR: va CEDIENDO cada candidato en cuanto pasa las pruebas, no
    devolviendo la lista al final.

    ── Por qué generador, y qué defecto arregla ────────────────────────

    Antes armaba `candidatos: list[dict]` y lo devolvía completo, así que
    el bucle de base de datos de quien llama
    (`tasks.py::_descubrir_candidatos_nuevos`) no empezaba hasta que
    TODA la búsqueda había terminado: todas las consultas de texto, todas
    las páginas y toda la expansión por relacionados. Combinado con que
    ese bucle hacía un solo `commit()` al final, el resultado era que
    nada llegaba a la base hasta el último segundo.

    Y el último segundo a veces no llega. Medido en los logs del worker:

        15:31:20  Task buscar_candidatos_de_categoria received
        15:39:19  raised unexpected: SoftTimeLimitExceeded()

    Ocho minutos de búsqueda de la categoría 'bomba' — con motores que se
    cuelgan (mojeek, yahoo: `operation timed out`) y dominios que no
    resuelven— y CERO productos guardados, aunque muchos ya estaban
    encontrados y validados. Reportado tal cual: "veo que conforme buscan
    no van metiendo los productos y pasan las pruebas, si no que los
    meten hasta el final; lo óptimo es meterlos conforme pasen pruebas y
    luego hasta el mero final dar un resumen".

    ── El presupuesto de tiempo ────────────────────────────────────────

    `segundos_max` es el tope de reloj de pared. Al agotarse se deja de
    pedir páginas nuevas y el generador TERMINA, en vez de que Celery mate
    la tarea a mitad de una lectura de socket. La diferencia importa: un
    final propio publica su resumen y conserva lo guardado; un
    `SoftTimeLimitExceeded` deja la tarea en error y la pantalla sin
    saber qué pasó.

    Se comprueba entre página y página, así que el desbordamiento máximo
    es lo que tarde UNA petición (`cliente._TIMEOUT_S`, 12 s) más su
    procesado. Quien llama debe dejar ese margen contra el
    `soft_time_limit` de su tarea.

    Cada resultado se visita UNA vez (bajar la página, sacar precio y
    ubicación); resultados repetidos entre consultas de la misma corrida
    se descartan por URL.

    `bitacora`, si se pasa, publica el paso a paso — para el botón
    "Buscar" de una categoría (ver buscar_candidatos_de_categoria_tarea en
    app/tasks.py), que a diferencia de `buscar_mas_tiendas` recorre VARIAS
    consultas de texto, no una sola: el porcentaje de cada consulta se
    reinicia al empezar la siguiente en vez de ser una sola barra continua
    de principio a fin — es una aproximación honesta, no una cuenta
    exacta de "cuánto falta" cuando ni siquiera se sabe cuántos resultados
    va a traer la consulta que sigue.
    """
    import time
    arranque = time.monotonic()

    def sin_tiempo() -> bool:
        # La pausa corta por el mismo lugar que el presupuesto: antes de abrir lo siguiente.
        if bitacora is not None and bitacora.pidio_pausa():
            return True
        return segundos_max is not None and (time.monotonic() - arranque) >= segundos_max

    todas = consultas_de(tipo_producto)
    if not todas:
        return

    # ── Una sola consulta, para el troceado en tareas ───────────────────
    #
    # `solo_indice` hace que esta llamada haga LA consulta número N y nada
    # más. Lo usa `tasks.buscar_categoria_paso`: una tarea de Celery por
    # consulta, encadenadas, para que ninguna se acerque a su límite de
    # tiempo — la versión de una sola tarea tardaba unos 7 minutos y moría
    # con `SoftTimeLimitExceeded` en cuanto un buscador se colgaba.
    #
    # `vistos` y `relacionados` los aporta quien llama en ese modo: son la
    # memoria entre trozos (URLs ya visitadas, links pendientes de
    # expandir). Sin ellos, cada trozo repetiría las páginas del anterior.
    # Se MUTAN, así que quien llama los lee después para pasárselos al
    # siguiente trozo.
    consultas = todas
    desplazamiento = 0
    if solo_indice is not None:
        if solo_indice < 0 or solo_indice >= len(todas):
            return
        consultas = [todas[solo_indice]]
        desplazamiento = solo_indice

    if vistos is None:
        vistos = set()
    # Solo para el TOPE (`LIMITE_POR_TIPO`) y para el resumen: lo que se
    # cede ya va camino de la base, aquí no se acumula el dict entero.
    cuantos = 0
    # Links a "otros productos" que fueron apareciendo en las páginas ya
    # visitadas — se procesan DESPUÉS de agotar las consultas de texto, no
    # gastan cupo de ningún motor (ver `_expandir_por_relacionados`).
    if relacionados is None:
        relacionados = []

    for i, consulta in enumerate(consultas):
        if cuantos >= LIMITE_POR_TIPO:
            break
        if sin_tiempo():
            if bitacora is not None and not bitacora.pausada:
                bitacora.paso(97, f"Se acabó el tiempo: {cuantos} encontrados, "
                                  f"{len(todas) - (desplazamiento + i)} consultas sin hacer")
            return
        if bitacora is not None:
            # Sobre el TOTAL de consultas de la categoría, no sobre las de
            # este trozo: con el troceado, `consultas` tiene una sola y el
            # porcentaje saldría siempre 5 %.
            n = desplazamiento + i
            # Con `solo_indice` (una consulta por clic, ver
            # `buscar_categoria_paso`) la barra es de ESTA consulta y
            # arranca en 5 %: ponerla en 5 + 90·n/N y que `revisando`
            # la devolviera a 15 % era el sube-y-baja que se leía como
            # "busca infinitamente".
            pct = 5 if solo_indice is not None else round(5 + 90 * n / max(len(todas), 1))
            bitacora.paso(pct, f"Consulta {n + 1} de {len(todas)}: {consulta}")
        for candidato in _buscar_y_procesar(
            consulta, vistos, tipo_producto=tipo_producto, relacionados_out=relacionados,
            bitacora=bitacora, sin_tiempo=sin_tiempo,
        ):
            cuantos += 1
            yield candidato
            if cuantos >= LIMITE_POR_TIPO:
                break

    # Los relacionados son pistas GRATIS, pero cuestan peticiones: si ya no
    # queda presupuesto se dejan para la próxima corrida en vez de arriesgar
    # que Celery mate la tarea aquí, con todo lo anterior ya a salvo.
    if sin_tiempo() or cuantos >= LIMITE_POR_TIPO or not con_relacionados:
        return
    if bitacora is not None:
        bitacora.paso(97, "Revisando productos relacionados")
    for candidato in _expandir_por_relacionados(relacionados, tipo_producto, vistos):
        yield candidato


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
                     relacionados_out: list[str] | None = None,
                     bitacora: "Bitacora | None" = None) -> dict | None:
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
    # El paso a paso se anuncia ANTES de abrir la página, no después: leer
    # una ficha en PDF puede tardar varios segundos y es justo el rato en
    # que quien mira necesita saber que no se colgó.
    if bitacora is not None:
        bitacora.revisando(url, es_pdf=es_pdf)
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
            if bitacora is not None:
                bitacora.descarta("pdf_ilegible", url)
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
            if bitacora is not None:
                bitacora.descarta("no_abrio", url)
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
                if bitacora is not None:
                    bitacora.descarta("sin_precio_perfil", url)
                return None
        elif not pasa_filtro_normal:
            logger.info("Candidato descartado (puntaje %s, no parece ficha de un producto): %s",
                        puntaje, url)
            if bitacora is not None:
                bitacora.descarta("no_es_ficha", url)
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

    return _a_la_medida({
        "marca": marca,
        "modelo": modelo,
        "titulo_pagina": titulo or None,
        "specs_detectadas": specs or None,
        "tienda": re.sub(r"^https?://(www\.)?", "", url).split("/")[0],
        "url": url,
        "precio_mxn": precio,
        "en_peninsula": en_peninsula,
        "envia_zona_rural": envia_rural,
        "señas_ubicacion": señas,
        "consulta_busqueda": consulta_etiqueta,
    }, bitacora)


def _buscar_y_procesar(consulta: str, vistos: set[str],
                       max_resultados: int = 8, tipo_producto: str | None = None,
                       modelo_objetivo: str | None = None,
                       relacionados_out: list[str] | None = None,
                       bitacora: "Bitacora | None" = None,
                       sin_tiempo=None) -> list[dict]:
    """Una consulta → candidatos listos (visita cada URL nueva, saca precio,
    ubicación y specs vía `_procesar_pagina`). Compartido por
    `buscar_candidatos` (categoría amplia) y `buscar_mas_tiendas` (una
    consulta dirigida a un producto puntual) para no duplicar el
    filtrado/extracción entre las dos.

    `modelo_objetivo`: el modelo EXACTO del catálogo a buscar en la página
    (lo pasa `buscar_mas_tiendas`, que sí lo conoce de antemano). Sin él,
    se usa el modelo que se adivine del título del resultado — peor
    ancla, pero es lo único que hay cuando ni siquiera se sabe si el
    producto existe en el catálogo (`buscar_candidatos`).

    `sin_tiempo`, si se pasa, es una función sin argumentos que dice si ya
    se agotó el presupuesto de la corrida. Se consulta ANTES de abrir cada
    página, que es donde de verdad se va el tiempo: hasta 8 resultados por
    consulta a 12 s de espera cada uno (`cliente._TIMEOUT_S`) son 96 s en
    una sola consulta. Sin esta comprobación, el presupuesto de
    `buscar_candidatos` solo se miraba entre consultas y podía pasarse por
    minutos — que es como la tarea acababa muerta por
    `SoftTimeLimitExceeded` en vez de terminar sola con su resumen."""
    from app.scraping.motores import buscar_multi_motor
    from app.scraping.tiendas import EXCLUIDAS

    # `buscar_multi_motor` ya combina DuckDuckGo con los motores que estén
    # configurados (SearXNG/Brave/Google CSE) y aplica el backoff
    # adaptativo por su cuenta — un fallo de un motor no tumba la
    # consulta entera, solo ese motor se queda sin aportar esta vez.
    if bitacora is not None:
        bitacora.paso(5, "Preguntando a los buscadores")
    resultados = buscar_multi_motor(consulta, max_resultados_por_motor=max_resultados)
    # ── Primero se descarta, luego se cuenta ────────────────────────────
    #
    # El filtrado va en su propia pasada y no dentro del bucle de abajo
    # para que la cuenta de páginas sea la de las que DE VERDAD se van a
    # abrir. Con los descartes mezclados, el denominador era el total de
    # resultados y la barra se plantaba en "8 de 11" —los tres excluidos
    # nunca llegaban a contarse— y de ahí saltaba al final. Una barra que
    # se para antes de llegar se lee como una búsqueda colgada.
    #
    # Mismas exclusiones que `tiendas.py`: no es una lista que solo aplique
    # a la búsqueda dirigida — Amazon bloquea scraping y evadirlo va contra
    # sus términos sin importar por qué camino se llegó a su URL. Contra la
    # URL completa y no solo el dominio: alguna clave de EXCLUIDAS lleva
    # ruta ("enertik.com/mx").
    por_abrir = []
    for r in resultados:
        url = r.get("href")
        if not url or url in vistos:
            continue
        vistos.add(url)
        if any(excl in url for excl in EXCLUIDAS):
            if bitacora is not None:
                bitacora.descarta("excluida")
            continue
        por_abrir.append((url, r.get("title") or ""))

    if bitacora is not None:
        if not resultados:
            bitacora.descarta("sin_resultados")
        else:
            # La cuenta REAL de páginas a mirar, para que el porcentaje
            # salga de algo y no de un reloj.
            bitacora.empieza_a_revisar(len(por_abrir))
            bitacora.paso(15, (f"{len(por_abrir)} páginas por revisar"
                               if por_abrir else
                               "Ninguna página que revisar"))

    candidatos = []
    for k, (url, titulo) in enumerate(por_abrir):
        # El presupuesto se mira ANTES de abrir, no después: abrir es lo
        # que cuesta. Lo ya encontrado se devuelve igual — quien llama lo
        # guarda enseguida.
        if sin_tiempo is not None and sin_tiempo():
            if bitacora is not None and bitacora.pausada:
                # En pausa, lo que no se abrió vuelve a la fila: al reanudar
                # se repite esta consulta y se abren justo esas.
                for pendiente, _ in por_abrir[k:]:
                    vistos.discard(pendiente)
            elif bitacora is not None:
                bitacora.descarta("sin_tiempo")
            break
        candidato = _procesar_pagina(
            url, titulo, consulta, tipo_producto=tipo_producto,
            modelo_objetivo=modelo_objetivo, relacionados_out=relacionados_out,
            bitacora=bitacora,
        )
        if candidato:
            candidatos.append(candidato)
            if bitacora is not None:
                bitacora.acepta()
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
                       tipo_producto: str | None = None,
                       bitacora: "Bitacora | None" = None) -> list[dict]:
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
        bitacora=bitacora,
    )[:LIMITE_TIENDAS_POR_PRODUCTO]
