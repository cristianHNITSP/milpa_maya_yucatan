"""El paso a paso de "Buscar más tiendas", y el porqué de un resultado vacío.

Lo que se arregla: el botón se quedaba en "Buscando…" durante los segundos
que tarda la búsqueda —consultar los buscadores y abrir cada resultado, PDF
incluido— y al terminar soltaba "No se encontraron tiendas nuevas esta vez".

Esa frase esconde cuatro situaciones que se arreglan de forma distinta: los
buscadores no contestaron, todo lo que salió era de una tienda excluida a
propósito, las páginas eran listados en vez de fichas, o ya conocíamos todas
las tiendas. Sin distinguirlas, quien mira la pantalla no puede hacer otra
cosa que volver a pulsar el botón.

`Bitacora` lleva las dos cuentas: el paso EN VIVO (que se publica por el bus
de eventos y se olvida) y el recuento del final (que es lo que queda para
explicar el resultado).
"""
from app.scraping.busqueda_abierta import Bitacora, _dominio


def test_sin_oyente_no_cuesta_nada():
    """El bot nocturno no pasa `avisar`: nadie mira, y no debe fallar."""
    b = Bitacora()
    b.paso(50, "algo")            # no explota
    b.revisando("https://x.mx/p")  # tampoco
    assert b.revisadas == 1


def test_el_paso_lleva_el_nombre_de_la_tienda_y_por_donde_va():
    vistos = []
    b = Bitacora(avisar=lambda pct, texto: vistos.append((pct, texto)))
    b.empieza_a_revisar(4)
    b.revisando("https://www.casamyers.com.mx/tubo-pvc")
    b.revisando("https://tienda.citsolar.mx/ficha.pdf", es_pdf=True)

    assert vistos[0][1] == "Revisando casamyers.com.mx (1 de 4)"
    # Un PDF tarda más que una página normal, y es justo el rato en que
    # hace falta saber que no se colgó: se dice que es un PDF.
    # Se quita el 'www.' y nada más: 'tienda.citsolar.mx' es el subdominio
    # real de esa tienda y recortarlo diría una dirección que no existe.
    assert vistos[1][1] == "Leyendo la ficha en PDF de tienda.citsolar.mx (2 de 4)"


def test_el_porcentaje_sale_de_las_paginas_reales_y_avanza():
    vistos = []
    b = Bitacora(avisar=lambda pct, texto: vistos.append(pct))
    b.empieza_a_revisar(4)
    for _ in range(4):
        b.revisando("https://x.mx/p")
    # 15 % para la consulta a los buscadores, el resto repartido entre las
    # páginas. Estrictamente creciente: una barra que retrocede o se planta
    # es peor que ninguna.
    assert vistos == sorted(vistos) and len(set(vistos)) == 4
    assert vistos[0] > 15 and vistos[-1] <= 95


def test_un_segundo_lote_reinicia_la_cuenta_de_paginas():
    """El bug real: `buscar_candidatos` reusa la MISMA bitácora para
    varias consultas de texto seguidas (una barra por categoría, no una
    por consulta). Medido en vivo antes del arreglo: la segunda consulta
    seguía contando desde donde había dejado la primera — "27 de 14" y
    237 % de progreso. `empieza_a_revisar` tiene que reiniciar la cuenta
    de páginas de ESTE lote, no la de toda la bitácora."""
    vistos = []
    b = Bitacora(avisar=lambda pct, texto: vistos.append((pct, texto)))

    b.empieza_a_revisar(3)
    for _ in range(3):
        b.revisando("https://x.mx/p")
    ultimo_del_primer_lote = vistos[-1]
    assert "3 de 3" in ultimo_del_primer_lote[1]

    vistos.clear()
    b.empieza_a_revisar(5)  # el segundo lote, con OTRO total
    b.revisando("https://y.mx/p")
    pct, texto = vistos[0]
    # La primera página del segundo lote es la "1 de 5", no la "4 de 5" ni
    # un porcentaje que arranque donde dejó el lote anterior.
    assert "1 de 5" in texto
    assert pct <= 100


def test_encontrados_y_motivos_acumulan_entre_lotes():
    """A diferencia de `revisadas` (arriba), el RECUENTO final sí es de
    toda la categoría junta: dos consultas que juntas encuentran 3
    candidatos deben sumar 3 en el resumen, no 1 o 2 sueltos por lote."""
    b = Bitacora()
    b.empieza_a_revisar(2)
    b.acepta()
    b.descarta("excluida")
    b.empieza_a_revisar(1)  # segunda consulta, mismo objeto
    b.acepta()
    b.acepta()
    resumen = b.resumen()
    assert resumen["encontrados"] == 3
    assert resumen["motivos"]["excluida"] == 1


def test_sin_saber_cuantas_paginas_no_se_inventa_un_porcentaje():
    """Antes de que los buscadores contesten no hay denominador."""
    vistos = []
    b = Bitacora(avisar=lambda pct, texto: vistos.append((pct, texto)))
    b.revisando("https://x.mx/p")
    assert vistos[0][0] == 50            # a medias, sin fingir precisión
    assert vistos[0][1] == "Revisando x.mx"   # y sin "(1 de 0)"


def test_un_fallo_al_publicar_no_tumba_la_busqueda():
    """El resultado importa más que la barra."""
    def revienta(pct, texto):
        raise RuntimeError("el bus se cayó")

    b = Bitacora(avisar=revienta)
    b.empieza_a_revisar(2)
    b.revisando("https://x.mx/p")   # no propaga
    assert b.revisadas == 1


# ── El recuento del final ────────────────────────────────────────────────

def test_explica_cada_motivo_con_su_cuenta():
    b = Bitacora()
    b.empieza_a_revisar(5)
    for _ in range(3):
        b.descarta("no_es_ficha")
    b.descarta("excluida")
    b.acepta()

    r = b.resumen()
    assert r["encontrados"] == 1
    assert r["motivos"] == {"no_es_ficha": 3, "excluida": 1}
    # El más frecuente primero: es el que explica el resultado.
    assert "3 página(s) eran listados" in r["explicacion"][0]
    assert "1 resultado(s) eran de tiendas excluidas" in r["explicacion"][1]


def test_con_hallazgos_no_da_consejos():
    """Encontrada la tienda, una lista de sugerencias sobra."""
    b = Bitacora()
    b.descarta("no_es_ficha")
    b.acepta()
    assert b.resumen()["consejos"] == []


def test_sin_hallazgos_dice_que_hacer_distinto():
    b = Bitacora()
    b.descarta("no_es_ficha")
    r = b.resumen()
    assert r["encontrados"] == 0
    assert any("sin guiones" in c for c in r["consejos"])


def test_una_tienda_ya_conocida_no_se_cuenta_como_fallo():
    """Es la señal de que la búsqueda funciona y está agotada."""
    b = Bitacora()
    b.descarta("ya_conocida")
    r = b.resumen()
    assert "ya tiene" in r["explicacion"][0]
    assert any("agotada" in c for c in r["consejos"])


def test_las_tiendas_excluidas_no_se_presentan_como_avería():
    """Amazon se salta por sus términos de uso, no por un error nuestro."""
    b = Bitacora()
    b.descarta("excluida")
    assert any("No es un fallo" in c for c in b.resumen()["consejos"])


def test_todo_motivo_registrado_tiene_texto():
    """Un motivo sin explicación imprimiría su clave interna en pantalla.

    Se comprueba que la línea sea una FRASE y no la clave: nada de guiones
    bajos, y más de tres palabras. (No vale exigir que la clave no aparezca:
    'excluida' está legítimamente dentro de 'tiendas excluidas'.)
    """
    for motivo in Bitacora.EXPLICA:
        b = Bitacora()
        b.descarta(motivo)
        linea = b.resumen()["explicacion"][0]
        assert linea and "_" not in linea and len(linea.split()) > 3, motivo
        # Y con su consejo: un motivo que no dice qué hacer deja a quien
        # mira exactamente donde estaba.
        assert b.resumen()["consejos"], motivo


def test_el_dominio_se_lee_como_lo_leeria_una_persona():
    assert _dominio("https://www.casamyers.com.mx/tubo?x=1") == "casamyers.com.mx"
    assert _dominio("no-es-una-url") == "no-es-una-url"


# ── Que la búsqueda de verdad la use ─────────────────────────────────────
#
# Las de arriba prueban la clase. Estas prueban que `buscar_mas_tiendas` la
# alimenta: sin esto, la bitácora podría estar perfecta y el botón seguir
# sin decir nada, que es exactamente el defecto que se está arreglando.

def test_la_busqueda_anuncia_cada_paso_y_cuenta_los_descartes(monkeypatch):
    import app.scraping.busqueda_abierta as ba

    # Dos resultados: uno excluido a propósito (Amazon) y uno que sí se
    # abre. El segundo se rechaza por no ser ficha de producto.
    monkeypatch.setattr(
        "app.scraping.motores.buscar_multi_motor",
        lambda consulta, max_resultados_por_motor=8: [
            {"href": "https://www.amazon.com.mx/dp/X", "title": "Bomba X"},
            {"href": "https://ferreteria.mx/categoria", "title": "Bomba X"},
        ])
    # La página abre pero no parece una ficha: `puntaje_pagina_producto` da 0.
    monkeypatch.setattr("app.scraping.cliente.obtener_html",
                        lambda url: ("<html><body>listado</body></html>", None))
    monkeypatch.setattr("app.scraping.extractor.extraer_precio",
                        lambda html: (None, None))
    monkeypatch.setattr("app.scraping.extractor.puntaje_pagina_producto",
                        lambda html, url: 0)
    monkeypatch.setattr(ba, "clasificar_ubicacion",
                        lambda html, url: (False, False, None))

    pasos = []
    b = ba.Bitacora(avisar=lambda pct, texto: pasos.append((pct, texto)))
    encontrados = ba.buscar_mas_tiendas("Evans", "SD4100ME300G3", "bomba",
                                        bitacora=b)

    assert encontrados == []
    # El paso a paso llegó: se preguntó a los buscadores y luego se fue
    # diciendo qué página se abría.
    assert any("buscadores" in t for _, t in pasos)
    # Y la cuenta es la de las páginas que DE VERDAD se abren: Amazon se
    # descarta antes, así que no infla el denominador y la barra no se
    # queda plantada a falta de una página que nadie va a abrir.
    assert any("1 páginas por revisar" in t for _, t in pasos)
    assert any("ferreteria.mx" in t for _, t in pasos)
    # Amazon se salta ANTES de abrirla —no se anuncia como "revisando"— y
    # se cuenta aparte, porque no es una avería.
    assert not any("amazon" in t.lower() for _, t in pasos)

    r = b.resumen()
    assert r["motivos"] == {"excluida": 1, "no_es_ficha": 1}
    assert r["encontrados"] == 0
    assert r["consejos"], "sin hallazgos hay que decir qué hacer distinto"


def test_sin_resultados_de_los_buscadores_se_dice_asi(monkeypatch):
    """Distinto de 'busqué y no valía ninguna': aquí no hubo nada que mirar."""
    import app.scraping.busqueda_abierta as ba

    monkeypatch.setattr("app.scraping.motores.buscar_multi_motor",
                        lambda consulta, max_resultados_por_motor=8: [])
    b = ba.Bitacora()
    assert ba.buscar_mas_tiendas("Evans", "SD4100ME300G3", "bomba",
                                 bitacora=b) == []
    assert b.resumen()["motivos"] == {"sin_resultados": 1}
    assert any("cupo agotado" in c for c in b.resumen()["consejos"])


def test_sin_bitacora_la_busqueda_sigue_funcionando(monkeypatch):
    """El bot nocturno llama sin ella. La firma no puede haber cambiado."""
    import app.scraping.busqueda_abierta as ba

    monkeypatch.setattr("app.scraping.motores.buscar_multi_motor",
                        lambda consulta, max_resultados_por_motor=8: [])
    assert ba.buscar_mas_tiendas("Evans", "SD4100ME300G3", "bomba") == []


# ── Que un candidato que no cabe no se lleve por delante a los demás ─────
#
# Encontrado corriendo la búsqueda de verdad contra la bomba HYUNDAI
# HYWP1500: un motor devolvió un título que era la concatenación de varios
# resultados, `_marca_modelo_de` lo tomó entero como "modelo" (300+
# caracteres, la columna admite 200) y el INSERT reventó. Como todos los
# candidatos se guardan en el mismo commit, se perdieron los TRES que la
# búsqueda había encontrado bien. Seis páginas abiertas para nada.

def test_un_modelo_larguisimo_se_recorta_en_vez_de_reventar(app):
    import app.scraping.busqueda_abierta as ba

    with app.app_context():
        from app.catalogo.models import ProductoCandidato
        tope = ProductoCandidato.__table__.columns["modelo"].type.length

        c = ba._a_la_medida({"modelo": "x" * (tope + 150), "url": "https://t.mx/p"})
        assert c is not None and len(c["modelo"]) == tope

        # Y lo que ya cabía no se toca.
        c = ba._a_la_medida({"modelo": "HYWP1500G", "url": "https://t.mx/p"})
        assert c["modelo"] == "HYWP1500G"


def test_una_url_que_no_cabe_descarta_el_candidato_entero(app):
    """Recortarla daría un enlace roto que PARECE que lleva a la tienda."""
    import app.scraping.busqueda_abierta as ba

    with app.app_context():
        from app.catalogo.models import ProductoCandidato
        tope = ProductoCandidato.__table__.columns["url"].type.length

        b = ba.Bitacora()
        assert ba._a_la_medida(
            {"modelo": "X", "url": "https://t.mx/" + "a" * tope}, b) is None
        assert b.resumen()["motivos"] == {"url_larguisima": 1}
        assert any("a mano" in c for c in b.resumen()["consejos"])


def test_los_anchos_salen_del_modelo_y_no_estan_escritos_a_mano(app):
    """Dos copias de `String(200)` se separan en cuanto alguien amplíe la
    columna, y la avería sería exactamente esta otra vez."""
    from pathlib import Path
    fuente = (Path(__file__).resolve().parents[1]
              / "app/scraping/busqueda_abierta.py").read_text(encoding="utf-8")
    cuerpo = fuente[fuente.index("def _a_la_medida"):
                    fuente.index("def _marca_modelo_de")]
    assert "ProductoCandidato.__table__.columns" in cuerpo
    # Solo el CÓDIGO: el docstring nombra `String(200)` para explicar de
    # dónde venía el defecto, y eso es documentación, no una segunda copia
    # del número.
    codigo = cuerpo[cuerpo.index('"""', cuerpo.index('"""') + 3):]
    assert "200" not in codigo and "300" not in codigo


def test_un_descarte_de_pagina_se_dice_en_vivo_y_uno_por_lote_no():
    vistos = []
    b = Bitacora(avisar=lambda pct, texto: vistos.append((pct, texto)))
    b.descarta("pdf_ilegible", "https://www.tienda.mx/ficha.pdf")
    b.descarta("no_es_ficha", "https://otra.mx/buscar?q=x")
    b.descarta("excluida", "https://amazon.com.mx/x")
    b.descarta("no_abrio")  # sin url: solo cuenta
    assert [t for _, t in vistos] == [
        f"PDF descartado {_dominio('https://www.tienda.mx/ficha.pdf')}: sin texto legible",
        f"Descartada {_dominio('https://otra.mx/buscar?q=x')}: no es la ficha de un producto",
    ]
    assert all(pct == -1 for pct, _ in vistos)
    assert b.motivos == {"pdf_ilegible": 1, "no_es_ficha": 1, "excluida": 1, "no_abrio": 1}


def test_la_pausa_se_mira_poco_y_una_vez_dicha_se_queda():
    preguntas = []
    b = Bitacora(avisar=lambda *_: None, pausa=lambda: preguntas.append(1) or True)
    assert b.pidio_pausa() is True
    assert b.pidio_pausa() is True  # ya no vuelve a preguntar a la base
    assert len(preguntas) == 1


def test_en_pausa_las_paginas_sin_abrir_vuelven_a_la_fila(monkeypatch):
    """Reanudar repite la consulta: lo NO abierto debe poder abrirse entonces."""
    import app.scraping.motores as motores
    import app.scraping.busqueda_abierta as ba
    urls = [f"https://t{i}.mx/p" for i in range(4)]
    monkeypatch.setattr(motores, "buscar_multi_motor", lambda *a, **k: [{"href": u, "title": "x"} for u in urls])
    abiertas = []
    monkeypatch.setattr(ba, "_procesar_pagina", lambda url, *a, **k: abiertas.append(url))
    b = Bitacora(avisar=lambda *_: None)
    estado = {"n": 0}

    def sin_tiempo():  # pausa después de abrir dos páginas
        if len(abiertas) >= 2:
            b.pausada = True
        return b.pausada
    vistos = set()
    ba._buscar_y_procesar("x", vistos, bitacora=b, sin_tiempo=sin_tiempo)
    assert abiertas == urls[:2]
    assert vistos == set(urls[:2])
    assert "sin_tiempo" not in b.motivos
