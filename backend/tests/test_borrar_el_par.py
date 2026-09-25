"""Parcela y su cálculo: borrar, restaurar y purgar el PAR de una vez.

── El defecto ──────────────────────────────────────────────────────────────

Una parcela y su dimensionamiento son dos filas y dos pantallas, pero para
quien las usa son una sola cosa. Y cada borrado ignoraba al otro:

  · mandar la parcela a la papelera dejaba el proyecto VIVO y sin terreno
    que mirar. Medido en la base del piloto: 3 proyectos del usuario 2
    apuntando a parcelas ya eliminadas, todavía en la lista de Proyectos y
    con sus documentos descargables;
  · borrar el proyecto dejaba la parcela;
  · restaurar una devolvía una sola mitad;
  · y purgar la parcela contestaba 409 mientras existiera su proyecto, así
    que borrar el par del todo eran cuatro pasos por dos pantallas.

Reportado tal cual: "anexar en Mis Parcelas una opción para eliminar tanto
la parcela como el proyecto calculado de una vez en una sola pasada […]
opciones variadas de si elimino un proyecto también eliminar su parcela […]
mejorar ese flujo que es bastante molesto estar cambiando y cambiando entre
menús […] tanto si selecciono uno como si selecciono varios".

── Lo que se fija ──────────────────────────────────────────────────────────

Las ocho operaciones (borrar/restaurar/purgar × parcela/proyecto × una/
varias) con su opción recíproca, que por omisión NO se aplica —el
comportamiento de antes sigue siendo el de siempre— y que devuelve el
número EXACTO de lo que se llevó, para que el aviso no tenga que adivinar.
"""
from app import db
from app.calculos.models import ProyectoDimensionamiento
from app.parcelas.models import Parcela

from test_zonas_de_riego import LAT, LNG, _crear_parcela_en_fila, cliente  # noqa: F401


def _con_proyecto(c, H, mecates=4):
    """Una parcela con su dimensionamiento guardado.

    `mecates` distingue una parcela de otra a propósito: `crear_parcela`
    tiene un candado anti-doble-envío de 8 s con clave `nombre+geometría`
    (ver gis/routes.py), así que dos llamadas idénticas seguidas dan 409 —
    correcto para la app, y un tropiezo para una prueba que necesita DOS
    parcelas. Cambiar el número de mecates cambia la geometría.
    """
    # Y en otra FILA por lo mismo: dos parcelas del mismo usuario ya no
    # pueden encimarse (gis/traslape.py).
    pid = _crear_parcela_en_fila(c, H, mecates, punto_equipo=[LNG - 0.0005, LAT], fila=mecates)
    c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H)
    r = c.post("/api/calculos/proyectos/guardar", headers=H,
               json={"parcela_id": pid, "resultado": {"zonas": True}})
    assert r.status_code in (200, 201), r.get_data(as_text=True)
    return pid, r.get_json()["proyecto_id"]


def _estado(pid, prid):
    """`(parcela_en_papelera, proyecto_en_papelera)`; `None` si ya no existe."""
    db.session.expire_all()
    p = db.session.get(Parcela, pid)
    pr = db.session.get(ProyectoDimensionamiento, prid)
    return (None if p is None else p.deleted_at is not None,
            None if pr is None else pr.deleted_at is not None)


# ── Por omisión, nada cambia ────────────────────────────────────────────────

def test_sin_pedirlo_borrar_la_parcela_deja_el_proyecto(app, cliente):
    """El comportamiento de antes sigue disponible: quitar el terreno de la
    lista y conservar el cálculo es un caso legítimo."""
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        r = c.delete(f"/api/gis/parcelas/{pid}", headers=H)
        assert r.status_code == 200
        assert r.get_json()["proyectos"] == 0
        assert _estado(pid, prid) == (True, False)


# ── Borrar el par ───────────────────────────────────────────────────────────

def test_borrar_la_parcela_con_su_proyecto(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        r = c.delete(f"/api/gis/parcelas/{pid}?con_proyecto=1", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["proyectos"] == 1, (
            "el servidor tiene que decir CUÁNTOS se llevó: de ahí sale el aviso")
        assert _estado(pid, prid) == (True, True)


def test_borrar_el_proyecto_con_su_parcela(app, cliente):
    """El espejo: se entra por Proyectos y se va el par."""
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        r = c.delete(f"/api/calculos/proyectos/{prid}?con_parcela=1", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["parcelas"] == 1
        assert _estado(pid, prid) == (True, True)


def test_borrar_varias_parcelas_con_sus_proyectos(app, cliente):
    """Uno y veinte tienen que hacer lo mismo."""
    c, _, H = cliente
    with app.app_context():
        a, pra = _con_proyecto(c, H, 4)
        b, prb = _con_proyecto(c, H, 5)
        r = c.post("/api/gis/parcelas/eliminar-varios", headers=H,
                   json={"ids": [a, b], "con_proyecto": True})
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["proyectos"] == 2
        assert _estado(a, pra) == (True, True)
        assert _estado(b, prb) == (True, True)


def test_el_recuento_masivo_no_cuenta_lo_que_fallo(app, cliente):
    """Una fila que falla deshace su SAVEPOINT, así que su cálculo sigue
    vivo — el número del aviso no puede incluirla."""
    c, _, H = cliente
    with app.app_context():
        a, pra = _con_proyecto(c, H, 6)
        # Un id que no existe: su fila falla y no se lleva nada.
        r = c.post("/api/gis/parcelas/eliminar-varios", headers=H,
                   json={"ids": [a, 99_000_001], "con_proyecto": True})
        assert r.status_code == 200
        cuerpo = r.get_json()
        assert cuerpo["proyectos"] == 1, (
            f"contó {cuerpo['proyectos']} cálculos con una parcela inexistente "
            "en el lote: el número viene de un conteo previo, no de lo que pasó")
        assert _estado(a, pra) == (True, True)


# ── Restaurar el par ────────────────────────────────────────────────────────

def test_restaurar_la_parcela_con_su_proyecto(app, cliente):
    """Si el par se fue junto, vuelve junto — sin ir a la otra pantalla."""
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        c.delete(f"/api/gis/parcelas/{pid}?con_proyecto=1", headers=H)
        assert _estado(pid, prid) == (True, True)

        r = c.post(f"/api/gis/parcelas/{pid}/restaurar?con_proyecto=1", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["proyectos"] == 1
        assert _estado(pid, prid) == (False, False)


def test_restaurar_el_proyecto_con_su_parcela_arregla_un_huerfano(app, cliente):
    """El caso que ya estaba en la base: proyecto vivo, parcela en papelera.

    Restaurar el proyecto con su parcela es la salida de ese estado sin
    tener que adivinar en qué pantalla está la otra mitad.
    """
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        # El huérfano: solo la parcela a la papelera (lo que hacía el
        # borrado de antes), y luego el proyecto.
        c.delete(f"/api/gis/parcelas/{pid}", headers=H)
        c.delete(f"/api/calculos/proyectos/{prid}", headers=H)
        assert _estado(pid, prid) == (True, True)

        r = c.post(f"/api/calculos/proyectos/{prid}/restaurar?con_parcela=1", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["parcelas"] == 1
        assert _estado(pid, prid) == (False, False)


def test_restaurar_varias_con_su_par(app, cliente):
    c, _, H = cliente
    with app.app_context():
        a, pra = _con_proyecto(c, H, 4)
        b, prb = _con_proyecto(c, H, 5)
        c.post("/api/gis/parcelas/eliminar-varios", headers=H,
               json={"ids": [a, b], "con_proyecto": True})
        r = c.post("/api/gis/parcelas/restaurar-varios", headers=H,
                   json={"ids": [a, b], "con_proyecto": True})
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["proyectos"] == 2
        assert _estado(a, pra) == (False, False)
        assert _estado(b, prb) == (False, False)


# ── Purgar el par: el 409 que obligaba a los cuatro pasos ───────────────────

def test_purgar_la_parcela_sola_sigue_bloqueada_por_su_proyecto(app, cliente):
    """No se quita la guarda: purgar un cálculo sin querer no puede ser el
    camino por omisión."""
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        c.delete(f"/api/gis/parcelas/{pid}", headers=H)
        r = c.delete(f"/api/gis/parcelas/{pid}/permanente", headers=H)
        assert r.status_code == 409, r.get_data(as_text=True)
        # Y dice CUÁL lo bloquea, para poder ofrecer ir ahí.
        assert r.get_json()["bloqueado_por"]["id"] == prid
        assert _estado(pid, prid) == (True, False)


def test_purgar_la_parcela_con_su_proyecto_no_da_409(app, cliente):
    """Un paso en vez de cuatro por dos pantallas."""
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        c.delete(f"/api/gis/parcelas/{pid}?con_proyecto=1", headers=H)
        r = c.delete(f"/api/gis/parcelas/{pid}/permanente?con_proyecto=1", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["proyectos"] == 1
        assert _estado(pid, prid) == (None, None), "los dos tienen que desaparecer"


def test_purgar_el_proyecto_con_su_parcela(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        c.delete(f"/api/calculos/proyectos/{prid}?con_parcela=1", headers=H)
        r = c.delete(f"/api/calculos/proyectos/{prid}/permanente?con_parcela=1", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        assert r.get_json()["parcelas"] == 1
        assert _estado(pid, prid) == (None, None)


def test_purgar_el_proyecto_no_se_lleva_una_parcela_activa(app, cliente):
    """Purgar exige papelera, y eso vale también para el arrastre: si no,
    "borrar el proyecto del todo" se llevaría un terreno en uso."""
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        c.delete(f"/api/calculos/proyectos/{prid}", headers=H)   # solo el proyecto
        r = c.delete(f"/api/calculos/proyectos/{prid}/permanente?con_parcela=1", headers=H)
        assert r.status_code == 400, r.get_data(as_text=True)
        assert "papelera" in r.get_json()["error"]
        # Nada se tocó: la parcela sigue activa y el proyecto sin purgar.
        assert _estado(pid, prid) == (False, True)


# ── El límite del piloto ────────────────────────────────────────────────────

def test_una_parcela_en_la_papelera_no_ocupa_cupo(app, cliente):
    """Reportado: "las que están en papelera esas no cuentan como límite".

    Se comprueba por el endpoint que la PANTALLA lee, no solo por la
    función interna: es el número que se enseña antes de intentar nada, y
    tiene que cuadrar con el que el servidor aplica de verdad.
    """
    c, _, H = cliente
    with app.app_context():
        pid, prid = _con_proyecto(c, H)
        antes = c.get("/api/calculos/proyectos/limite", headers=H).get_json()

        # A la papelera SOLO la parcela: su proyecto sigue vivo y aun así
        # no puede ocupar cupo, porque su terreno ya no está en ningún
        # lado de la app.
        c.delete(f"/api/gis/parcelas/{pid}", headers=H)
        despues = c.get("/api/calculos/proyectos/limite", headers=H).get_json()
        assert despues["usados"] == antes["usados"] - 1, (
            f"una parcela en la papelera sigue ocupando cupo "
            f"({antes['usados']} → {despues['usados']})")
        assert despues["restantes"] == antes["restantes"] + 1

        # Y al restaurarla vuelve a contar, sin tocar nada más.
        c.post(f"/api/gis/parcelas/{pid}/restaurar", headers=H)
        vuelta = c.get("/api/calculos/proyectos/limite", headers=H).get_json()
        assert vuelta["usados"] == antes["usados"]
        assert _estado(pid, prid) == (False, False)
