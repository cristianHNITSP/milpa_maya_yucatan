"""Normalización de texto al ESCRIBIR en la base.

── El problema que resuelve ────────────────────────────────────────────────
El sistema de diseño (docs/SISTEMA-DE-DISENO-REFERENCIA.md §3.1) prohíbe el
guion largo `—` en cualquier texto que alguien lea. Se limpiaron los literales
del código y se migraron las filas que ya existían (migración
e91c4a7b2f60), y aun así volvió a aparecer: seis filas nuevas en tres tablas
—parcelas, proyectos y reportes— creadas DESPUÉS de aquella limpieza.

Y es lo esperable. Una migración arregla el pasado; no dice nada del próximo
`INSERT`. Mientras el carácter pueda llegar por un formulario, por un script de
prueba, por el panel de Flask-Admin o por una importación, va a volver.

── Por qué en el ORM y no en los esquemas ──────────────────────────────────
Poner la limpieza en los esquemas de marshmallow cubriría solo las rutas que
validan con marshmallow. Quedarían fuera el panel interno, los scripts de
`backend/scripts/`, el seed y las tareas de Celery, que escriben por el ORM
directamente. Un guardia con agujeros conocidos no es un guardia.

Enganchado a `before_insert`/`before_update` del mapper, TODO lo que pase por
SQLAlchemy queda cubierto por igual, sin que cada sitio tenga que acordarse.

── Por qué una COMA ────────────────────────────────────────────────────────
La migración sí partía en frases y ponía mayúscula, porque ahí se podía mirar
cada valor y decidir. Esto es una red de seguridad que corre a ciegas sobre
cualquier campo: convertir "Milpa chica — Ticul" en "Milpa chica. Ticul"
inventa una frase que nadie escribió, y en un nombre corto queda peor que el
problema.

La primera versión ponía punto medio, y fue un error medible: 39 mensajes de
error del verificador de precios acabaron con un "·" en mitad de una frase,
donde lo que pedía era una coma. Reportado tal cual: "se abusa de los puntos
donde fácilmente podía ir una coma".

La coma nunca produce una mayúscula equivocada ni un corte de frase falso, y en
prosa —que es lo que suele haber en estos campos— se lee sin que nadie note que
hubo una sustitución, que es exactamente lo que tiene que hacer una red de
seguridad. El punto medio se reserva para donde se elige a mano.

Esto NO sustituye escribir bien los literales: es lo que evita que un descuido
llegue a la base y de ahí a la pantalla.
"""

from sqlalchemy import event, inspect
from sqlalchemy.orm import Mapper
from sqlalchemy.types import String, Text

GUION_LARGO = "—"
REEMPLAZO = ","  # coma

# Columnas donde el carácter sería parte del DATO, no puntuación. Una URL con un
# guion largo dentro queda inservible si se toca; un hash, igual.
COLUMNAS_INTOCABLES = frozenset({
    "url",
    "ficha_tecnica_url",
    "proveedor_url",
    "password_hash",
    "token",
    "jti",
    "ruta_archivo",
})


def limpiar(texto):
    """Sustituye el guion largo por una coma, sin dejar espacios dobles."""
    if not isinstance(texto, str) or GUION_LARGO not in texto:
        return texto
    partes = [p.strip() for p in texto.split(GUION_LARGO)]
    return f"{REEMPLAZO} ".join(p for p in partes if p).strip()


def _normalizar(mapper, connection, target):  # noqa: ARG001 - firma de SQLAlchemy
    estado = inspect(target)
    for columna in mapper.columns:
        if columna.key in COLUMNAS_INTOCABLES:
            continue
        if not isinstance(columna.type, (String, Text)):
            continue
        atributo = estado.attrs.get(columna.key)
        if atributo is None:
            continue
        actual = atributo.value
        limpio = limpiar(actual)
        if limpio != actual:
            setattr(target, columna.key, limpio)


def registrar_normalizacion_texto():
    """Engancha la limpieza a TODOS los modelos ya importados.

    Se llama desde `create_app` DESPUÉS de importar los módulos de modelos: el
    evento es del `Mapper` genérico, así que cubre también los que se registren
    más tarde.
    """
    # Sin `propagate`: eso es para escuchar sobre UNA clase mapeada y heredar a
    # sus subclases. Aquí se escucha sobre el `Mapper` genérico, que ya cubre
    # todos los modelos; pasarlo además revienta al arrancar
    # ("'memoized_attribute' object is not iterable").
    event.listen(Mapper, "before_insert", _normalizar)
    event.listen(Mapper, "before_update", _normalizar)
