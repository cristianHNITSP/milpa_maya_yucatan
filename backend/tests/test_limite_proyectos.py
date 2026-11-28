"""El tope de parcelas dimensionadas del piloto — SIMDES.

Se cuenta sobre PROYECTOS y no sobre parcelas a propósito: trazar el
terreno es libre y lo que se acota es dimensionar, que es lo que consume
cálculo, documento y revisión.
"""
from uuid import uuid4

import pytest

from app import db
from app.calculos.models import ProyectoDimensionamiento
from app.calculos.routes import _tope_de_proyectos
from app.data import MAX_PROYECTOS_POR_USUARIO
from app.parcelas.models import Parcela


# Una más que el tope, para poder contrastar contra una parcela SIN proyecto.
MAX_A_CREAR = MAX_PROYECTOS_POR_USUARIO + 2


@pytest.fixture
def usuario_limpio(app):
    """Un usuario propio, recién creado y sin un solo proyecto.

    No se reutiliza uno de desarrollo porque la prueba CUENTA sus filas: con
    un usuario compartido, el resultado dependería de lo que hubiera en la
    base ese día. Y no se inventa un id suelto porque `usuario_id` es clave
    foránea: la fila tiene que existir de verdad.
    """
    from app.auth.models import Usuario
    with app.app_context():
        # Nombre único por test: si uno falla a mitad y deja el usuario
        # puesto, el siguiente chocaría contra el índice único y el error
        # real quedaría escondido detrás de una violación de unicidad.
        marca = uuid4().hex[:12]
        u = Usuario(username=f"prueba-limite-{marca}",
                    email=f"prueba-limite-{marca}@example.invalid",
                    password_hash="x")
        db.session.add(u)
        db.session.commit()
        uid = u.id
        yield uid
        # Por FILTRO, no por instancias: las que se crearon en el test
        # quedan expiradas tras el commit y `session.delete` sobre ellas
        # falla con "is not persisted".
        # TODA la limpieza aquí y en este orden: proyectos, luego parcelas,
        # luego el usuario. Repartirla entre fixtures no funciona —el
        # teardown del usuario corría antes que el de sus parcelas y
        # chocaba contra la clave foránea— y además así una sola función
        # deja la base como estaba, aunque el test falle a mitad.
        ProyectoDimensionamiento.query.filter_by(usuario_id=uid).delete()
        Parcela.query.filter_by(usuario_id=uid).delete()
        db.session.query(Usuario).filter_by(id=uid).delete()
        db.session.commit()


@pytest.fixture
def parcelas_reales(app, usuario_limpio):
    """Parcelas propias, creadas para la prueba.

    `parcela_id` es clave foránea, así que un id inventado no sirve ni para
    una fila de prueba. Y no se toman las de la base de desarrollo porque
    entonces la prueba se saltaría o no según cuántas hubiera ese día — que
    es como empezó: 4 saltadas por tener 3 parcelas.
    """
    with app.app_context():
        creadas = []
        for i in range(MAX_A_CREAR):
            # Un cuadrado diminuto en Yucatán, desplazado por índice.
            lng, lat = -89.0 - i * 0.01, 20.0
            anillo = (f"{lng} {lat}, {lng + 0.001} {lat}, "
                      f"{lng + 0.001} {lat + 0.001}, {lng} {lat + 0.001}, "
                      f"{lng} {lat}")
            p = Parcela(nombre=f"prueba-limite {i}", usuario_id=usuario_limpio,
                        geom=f"SRID=4326;POLYGON(({anillo}))",
                        centroide=f"SRID=4326;POINT({lng} {lat})",
                        area_m2=100)
            db.session.add(p)
            creadas.append(p)
        db.session.commit()
        ids = [p.id for p in creadas]
        # Sin teardown propio: lo limpia `usuario_limpio` junto con todo lo
        # demás, en el orden que las claves foráneas exigen.
        return ids


@pytest.fixture
def proyectos(app, usuario_limpio, parcelas_reales):
    """Crea n proyectos de ese usuario, uno por parcela real."""
    def crear(n):
        if len(parcelas_reales) < n:
            pytest.skip(f"hacen falta {n} parcelas en la base y hay "
                        f"{len(parcelas_reales)}")
        filas = []
        for pid in parcelas_reales[:n]:
            p = ProyectoDimensionamiento(
                parcela_id=pid, usuario_id=usuario_limpio,
                nombre_proyecto=f"prueba {pid}", metodo_demanda="prueba")
            db.session.add(p)
            filas.append(p)
        db.session.commit()
        return filas
    return crear


def test_por_debajo_del_tope_deja_pasar(app, proyectos, usuario_limpio):
    with app.app_context():
        from app.data import MAX_PROYECTOS_POR_USUARIO
        proyectos(MAX_PROYECTOS_POR_USUARIO - 1)
        assert _tope_de_proyectos(usuario_limpio, None) is None


def test_en_el_tope_se_niega_con_409(app, proyectos, usuario_limpio):
    with app.app_context():
        from app.data import MAX_PROYECTOS_POR_USUARIO
        proyectos(MAX_PROYECTOS_POR_USUARIO)

        respuesta = _tope_de_proyectos(usuario_limpio, None)
        assert respuesta is not None
        cuerpo, codigo = respuesta
        assert codigo == 409
        datos = cuerpo.get_json()
        assert datos["codigo"] == "limite_proyectos"
        assert datos["limite"] == MAX_PROYECTOS_POR_USUARIO
        assert datos["usados"] == MAX_PROYECTOS_POR_USUARIO


def test_el_mensaje_usa_el_numero_real_del_tope(app, proyectos, usuario_limpio):
    with app.app_context():
        from app.data import MAX_PROYECTOS_POR_USUARIO
        proyectos(MAX_PROYECTOS_POR_USUARIO)
        mensaje = _tope_de_proyectos(usuario_limpio, None)[0].get_json()["error"]
        assert f"límite de {MAX_PROYECTOS_POR_USUARIO} parcelas" in mensaje
        assert MAX_PROYECTOS_POR_USUARIO == 12


def test_redimensionar_lo_que_ya_tiene_proyecto_no_cuenta(
        app, proyectos, usuario_limpio, parcelas_reales):
    """El tope no debe estorbar a quien solo recalcula lo suyo.

    Guardar REEMPLAZA el proyecto de esa parcela, no crea uno nuevo, así
    que negarlo sería dejar a alguien en el tope sin poder corregir nunca
    una parcela que ya tiene — que es justo cuando más falta hace.
    """
    with app.app_context():
        from app.data import MAX_PROYECTOS_POR_USUARIO
        filas = proyectos(MAX_PROYECTOS_POR_USUARIO)
        con_proyecto = filas[0].parcela_id
        sin_proyecto = next(
            (i for i in parcelas_reales if i not in {f.parcela_id for f in filas}),
            None)

        # La que ya tiene el suyo: pasa aunque esté en el tope.
        assert _tope_de_proyectos(usuario_limpio, con_proyecto) is None
        # Una que no lo tiene: se niega.
        if sin_proyecto is None:
            pytest.skip("no hay una parcela más sin proyecto para contrastar")
        assert _tope_de_proyectos(usuario_limpio, sin_proyecto) is not None


def test_los_borrados_no_ocupan_sitio(app, proyectos, usuario_limpio):
    """La papelera libera cupo: si no, borrar no serviría para hacer sitio."""
    with app.app_context():
        from datetime import datetime, timezone
        from app.data import MAX_PROYECTOS_POR_USUARIO
        creados = proyectos(MAX_PROYECTOS_POR_USUARIO)
        assert _tope_de_proyectos(usuario_limpio, None) is not None

        creados[0].deleted_at = datetime.now(timezone.utc)
        db.session.commit()
        assert _tope_de_proyectos(usuario_limpio, None) is None


def test_parcela_en_papelera_no_ocupa_sitio(app, proyectos, usuario_limpio, parcelas_reales):
    """El caso reportado: enviar la PARCELA a la papelera (soft delete) no
    toca su proyecto (`_dar_de_baja_parcela` en gis/routes.py no lo borra
    ni lo desactiva), así que sin el join a `Parcela.deleted_at` ese
    proyecto seguía "ocupando" cupo aunque la parcela ya no apareciera en
    ningún lado de la app — a diferencia de `test_los_borrados_no_ocupan_
    sitio`, que borra el PROYECTO, no la parcela."""
    with app.app_context():
        from datetime import datetime, timezone
        from app.data import MAX_PROYECTOS_POR_USUARIO
        creados = proyectos(MAX_PROYECTOS_POR_USUARIO)
        assert _tope_de_proyectos(usuario_limpio, None) is not None

        parcela = Parcela.query.get(creados[0].parcela_id)
        parcela.deleted_at = datetime.now(timezone.utc)
        db.session.commit()
        assert _tope_de_proyectos(usuario_limpio, None) is None


def test_dos_peticiones_a_la_vez_con_un_solo_lugar_solo_entra_una(
        app, proyectos, usuario_limpio, parcelas_reales):
    """S-11: sin candado, dos peticiones contaban 11 a la vez y las dos
    insertaban (13 proyectos). Cada hilo usa su propia sesión/transacción y
    se queda con la transacción abierta un rato tras insertar, como la
    petición real que sigue calculando antes del commit."""
    import threading
    import time
    from app.data import MAX_PROYECTOS_POR_USUARIO
    with app.app_context():
        proyectos(MAX_PROYECTOS_POR_USUARIO - 1)
        libres = parcelas_reales[MAX_PROYECTOS_POR_USUARIO - 1:][:2]
        assert len(libres) == 2

    resultados = {}

    def peticion(parcela_id):
        with app.app_context():
            try:
                if _tope_de_proyectos(usuario_limpio, parcela_id, bloquear=True) is not None:
                    resultados[parcela_id] = "409"
                    return
                db.session.add(ProyectoDimensionamiento(
                    parcela_id=parcela_id, usuario_id=usuario_limpio,
                    nombre_proyecto="carrera", metodo_demanda="prueba"))
                db.session.flush()
                time.sleep(1)  # el resto del trabajo antes del commit
                db.session.commit()
                resultados[parcela_id] = "ok"
            finally:
                db.session.remove()

    hilos = [threading.Thread(target=peticion, args=(p,)) for p in libres]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join()
    assert sorted(resultados.values()) == ["409", "ok"], resultados
    with app.app_context():
        assert ProyectoDimensionamiento.query.filter_by(
            usuario_id=usuario_limpio, deleted_at=None).count() == MAX_PROYECTOS_POR_USUARIO
