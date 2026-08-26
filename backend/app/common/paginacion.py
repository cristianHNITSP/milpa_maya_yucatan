"""
Paginación de listados — SIMDES.

Un solo sitio para las tres cosas que se repetían en cada ruta: leer la
página de la query string, acotar la consulta y devolver los datos que la
UI necesita para dibujar el paginador.

── Por qué es OPCIONAL ─────────────────────────────────────────────────────

`paginar()` solo trocea si la petición trae `?pagina=`. Sin ese parámetro
devuelve la lista entera, como siempre.

No es indecisión: los mismos endpoints alimentan dos cosas distintas. El
catálogo de cultivos lo pide el pintor de mecates para dibujar TODOS los
chips a la vez, y el de bombas lo consume el motor de selección, que tiene
que ver el catálogo completo para elegir bien. Paginarlos por defecto
rompería las dos en silencio. Las pantallas de administración piden su
página y reciben diez.

── Por qué el total sale de una consulta aparte ────────────────────────────

`len(filas)` cuenta lo que cupo en la página, no lo que hay. Es el mismo
error que hacía que las píldoras de auditoría dijeran 0 teniendo veintidós
movimientos: contar la ventana en vez de la tabla.
"""
from __future__ import annotations

from flask import request

# Diez. El mismo número en toda la aplicación —catálogo, usuarios, parcelas,
# proyectos, documentos, auditoría— para que moverse entre pantallas no
# obligue a reaprender cuánto cabe en una.
POR_PAGINA = 10

# Tope de seguridad para `?por_pagina=`. Sin él, `?por_pagina=100000` pide
# la tabla entera y el argumento de paginar desaparece.
MAX_POR_PAGINA = 100


def pagina_pedida() -> int | None:
    """Página solicitada, o None si no se pidió paginar.

    Lo que no sea un número se trata como "sin paginar" en vez de reventar:
    viene de la query string, o sea de fuera.
    """
    crudo = request.args.get("pagina")
    if crudo is None:
        return None
    try:
        return max(1, int(crudo))
    except (TypeError, ValueError):
        return 1


def tamano_pedido() -> int:
    try:
        valor = int(request.args.get("por_pagina", POR_PAGINA))
    except (TypeError, ValueError):
        return POR_PAGINA
    return max(1, min(valor, MAX_POR_PAGINA))


def paginar(consulta, serializar=None) -> tuple[list, dict]:
    """(filas, meta) de una consulta de SQLAlchemy.

    `serializar` se aplica a cada fila; sin él se devuelven las entidades.

    `meta` va SIEMPRE, aunque no se pagine: así la UI puede enseñar "22
    cultivos" sin tener que contar el arreglo, y activar el paginador solo
    cuando de verdad hay más de una página.
    """
    pagina = pagina_pedida()
    if pagina is None:
        filas = consulta.all()
        total = len(filas)
        meta = {"total": total, "pagina": 1, "por_pagina": total,
                "paginas": 1, "paginado": False}
    else:
        por_pagina = tamano_pedido()
        # El total, de su propia consulta: `len` de la página contaría la
        # ventana, no la tabla (ver la cabecera del módulo).
        total = consulta.order_by(None).count()
        paginas = max(1, -(-total // por_pagina))   # techo sin importar math
        # Una página fuera de rango devuelve la última con contenido en vez
        # de una lista vacía: pasa al borrar el último elemento de la página
        # final, y quedarse mirando una pantalla en blanco no ayuda a nadie.
        pagina = min(pagina, paginas)
        filas = consulta.limit(por_pagina).offset((pagina - 1) * por_pagina).all()
        meta = {"total": total, "pagina": pagina, "por_pagina": por_pagina,
                "paginas": paginas, "paginado": True}

    if serializar is not None:
        filas = [serializar(f) for f in filas]
    return filas, meta
