"""Que el PDF pregunte al catálogo lo MISMO que pregunta la pantalla.

El defecto que esta prueba fija: `_generar_reporte` en `tasks.py` rearma la
propuesta desde lo guardado —no la recalcula con `brain.py`— y llamaba a
`equipo_que_cumple` con 7 de sus 13 entradas. Las seis que faltaban no eran
adorno: sin `caudal_requerido_m3h` ninguna bomba pasa el filtro de gasto, sin
`conduccion` y `distribucion` no hay tubería ni cinta, y sin
`estructura_de_paneles` no hay riel. El documento salía diciendo que NINGÚN
elemento del catálogo cumplía y sin los metros de material, en proyectos cuyo
cálculo sí los tenía.

Un argumento que falta no rompe nada —todos tienen valor por omisión—, así que
ni el intérprete ni las pruebas de cálculo lo iban a ver. Por eso se comprueba
la FORMA de la llamada: se leen los dos sitios que llaman a `equipo_que_cumple`
(`brain.py`, que es el que manda, y `tasks.py`) y se exige que el segundo nombre
todo lo que nombra el primero. Es la divergencia entre los dos, no el valor de
ninguno, lo que produjo el defecto.
"""
import ast
import inspect
from pathlib import Path

from app.calculos.selector import equipo_que_cumple

RAIZ = Path(__file__).resolve().parents[1] / "app"


def _argumentos_de_la_llamada(ruta: Path) -> set[str]:
    """Los nombres que `ruta` le pasa a `equipo_que_cumple`, por keyword."""
    arbol = ast.parse(ruta.read_text(encoding="utf-8"))
    for nodo in ast.walk(arbol):
        if (isinstance(nodo, ast.Call)
                and isinstance(nodo.func, ast.Name)
                and nodo.func.id == "equipo_que_cumple"):
            return {kw.arg for kw in nodo.keywords if kw.arg}
    raise AssertionError(f"no hay ninguna llamada a equipo_que_cumple en {ruta}")


def test_el_reporte_pasa_los_mismos_argumentos_que_el_motor():
    del_motor = _argumentos_de_la_llamada(RAIZ / "calculos" / "brain.py")
    del_reporte = _argumentos_de_la_llamada(RAIZ / "tasks.py")

    faltan = del_motor - del_reporte
    assert not faltan, (
        "El PDF le pregunta al catálogo con menos datos que la pantalla, así "
        "que va a enseñar menos equipo que ella —y con los filtros de caudal, "
        f"tubería y estructura vacíos, ninguno. Faltan: {sorted(faltan)}")


def test_ningun_sitio_inventa_argumentos():
    """Un nombre de más es un `TypeError` en producción, no aquí."""
    validos = set(inspect.signature(equipo_que_cumple).parameters)
    for ruta in (RAIZ / "calculos" / "brain.py", RAIZ / "tasks.py"):
        sobran = _argumentos_de_la_llamada(ruta) - validos
        assert not sobran, f"{ruta.name} pasa argumentos que no existen: {sorted(sobran)}"


# ── Qué escenario guardado se lee ────────────────────────────────────────
#
# El segundo defecto de la misma tanda, y el que quedaba en pie después de
# completar la llamada de arriba: `.get("neutro")` a secas. Tres de los cinco
# proyectos guardados de esta base solo tienen el escenario 'estudio', así que
# el documento se quedaba sin conducción, sin distribución y sin caudal —y con
# el filtro de caudal en cero, ninguna bomba pasa—. La causa no era el catálogo,
# era no preguntarle con los datos puestos.

class _ProyectoFalso:
    def __init__(self, escenario, guardados):
        self.escenario = escenario
        self.escenarios_calculados = guardados

    detalle_guardado = None  # se enlaza abajo al método real


def _proyecto(escenario, guardados):
    from app.calculos.models import ProyectoDimensionamiento
    p = _ProyectoFalso(escenario, guardados)
    p.detalle_guardado = ProyectoDimensionamiento.detalle_guardado.__get__(p)
    return p


def test_lee_el_escenario_propio_cuando_esta():
    p = _proyecto("neutro", {"neutro": {"a": 1}, "estudio": {"a": 2}})
    assert p.detalle_guardado() == ({"a": 1}, "neutro")
    assert p.detalle_guardado("estudio") == ({"a": 2}, "estudio")


def test_cae_al_que_haya_y_dice_cual():
    """Sin esto el PDF y el modal salían vacíos culpando al catálogo."""
    p = _proyecto("neutro", {"estudio": {"a": 2}})
    detalle, clave = p.detalle_guardado("neutro")
    assert detalle == {"a": 2}
    # La clave vuelve para que quien pinte pueda AVISAR de que los supuestos
    # no son los del proyecto. Devolver solo el dict escondería el cambio.
    assert clave == "estudio"


def test_sin_nada_guardado_no_inventa():
    for guardados in ({}, None, {"neutro": None}, "no es un dict"):
        assert _proyecto("neutro", guardados).detalle_guardado() == (None, None)
