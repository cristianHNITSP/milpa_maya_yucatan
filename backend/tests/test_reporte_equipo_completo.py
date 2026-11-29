"""Que el PDF enseñe el MISMO equipo que la pantalla.

El defecto que esto fijaba: `_generar_reporte` rearmaba la propuesta
preguntándole otra vez al catálogo, con menos datos que el motor, y el
documento salía diciendo que NINGÚN equipo cumplía en proyectos cuyo cálculo
sí lo tenía. Hoy cada zona guarda su propuesta completa (`propuesta.cumplen`,
con precios y tiendas), así que el documento la LEE en vez de rehacerla: la
divergencia no se vigila, se elimina. Estas pruebas fijan eso.
"""
import ast
import io
from pathlib import Path

from pypdf import PdfReader

RAIZ = Path(__file__).resolve().parents[1] / "app"


def test_el_reporte_no_vuelve_a_preguntarle_al_catalogo():
    """Si alguien reintroduce la consulta al catálogo en el worker, vuelve a
    haber dos listas de equipo que pueden no coincidir."""
    arbol = ast.parse((RAIZ / "tasks.py").read_text(encoding="utf-8"))
    llamadas = [n for n in ast.walk(arbol)
                if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)
                and n.func.id == "equipo_que_cumple"]
    assert not llamadas, "el documento tiene que leer la propuesta guardada"


class _Proyecto:
    id = 1
    nombre_proyecto = "Prueba"
    parcela = None
    updated_at = None
    created_at = None


def test_el_pdf_lista_el_equipo_guardado():
    from app.reportes import generador

    bomba = {"marca": "Marca&Co", "modelo": "BOMBA-GUARDADA-1", "tipo_bomba": "sumergible",
             "caudal_max_m3h": 3, "carga_max_m": 40, "precio_mxn": 1000,
             "enlaces": [{"tienda": "Tienda X", "url": "https://x.example/b", "precio_mxn": 1000}]}
    resultado = {
        "hidraulica": {"cdt_calculada_m": 30, "caudal_diseno_m3h": 1.5, "tipo_riego": "goteo"},
        "ingenieria": {"potencia_fv_kwp": 0.5, "potencia_hidraulica_w": 300},
        "agronomia": {"desglose_mensual": [], "mes_critico": {"mes": 4}, "metodos_riego": ["goteo"]},
        "propuesta": {"cumplen": {"bombas": [bomba]},
                      "requisitos": {"caudal_min_m3h": 1.5, "carga_min_m": 30},
                      "costo_estimado": {"total_mxn": 1000, "categorias": []}},
    }
    zonas = [{"numero": 1, "area_ha": 0.1, "resultados": {"neutro": resultado}}]
    texto = "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(
        generador.construir_pdf(_Proyecto(), zonas))).pages)
    assert "BOMBA-GUARDADA-1" in texto and "Marca&Co" in texto
    assert "https://x.example/b" in texto, "y su tienda, en las referencias"


def test_el_pdf_y_los_avisos_muestran_el_mensaje_de_datos_estimados():
    from app.reportes import generador

    msg = "Bomba ACME X1: el valor de carga máxima (mediana de 4 bombas) es estimado por el asistente."
    resultado = {
        "hidraulica": {"cdt_calculada_m": 30, "caudal_diseno_m3h": 1.5, "tipo_riego": "goteo"},
        "ingenieria": {"potencia_fv_kwp": 0.5, "potencia_hidraulica_w": 300},
        "agronomia": {"desglose_mensual": [], "mes_critico": {"mes": 4}, "metodos_riego": ["goteo"]},
        "propuesta": {"avisos": [{"codigo": "datos_estimados", "mensaje": msg,
                                  "producto": {"tipo": "bomba", "id": 1}, "campos": ["carga_max_m"]}],
                      "cumplen": {"bombas": [{"marca": "ACME", "modelo": "X1", "tipo_bomba": "sumergible",
                                              "precio_mxn": 1000}]},
                      "requisitos": {"caudal_min_m3h": 1.5, "carga_min_m": 30},
                      "costo_estimado": {"total_mxn": 1000, "categorias": []}},
    }
    assert msg in generador._avisos_de(resultado, {"numero": 1})
    zonas = [{"numero": 1, "area_ha": 0.1, "resultados": {"neutro": resultado}}]
    texto = " ".join(" ".join((p.extract_text() or "").split()) for p in PdfReader(io.BytesIO(
        generador.construir_pdf(_Proyecto(), zonas))).pages)
    assert "Bomba ACME X1" in texto and "es estimado por el asistente" in texto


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
