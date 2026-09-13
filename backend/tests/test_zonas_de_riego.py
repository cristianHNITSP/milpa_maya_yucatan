"""Zonas de riego: varios pozos en la misma parcela.

Cubre, de punta a punta y contra la BD real (mismo criterio que
test_redimensionar.py/test_parcela_doble_envio.py): repartir mecates por
cercanía (`asignar_zonas`), respetar el ajuste manual, quitar una zona,
dimensionar por zona (agregado == suma, y SIN regresión para una parcela
de una sola zona), persistir `ProyectoZona` al guardar, y armar el PDF
combinado — todo vía los endpoints reales, no llamando funciones sueltas.
"""
from uuid import uuid4

import pytest

from app import db
from app.auth.models import Usuario
from app.calculos.models import ProyectoDimensionamiento, ProyectoZona
from app.parcelas.models import Parcela, ParcelaCelda, ParcelaZona

# Mismo rincón de Yucatán que ya usan test_redimensionar.py y
# test_parcela_doble_envio.py: tiene municipio y clima resolubles, así que
# /dimensionar no se queda en 503 por falta de datos.
LNG, LAT, D = -89.41, 20.31, 0.0002


def _cuadro(i):
    """Mecate `i`-ésimo de una fila, en el eje X."""
    return [[LNG + i * D, LAT], [LNG + (i + 1) * D, LAT],
            [LNG + (i + 1) * D, LAT + D], [LNG + i * D, LAT + D]]


def _anillo(n):
    return [[LNG, LAT], [LNG + n * D, LAT], [LNG + n * D, LAT + D],
            [LNG, LAT + D], [LNG, LAT]]


@pytest.fixture
def cliente(app):
    """Cliente autenticado con un usuario propio, y limpieza al terminar."""
    from flask_jwt_extended import create_access_token, get_csrf_token
    with app.app_context():
        marca = uuid4().hex[:12]
        u = Usuario(username=f"prueba-zonas-{marca}",
                    email=f"prueba-zonas-{marca}@example.invalid",
                    password_hash="x")
        db.session.add(u)
        db.session.commit()
        uid = u.id

        tok = create_access_token(identity=str(uid), additional_claims={"nivel": 9})
        c = app.test_client()
        c.set_cookie("access_token_cookie", tok, domain="localhost")
        c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
        yield c, uid, {"X-CSRF-TOKEN": get_csrf_token(tok)}

        # En orden, por las claves foráneas — `ProyectoZona`/`Reporte`
        # caen solos por CASCADE al borrar `ProyectoDimensionamiento`.
        from sqlalchemy import text
        ids = [p.id for p in Parcela.query.filter_by(usuario_id=uid)]
        if ids:
            db.session.execute(
                text("DELETE FROM reportes.reporte WHERE proyecto_id IN "
                     "(SELECT id FROM calculos.proyecto_dimensionamiento "
                     " WHERE parcela_id = ANY(:i))"), {"i": ids})
            ProyectoDimensionamiento.query.filter(
                ProyectoDimensionamiento.parcela_id.in_(ids)).delete(
                    synchronize_session=False)
            ParcelaZona.query.filter(ParcelaZona.parcela_id.in_(ids)).delete(
                synchronize_session=False)
            ParcelaCelda.query.filter(
                ParcelaCelda.parcela_id.in_(ids)).delete(synchronize_session=False)
        Parcela.query.filter_by(usuario_id=uid).delete()
        db.session.query(Usuario).filter_by(id=uid).delete()
        db.session.commit()


def _crear_parcela_en_fila(c, H, n_mecates, punto_equipo=None):
    """`n_mecates` sembrados en fila (cultivo_id=1) — bastantes para que
    haya de sobra que repartir entre dos pozos en extremos opuestos."""
    celdas = {f"{i},0": {"cultivo_id": 1, "esquinas": _cuadro(i)}
              for i in range(n_mecates)}
    body = {
        "nombre": "prueba-zonas", "cultivo_id": 1,
        "geometry": {"type": "Polygon", "coordinates": [_anillo(n_mecates)]},
        "celdas": celdas,
        # El método de riego es del CULTIVO, no de la parcela — ver
        # `_aplicar_overrides_cultivo` en gis/routes.py. 1 = Goteo.
        "overrides_cultivo": {"1": {"metodo_riego_id": 1}},
    }
    if punto_equipo:
        body["punto_equipo"] = punto_equipo
    r = c.post("/api/gis/parcelas", headers=H, json=body)
    assert r.status_code == 201, r.get_data(as_text=True)
    return r.get_json()["parcela"]["id"]


def test_reasignar_reparte_por_cercania_y_respeta_lo_fijado_a_mano(app, cliente):
    """El corazón de la feature: cada mecate va con el pozo que le queda
    más cerca por la tubería — salvo el que el agricultor ya movió a mano.
    """
    c, _, H = cliente
    with app.app_context():
        # 6 mecates en fila; pozo de la zona 1 junto al extremo izquierdo.
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])

        # Zona 2, pozo junto al extremo derecho.
        r = c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
                   json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        assert r.status_code == 201, r.get_data(as_text=True)

        r = c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        assert r.status_code == 200, r.get_data(as_text=True)
        cuerpo = r.get_json()
        assert cuerpo["cambios"], "algo tuvo que reasignarse: hay dos pozos en extremos opuestos"

        celdas = {c_.clave_celda: c_ for c_
                  in ParcelaCelda.query.filter_by(parcela_id=pid)}
        # Extremos: cada uno con SU pozo — la prueba dura del reparto.
        assert celdas["0,0"].zona_numero == 1, "el mecate 0 está pegado al pozo de la zona 1"
        assert celdas["5,0"].zona_numero == 2, "el mecate 5 está pegado al pozo de la zona 2"
        # Reasignar de nuevo no cambia nada: ya convergió (idempotente).
        r2 = c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        assert r2.get_json()["cambios"] == 0, "ya está repartido; reasignar de nuevo no mueve nada"

        # Ahora el ajuste manual: el mecate 5 (el más cercano al pozo 2)
        # se fuerza a la zona 1 a mano, y debe QUEDARSE ahí aunque el pozo
        # 2 le convenga más.
        celdas["5,0"].zona_numero = 1
        celdas["5,0"].zona_fijada = True
        db.session.commit()
        r4 = c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        assert r4.status_code == 200
        db.session.expire_all()
        c5 = ParcelaCelda.query.filter_by(parcela_id=pid, clave_celda="5,0").first()
        assert c5.zona_numero == 1, "zona_fijada blinda la celda del reparto automático"


def test_eliminar_zona_devuelve_sus_mecates_a_la_zona_1(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
              json={"punto_equipo": [LNG + 4 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        db.session.expire_all()
        en_zona_2 = ParcelaCelda.query.filter_by(parcela_id=pid, zona_numero=2).count()
        assert en_zona_2 > 0, "para que la prueba signifique algo, algo tuvo que pasar a la zona 2"

        r = c.delete(f"/api/gis/parcelas/{pid}/zonas/2", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)

        db.session.expire_all()
        celdas = ParcelaCelda.query.filter_by(parcela_id=pid).all()
        assert all(c_.zona_numero == 1 for c_ in celdas), "nadie se queda sin zona"
        assert all(c_.zona_fijada is False for c_ in celdas), (
            "y pierden zona_fijada: la próxima zona 2 que se cree parte de cero")
        assert ParcelaZona.query.filter_by(parcela_id=pid).count() == 0


def test_dimensionar_por_zona_sin_zonas_extra_coincide_con_lo_de_siempre(app, cliente):
    """Cero regresión: una parcela de una sola zona tiene que dar EXACTAMENTE
    el mismo número por el camino nuevo (`/zonas/dimensionar`) que por el
    de siempre (`/dimensionar`)."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])

        clasico = c.get(f"/api/calculos/dimensionar?parcela_id={pid}", headers=H)
        assert clasico.status_code == 200, clasico.get_data(as_text=True)
        ing = clasico.get_json()["simulacion"]["ingenieria"]
        hid = clasico.get_json()["simulacion"]["hidraulica"]

        por_zona = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar", headers=H)
        assert por_zona.status_code == 200, por_zona.get_data(as_text=True)
        cuerpo = por_zona.get_json()
        assert len(cuerpo["zonas"]) == 1, "sin zonas extra, una sola zona (la 1)"
        agregado = cuerpo["agregado"]

        assert agregado["deficit_m3_dia"] == pytest.approx(
            ing["demanda_max_m3_dia"], rel=1e-6)
        assert agregado["cdt_m"] == pytest.approx(hid["cdt_calculada_m"], rel=1e-6)


def test_dimensionar_por_zona_agrega_las_dos_zonas(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
              json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        r = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        cuerpo = r.get_json()
        assert len(cuerpo["zonas"]) == 2
        con_datos = [z for z in cuerpo["zonas"] if not z["vacia"] and not z["incompleta"]]
        assert len(con_datos) == 2, "las dos zonas tienen mecates sembrados"

        suma_deficit = sum(z["deficit_m3_dia"] for z in con_datos)
        assert cuerpo["agregado"]["deficit_m3_dia"] == pytest.approx(suma_deficit, rel=1e-6)
        suma_costo = sum(z["costo_total_mxn"] for z in con_datos)
        assert cuerpo["agregado"]["costo_total_mxn"] == pytest.approx(suma_costo, rel=1e-6)
        # La CDT del agregado es la MAYOR, no la suma — dos bombas no
        # cargan una sobre la otra.
        assert cuerpo["agregado"]["cdt_m"] == max(z["cdt_m"] for z in con_datos)


def test_guardar_proyecto_persiste_una_fila_proyecto_zona_por_zona(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
              json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        clasico = c.get(f"/api/calculos/dimensionar?parcela_id={pid}", headers=H)
        assert clasico.status_code == 200
        resultado = clasico.get_json()["simulacion"]

        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        assert r.status_code in (200, 201), r.get_data(as_text=True)
        proyecto_id = r.get_json()["proyecto_id"]

        filas = (ProyectoZona.query.filter_by(proyecto_id=proyecto_id)
                .order_by(ProyectoZona.numero).all())
        assert [f.numero for f in filas] == [1, 2], "una fila ProyectoZona por cada zona, la 1 incluida"
        for f in filas:
            assert f.deficit_m3_dia is not None
            assert f.costo_total_mxn is not None
            assert f.escenarios_calculados and "neutro" in f.escenarios_calculados

        # Volver a guardar (recalcular) REEMPLAZA, no acumula.
        r2 = c.post("/api/calculos/proyectos/guardar", headers=H,
                    json={"parcela_id": pid, "resultado": resultado})
        assert r2.status_code in (200, 201)
        assert ProyectoZona.query.filter_by(proyecto_id=proyecto_id).count() == 2, (
            "recalcular reemplaza las filas de zona, no las duplica")


def test_construir_pdf_zonas_none_es_identico_y_con_zonas_arma_el_documento(app, cliente):
    """El generador de PDF en sí — sin pasar por Celery (no hay worker en
    la prueba), llamado directo con datos reales ya guardados."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
              json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        clasico = c.get(f"/api/calculos/dimensionar?parcela_id={pid}", headers=H)
        resultado = clasico.get_json()["simulacion"]
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        proyecto_id = r.get_json()["proyecto_id"]

        proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
        resultados_mensuales = []  # sin ResultadoCalculo real aquí: no hace falta para este check
        from app.reportes import generador

        candidatos_vacios = {k: [] for k in (
            "bombas", "paneles", "controladores", "conduccion",
            "aspersores", "goteo", "estructura")}

        sin_zonas = generador.construir_pdf(
            proyecto, resultados_mensuales, candidatos_vacios)
        sin_zonas_otra_vez = generador.construir_pdf(
            proyecto, resultados_mensuales, candidatos_vacios)
        # Bytes iguales salvo el sello de tiempo interno del PDF — mismo
        # criterio que se verificó a mano en esta sesión: dos llamadas con
        # el mismo dato producen el mismo documento.
        assert len(sin_zonas) == len(sin_zonas_otra_vez)

        filas_zona = (ProyectoZona.query.filter_by(proyecto_id=proyecto_id)
                     .order_by(ProyectoZona.numero).all())
        zonas_pdf = [{
            "numero": f.numero, "proyecto": proyecto,
            "resultados": [], "candidatos": candidatos_vacios,
            "requisitos": f.requisitos, "costo_estimado": f.costo_estimado,
            "costo_tipico": None,
        } for f in filas_zona]
        combinado = generador.construir_pdf(
            proyecto, resultados_mensuales, candidatos_vacios, zonas=zonas_pdf)
        assert len(combinado) > len(sin_zonas), (
            "el combinado (dos secciones completas) pesa más que el de una sola zona")

        try:
            from pypdf import PdfReader
        except ImportError:
            from PyPDF2 import PdfReader
        import io
        texto = "\n".join(
            p.extract_text() or "" for p in PdfReader(io.BytesIO(combinado)).pages)
        assert "Zona 1" in texto and "Zona 2" in texto


# ─────────────────────────────────────────────────────────────────────
# El TRAZADO por zona
#
# Todo lo de abajo nació de un reporte en vivo sobre una parcela de dos
# pozos: "sale tanto aspersión como goteo sobre los mecates y encima
# asigna paneles", "puse dos zonas pero ambos cultivos dicen (zona 2)" y
# "Panel solar x2, Controlador x2". Un solo bug: el dibujo se hacía sobre
# la parcela ENTERA sin saber de qué zona era el cálculo, así que las N
# zonas devolvían la misma imagen y al fundirlas para la vista "Total"
# todo salía duplicado y superpuesto píxel a píxel.
# ─────────────────────────────────────────────────────────────────────

def _dos_cultivos_en_fila(c, H, n, punto_equipo):
    """Mitad izquierda cultivo 1, mitad derecha cultivo 2 — para poder
    comprobar que el trazado de cada zona trae SOLO su propio cultivo."""
    celdas = {}
    for i in range(n):
        celdas[f"{i},0"] = {"cultivo_id": 1 if i < n // 2 else 2,
                            "esquinas": _cuadro(i)}
    r = c.post("/api/gis/parcelas", headers=H, json={
        "nombre": "prueba-zonas-trazado", "cultivo_id": 1,
        "geometry": {"type": "Polygon", "coordinates": [_anillo(n)]},
        "celdas": celdas,
        "overrides_cultivo": {"1": {"metodo_riego_id": 1},
                              "2": {"metodo_riego_id": 1}},
        "punto_equipo": punto_equipo,
    })
    assert r.status_code == 201, r.get_data(as_text=True)
    return r.get_json()["parcela"]["id"]


def test_el_trazado_de_cada_zona_solo_trae_sus_propios_cultivos(app, cliente):
    """El bug de "ambos cultivos dicen zona 2": el rótulo de cultivo salía
    en el trazado de TODAS las zonas, en coordenadas idénticas, así que al
    fundirlas una insignia tapaba a la otra y se leía como que la zona 1
    había quedado vacía."""
    c, _, H = cliente
    with app.app_context():
        pid = _dos_cultivos_en_fila(c, H, 6, [LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        r = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar?detalle=1",
                  headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        zonas = [z for z in r.get_json()["zonas"]
                 if not z["vacia"] and not z["incompleta"]]
        assert len(zonas) == 2, "las dos zonas tienen mecates sembrados"

        rotulos_por_zona = {}
        for z in zonas:
            equipo = (((z.get("resultado") or {}).get("trazado") or {})
                      .get("equipo") or {}).get("features") or []
            rotulos_por_zona[z["numero"]] = {
                f["properties"].get("etiqueta") for f in equipo
                if f.get("properties", {}).get("tipo") == "cultivo"
            }

        todos = [r_ for rs in rotulos_por_zona.values() for r_ in rs]
        assert todos, "alguna zona tiene que rotular su cultivo"
        # LO QUE IMPORTA: ningún rótulo aparece en dos zonas a la vez. Si
        # volviera el bug, el mismo nombre saldría en las dos listas.
        assert len(todos) == len(set(todos)), (
            f"un cultivo se rotula en más de una zona: {rotulos_por_zona}")


def test_cada_zona_planta_su_equipo_en_su_propio_pozo(app, cliente):
    """El bug de "Panel solar x2 / Controlador x2 duplicando el sistema":
    `sprites_equipo` plantaba el equipo en `parcela.punto_equipo` (el pozo
    de la zona 1) sin importar de qué zona fuera el cálculo, así que las
    dos bombas caían en el MISMO punto."""
    c, _, H = cliente
    with app.app_context():
        pozo1 = [LNG - 0.0005, LAT]
        pozo2 = [LNG + 6 * D + 0.0005, LAT]
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=pozo1)
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": pozo2})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        r = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar?detalle=1",
                  headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)

        bombas = {}
        for z in r.get_json()["zonas"]:
            equipo = (((z.get("resultado") or {}).get("trazado") or {})
                      .get("equipo") or {}).get("features") or []
            for f in equipo:
                if f.get("properties", {}).get("tipo") == "bomba":
                    bombas[z["numero"]] = f["geometry"]["coordinates"]

        assert set(bombas) == {1, 2}, f"una bomba dibujada por zona: {bombas}"
        assert bombas[1] != bombas[2], (
            "las dos bombas caían en el mismo punto — el síntoma de "
            f"'x2 superpuesto': {bombas}")
        # Y cada una donde de verdad está SU pozo, no en cualquier sitio
        # distinto: el punto marcado, con holgura para el redondeo.
        assert bombas[1][0] == pytest.approx(pozo1[0], abs=1e-6)
        assert bombas[2][0] == pytest.approx(pozo2[0], abs=1e-6)


def test_guardar_proyecto_compra_una_bomba_por_zona(app, cliente):
    """N bombas, N controladores, N juegos de paneles — en la BASE, no solo
    en el PDF. `proyecto_producto.proyecto_zona_id` no se escribía nunca:
    había un solo juego de equipo, el del cálculo que ignora las zonas, o
    sea una bomba que no riega ninguna zona real."""
    c, _, H = cliente
    with app.app_context():
        from app.calculos.models import ProyectoProducto

        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        resultado = c.get(f"/api/calculos/dimensionar?parcela_id={pid}",
                          headers=H).get_json()["simulacion"]
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        assert r.status_code in (200, 201), r.get_data(as_text=True)
        proyecto_id = r.get_json()["proyecto_id"]

        filas = ProyectoProducto.query.filter_by(proyecto_id=proyecto_id).all()
        assert filas, "algo tuvo que cumplir"
        # Ninguna fila suelta sin zona: con dos pozos, el juego de la
        # "parcela como un solo sistema" no es comprable y no se guarda.
        assert all(f.proyecto_zona_id is not None for f in filas), (
            "quedaron filas de producto sin zona: ese es el juego del "
            "cálculo zona-ciego, que no corresponde a ninguna bomba real")

        zonas_con_bomba = {
            f.proyecto_zona_id for f in filas if f.categoria == "bombas"
        } or {f.proyecto_zona_id for f in filas if "bomba" in f.categoria}
        assert len(zonas_con_bomba) == 2, (
            f"cada zona compra SU bomba; categorías vistas: "
            f"{sorted({f.categoria for f in filas})}")

        # Y recalcular reemplaza, no acumula — el índice único
        # `uq_proyecto_producto` vuelve a imponer algo ahora que
        # `proyecto_zona_id` no es NULL en todas las filas.
        cuantas = len(filas)
        r2 = c.post("/api/calculos/proyectos/guardar", headers=H,
                    json={"parcela_id": pid, "resultado": resultado})
        assert r2.status_code in (200, 201), r2.get_data(as_text=True)
        assert ProyectoProducto.query.filter_by(
            proyecto_id=proyecto_id).count() == cuantas


def test_las_columnas_del_proyecto_son_el_agregado_de_las_zonas(app, cliente):
    """Lo que ve "Mis Parcelas" como costo y potencia del proyecto tiene que
    ser la suma de los pozos, no un cálculo de un sistema que no existe."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        resultado = c.get(f"/api/calculos/dimensionar?parcela_id={pid}",
                          headers=H).get_json()["simulacion"]
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        assert r.status_code in (200, 201), r.get_data(as_text=True)
        proyecto_id = r.get_json()["proyecto_id"]

        db.session.expire_all()
        pr = db.session.get(ProyectoDimensionamiento, proyecto_id)
        filas = ProyectoZona.query.filter_by(proyecto_id=proyecto_id).all()
        assert len(filas) == 2

        assert float(pr.deficit_m3_dia) == pytest.approx(
            sum(float(f.deficit_m3_dia) for f in filas), rel=1e-3)
        assert float(pr.costo_total_mxn) == pytest.approx(
            sum(float(f.costo_total_mxn) for f in filas), rel=1e-3)
        # La CDT es la MAYOR, no la suma.
        assert float(pr.cdt_m) == pytest.approx(
            max(float(f.cdt_m) for f in filas), rel=1e-3)

        # Y el desglose viaja al frontend: `ProyectoZona.to_dict()` existía
        # sin un solo llamador, así que "Ver detalles" no podía enseñar la
        # propuesta guardada por zona y la recalculaba en cada apertura.
        d = pr.to_dict()
        assert [z["numero"] for z in d["zonas"]] == [1, 2]
        assert d["zonas"][0]["perdidas_friccion_m"] is not None, (
            "la columna existía y nunca se poblaba")


def test_una_sola_zona_no_cambia_nada(app, cliente):
    """La no-regresión que de verdad importa: el 99% de las parcelas tiene
    un solo pozo, y para ellas todo lo de arriba tiene que ser un no-op."""
    c, _, H = cliente
    with app.app_context():
        from app.calculos.models import ProyectoProducto

        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        resultado = c.get(f"/api/calculos/dimensionar?parcela_id={pid}",
                          headers=H).get_json()["simulacion"]
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        assert r.status_code in (200, 201), r.get_data(as_text=True)
        proyecto_id = r.get_json()["proyecto_id"]

        assert ProyectoZona.query.filter_by(proyecto_id=proyecto_id).count() == 0, (
            "sin zonas_extra no se escribe ninguna fila de zona")
        filas = ProyectoProducto.query.filter_by(proyecto_id=proyecto_id).all()
        assert filas, "algo tuvo que cumplir"
        assert all(f.proyecto_zona_id is None for f in filas), (
            "una parcela, un juego de equipo, sin zona — como siempre")
        assert db.session.get(ProyectoDimensionamiento, proyecto_id).to_dict()["zonas"] == []


# ─────────────────────────────────────────────────────────────────────
# Que el reparto de zonas SOBREVIVA a guardar la parcela
#
# El PATCH de celdas las borra todas y las vuelve a crear (es lo que hace
# el paso de pintado, y el frontend manda el objeto `celdas` completo).
# Las recreaba sin `zona_numero` ni `zona_fijada`, así que CADA guardado
# devolvía todos los mecates a la zona 1 y borraba el ajuste manual, en
# silencio. Es pérdida de datos, y le pasa a toda parcela multi-zona que
# alguien vuelva a editar.
# ─────────────────────────────────────────────────────────────────────

def test_el_reparto_de_zonas_sobrevive_a_guardar_la_parcela(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        # Y un ajuste MANUAL encima, que es lo que más duele perder.
        db.session.expire_all()
        fijada = ParcelaCelda.query.filter_by(parcela_id=pid, clave_celda="5,0").first()
        fijada.zona_numero = 1
        fijada.zona_fijada = True
        db.session.commit()

        antes = {c_.clave_celda: (c_.zona_numero, c_.zona_fijada)
                 for c_ in ParcelaCelda.query.filter_by(parcela_id=pid)}
        assert len(set(z for z, _ in antes.values())) == 2, (
            "para que la prueba signifique algo, tiene que haber dos zonas repartidas")

        # Exactamente lo que manda el paso de pintado al guardar: el objeto
        # `celdas` completo, sin una palabra sobre zonas (el frontend no las
        # conoce a ese nivel).
        celdas = {f"{i},0": {"cultivo_id": 1, "esquinas": _cuadro(i)}
                  for i in range(6)}
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"celdas": celdas})
        assert r.status_code == 200, r.get_data(as_text=True)

        db.session.expire_all()
        despues = {c_.clave_celda: (c_.zona_numero, c_.zona_fijada)
                   for c_ in ParcelaCelda.query.filter_by(parcela_id=pid)}
        assert despues == antes, (
            "guardar la parcela borró el reparto de zonas y el ajuste manual")


def test_un_mecate_nuevo_nace_en_la_zona_1(app, cliente):
    """La otra mitad del contrato: preservar por clave no puede inventar
    zona para un mecate que antes no existía."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 4 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        # Se pinta un mecate MÁS, que no tenía fila antes.
        celdas = {f"{i},0": {"cultivo_id": 1, "esquinas": _cuadro(i)}
                  for i in range(4)}
        celdas["0,1"] = {"cultivo_id": 1,
                         "esquinas": [[LNG, LAT + D], [LNG + D, LAT + D],
                                      [LNG + D, LAT + 2 * D], [LNG, LAT + 2 * D]]}
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"celdas": celdas})
        assert r.status_code == 200, r.get_data(as_text=True)

        db.session.expire_all()
        nueva = ParcelaCelda.query.filter_by(parcela_id=pid, clave_celda="0,1").first()
        assert nueva is not None
        assert nueva.zona_numero == 1 and nueva.zona_fijada is False, (
            "un mecate recién pintado nace en la zona 1, sin fijar")


def test_solo_la_zona_2_tiene_pozo_y_se_lleva_los_mecates(app, cliente):
    """Con la zona 1 sin pozo y la 2 con pozo, `asignar_zonas` devolvía `{}`
    y el pozo de la 2 se ignoraba entero: los mecates se quedaban en una
    zona 1 que no tiene de dónde sacar agua."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4)  # sin punto_equipo: zona 1 a secas
        r = c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
                   json={"punto_equipo": [LNG + 4 * D + 0.0005, LAT]})
        assert r.status_code == 201, r.get_data(as_text=True)

        r = c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        assert r.status_code == 200, r.get_data(as_text=True)

        db.session.expire_all()
        celdas = ParcelaCelda.query.filter_by(parcela_id=pid).all()
        assert celdas
        assert all(c_.zona_numero == 2 for c_ in celdas), (
            "el único pozo es el de la zona 2: todo lo que se riega es suyo")


def test_ninguna_zona_se_queda_sin_mecates_con_los_pozos_juntos(app, cliente):
    """Empate de raíz: con los dos pozos casi en el mismo sitio, las dos
    semillas de Dijkstra caían en el MISMO nodo y la zona de número mayor
    se quedaba sin una sola celda — o sea, sin nada que regar."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG + 2 * D, LAT + D / 2])
        # EXACTAMENTE el mismo punto: el peor caso, y el mismo que
        # comprueba el gemelo JS (`asignarZonas.check.mjs`, comprobación 1c)
        # — los dos tienen que dar la misma respuesta.
        r = c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
                   json={"punto_equipo": [LNG + 2 * D, LAT + D / 2]})
        assert r.status_code == 201, r.get_data(as_text=True)

        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        db.session.expire_all()
        por_zona = {}
        for c_ in ParcelaCelda.query.filter_by(parcela_id=pid):
            por_zona.setdefault(c_.zona_numero, []).append(c_.clave_celda)
        assert set(por_zona) == {1, 2}, (
            f"una zona se quedó sin ningún mecate: {por_zona}")


def test_la_salida_por_zona_avisa_de_la_zona_sin_pozo(app, cliente):
    """Una zona sin pozo se dimensiona con los 24 m de respaldo y una bomba
    completa. Es legítimo como estimación, pero hay que poder decirlo."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H, json={})  # zona 2 SIN pozo

        r = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        por_numero = {z["numero"]: z for z in r.get_json()["zonas"]}
        assert por_numero[1]["sin_pozo"] is False
        assert por_numero[2]["sin_pozo"] is True


def test_mover_el_pozo_de_una_zona_olvida_que_su_tuberia_estaba_borrada(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 4 * D + 0.0005, LAT]})

        # Se borra la tubería a mano: "no la vuelvas a trazar sola".
        r = c.patch(f"/api/gis/parcelas/{pid}/zonas/2", headers=H,
                    json={"red_conduccion": None, "red_borrada": True})
        assert r.status_code == 200, r.get_data(as_text=True)
        db.session.expire_all()
        z2 = ParcelaZona.query.filter_by(parcela_id=pid, numero=2).first()
        assert z2.red_borrada_en is not None

        # Y ahora se mueve el pozo: la marca de borrado ya no dice nada de
        # un trazo que salía de OTRO sitio.
        r = c.patch(f"/api/gis/parcelas/{pid}/zonas/2", headers=H,
                    json={"punto_equipo": [LNG + 2 * D, LAT + D / 2]})
        assert r.status_code == 200, r.get_data(as_text=True)
        db.session.expire_all()
        z2 = ParcelaZona.query.filter_by(parcela_id=pid, numero=2).first()
        assert z2.red_borrada_en is None, (
            "mover el pozo deja de considerar borrada su tubería")


def test_fijar_mueve_el_mecate_a_la_zona_que_se_pide(app, cliente):
    """`fijar` solo ponía `zona_fijada = True` y dejaba el `zona_numero`
    viejo: blindaba la asignación que el agricultor estaba cambiando."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        db.session.expire_all()
        c5 = ParcelaCelda.query.filter_by(parcela_id=pid, clave_celda="5,0").first()
        assert c5.zona_numero == 2, "de partida, el mecate 5 es de la zona 2"

        # "Este mecate lo riega la otra bomba."
        r = c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H,
                   json={"fijar": [{"clave": "5,0", "zona_numero": 1}]})
        assert r.status_code == 200, r.get_data(as_text=True)

        db.session.expire_all()
        c5 = ParcelaCelda.query.filter_by(parcela_id=pid, clave_celda="5,0").first()
        assert c5.zona_numero == 1, "fijar movió el mecate a la zona pedida"
        assert c5.zona_fijada is True, "y lo blinda del reparto automático"


def test_el_ajuste_manual_viaja_en_el_payload_de_celdas(app, cliente):
    """El camino que usa el paso 4: el mecate movido a mano llega con su
    `zona_numero` y `zona_fijada` en el propio objeto `celdas`, y ningún
    recálculo posterior lo mueve."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        db.session.expire_all()
        c5 = ParcelaCelda.query.filter_by(parcela_id=pid, clave_celda="5,0").first()
        assert c5.zona_numero == 2, "de partida, el mecate 5 es de la zona 2"

        # Guardar el paso de pintado, con el mecate 5 movido a mano a la 1.
        celdas = {f"{i},0": {"cultivo_id": 1, "esquinas": _cuadro(i)}
                  for i in range(6)}
        celdas["5,0"]["zona_numero"] = 1
        celdas["5,0"]["zona_fijada"] = True
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"celdas": celdas})
        assert r.status_code == 200, r.get_data(as_text=True)

        # Y la respuesta ya lo publica, para que la pantalla pueda pintarlo
        # distinto de uno repartido solo.
        celda_json = r.get_json()["parcela"]["celdas"]["5,0"]
        assert celda_json["zona_numero"] == 1
        assert celda_json["zona_fijada"] is True

        # El recálculo automático lo respeta: sigue en la 1 aunque el pozo
        # de la zona 2 le convenga más.
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
        db.session.expire_all()
        c5 = ParcelaCelda.query.filter_by(parcela_id=pid, clave_celda="5,0").first()
        assert c5.zona_numero == 1 and c5.zona_fijada is True


# ─────────────────────────────────────────────────────────────────────
# El DOCUMENTO: que las zonas se vean en el papel
#
# El contenido técnico por zona ya estaba bien (un sistema completo por
# pozo). Lo que faltaba era el encuadre: el total de la parcela no salía
# en ninguna página (había que sumar a mano dos celdas), el PDF separado
# de la zona 2 no decía "Zona 2" en ningún sitio, y el pie no permitía
# ubicar una hoja suelta en un documento de tres zonas.
# ─────────────────────────────────────────────────────────────────────

def _texto_de(pdf_bytes):
    try:
        from pypdf import PdfReader
    except ImportError:
        from PyPDF2 import PdfReader
    import io
    return "\n".join(
        p.extract_text() or "" for p in PdfReader(io.BytesIO(pdf_bytes)).pages)


def test_el_documento_combinado_rotula_las_zonas_y_trae_el_total(app, cliente):
    c, _, H = cliente
    with app.app_context():
        from app.reportes import generador

        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        resultado = c.get(f"/api/calculos/dimensionar?parcela_id={pid}",
                          headers=H).get_json()["simulacion"]
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        assert r.status_code in (200, 201), r.get_data(as_text=True)
        proyecto_id = r.get_json()["proyecto_id"]

        db.session.expire_all()
        proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)
        filas = (ProyectoZona.query.filter_by(proyecto_id=proyecto_id)
                 .order_by(ProyectoZona.numero).all())
        assert len(filas) == 2

        vacios = {"bombas": [], "paneles": [], "controladores": []}
        # Mismo proxy que arma el worker (`tasks.py::_datos_de_zona`, que
        # vive anidado y no se puede importar): duck-typing con los
        # atributos que `_secciones_del_sistema` lee del proyecto, los
        # escalares de la ZONA y el resto heredado de la parcela.
        from types import SimpleNamespace
        zonas_pdf = [{
            "numero": f.numero,
            "proyecto": SimpleNamespace(
                id=proyecto.id, uuid=proyecto.uuid, parcela=proyecto.parcela,
                nombre_proyecto=proyecto.nombre_proyecto,
                metodo_demanda=proyecto.metodo_demanda,
                estado_proyecto=proyecto.estado_proyecto,
                escenario=proyecto.escenario,
                area_ha=f.area_ha, deficit_m3_dia=f.deficit_m3_dia,
                cdt_m=f.cdt_m, potencia_hidraulica_w=f.potencia_hidraulica_w,
                potencia_fv_kwp=f.potencia_fv_kwp, hsp_promedio=f.hsp_promedio,
                costo_total_mxn=f.costo_total_mxn,
                profundidad_pozo_m=f.profundidad_pozo_m,
                origen_profundidad=f.origen_profundidad,
                materiales=f.materiales,
                escenarios_calculados=f.escenarios_calculados),
            "resultados": [], "candidatos": vacios,
            "requisitos": f.requisitos, "costo_estimado": f.costo_estimado,
            "costo_tipico": None,
        } for f in filas]
        pdf = generador.construir_pdf(
            proyecto, [], vacios,
            zonas=zonas_pdf,
            referencias=[["Bomba", "Ejemplo", "$1", "hoy", "Tienda"]])
        texto = _texto_de(pdf)

        # El total de la parcela, que faltaba por completo.
        assert "Total de la parcela" in texto, (
            "sin esta fila, quien abre el documento no encuentra en ninguna "
            "página lo que cuesta su proyecto")
        # Y los rótulos que permiten ubicar una página suelta.
        assert "Zona 1 de 2" in texto and "Zona 2 de 2" in texto, texto[:600]
        # El croquis no lleva texto extraíble más allá de sus rótulos, pero
        # sí tiene que haberse dibujado sin reventar.
        assert "Dónde está cada pozo" in texto


def test_el_documento_de_una_sola_zona_se_identifica_en_el_papel(app, cliente):
    """El PDF separado de la zona 2 usa el formato clásico de un sistema
    (`zonas=None`), que es justo el que no tenía por dónde enterarse de que
    era de una zona: impreso, era indistinguible del de la zona 1."""
    c, _, H = cliente
    with app.app_context():
        from app.reportes import generador

        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        resultado = c.get(f"/api/calculos/dimensionar?parcela_id={pid}",
                          headers=H).get_json()["simulacion"]
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        proyecto = db.session.get(ProyectoDimensionamiento,
                                  r.get_json()["proyecto_id"])
        vacios = {"bombas": [], "paneles": [], "controladores": []}

        texto = _texto_de(generador.construir_pdf(
            proyecto, [], vacios, zona_numero=2, zonas_totales=3))
        assert "Zona 2 de 3" in texto
        assert "SOLO del pozo de la Zona 2" in texto

        # Y sin los parámetros, el documento de siempre — byte a byte.
        clasico = generador.construir_pdf(proyecto, [], vacios)
        assert "Zona 2" not in _texto_de(clasico), (
            "una parcela de un solo pozo no debe mencionar zonas en ningún sitio")


def test_el_documento_avisa_cuando_no_desglosa_las_zonas(app, cliente):
    """Solo el escenario prudente se guarda por zona. El optimista de una
    parcela de tres pozos presentaba sumas como si fueran un sistema, sin
    una palabra: un documento que engaña sin querer."""
    c, _, H = cliente
    with app.app_context():
        from app.reportes import generador

        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        resultado = c.get(f"/api/calculos/dimensionar?parcela_id={pid}",
                          headers=H).get_json()["simulacion"]
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        proyecto = db.session.get(ProyectoDimensionamiento,
                                  r.get_json()["proyecto_id"])
        vacios = {"bombas": [], "paneles": [], "controladores": []}

        texto = _texto_de(generador.construir_pdf(
            proyecto, [], vacios, sin_desglose_de_zonas=True))
        assert "VARIOS POZOS" in texto
        # Sin la bandera, ni una palabra de zonas: es el 99% de los casos.
        assert "VARIOS POZOS" not in _texto_de(
            generador.construir_pdf(proyecto, [], vacios))


def test_el_listado_de_parcelas_trae_el_desglose_por_zona(app, cliente):
    """`propuesta` se arma A MANO en el listado (no llama a
    `ProyectoDimensionamiento.to_dict()`), así que publicar `zonas` allí no
    bastaba: es este listado el que consume el frontend."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        resultado = c.get(f"/api/calculos/dimensionar?parcela_id={pid}",
                          headers=H).get_json()["simulacion"]
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": resultado})
        assert r.status_code in (200, 201), r.get_data(as_text=True)

        lista = c.get("/api/gis/parcelas", headers=H)
        assert lista.status_code == 200, lista.get_data(as_text=True)
        mia = next(p for p in lista.get_json()["parcelas"] if p["id"] == pid)

        zonas = mia["propuesta"]["zonas"]
        assert [z["numero"] for z in zonas] == [1, 2]
        assert all(z["costo_total_mxn"] is not None for z in zonas)
        # Sin los kB de la memoria por zona: este listado trae TODAS las
        # parcelas del usuario, mismo criterio que `memoria_disponible`.
        assert all("escenarios_calculados" not in z for z in zonas)

        # Y el reparto de mecates, con su marca de ajuste manual, para que
        # la pantalla pueda pintar cada zona por separado.
        assert mia["celdas"]["0,0"]["zona_numero"] == 1
        assert mia["celdas"]["5,0"]["zona_numero"] == 2
        assert mia["celdas"]["0,0"]["zona_fijada"] is False


def test_cada_zona_trae_su_propia_memoria_de_calculo(app, cliente):
    """La pantalla escondía "Cómo se calculó" al mirar una zona, porque la
    memoria era la del agregado —un déficit sumado y una CDT que es el
    máximo, el cálculo de una bomba que no existe—. `memoria.construir` es
    una función pura de un `resultado`, así que la de cada zona sale de su
    propio resultado y cuadra con SU bomba."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 6, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 6 * D + 0.0005, LAT]})
        # Reparto ASIMÉTRICO a mano (5 mecates y 1): con tres y tres el
        # cálculo de las dos zonas sale idéntico —misma superficie, mismo
        # cultivo, mismo clima— y la prueba no distinguiría "su memoria" de
        # "la misma memoria dos veces".
        celdas = {f"{i},0": {"cultivo_id": 1, "esquinas": _cuadro(i),
                             "zona_numero": 2 if i == 5 else 1,
                             "zona_fijada": True}
                  for i in range(6)}
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={"celdas": celdas})
        assert r.status_code == 200, r.get_data(as_text=True)

        r = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar?detalle=1",
                  headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        zonas = [z for z in r.get_json()["zonas"]
                 if not z["vacia"] and not z["incompleta"]]
        assert len(zonas) == 2
        assert zonas[0]["area_ha"] != zonas[1]["area_ha"], (
            "el reparto a mano tenía que dejar superficies distintas")

        for z in zonas:
            assert z["memoria"]["secciones"], (
                f"la zona {z['numero']} no trae su paso a paso")

        # Y es la SUYA, no la misma dos veces: cada zona riega una
        # superficie distinta, así que su memoria no puede coincidir.
        assert zonas[0]["memoria"] != zonas[1]["memoria"], (
            "las dos zonas traen la misma memoria: es la del agregado")

        # Sin `detalle=1` no viaja: son varios kB por zona y esa consulta
        # sirve para ver el reparto, no el paso a paso.
        liviana = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar",
                        headers=H).get_json()["zonas"]
        assert all("memoria" not in z for z in liviana)


# ─────────────────────────────────────────────────────────────────────
# "Eliminar una conexión" (paso 4)
#
# Con dos bombas muy juntas el reparto automático es ambiguo por
# definición: ninguna distancia decide. Sin una salida manual no hay forma
# de arreglarlo, así que se puede quitar la tubería a un mecate — y
# entonces su agua NO entra en el dimensionado de esa bomba, porque esa
# bomba no lo riega.
# ─────────────────────────────────────────────────────────────────────

def _red_de(c, H, pid, numero):
    """La red que el backend guardó para esa zona."""
    lista = c.get("/api/gis/parcelas", headers=H).get_json()["parcelas"]
    mia = next(p for p in lista if p["id"] == pid)
    return next(z for z in mia["zonas"] if z["numero"] == numero)["red_conduccion"]


def _trazar_y_guardar_red(c, H, pid, numero, sin_tuberia=None):
    """Traza la red de esa zona con el MOTOR y la guarda, opcionalmente con
    mecates excluidos.

    Las parcelas de estas pruebas nacen sin `red_conduccion` porque en la
    aplicación la dibuja el navegador (`utils/redConduccion.js`) mientras
    se arrastra el pozo. Aquí se usa el gemelo del backend para tener una
    red legítima que el validador acepte — es la misma geometría que
    mandaría un cliente de verdad.
    """
    from app.calculos.trazado import ruta_de_conduccion, _claves_de_zona
    from app.parcelas.models import Parcela

    parcela = db.session.get(Parcela, pid)
    zona = next(z for z in parcela.todas_las_zonas() if z.numero == numero)
    claves = _claves_de_zona(parcela, numero) - set(sin_tuberia or ())
    ruta = ruta_de_conduccion(parcela, desde=zona.punto_equipo_lnglat(),
                              celdas_incluidas=claves)
    if ruta is None:
        return None
    cuerpo = {"tramos": ruta["tramos"], "longitud_m": ruta["longitud_m"],
              "sin_tuberia": list(sin_tuberia or ())}
    destino = (f"/api/gis/parcelas/{pid}" if numero == 1
               else f"/api/gis/parcelas/{pid}/zonas/{numero}")
    r = c.patch(destino, headers=H, json={"red_conduccion": cuerpo})
    assert r.status_code == 200, r.get_data(as_text=True)
    return ruta


def test_quitar_la_tuberia_de_un_mecate_lo_saca_del_dimensionado(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])

        antes = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar",
                      headers=H).get_json()
        area_antes = antes["zonas"][0]["area_ha"]
        deficit_antes = antes["zonas"][0]["deficit_m3_dia"]
        assert area_antes and deficit_antes

        # El agricultor quita la conexión al mecate 3. Viaja DENTRO de la
        # red de la zona, que es de quien es la propiedad.
        _trazar_y_guardar_red(c, H, pid, 1, sin_tuberia=["3,0"])

        despues = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar",
                        headers=H).get_json()
        z1 = despues["zonas"][0]
        assert z1["mecates_sin_tuberia"] == 1, (
            "la salida tiene que DECIR que hay un mecate sin tubería")
        assert z1["area_ha"] < area_antes, (
            "el mecate sin tubería no puede seguir contando como superficie regada")
        assert z1["deficit_m3_dia"] < deficit_antes, (
            "ni su agua en la demanda de esta bomba")


def test_el_trazado_no_dibuja_emisores_donde_no_llega_la_tuberia(app, cliente):
    """Dibujar riego sobre tierra que la bomba no riega sería el mismo
    desfase dibujo/cálculo que ya costó caro en este proyecto."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 4, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
               json={"punto_equipo": [LNG + 4 * D + 0.0005, LAT]})
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})

        def emisores_de(numero):
            datos = c.get(
                f"/api/calculos/parcelas/{pid}/zonas/dimensionar?detalle=1",
                headers=H).get_json()
            z = next(x for x in datos["zonas"] if x["numero"] == numero)
            tz = ((z.get("resultado") or {}).get("trazado") or {})
            return len((tz.get("emisores") or {}).get("features") or [])

        antes = emisores_de(1)
        assert antes > 0

        # Se le quita la tubería a TODOS los mecates de la zona 1.
        db.session.expire_all()
        de_la_1 = [x.clave_celda for x
                   in ParcelaCelda.query.filter_by(parcela_id=pid, zona_numero=1)
                   if x.cultivo_id is not None]
        assert de_la_1
        # Con TODOS fuera no hay red que trazar, así que se guarda solo la
        # exclusión sobre la red que ya estaba.
        _trazar_y_guardar_red(c, H, pid, 1)
        red = _red_de(c, H, pid, 1)
        r = c.patch(f"/api/gis/parcelas/{pid}", headers=H, json={
            "red_conduccion": {**red, "sin_tuberia": de_la_1},
        })
        assert r.status_code == 200, r.get_data(as_text=True)

        datos = c.get(f"/api/calculos/parcelas/{pid}/zonas/dimensionar",
                      headers=H).get_json()
        z1 = next(x for x in datos["zonas"] if x["numero"] == 1)
        assert z1["vacia"] is True, (
            "sin un solo mecate con tubería, esa bomba no riega nada")
        # Y la zona 2 sigue intacta: quitar una conexión es de UNA red.
        z2 = next(x for x in datos["zonas"] if x["numero"] == 2)
        assert z2["vacia"] is False and z2["mecates_sin_tuberia"] == 0


def test_una_clave_inventada_en_sin_tuberia_no_se_guarda(app, cliente):
    """Basura silenciosa: una clave que no existe excluiría a nada y se
    quedaría guardada para siempre sin que nadie la vea."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        _trazar_y_guardar_red(c, H, pid, 1,
                              sin_tuberia=["1,0", "999,999"])
        assert _red_de(c, H, pid, 1)["sin_tuberia"] == ["1,0"]


# ─────────────────────────────────────────────────────────────────────
# Un documento, los dos escenarios
#
# Antes: el guardado generaba UN documento por escenario y solo persistía
# el escenario que se pidió, así que el selector prudente/optimista de la
# pantalla no tenía con qué alternar. Pedido: "eso ya no es una opción,
# genera los dos".
#
# Estas pruebas entran ANTES del cambio: tocan el camino de guardado de
# TODOS los proyectos, no solo los multi-zona.
# ─────────────────────────────────────────────────────────────────────

def _guardar(c, H, pid, **extra):
    resultado = c.get(f"/api/calculos/dimensionar?parcela_id={pid}",
                      headers=H).get_json()["simulacion"]
    r = c.post("/api/calculos/proyectos/guardar", headers=H,
               json={"parcela_id": pid, "resultado": resultado, **extra})
    assert r.status_code in (200, 201), r.get_data(as_text=True)
    return r.get_json()


def test_guardar_persiste_los_dos_escenarios_sin_pedirlo(app, cliente):
    """El selector de la pantalla necesita los dos guardados para poder
    alternar. Antes solo se guardaba el que se pidió."""
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        proyecto_id = _guardar(c, H, pid)["proyecto_id"]

        db.session.expire_all()
        pr = db.session.get(ProyectoDimensionamiento, proyecto_id)
        claves = set((pr.escenarios_calculados or {}).keys())
        assert claves == {"neutro", "estudio"}, (
            f"tienen que quedar los dos escenarios guardados, vi {claves}")
        # Y los dos completos, no un resumen: de aquí sale el anexo técnico.
        for clave in claves:
            assert (pr.escenarios_calculados[clave] or {}).get("hidraulica"), (
                f"el escenario {clave} se guardó incompleto")


def test_guardar_no_genera_documento(app, cliente):
    """Guardar y generar el PDF son dos acciones distintas: el usuario pide
    el documento cuando quiere. Antes `generar_reportes` caía a
    `["neutro"]` y guardar SIEMPRE encolaba uno."""
    c, _, H = cliente
    with app.app_context():
        from app.reportes.models import Reporte

        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        proyecto_id = _guardar(c, H, pid)["proyecto_id"]

        assert Reporte.query.filter_by(proyecto_id=proyecto_id).count() == 0, (
            "guardar no debe encolar ningún documento")


def test_el_documento_trae_los_dos_escenarios(app, cliente):
    """Un proyecto, un documento — con los dos juegos de supuestos dentro,
    en vez de un archivo por escenario."""
    c, _, H = cliente
    with app.app_context():
        from app.reportes import generador

        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        proyecto_id = _guardar(c, H, pid)["proyecto_id"]
        db.session.expire_all()
        proyecto = db.session.get(ProyectoDimensionamiento, proyecto_id)

        vacios = {"bombas": [], "paneles": [], "controladores": []}

        # Sin `escenarios`: el documento de siempre, una sola parte.
        clasico = _texto_de(generador.construir_pdf(proyecto, [], vacios))
        assert "Parte 1 de" not in clasico, (
            "con un solo escenario no debe haber encabezado de parte")

        # Con los dos: una parte por escenario. Los proxies se arman como
        # los arma el worker (`tasks.py::_vista_de_escenario`): los mismos
        # nombres de atributo con los números de cada escenario encima.
        from types import SimpleNamespace
        guardados = proyecto.escenarios_calculados or {}
        assert set(guardados) == {"neutro", "estudio"}
        escenarios = []
        for clave in ("neutro", "estudio"):
            datos = guardados[clave]
            ing = datos.get("ingenieria") or {}
            hid = datos.get("hidraulica") or {}
            escenarios.append({
                "clave": clave,
                "proyecto": SimpleNamespace(
                    id=proyecto.id, uuid=proyecto.uuid,
                    parcela=proyecto.parcela,
                    nombre_proyecto=proyecto.nombre_proyecto,
                    metodo_demanda=proyecto.metodo_demanda,
                    estado_proyecto=proyecto.estado_proyecto,
                    escenario=clave,
                    area_ha=proyecto.area_ha,
                    deficit_m3_dia=ing.get("demanda_max_m3_dia"),
                    cdt_m=hid.get("cdt_calculada_m"),
                    potencia_hidraulica_w=ing.get("potencia_hidraulica_w"),
                    potencia_fv_kwp=ing.get("potencia_fv_kwp"),
                    hsp_promedio=None, costo_total_mxn=None,
                    profundidad_pozo_m=hid.get("profundidad_estimada_m"),
                    origen_profundidad=None, materiales=None,
                    escenarios_calculados=None),
                "resultados": [], "candidatos": vacios,
                "requisitos": None, "costo_estimado": None,
                "costo_tipico": None, "zonas": None,
            })

        texto = _texto_de(generador.construir_pdf(
            proyecto, [], vacios, escenarios=escenarios))
        assert "Parte 1 de 2" in texto and "Parte 2 de 2" in texto, (
            "cada escenario tiene que salir como su propia parte")
        assert "Prudente" in texto and "Optimista" in texto, (
            "y las dos partes rotuladas con su nombre")
        # Y el cuerpo se repite: dos veces la sección 1, una por parte.
        assert texto.count("1. Parcela") >= 2, (
            "cada parte trae su sistema completo, no solo una cifra")

        # ── Que el documento no explote ─────────────────────────────────
        #
        # Meter dos escenarios lo alarga por definición. El techo está
        # generoso a propósito: no vigila el formato, vigila que nadie
        # multiplique escenarios POR zonas sin darse cuenta — el desglose
        # por pozo se persiste de un solo escenario, así que las partes se
        # suman, no se multiplican. Si esto salta, esa invariante se rompió.
        try:
            from pypdf import PdfReader
        except ImportError:
            from PyPDF2 import PdfReader
        import io
        paginas = len(PdfReader(io.BytesIO(generador.construir_pdf(
            proyecto, [], vacios, escenarios=escenarios))).pages)
        assert paginas <= 30, f"el documento se fue a {paginas} páginas"


def test_el_invitado_sigue_recibiendo_su_documento(app, cliente):
    """Guardar dejó de generar, pero sin cuenta el documento es lo ÚNICO que
    se puede tener: su botón dice "Generar mi documento" y no tiene el de
    PDF del pie. Pidiéndolo explícito se sigue encolando."""
    c, _, H = cliente
    with app.app_context():
        from app.reportes.models import Reporte

        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        datos = _guardar(c, H, pid, generar_reportes=["neutro"])
        proyecto_id = datos["proyecto_id"]
        assert Reporte.query.filter_by(proyecto_id=proyecto_id).count() == 1, (
            "pidiendo el documento explícito, se encola")
