"""Una propuesta guardada deja de valer cuando cambia lo que la produjo.

── El defecto ──────────────────────────────────────────────────────────────

Lo ÚNICO que marcaba un dimensionamiento como obsoleto era cambiar el TRAZO
(`gis/routes.py::actualizar_parcela`). Todos los demás caminos que mueven las
entradas del cálculo lo dejaban intacto, así que la pantalla seguía enseñando
la bomba, el CDT, los equipos y el costo VIEJOS presentados como la propuesta
vigente de la parcela:

  · mover el pozo de la Zona 1        PATCH /parcelas/<id>
  · mover el pozo de una zona 2+      PATCH /parcelas/<id>/zonas/<n>
  · girar el equipo                   (los dos de arriba)
  · redibujar la tubería              (los dos de arriba)
  · anexar una zona                   POST /parcelas/<id>/zonas
  · quitar una zona                   DELETE /parcelas/<id>/zonas/<n>
  · repartir mecates entre bombas     POST /parcelas/<id>/zonas/reasignar

Y de rebote: como la propuesta contaba como vigente, los paneles de entrada
del detalle ("Riego por cultivo", "Riego medido") se quedaban bloqueados
protegiendo un cálculo que ya no describía nada.

Reportado tal cual: "al momento de editar los pozos los cálculos anteriores
se invalidan y ya no deben mostrarse, hasta que ya nuevamente calcule".

── Lo que se fija aquí ─────────────────────────────────────────────────────

La huella `ProyectoDimensionamiento.firma_entradas`
(`por_zona.firma_de_instalacion`) se compara al LEER, así que no hay endpoint
que se pueda olvidar. Estas pruebas fijan las dos mitades, que son igual de
importantes:

  1. NO da falsos positivos: guardar y volver a guardar la MISMA parcela
     —que es lo que hace la app en cada paso— no puede dejar la propuesta
     obsoleta al instante. Si esto falla, el arreglo es peor que el defecto.
  2. SÍ detecta cada camino que mueve la instalación.
"""
from app import db
from app.calculos import por_zona
from app.calculos.models import ProyectoDimensionamiento
from app.parcelas.models import Parcela

from test_zonas_de_riego import D, LAT, LNG, _crear_parcela_en_fila, cliente  # noqa: F401


def _calcular_y_guardar(c, H, pid):
    c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H)
    r = c.post("/api/calculos/proyectos/guardar", headers=H,
               json={"parcela_id": pid, "resultado": {"zonas": True}})
    assert r.status_code in (200, 201), r.get_data(as_text=True)
    return r.get_json()["proyecto_id"]


def _propuesta(c, H, pid):
    """La `propuesta` tal como la lee la pantalla (utils/parcelasGuardadas.js)."""
    lista = c.get("/api/gis/parcelas", headers=H).get_json()["parcelas"]
    fila = next(p for p in lista if p["id"] == pid)
    return fila["propuesta"]


# ── 1. Sin falsos positivos ─────────────────────────────────────────────────

def test_guardar_no_deja_la_propuesta_obsoleta_al_instante(app, cliente):
    """La mitad que más importa: si la huella no casara consigo misma, cada
    cálculo nacería muerto y la pantalla nunca enseñaría una propuesta."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        prid = _calcular_y_guardar(c, H, pid)

        pr = db.session.get(ProyectoDimensionamiento, prid)
        assert pr.firma_entradas, "guardar tiene que sellar la huella"
        assert pr.entradas_cambiaron() is False

        prop = _propuesta(c, H, pid)
        assert prop["estado"] == "calculado"
        assert prop["entradas_cambiaron"] is False
        # Y las cifras están ahí: es lo que la tarjeta enseña.
        assert prop["cdt_m"] is not None


def test_reguardar_la_misma_parcela_no_la_invalida(app, cliente):
    """La app reenvía celdas, pozo y red en cada guardado del asistente. Si
    eso moviera la huella, editar el nombre tiraría el dimensionamiento."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        _calcular_y_guardar(c, H, pid)
        antes = _propuesta(c, H, pid)

        # `?esquinas=1`: sin él las celdas vienen en forma de LECTURA (sin
        # los vértices) y el PATCH no puede reconstruirlas — ahora contesta
        # 400 en vez de borrar el reparto, ver `_construir_celdas`.
        fila = next(p for p in c.get("/api/gis/parcelas?esquinas=1", headers=H)
                    .get_json()["parcelas"] if p["id"] == pid)
        # El MISMO contenido, otra vez, por el camino real.
        for _ in range(2):
            r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={
                "celdas": fila["celdas"],
                "punto_equipo": fila["punto_equipo"],
                "orientacion_equipo_grados": fila["orientacion_equipo_grados"],
                "red_conduccion": fila["red_conduccion"],
            })
            assert r.status_code == 200, r.get_data(as_text=True)
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is False
        assert _propuesta(c, H, pid)["cdt_m"] == antes["cdt_m"]


def test_cambiar_el_nombre_no_invalida_el_dimensionamiento(app, cliente):
    """`firma_de_entradas` (la del precálculo) usa `updated_at`, así que
    CUALQUIER escritura la mueve. Por eso la de la propuesta es por
    contenido: el nombre no cambia ningún número."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        _calcular_y_guardar(c, H, pid)
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"nombre": "Otro nombre"})
        assert r.status_code == 200
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is False


# ── 2. Cada camino que mueve la instalación SÍ invalida ─────────────────────

def test_mover_el_pozo_de_la_zona_1_invalida(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        _calcular_y_guardar(c, H, pid)
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H,
                    json={"punto_equipo": [LNG - 0.0015, LAT + 0.0004]})
        assert r.status_code == 200, r.get_data(as_text=True)
        prop = _propuesta(c, H, pid)
        assert prop["entradas_cambiaron"] is True
        # Y la pantalla lo ve como "dejó de valer" por el MISMO campo que ya
        # sabe leer, sin tener que aprender uno nuevo.
        assert prop["estado"] == "obsoleto"


def test_girar_el_equipo_invalida(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        _calcular_y_guardar(c, H, pid)
        c.patch(f"/api/gis/parcelas/{pid}", headers=H,
                json={"orientacion_equipo_grados": 137.5})
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is True


def test_anexar_y_quitar_una_zona_invalida(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        _calcular_y_guardar(c, H, pid)

        r = c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
                   json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        assert r.status_code == 201, r.get_data(as_text=True)
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is True, "anexar una zona"

        # Y al revés: con la propuesta rehecha, quitarla vuelve a invalidar.
        _calcular_y_guardar(c, H, pid)
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is False
        r = c.delete(f"/api/gis/parcelas/{pid}/zonas/2", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is True, "quitar una zona"


def test_mover_el_pozo_de_una_zona_extra_invalida(app, cliente):
    """El camino que el PATCH de la parcela NO cubre: las zonas 2 en
    adelante viven en su propia tabla y su propio endpoint."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        _calcular_y_guardar(c, H, pid)
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is False

        r = c.patch(f"/api/gis/parcelas/{pid}/zonas/2", headers=H,
                    json={"punto_equipo": [LNG + 6 * D + 0.0015, LAT + 0.0004]})
        assert r.status_code == 200, r.get_data(as_text=True)
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is True


def test_repartir_los_mecates_entre_bombas_invalida(app, cliente):
    """Reasignar no toca ningún pozo: cambia QUÉ riega cada bomba, y con
    ello la superficie y los cultivos de cada zona."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        _calcular_y_guardar(c, H, pid)
        antes = _propuesta(c, H, pid)
        assert antes["entradas_cambiaron"] is False

        r = c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        assert r.status_code == 200, r.get_data(as_text=True)
        cambios = r.get_json().get("cambios")
        # Si el reparto no movió ningún mecate, no hay nada que invalidar y
        # la prueba no tendría contenido: se comprueba lo uno o lo otro.
        if cambios:
            assert _propuesta(c, H, pid)["entradas_cambiaron"] is True
        else:
            assert _propuesta(c, H, pid)["entradas_cambiaron"] is False


# ── 3. Un proyecto SIN huella no se da por obsoleto ────────────────────────

def test_un_proyecto_de_antes_de_la_huella_no_se_marca_obsoleto(app, cliente):
    """Los proyectos guardados antes de que existiera la columna tienen
    `firma_entradas = NULL`. No se SABE con qué entradas se calcularon, y no
    saber no es "está mal": borrar de la pantalla un dimensionamiento bueno
    sería peor que el defecto que esto arregla."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        prid = _calcular_y_guardar(c, H, pid)
        pr = db.session.get(ProyectoDimensionamiento, prid)
        pr.firma_entradas = None
        db.session.commit()
        assert pr.entradas_cambiaron() is False
        # Y aunque la parcela cambie después, sigue sin poder afirmarse.
        c.patch(f"/api/gis/parcelas/{pid}", headers=H,
                json={"punto_equipo": [LNG - 0.0020, LAT]})
        assert _propuesta(c, H, pid)["entradas_cambiaron"] is False


def test_la_huella_es_estable_y_distingue_lo_que_importa(app, cliente):
    """Prueba de mesa de `firma_de_instalacion`, sin endpoints de por medio."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        p = db.session.get(Parcela, pid)
        base = por_zona.firma_de_instalacion(p)
        assert por_zona.firma_de_instalacion(p) == base, "tiene que ser estable"

        p.nombre = "no cambia el cálculo"
        db.session.flush()
        assert por_zona.firma_de_instalacion(p) == base

        p.orientacion_equipo_grados = 42
        db.session.flush()
        assert por_zona.firma_de_instalacion(p) != base
        db.session.rollback()


# ── 4. Y lo que se descubrió por el camino ──────────────────────────────────

def test_un_reparto_sin_esquinas_no_borra_el_que_habia(app, cliente):
    """Encontrado verificando lo de arriba, y es pérdida de datos silenciosa.

    El PATCH de `celdas` BORRA todas las filas y pone las del payload. Una
    celda sin `esquinas` se saltaba sin decir nada, así que mandar las celdas
    en forma de LECTURA —lo que devuelve `GET /api/gis/parcelas` SIN
    `?esquinas=1`— dejaba la parcela sin un solo mecate pintado y contestaba
    200. El frontend siempre manda `esquinas`, así que no se veía; pero
    estaba a un parámetro de distancia.
    """
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        antes = c.get("/api/gis/parcelas", headers=H).get_json()["parcelas"]
        celdas_lectura = next(p for p in antes if p["id"] == pid)["celdas"]
        assert celdas_lectura, "la parcela de prueba tiene que tener mecates"
        assert not any(v.get("esquinas") for v in celdas_lectura.values()), (
            "sin ?esquinas=1 la lectura NO trae vértices: es justo el payload "
            "que rompía")

        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H,
                    json={"celdas": celdas_lectura})
        assert r.status_code == 400, r.get_data(as_text=True)
        assert "esquinas" in r.get_json()["error"]

        # Y lo que importa: el reparto sigue ahí.
        despues = c.get("/api/gis/parcelas", headers=H).get_json()["parcelas"]
        assert next(p for p in despues if p["id"] == pid)["celdas"] == celdas_lectura

        # Con `?esquinas=1` sí se puede reguardar, y no cambia nada.
        con = next(p for p in c.get("/api/gis/parcelas?esquinas=1", headers=H)
                   .get_json()["parcelas"] if p["id"] == pid)["celdas"]
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"celdas": con})
        assert r.status_code == 200, r.get_data(as_text=True)
        final = c.get("/api/gis/parcelas", headers=H).get_json()["parcelas"]
        assert next(p for p in final if p["id"] == pid)["celdas"] == celdas_lectura


def test_un_reparto_vacio_a_proposito_sigue_valiendo(app, cliente):
    """`{}` es "quítalos todos", y eso es legítimo: no puede confundirse con
    el payload malformado de arriba."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"celdas": {}})
        assert r.status_code == 200, r.get_data(as_text=True)
        lista = c.get("/api/gis/parcelas", headers=H).get_json()["parcelas"]
        assert next(p for p in lista if p["id"] == pid)["celdas"] == {}


# ── 5. Y el PDF tampoco sale de un cálculo que dejó de valer ───────────────

def test_no_se_emite_documento_de_una_propuesta_que_dejo_de_valer(app, cliente):
    """Esconder la cifra en pantalla y dejar imprimirla es el peor de los dos
    mundos: un PDF sale de la app, se imprime y se lleva a una ventanilla."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        prid = _calcular_y_guardar(c, H, pid)

        # Recién guardado SÍ se puede pedir (`forzar` para no topar con el
        # documento que el propio guardado encola).
        r = c.post(f"/api/reportes/proyectos/{prid}", headers=H,
                   json={"tipo": "propuesta", "forzar": True})
        assert r.status_code in (200, 202), r.get_data(as_text=True)

        # Se mueve el pozo: el dimensionamiento deja de describir la parcela.
        c.patch(f"/api/gis/parcelas/{pid}", headers=H,
                json={"punto_equipo": [LNG - 0.0018, LAT + 0.0005]})
        r = c.post(f"/api/reportes/proyectos/{prid}", headers=H,
                   json={"tipo": "propuesta"})
        assert r.status_code == 409, r.get_data(as_text=True)
        assert r.get_json()["codigo"] == "entradas_cambiaron"

        # `forzar` sigue pasando por encima: existe para soporte (rehacer un
        # PDF que salió mal sin tocar el proyecto).
        r = c.post(f"/api/reportes/proyectos/{prid}", headers=H,
                   json={"tipo": "propuesta", "forzar": True})
        assert r.status_code in (200, 202), r.get_data(as_text=True)
