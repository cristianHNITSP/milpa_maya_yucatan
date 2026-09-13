"""Los dos ejes del goteo: entre cintas y entre goteros.

No es una distinción de etiquetado, es de ENRUTAMIENTO. Los dos números
alimentan cosas distintas:

    entre cintas   → denominador de la fracción mojada Y metros de cinta
                     que hay que comprar
    entre goteros  → caudal por metro de cinta, que dimensiona la bomba

Y son de órdenes distintos (0.30-3.00 m contra 0.10-1.00 m). Si un
espaciamiento de goteros de 0.30 m entra como separación de cintas, pasan
dos cosas a la vez y ninguna avisa: la fracción mojada da 0.75/0.30 →
recortada a 1.0, o sea «se riega toda la superficie», que es la
descripción de la aspersión; y los metros de cinta salen 2.5 veces de más.

Estas pruebas son la red que impide justo eso.
"""

import pytest

from app.calculos.desde_parcela import (
    EJE_CINTAS,
    EJE_GOTEROS,
    separacion_con_origen,
)


class _PresetFalso:
    def __init__(self, separacion_m):
        self.separacion_m = separacion_m


class _ParcelaFalsa:
    """Lo mínimo que `separacion_con_origen` mira."""

    id = None  # sin id, `_separacion_sugerida` devuelve None sin ir a la base

    def __init__(self, **campos):
        self.separacion_cintas_m = None
        self.separacion_goteros_m = None
        self.separacion_preset = None
        self.gotero_preset = None
        for k, v in campos.items():
            setattr(self, k, v)


# ── La precedencia, que es una sola para los dos ejes ───────────────────

def test_la_medida_a_mano_manda_sobre_el_preset():
    """Quien fue con la cinta métrica gana. Siempre."""
    p = _ParcelaFalsa(separacion_cintas_m=0.85,
                      separacion_preset=_PresetFalso(0.75))
    assert separacion_con_origen(p, EJE_CINTAS) == (0.85, "medida")


def test_el_preset_manda_sobre_la_sugerencia_del_cultivo():
    """El preset lo eligió una persona mirando SU parcela.

    La sugerencia del cultivo es un valor de catálogo igual para todo el
    estado. Una elección explícita no puede perder contra un promedio.
    """
    p = _ParcelaFalsa(separacion_preset=_PresetFalso(1.20))
    assert separacion_con_origen(p, EJE_CINTAS) == (1.20, "preset")


def test_sin_nada_se_dice_que_no_se_sabe():
    """`None` y 'sin_dato', no un número plausible.

    Inventar aquí un 0.75 sería peor que no saber: se leería como un dato
    y escalaría el agua.
    """
    assert separacion_con_origen(_ParcelaFalsa(), EJE_CINTAS) == (None, "sin_dato")


def test_el_cultivo_no_sugiere_separacion_de_GOTEROS():
    """El espaciamiento de goteros es de la MANGUERA, no de la planta.

    El marco de siembra dice cada cuánto va una hilera; no dice nada de
    cada cuánto trae un gotero la cinta que se compre. Caer a la
    sugerencia del cultivo en este eje sería mezclar dos cosas que no se
    parecen ni en el orden de magnitud.
    """
    p = _ParcelaFalsa(separacion_goteros_m=None, gotero_preset=None)
    assert separacion_con_origen(p, EJE_GOTEROS) == (None, "sin_dato")

    p = _ParcelaFalsa(gotero_preset=_PresetFalso(0.30))
    assert separacion_con_origen(p, EJE_GOTEROS) == (0.30, "preset")


def test_los_dos_ejes_no_se_pisan():
    """Declarar uno no puede contestar por el otro."""
    p = _ParcelaFalsa(separacion_cintas_m=0.80, separacion_goteros_m=0.30)
    assert separacion_con_origen(p, EJE_CINTAS) == (0.80, "medida")
    assert separacion_con_origen(p, EJE_GOTEROS) == (0.30, "medida")


# ── El catálogo, con sus dos ejes separados ─────────────────────────────

def test_el_catalogo_separa_los_dos_ejes_por_magnitud(app):
    """Las dos listas no se solapan, y eso es lo que las hace distinguibles.

    Si un preset de goteros midiera 0.80 m, la pregunta «¿de qué me
    hablas?» dejaría de tener respuesta comprobable.
    """
    from app.parcelas.models import SeparacionCintaPreset

    with app.app_context():
        cintas = SeparacionCintaPreset.query.filter_by(
            eje="entre_cintas", activo=True).all()
        goteros = SeparacionCintaPreset.query.filter_by(
            eje="entre_goteros", activo=True).all()

    assert cintas and goteros, "los dos ejes tienen que estar sembrados"
    assert min(float(c.separacion_m) for c in cintas) >= 0.30
    assert max(float(g.separacion_m) for g in goteros) <= 0.50


def test_el_listado_filtra_por_eje(app):
    """Sin filtro devuelve todo —para no romper a quien llamaba antes—
    pero quien pinta una pregunta concreta pide su eje, o enseñaría las
    dos listas revueltas."""
    cliente = app.test_client()

    todo = cliente.get("/api/parcelas/separaciones-preset")
    solo_cintas = cliente.get("/api/parcelas/separaciones-preset?eje=entre_cintas")
    solo_goteros = cliente.get("/api/parcelas/separaciones-preset?eje=entre_goteros")
    invalido = cliente.get("/api/parcelas/separaciones-preset?eje=inventado")

    n_todo = len(todo.get_json()["separaciones"])
    n_c = len(solo_cintas.get_json()["separaciones"])
    n_g = len(solo_goteros.get_json()["separaciones"])

    assert n_c and n_g and n_todo == n_c + n_g
    assert invalido.status_code == 400
    # Y cada fila dice de qué eje es, para que nadie tenga que adivinarlo.
    assert all(s["eje"] == "entre_cintas"
               for s in solo_cintas.get_json()["separaciones"])


# ── El rango es lo que caza la pregunta contestada al revés ─────────────

def _patch(app, parcela_id, usuario_id, cuerpo):
    """PATCH autenticado, DEVOLVIENDO la configuración como estaba.

    Apagar el CSRF y no volver a encenderlo deja la aplicación tocada para
    todo lo que corra después en la misma sesión de pruebas: las que sí
    esperan el CSRF encendido fallan al preparar el cliente, y el fallo
    aparece en OTRO archivo, que es lo que lo vuelve difícil de encontrar.
    """
    from flask_jwt_extended import create_access_token

    previo = app.config.get("JWT_COOKIE_CSRF_PROTECT")
    app.config["JWT_COOKIE_CSRF_PROTECT"] = False
    try:
        token = create_access_token(identity=str(usuario_id),
                                    additional_claims={"nivel": 20})
        cliente = app.test_client()
        cliente.set_cookie("access_token_cookie", token, domain="localhost")
        return cliente.patch(f"/api/gis/parcelas/{parcela_id}", json=cuerpo)
    finally:
        app.config["JWT_COOKIE_CSRF_PROTECT"] = previo


# ── Hasta dónde llega el rango, y hasta dónde NO ────────────────────────
#
# El tope de 1 m en el eje de goteros caza las confusiones GRUESAS —una
# separación de cintas de 1.5 m, o un valor capturado en centímetros— pero
# NO puede cazar las finas: 0.75 m es un espaciamiento legítimo de goteros
# de botón, así que entra por derecho propio aunque en esa parcela fuera
# en realidad la separación entre mangueras.
#
# Eso no es un agujero del rango: es su límite. Lo que impide de verdad la
# confusión es que sean DOS columnas y DOS preguntas distintas, no que el
# número parezca sospechoso. El rango es la segunda línea, no la primera.


@pytest.mark.parametrize("cuerpo,porque", [
    ({"separacion_goteros_m": 1.5},
     "1.5 m es una separación de CINTAS metida en la casilla de goteros"),
    ({"separacion_goteros_m": 30},
     "capturado en centímetros"),
    ({"separacion_goteros_m": 0},
     "cero goteros de separación no existe"),
    ({"gotero_preset_id": 999999},
     "un preset que no existe"),
])
def test_el_servidor_rechaza_el_eje_equivocado(app, cuerpo, porque):
    from app.parcelas.models import Parcela

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if parcela is None:
            pytest.skip("no hay ninguna parcela con la que probar")
        r = _patch(app, parcela.id, parcela.usuario_id, cuerpo)

    assert r.status_code == 400, f"debería rechazar: {porque}"
    assert (r.get_json() or {}).get("error"), (
        "un 400 sin explicación no le sirve a quien lo recibe")


def test_un_preset_de_cintas_no_vale_como_preset_de_goteros(app):
    """La tabla es una, los ejes son dos.

    Aceptar aquí un preset de 0.75 m entre líneas guardaría un
    espaciamiento de goteros imposible y triplicaría el caudal por metro.
    """
    from app.parcelas.models import Parcela, SeparacionCintaPreset

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        de_cintas = SeparacionCintaPreset.query.filter_by(
            eje="entre_cintas", activo=True).first()
        if parcela is None or de_cintas is None:
            pytest.skip("faltan datos con los que probar")
        r = _patch(app, parcela.id, parcela.usuario_id,
                   {"gotero_preset_id": de_cintas.id})

    assert r.status_code == 400


def test_el_rango_por_si_solo_no_caza_la_confusion_fina(app):
    """Y por eso los dos ejes son dos columnas, no una con bandera.

    0.75 m cabe en el rango de goteros —existen goteros de botón a esa
    distancia— así que el servidor lo acepta y hace bien. Si los dos ejes
    compartieran campo, esa misma respuesta habría contestado en silencio
    a la pregunta equivocada y nadie tendría cómo notarlo.
    """
    from app.parcelas.models import Parcela

    with app.app_context():
        parcela = Parcela.query.filter(Parcela.deleted_at.is_(None)).first()
        if parcela is None:
            pytest.skip("no hay ninguna parcela con la que probar")
        r = _patch(app, parcela.id, parcela.usuario_id,
                   {"separacion_goteros_m": 0.75})
        assert r.status_code == 200

        # Y lo importante: no ha tocado el OTRO eje.
        from app import db
        db.session.expire_all()
        recargada = db.session.get(Parcela, parcela.id)
        assert float(recargada.separacion_goteros_m) == pytest.approx(0.75)

        # Se deja como estaba para no ensuciar la base de pruebas.
        _patch(app, parcela.id, parcela.usuario_id,
               {"separacion_goteros_m": None})


# ── La clasificación del suelo, anclada a fuente publicada ──────────────

def test_cada_tipo_de_suelo_dice_su_nombre_maya_y_su_equivalencia(app):
    """La clasificación tiene referencia; el ancho de banda todavía no.

    Son dos cosas distintas y el catálogo tiene que poder decirlo por
    separado. La clasificación sale de Palma-López & Bautista (2019),
    publicada, revisada, con mapa de TODO el estado y equivalencia a la
    World Reference Base — que es la cobertura que hace falta cuando se
    dimensionan 106 municipios y no una parcela.

    Y el ancho de banda tiene la SUYA, que es otra: la Tabla 7-14 del
    National Engineering Handbook del USDA-NRCS. Son dos referencias
    porque son dos preguntas distintas —qué suelo es esto, y cuánto moja
    el goteo en él— y una sola cita cubriendo las dos sería una prestada.

    Esta prueba nació exigiendo lo contrario: que la `fuente` dijera que
    el ancho NO estaba respaldado, porque entonces no lo estaba. Se puso
    roja al aparecer la tabla del USDA, que es exactamente su trabajo.
    """
    from app.parcelas.models import TexturaSuelo

    with app.app_context():
        suelos = TexturaSuelo.query.filter_by(activo=True).all()

    assert suelos, "el catálogo de suelos no puede estar vacío"
    for s in suelos:
        assert s.nombre_maya, s.clave
        assert s.equivalencia_wrb, s.clave
        fuente = s.fuente or ""
        # Las dos citas, cada una para lo suyo.
        assert "Palma-López" in fuente, f"{s.clave}: falta la clasificación"
        assert "USDA" in fuente, f"{s.clave}: falta el ancho de banda"
        # Y la salvedad del caudal, que es lo que explica por qué nuestros
        # valores quedan por debajo de la tabla sin estar mal.
        assert "L/h" in fuente, f"{s.clave}: falta la salvedad del caudal"


def test_el_catalogo_concuerda_con_la_tabla_del_usda(app):
    """Los valores que llevaban años sin cita resultaron ser buenos.

    USDA-NRCS (2013), NEH Parte 623 cap. 7, Tabla 7-14, ancho de franja
    húmeda por clase textural a 76 cm de profundidad: gruesa 46 cm, media
    91, fina 107.

    Nuestro arenoso da 45 y el arcilloso 110 — dentro del 3 % en los dos.
    El franco queda un 18 % por debajo, y esa diferencia tiene una razón
    física: la tabla es para un emisor puntual de 3.785 L/h y la cinta
    entrega alrededor de 1 L/h por gotero. Menos caudal moja menos a lo
    ancho, así que quedar por debajo es la dirección correcta.
    """
    from app.parcelas.models import TexturaSuelo

    USDA = {"arenoso": 0.46, "arcilloso": 1.07}

    with app.app_context():
        suelos = {t.clave: float(t.ancho_mojado_m)
                  for t in TexturaSuelo.query.all()}

    for clave, referencia in USDA.items():
        assert abs(suelos[clave] - referencia) / referencia < 0.05, clave

    # El franco queda por debajo, nunca por encima: pasarse del valor de
    # la tabla con menos caudal sería físicamente al revés.
    assert suelos["franco"] < 0.91

    # Y el orden es el de la física: más arcilla, más ancha la banda.
    assert (suelos["arenoso"] < suelos["franco_arenoso"] < suelos["franco"]
            < suelos["franco_arcilloso"] < suelos["arcilloso"])


def test_el_vocabulario_del_catalogo_es_el_del_agricultor(app):
    """Kankab y akalche, no «franco-arcilloso».

    La pregunta que ve el agricultor y la referencia que la respalda
    tienen que hablar el mismo idioma, o la cita respalda otra cosa.
    """
    from app.parcelas.models import TexturaSuelo

    with app.app_context():
        nombres = " ".join(
            (t.nombre_maya or "") for t in TexturaSuelo.query.all()).lower()

    assert "k'ankab" in nombres or "kankab" in nombres
    assert "ak'alche" in nombres or "akalche" in nombres
