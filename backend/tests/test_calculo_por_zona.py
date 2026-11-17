"""Una parcela = N zonas: cálculo, precálculo sin guardar, compra y lectura
perezosa por zona. Contra la BD y Redis reales, vía los endpoints."""
import pytest

from app import db
from app.calculos import por_zona
from app.calculos.horario_riego import horario_de_riego
from app.calculos.models import ProyectoDimensionamiento, ProyectoZona
from app.parcelas.models import Parcela

from test_zonas_de_riego import D, LAT, LNG, _crear_parcela_en_fila, cliente  # noqa: F401


def _dos_zonas(c, H, n=6):
    pid = _crear_parcela_en_fila(c, H, n, punto_equipo=[LNG - 0.0005, LAT])
    c.post(f"/api/gis/parcelas/{pid}/zonas", headers=H,
           json={"punto_equipo": [LNG + n * D + 0.0005, LAT]})
    c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H, json={})
    return pid


def test_calcular_devuelve_cada_zona_con_los_dos_escenarios_y_la_compra(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _dos_zonas(c, H)
        r = c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        cuerpo = r.get_json()
        assert cuerpo["origen"] == "precalculo"
        assert [z["numero"] for z in cuerpo["zonas"]] == [1, 2]
        for z in cuerpo["zonas"]:
            assert set(z["escenarios"]) == {"neutro", "estudio"}
            assert z["escenarios"]["neutro"]["hsp_promedio"] is not None
            assert z["escenarios"]["neutro"]["precipitacion_mm_mes"] is not None
        compra = cuerpo["compra"]["neutro"]
        assert compra["totales"]["bombas"] == 2
        suma = sum(z["escenarios"]["neutro"]["costo_total_mxn"] for z in cuerpo["zonas"])
        assert compra["totales"]["costo_total_mxn"] == pytest.approx(suma, abs=0.01)
        assert "resultado" not in cuerpo["zonas"][0], "el resumen no carga el detalle"
        por_zona.borrar_precalculo(pid)


def test_el_precalculo_sobrevive_y_deja_de_valer_si_cambia_la_parcela(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        assert c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H).status_code == 200
        guardado = c.get(f"/api/calculos/parcelas/{pid}/calculo", headers=H).get_json()
        assert guardado["precalculo"] is not None, "cerrar la pantalla no pierde el cálculo"

        lista = c.get("/api/gis/parcelas", headers=H).get_json()["parcelas"]
        assert next(p for p in lista if p["id"] == pid)["precalculo_en"]

        # Cambia una entrada del cálculo: el precálculo ya no corresponde.
        assert c.patch(f"/api/gis/parcelas/{pid}", headers=H,
                       json={"criterio_riego": "auxilio", "fraccion_auxilio": 0.5}).status_code == 200
        vencido = c.get(f"/api/calculos/parcelas/{pid}/calculo", headers=H).get_json()
        assert vencido["precalculo"] is None
        r = c.get(f"/api/calculos/parcelas/{pid}/calculo/zonas/1", headers=H)
        assert r.status_code == 409
        por_zona.borrar_precalculo(pid)


def test_el_detalle_de_zona_trae_memoria_horario_y_numeros_en_las_piezas(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _dos_zonas(c, H)
        c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H)
        for esc in ("neutro", "estudio"):
            r = c.get(f"/api/calculos/parcelas/{pid}/calculo/zonas/2?escenario={esc}", headers=H)
            assert r.status_code == 200, r.get_data(as_text=True)
            d = r.get_json()
            assert d["resultado"]["supuestos"]["escenario"] == esc
            assert d["memoria"]["secciones"]
            assert len(d["horario"]["meses"]) == 12
            equipo = d["resultado"]["trazado"]["equipo"]["features"]
            bomba = next(f for f in equipo if f["properties"]["tipo"] == "bomba")
            assert "m³/h" in bomba["properties"]["detalle"]
            panel = next(f for f in equipo if f["properties"]["tipo"] in ("panel", "estructura"))
            assert "kWp" in panel["properties"]["detalle"]
        por_zona.borrar_precalculo(pid)


def test_guardar_toma_el_precalculo_y_se_lee_por_zona(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _dos_zonas(c, H)
        resumen = c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H).get_json()
        r = c.post("/api/calculos/proyectos/guardar", headers=H,
                   json={"parcela_id": pid, "resultado": {"zonas": True}})
        assert r.status_code in (200, 201), r.get_data(as_text=True)
        prid = r.get_json()["proyecto_id"]
        assert c.get(f"/api/calculos/parcelas/{pid}/calculo", headers=H).get_json()["precalculo"] is None

        pr = db.session.get(ProyectoDimensionamiento, prid)
        zonas = ProyectoZona.query.filter_by(proyecto_id=prid).order_by(ProyectoZona.numero).all()
        assert [z.numero for z in zonas] == [1, 2]
        for z in zonas:
            assert set(z.escenarios_calculados) == {"neutro", "estudio"}
        # Lo guardado es LO QUE SE VIO: mismas cifras que el precálculo.
        for z, zr in zip(zonas, resumen["zonas"]):
            assert float(z.potencia_fv_kwp) == pytest.approx(
                zr["escenarios"]["neutro"]["potencia_fv_kwp"], abs=0.01)
        # El proyecto no finge un sistema: el agregado se marca como tal.
        assert all(v.get("_agregado") for v in pr.escenarios_calculados.values())
        assert pr.detalle_guardado() == (None, None)
        assert float(pr.area_ha) == pytest.approx(sum(float(z.area_ha) for z in zonas), abs=1e-4)

        leido = c.get(f"/api/calculos/proyectos/{prid}/zonas", headers=H).get_json()
        assert leido["origen"] == "guardado"
        assert [z["numero"] for z in leido["zonas"]] == [1, 2]
        d = c.get(f"/api/calculos/proyectos/{prid}/zonas/1?escenario=estudio", headers=H).get_json()
        assert d["escenario"] == "estudio" and d["memoria"] and d["horario"]


def test_la_lista_de_parcelas_ya_no_carga_resultados_enteros(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H)
        c.post("/api/calculos/proyectos/guardar", headers=H,
               json={"parcela_id": pid, "resultado": {"zonas": True}})
        fila = next(p for p in c.get("/api/gis/parcelas", headers=H).get_json()["parcelas"]
                    if p["id"] == pid)
        esc = fila["propuesta"]["escenarios_calculados"]
        assert set(esc) == {"neutro", "estudio"}
        assert "trazado" not in esc["neutro"] and "agronomia" not in esc["neutro"]
        assert esc["estudio"]["ingenieria"]["potencia_fv_kwp"] is not None


def test_un_mecate_que_cambia_de_zona_deja_de_contar_sin_tuberia(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _dos_zonas(c, H)
        parcela = db.session.get(Parcela, pid)
        de_la_1 = [clave for clave, z in
                   ((cc.clave_celda, cc.zona_numero) for cc in parcela.celdas) if z == 1]
        # La red de la zona 1 marca un mecate suyo sin tubería…
        # Un tramo del pozo al borde de la parcela, sin cruzar ningún mecate.
        red = {"tramos": [[[LNG - 0.0005, LAT], [LNG - 0.00001, LAT]]],
               "longitud_m": 51.0, "sin_tuberia": [de_la_1[0]]}
        assert c.patch(f"/api/gis/parcelas/{pid}", headers=H,
                       json={"red_conduccion": red}).status_code == 200
        # …y después ese mecate se lo lleva la zona 2 a mano.
        c.post(f"/api/gis/parcelas/{pid}/zonas/reasignar", headers=H,
               json={"fijar": [{"clave": de_la_1[0], "zona_numero": 2}]})
        db.session.expire_all()
        parcela = db.session.get(Parcela, pid)
        assert (parcela.red_conduccion or {}).get("sin_tuberia") == [], "se poda al escribir"
        zona1 = parcela.todas_las_zonas()[0]
        assert zona1.celdas_sin_tuberia() == set()


def test_el_horario_completa_el_agua_dentro_del_dia_de_sol(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _crear_parcela_en_fila(c, H, 3, punto_equipo=[LNG - 0.0005, LAT])
        calculo = por_zona.calcular_zonas(db.session.get(Parcela, pid))
        resultado = calculo["zonas"][0]["resultados"]["neutro"]
        h = horario_de_riego(resultado)
        assert h and len(h["meses"]) == 12
        for m in h["meses"]:
            if m["sin_riego"]:
                continue
            assert m["alcanza"], f"{m['nombre']}: el sistema está dimensionado para completar"
            assert m["salida_sol"] <= (m["arranque"] or m["salida_sol"]) <= m["apagado"] <= m["puesta_sol"]
            # Los turnos cubren el riego entero, de prender a apagar, sin huecos.
            t = m["horario_turnos"]
            assert len(t) == m["turnos"] and t[0]["desde"] == m["arranque"] and t[-1]["hasta"] == m["apagado"]
            assert all(a["hasta"] == b["desde"] for a, b in zip(t, t[1:]))
            # Si llovió la mitad, se apaga antes (o igual, en un día muy corto).
            assert m["arranque"] <= m["apagado_si_llovio_media"] <= m["apagado"]
            assert m["lluvia_pone_m3"] and m["lluvia_media_mm"] == pytest.approx(m["no_regar_si_llueve_mm"] / 2, abs=0.06)
        # Sin bloque `ecologico`: se retiró (ver calculos/horario_riego.py).
        assert "ecologico" not in h


def test_generar_documento_no_reutiliza_uno_de_antes_de_recalcular(app, cliente, monkeypatch):
    """Guardar ya no genera documento; pedirlo después de recalcular y
    guardar tiene que dar uno NUEVO, no el de las cifras viejas. Y el de una
    zona es aparte del combinado."""
    import app.tasks as tareas
    from app.reportes.models import Reporte

    encolados = []

    class _Tarea:
        id = "falsa"

    monkeypatch.setattr(tareas.generar_reporte_proyecto, "delay",
                        lambda *a, **k: encolados.append(a) or _Tarea())
    c, _, H = cliente
    with app.app_context():
        pid = _dos_zonas(c, H)
        c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H)
        prid = c.post("/api/calculos/proyectos/guardar", headers=H,
                      json={"parcela_id": pid, "resultado": {"zonas": True}}).get_json()["proyecto_id"]

        r1 = c.post(f"/api/reportes/proyectos/{prid}", headers=H, json={"tipo": "propuesta"})
        assert r1.status_code in (200, 202), r1.get_data(as_text=True)
        assert not r1.get_json().get("reutilizado")
        r2 = c.post(f"/api/reportes/proyectos/{prid}", headers=H, json={"tipo": "propuesta"})
        assert r2.get_json().get("reutilizado"), "sin cambios, el mismo documento"

        zona = c.post(f"/api/reportes/proyectos/{prid}", headers=H, json={"tipo": "propuesta", "zona": 2})
        assert zona.status_code in (200, 202) and not zona.get_json().get("reutilizado")
        # Por NOMBRE, no por posición: leía el último argumento y, al agregarse `paleta` al final de la
        # llamada, comparaba la paleta ('default') contra la zona.
        import inspect
        args = inspect.signature(tareas.generar_reporte_proyecto.run).bind_partial(*encolados[-1]).arguments
        assert args["zona_numero"] == 2, "el worker recibe la zona"

        # Se recalcula y se guarda otra vez: el documento anterior ya no vale.
        c.post("/api/calculos/proyectos/guardar", headers=H,
               json={"parcela_id": pid, "resultado": {"zonas": True}})
        r3 = c.post(f"/api/reportes/proyectos/{prid}", headers=H, json={"tipo": "propuesta"})
        assert not r3.get_json().get("reutilizado")
        assert c.post(f"/api/reportes/proyectos/{prid}", headers=H,
                      json={"tipo": "propuesta", "zona": 9}).status_code == 404
        Reporte.query.filter_by(proyecto_id=prid).delete()
        db.session.commit()


def test_el_horario_de_la_parcela_trae_cada_zona_y_un_solo_sol(app, cliente):
    c, _, H = cliente
    with app.app_context():
        pid = _dos_zonas(c, H)
        c.post(f"/api/calculos/parcelas/{pid}/calculo", headers=H)
        r = c.get(f"/api/calculos/parcelas/{pid}/calculo/horario?escenario=estudio", headers=H)
        assert r.status_code == 200, r.get_data(as_text=True)
        d = r.get_json()
        assert d["escenario"] == "estudio"
        assert [z["numero"] for z in d["zonas"]] == [1, 2]
        assert len(d["sol"]) == 12 and d["sol"][0]["curva"]
        for mes, todo in zip(range(12), d["apagar_todo"]):
            apagados = [z["horario"]["meses"][mes]["apagado"] for z in d["zonas"]
                        if z["horario"]["meses"][mes]["apagado"]]
            if apagados:
                assert todo["ultima"] == max(apagados)
        prid = c.post("/api/calculos/proyectos/guardar", headers=H,
                      json={"parcela_id": pid, "resultado": {"zonas": True}}).get_json()["proyecto_id"]
        g = c.get(f"/api/calculos/proyectos/{prid}/horario", headers=H).get_json()
        assert [z["numero"] for z in g["zonas"]] == [1, 2] and g["sol"]
