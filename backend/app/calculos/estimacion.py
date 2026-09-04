"""
Estimación de costo a partir de TODOS los productos que cumplen.

Por qué existe este módulo
──────────────────────────
El sistema no elige un equipo. Señalar un producto concreto como "el que hay
que comprar" es promover comercialmente la mercancía de un particular desde
una plataforma pública, y eso choca con el principio de imparcialidad del
artículo 134 constitucional. Lo que el cálculo respalda es: estos productos
del catálogo cumplen con lo que la parcela necesita.

Pero entonces el presupuesto se queda sin número: si no hay una bomba elegida,
¿cuánto cuesta la bomba? La respuesta honesta es un valor central del conjunto
de las que cumplen, y de ahí este módulo.

Por qué NO el promedio
──────────────────────
Medido sobre los 26 precios de bomba del catálogo (agosto de 2026):

    media    $15,433.43       mediana   $7,758.50
    la media se va 1.99x sobre la mediana

Cinco bombas de gama alta ($45,630 y $49,060) arrastran el promedio al doble
de lo que cuesta la bomba típica. Un presupuesto construido sobre esa media
le diría al agricultor que necesita el doble de dinero del que necesita. El
promedio es la media aritmética: cada valor pesa igual, así que un valor
lejano pesa tanto como uno cercano y desplaza el resultado en proporción a lo
lejos que esté. No hay forma de arreglarlo sin cambiar de estadístico.

Qué se usa en su lugar
──────────────────────
· VALOR CENTRAL: la MEDIANA. No se calcula sumando, se calcula ordenando y
  tomando el de en medio, así que da igual cuánto valga el más caro: mover el
  extremo no mueve el centro. Es resistente por construcción, no por ajuste.

· DISPERSIÓN: la MAD (mediana de las desviaciones absolutas respecto a la
  mediana), escalada por 1.4826. La desviación estándar clásica eleva al
  cuadrado las distancias, así que sufre el mismo problema que la media pero
  peor. El factor 1.4826 la deja comparable con una desviación estándar
  cuando los datos SÍ son normales (es 1/Φ⁻¹(0.75)), para que el número se
  pueda leer con la intuición de siempre.

· ATÍPICOS: puntuación Z modificada de Iglewicz y Hoaglin,
  Mz = 0.6745·(x − mediana)/MAD, atípico si |Mz| > 3.5. Se SEÑALAN, no se
  quitan: quitarlos volvería a ser elegir, que es justo lo que no se puede
  hacer. La mediana ya no los sufre; decirlos explica por qué el rango es
  ancho.

· SUMA DE CATEGORÍAS: las medianas se suman directo. Las incertidumbres NO:
  se propagan como √(Σσᵢ²), que es la propagación de error de primer orden
  para una función de varias variables independientes (Chapra y Canale,
  «Métodos numéricos para ingenieros», capítulo 4). Sumar las desviaciones a
  secas supondría que todas las categorías se desvían hacia el mismo lado a
  la vez, y daría un rango mucho más ancho que el real.

Y por qué NO se suman los cuantiles
───────────────────────────────────
Por categoría se publica también el mínimo y el máximo, que es información
útil y no necesita suponer nada sobre la forma de los datos. Pero esos NO se
suman para el total: los cuantiles no son aditivos (el mínimo del total no es
la suma de los mínimos salvo que todo se abarate a la vez, que es un
escenario, no una cota). Para el total manda la propagación de arriba.

Muestras pequeñas
─────────────────
El catálogo da listas cortas de verdad: un proyecto real dio `bombas=1`. Con
un solo producto no hay distribución que resumir, y fingir una estadística
sería peor que no darla. Ver `resumen()` para la regla de cada tamaño.
"""
from __future__ import annotations

import math

# 1/Φ⁻¹(0.75). Deja la MAD comparable con la desviación estándar cuando los
# datos son normales, para que el número se lea con la intuición de siempre.
ESCALA_MAD = 1.4826

# Iglewicz y Hoaglin. Por debajo de 3.5 empieza a marcar como atípico lo que
# solo es un producto de gama alta, y el aviso pierde sentido de tanto salir.
UMBRAL_Z_MODIFICADA = 3.5

# 0.6745 = Φ⁻¹(0.75): lleva la MAD a la escala de la normal para poder
# comparar contra el umbral de arriba.
_CUARTIL_NORMAL = 0.6745

# Para el caso en que la MAD sale cero (mitad o más de los productos con el
# MISMO precio, que en un catálogo chico pasa). Iglewicz y Hoaglin dan esta
# variante con la desviación media absoluta en lugar de la mediana de las
# desviaciones.
_ESCALA_DESVIACION_MEDIA = 1.253314


def _limpios(valores) -> list[float]:
    """Los que sirven para un cálculo de dinero, en orden.

    Fuera los `None` (un producto sin precio capturado no es un producto de
    precio cero) y fuera los negativos, que solo pueden venir de un dato mal
    metido y arrastrarían la mediana hacia abajo sin que nadie lo note.
    """
    return sorted(float(v) for v in (valores or [])
                  if v is not None and float(v) >= 0)


def mediana(valores) -> float | None:
    """El valor de en medio. `None` si no hay ninguno.

    Se implementa aquí en vez de usar `statistics.median` porque hace falta
    la lista ya limpia en varios sitios de este módulo y así se limpia una
    sola vez, con un criterio único.
    """
    xs = _limpios(valores)
    if not xs:
        return None
    mitad = len(xs) // 2
    if len(xs) % 2:
        return xs[mitad]
    return (xs[mitad - 1] + xs[mitad]) / 2.0


def mad(valores) -> float | None:
    """Mediana de las desviaciones absolutas respecto a la mediana."""
    xs = _limpios(valores)
    if not xs:
        return None
    centro = mediana(xs)
    return mediana([abs(x - centro) for x in xs])


def sigma_robusta(valores) -> float | None:
    """La MAD llevada a escala de desviación estándar."""
    m = mad(valores)
    return None if m is None else m * ESCALA_MAD


def atipicos(valores) -> list[float]:
    """Los que se salen del conjunto, por Z modificada.

    Devuelve los VALORES, no las posiciones: quien llama necesita decir
    "$45,630 y $49,060 se salen del rango", no "el 22 y el 25".
    """
    xs = _limpios(valores)
    # Con menos de tres no hay conjunto del que salirse: con dos productos,
    # cada uno es el "atípico" del otro.
    if len(xs) < 3:
        return []
    centro = mediana(xs)
    desviacion = mad(xs)
    if desviacion and desviacion > 0:
        escala, divisor = _CUARTIL_NORMAL, desviacion
    else:
        # MAD cero: la mitad o más comparte precio. Se cae a la desviación
        # media absoluta, que solo es cero si TODOS valen lo mismo — y
        # entonces no hay atípico posible.
        media_abs = sum(abs(x - centro) for x in xs) / len(xs)
        if media_abs <= 0:
            return []
        escala, divisor = 1.0 / _ESCALA_DESVIACION_MEDIA, media_abs
    return [x for x in xs
            if abs(escala * (x - centro) / divisor) > UMBRAL_Z_MODIFICADA]


def resumen(valores, *, etiqueta: str = "") -> dict:
    """Lo que se sabe del precio de una categoría, con su tamaño de muestra.

    `n` va SIEMPRE en el resultado y siempre se enseña. Con `n = 1` esto no
    es una estimación estadística sino un precio, y la pantalla tiene que
    poder decirlo en vez de fingir un rigor que no hay.

    La regla cambia con el tamaño porque el catálogo da listas cortas de
    verdad:

      n = 0   No hay nada que cumpla. Sin estimación: se dice, y se enseña
              el requisito para que se busque fuera del catálogo.
      n = 1   La estimación ES ese precio. Dispersión cero, y `unico` en
              True para que quien pinte no hable de "rango".
      n = 2   Punto medio, y como dispersión la media amplitud. La MAD de
              dos valores es la media amplitud, así que la fórmula general
              ya daría esto; se deja explícito porque el caso se lee
              distinto (`atipicos` no aplica) y conviene que se vea.
      n ≥ 3   Mediana y MAD escalada, con detección de atípicos.
    """
    xs = _limpios(valores)
    n = len(xs)
    base = {
        "etiqueta": etiqueta,
        "n": n,
        # Cuántos se descartaron por no traer precio. Sin este número, una
        # categoría con diez productos de los que solo dos tienen precio se
        # leería como una muestra de diez.
        "sin_precio": len(list(valores or [])) - n,
        "mediana_mxn": None,
        "sigma_mxn": None,
        "minimo_mxn": None,
        "maximo_mxn": None,
        "atipicos_mxn": [],
        "unico": False,
    }
    if n == 0:
        return base

    centro = mediana(xs)
    if n == 1:
        dispersion = 0.0
    elif n == 2:
        dispersion = (xs[1] - xs[0]) / 2.0
    else:
        dispersion = sigma_robusta(xs) or 0.0

    base.update({
        "mediana_mxn": round(centro, 2),
        "sigma_mxn": round(dispersion, 2),
        "minimo_mxn": round(xs[0], 2),
        "maximo_mxn": round(xs[-1], 2),
        "atipicos_mxn": [round(a, 2) for a in atipicos(xs)],
        "unico": n == 1,
    })
    return base


def sumar(resumenes: list[dict]) -> dict:
    """El costo estimado del sistema completo.

    Las medianas se suman. Las incertidumbres se PROPAGAN: √(Σσᵢ²), que es
    la propagación de error de primer orden para una suma de variables
    independientes (Chapra, capítulo 4). Sumarlas a secas supondría que
    todas las categorías se van hacia arriba a la vez, y daría un rango
    bastante más ancho que el real.

    Una categoría vacía (`n = 0`) no aporta ni al total ni a la
    incertidumbre, pero SÍ se cuenta en `categorias_sin_datos`: un total al
    que le falta la bomba no es el costo del sistema, y quien lo pinte tiene
    que poder decirlo.
    """
    con_dato = [r for r in resumenes if r.get("mediana_mxn") is not None]
    # Las que NO APLICAN no faltan. Una parcela de puro goteo no lleva
    # aspersores: anunciarlos como un gasto que no está sumado haría creer
    # que el total se queda corto cuando está completo. Ver `no_aplica` en
    # `selector.estimar_costo`.
    faltan = [r.get("etiqueta") or "?" for r in resumenes
              if r.get("mediana_mxn") is None and not r.get("no_aplica")]

    total = sum(float(r["mediana_mxn"]) for r in con_dato)
    varianza = sum(float(r.get("sigma_mxn") or 0.0) ** 2 for r in con_dato)
    sigma = math.sqrt(varianza)

    return {
        "total_mxn": round(total, 2),
        "sigma_mxn": round(sigma, 2),
        # El rango que se enseña. Nunca por debajo de cero: un sistema no
        # puede costar negativo, y con una categoría de un solo producto
        # caro la resta se podía ir para abajo.
        "rango_bajo_mxn": round(max(0.0, total - sigma), 2),
        "rango_alto_mxn": round(total + sigma, 2),
        "categorias": resumenes,
        "categorias_sin_datos": faltan,
        # Para que el documento pueda citar el método sin que nadie tenga
        # que ir a buscarlo al código.
        "metodo": "mediana y MAD por categoria; suma con propagacion de error",
    }
