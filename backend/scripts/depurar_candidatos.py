"""Depura los candidatos pendientes SIN buscadores: vuelve a abrir la URL que
cada uno ya tiene, llena lo que le falta y separa los completos de los rotos.

    docker exec simdes-api python scripts/depurar_candidatos.py refrescar [--limite N] [--desde ID] [--aplicar]
    docker exec simdes-api python scripts/depurar_candidatos.py reporte
    docker exec simdes-api python scripts/depurar_candidatos.py aprobar --ids 1,2 [--aplicar]
    docker exec simdes-api python scripts/depurar_candidatos.py descartar --ids 1,2 --motivo "..." [--aplicar]
    docker exec simdes-api python scripts/depurar_candidatos.py lote --clase aprobable|completo --max N [--aplicar]
    docker exec simdes-api python scripts/depurar_candidatos.py fichas [--max N] [--pausa S] [--aplicar]
    docker exec simdes-api python scripts/depurar_candidatos.py descartar_clase --clase roto|incompleto --motivo "..." [--aplicar]

Sin `--aplicar` no se escribe nada en la base (ni documentos en disco).
Con `--aplicar` se guarda antes un respaldo JSON de las filas que cambia.
"""
import argparse
import csv
import json
import re
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

JSONL = Path("/tmp/depurar_refrescar.jsonl")
JSONL_FICHAS = Path("/tmp/depurar_fichas.jsonl")
CSV = Path("/tmp/depurar_reporte.csv")

# (min, max) físico por tipo y campo; fuera de rango = sospechoso.
RANGOS = {
    "bomba": {"carga_max_m": (1, 600), "caudal_max_m3h": (0.05, 300), "potencia_hp": (0.1, 50)},
    "panel_solar": {"potencia_w": (5, 800), "voltaje_oc_v": (5, 80), "voltaje_mpp_v": (4, 70)},
    "tuberia": {"diametro_interior_mm": (3, 500)},
}
PRECIO_M = (1, 5000)  # MXN por metro de tubería


def _vacio(v):
    return v is None or (isinstance(v, str) and not v.strip())


def _num(v):
    try:
        return None if _vacio(v) else float(v)
    except (TypeError, ValueError):
        return None


# ───────────────────────── lo puro ─────────────────────────

def fusionar(actuales: dict | None, nuevas: dict | None) -> dict:
    """Solo llena claves vacías o ausentes de `actuales`; nunca pisa."""
    salida = dict(actuales or {})
    for k, v in (nuevas or {}).items():
        if _vacio(v):
            continue
        if _vacio(salida.get(k)):
            salida[k] = v
    return salida


def indispensables(tipo: str, specs: dict) -> list[str]:
    """Campos que el cálculo USA como indispensables para este tipo y caso
    (material/tipo_bomba). Se traen de la tienda o su ficha; no se estiman."""
    from app.catalogo.campos import CAMPOS_DEL_MOTOR

    specs = specs or {}
    salida = []
    for campo, d in CAMPOS_DEL_MOTOR.get(tipo, {}).items():
        if not d.get("indispensable"):
            continue
        if "aplica" in d and specs.get("material") not in d["aplica"]:
            continue
        if tipo == "bomba" and campo == "carga_max_m":
            # «salvo en sumergible con profundidad máxima»
            if str(specs.get("tipo_bomba") or "").lower() == "sumergible" and not _vacio(specs.get("profundidad_max_m")):
                continue
        elif tipo == "bomba" and campo == "profundidad_max_m":
            continue  # «cuando se conoce el pozo»: depende de la parcela, no del producto
        elif tipo == "panel_solar" and campo == "ancho_mm":
            continue  # «para la estructura»: no es de material ni de tipo_bomba
        salida.append(campo)
    return salida


def modelo_de(c: dict) -> str | None:
    """`modelo`, o el título de la página sin el « - tienda» del final (como `pedirAprobar` de AdminCatalogo.jsx)."""
    if not _vacio(c.get("modelo")):
        return c["modelo"]
    t = (c.get("titulo_pagina") or "").strip()
    sin_tienda = re.sub(r"\s+[-|]\s+[^-|]*$", "", t).strip()
    return (sin_tienda or t)[:200] or None


def _datos(c: dict) -> dict:
    d = {**(c.get("specs_detectadas") or {}), "modelo": modelo_de(c)}
    if not _vacio(c.get("marca")):
        d["marca"] = c["marca"]
    return {k: v for k, v in d.items() if not _vacio(v)}


def reales_faltan(c: dict) -> list[str]:
    datos = _datos(c)
    f = [k for k in indispensables(c["tipo_producto"], c.get("specs_detectadas") or {}) if _vacio(datos.get(k))]
    # sin marca y modelo (los que exige el esquema de alta) no hay alta posible
    f += [k for k in ("marca", "modelo") if _vacio(datos.get(k)) and (k == "modelo" or c["tipo_producto"] in ("bomba", "panel_solar"))]
    if c["tipo_producto"] == "controlador" and _vacio(datos.get("potencia_max_w")):
        f.append("potencia_max_w")  # sin él no se sabe qué bomba mueve; no se estima
    if _num(c.get("precio_mxn")) is None or _num(c["precio_mxn"]) <= 0:
        f.append("precio_mxn")
    return f


def relleno_falta(c: dict) -> list[str]:
    """NOT NULL de la tabla que el cálculo no exige: se pueden estimar."""
    from app.catalogo.estimador import _NOT_NULL
    datos, reales = _datos(c), indispensables(c["tipo_producto"], c.get("specs_detectadas") or {})
    return [k for k in _NOT_NULL.get(c["tipo_producto"], ()) if k not in reales and _vacio(datos.get(k))]


def banderas(c: dict) -> list[str]:
    from app.calculos.electrico import rango_voltaje_de

    tipo, specs = c["tipo_producto"], c.get("specs_detectadas") or {}
    b = []
    for campo, (lo, hi) in RANGOS.get(tipo, {}).items():
        v = _num(specs.get(campo))
        if v is not None and not lo <= v <= hi:
            b.append(f"{campo}={v:g} fuera de {lo}-{hi}")
    if tipo == "controlador" and not _vacio(specs.get("voltaje_entrada_v")) \
            and rango_voltaje_de(str(specs["voltaje_entrada_v"])) is None:
        b.append(f"voltaje_entrada_v ilegible: {specs['voltaje_entrada_v']}")
    if tipo == "tuberia":
        p, largo = _num(c.get("precio_mxn")), _num(specs.get("longitud_tramo_m"))
        if p and largo:
            pm = p / largo
            if not PRECIO_M[0] <= pm <= PRECIO_M[1]:
                b.append(f"precio por metro {pm:.2f} fuera de {PRECIO_M[0]}-{PRECIO_M[1]}")
    return b


def clasificar_fila(c: dict, roto: bool, catalogo: list[dict]) -> dict:
    """Clases: roto, revisar (con bandera de rango), completo, aprobable
    (solo falta relleno y `estimar` lo cubre), incompleto (kits aquí también)."""
    from app.catalogo.estimador import estimar

    real, relleno, b = reales_faltan(c), relleno_falta(c), banderas(c)
    est = {}
    if relleno:
        est = estimar(c["tipo_producto"], {**_datos(c), "nombre": c.get("titulo_pagina")}, catalogo)
        est = {k: v for k, v in est.items() if k in relleno}
    if roto:
        clase = "roto"
    elif (c.get("specs_detectadas") or {}).get("kit"):
        clase = "incompleto"
    elif b and not real:
        clase = "revisar"
    elif real:
        clase = "incompleto"
    elif not relleno:
        clase = "completo"
    elif len(est) == len(relleno):
        clase = "aprobable"
    else:
        clase = "incompleto"
    return {"clase": clase, "reales_faltan": real, "relleno_falta": relleno, "banderas": b, "estimados": est}


def estado_de_error(error: str | None) -> str:
    """ok | roto | bloqueada | pesado | temporal, a partir del texto de cliente.py."""
    if not error:
        return "ok"
    if "robots.txt" in error or "error de red" in error:
        return "roto"
    m = re.search(r"respondió (\d{3})", error)
    if "anti-bot" in error:
        return "bloqueada"
    if error.startswith("el archivo pesa"):
        return "pesado"
    if m:
        return "temporal" if m.group(1).startswith("5") else "roto"
    return "temporal"


# ───────────────────────── refrescar ─────────────────────────

def _jsonable(x):
    return json.loads(json.dumps(x, default=str))


def _leer_pagina(f, aplicar: bool) -> dict:
    """Abre la URL de la fila. Devuelve {estado, error, specs, precio:{...}, documentos:[...]}
    sin tocar la base."""
    from app.scraping.cliente import obtener_bytes, obtener_html
    from app.scraping.divisas import a_pesos
    from app.scraping.extraccion_specs import extraer_specs, material_de_tuberia
    from app.scraping.extractor import enlaces_pdf, extraer_precio_con_moneda, puntaje_pagina_producto
    from app.scraping.busqueda_abierta import _specs_de_ficha_pdf, _texto_cerca_de, _texto_visible
    from app.scraping.pdf import texto_legible_de_pdf

    tipo, url = f.tipo_producto, f.url
    nombre = f.modelo or f.titulo_pagina
    r = {"estado": "ok", "error": None, "specs": {}, "precio": None, "documentos": []}
    del_nombre = {}
    if tipo and nombre:
        del_nombre = extraer_specs(nombre, tipo)
        if tipo == "tuberia" and (m := material_de_tuberia(nombre)):
            del_nombre["material"] = m

    if url.lower().split("?")[0].endswith(".pdf"):
        crudo, error = obtener_bytes(url)
        r["estado"], r["error"] = estado_de_error(error), error
        if crudo is None:
            return r
        texto = texto_legible_de_pdf(crudo)
        r["specs"] = {**(extraer_specs(texto, tipo) if texto else {}), **del_nombre}
        r["documentos"] = [{"url": url, "tipo": "ficha", "titulo": f.titulo_pagina or "Ficha técnica"}]
        return r

    html, error = obtener_html(url)
    r["estado"], r["error"] = estado_de_error(error), error
    if not html:
        return r

    # Mismo criterio que `_procesar_pagina`: ficha segura = toda la página; si no, solo alrededor del modelo.
    texto = _texto_visible(html)
    if puntaje_pagina_producto(html, url) >= 2:
        de_pagina = extraer_specs(texto, tipo)
    else:
        cerca = _texto_cerca_de(texto, f.modelo)
        de_pagina = extraer_specs(cerca, tipo) if cerca else {}

    docs = enlaces_pdf(html, url, 12)
    de_pdf = {}
    for d in docs:
        if d["tipo"] in ("ficha", "curva", "manual") and d["url"] not in {x.url for x in f.documentos}:
            # En aplicar la ficha se baja y guarda después, y se lee del archivo (una sola descarga).
            if not aplicar:
                de_pdf = {**_specs_de_ficha_pdf(d["url"], tipo, {}, None), **de_pdf}
    r["specs"] = {**de_pdf, **de_pagina, **del_nombre}
    r["documentos"] = docs

    if f.precio_mxn is None:
        bruto, moneda, _m = extraer_precio_con_moneda(html, url)
        if bruto is not None and moneda:
            mxn, tasa, _fecha = a_pesos(bruto, moneda)
            if mxn:
                r["precio"] = {"precio_mxn": mxn, "precio_original": bruto, "moneda": moneda, "tipo_cambio": tasa}
    return r


def _guardar_docs(f, nuevos: list[dict]) -> tuple[int, dict]:
    """Registra y baja los documentos nuevos. Devuelve (guardados, specs de las fichas bajadas)."""
    from app.catalogo.fichas import directorio, guardar_ficha, ruta_absoluta
    from app.catalogo.models import CandidatoDocumento
    from app.scraping.extraccion_specs import extraer_specs
    from app.scraping.pdf import texto_legible_de_pdf
    from app.tasks import _extraer_documentos, _registrar_documentos

    _registrar_documentos(f, _extraer_documentos({"documentos": nuevos, "url": "", "titulo_pagina": f.titulo_pagina}))
    guardados, specs = 0, {}
    for doc in [d for d in f.documentos if not d.ruta and d.url in {n["url"] for n in nuevos}]:
        try:
            nombre = guardar_ficha(doc.url)
        except Exception:  # noqa: BLE001 — un PDF malo no tumba al candidato
            continue
        if nombre is None:
            continue
        doc.ruta, doc.sha256 = nombre, nombre[:-4]
        try:
            doc.bytes = (directorio() / nombre).stat().st_size
        except OSError:
            doc.bytes = None
        if doc.url == f.ficha_pdf_url or (doc.tipo == "ficha" and not f.ficha_pdf_ruta):
            f.ficha_pdf_ruta = nombre
        guardados += 1
        if doc.tipo in ("ficha", "curva", "manual"):
            ruta = ruta_absoluta(nombre)
            texto = texto_legible_de_pdf(ruta.read_bytes()) if ruta else None
            if texto:
                specs = {**extraer_specs(texto, f.tipo_producto), **specs}
    return guardados, specs


def cmd_refrescar(args):
    from app import db
    from app.catalogo.models import ProductoCandidato

    q = ProductoCandidato.query.filter_by(estado="pendiente")
    if args.desde:
        q = q.filter(ProductoCandidato.id >= args.desde)
    ids = [i for (i,) in q.with_entities(ProductoCandidato.id).order_by(ProductoCandidato.id).limit(args.limite or None)]
    print(f"{len(ids)} candidatos; {'APLICANDO' if args.aplicar else 'sin escribir'}; resultados en {JSONL}")
    respaldo, ruta_resp = [], Path(f"/tmp/depurar_respaldo_{datetime.now():%Y%m%d_%H%M%S}.json")
    estados, t0 = Counter(), time.monotonic()
    with JSONL.open("a") as salida:
        for n, cid in enumerate(ids, 1):
            t = time.monotonic()
            fila = {"id": cid}
            try:
                f = db.session.get(ProductoCandidato, cid)
                fila["url"] = f.url
                antes = _jsonable(f.to_dict())
                specs_antes, precio_antes = dict(f.specs_detectadas or {}), float(f.precio_mxn) if f.precio_mxn is not None else None
                r = _leer_pagina(f, args.aplicar)
                fila["estado_pagina"], fila["error"] = r["estado"], r["error"]
                fila["specs_antes"] = specs_antes
                fila["precio_antes"] = precio_antes
                from app.tasks import _extraer_documentos
                url_docs = {d.url for d in f.documentos}
                nuevos = [d for d in _extraer_documentos({"documentos": r["documentos"], "url": f.url,
                                                           "titulo_pagina": f.titulo_pagina}) if d["url"] not in url_docs]
                fila["docs_nuevos"] = [d["url"] for d in nuevos]
                fila["docs_guardados"] = 0
                nuevas_specs = r["specs"]
                if args.aplicar:
                    respaldo.append(antes)
                    if r["estado"] == "ok":
                        guardados, de_fichas = _guardar_docs(f, nuevos)
                        fila["docs_guardados"] = guardados
                        nuevas_specs = {**de_fichas, **nuevas_specs}  # mismo orden que el bot: página manda sobre PDF
                despues = fusionar(specs_antes, nuevas_specs) if r["estado"] == "ok" else specs_antes
                fila["specs_despues"] = despues
                fila["precio_despues"] = precio_antes
                if r["estado"] == "ok" and r["precio"]:
                    fila["precio_despues"] = float(r["precio"]["precio_mxn"])
                if args.aplicar:
                    f.enlace_verificado_en = datetime.now(timezone.utc)
                    if r["estado"] in ("ok", "roto"):
                        f.enlace_activo = r["estado"] == "ok"
                    if despues != specs_antes:
                        f.specs_detectadas = despues
                    if r["estado"] == "ok" and r["precio"] and f.precio_mxn is None:
                        for k, v in r["precio"].items():
                            setattr(f, k, v)
            except Exception as e:  # noqa: BLE001 — una página rara no tumba el lote
                db.session.rollback()
                fila.update(estado_pagina="excepcion", error=f"{type(e).__name__}: {e}")
            fila["segundos"] = round(time.monotonic() - t, 2)
            estados[fila["estado_pagina"]] += 1
            salida.write(json.dumps(_jsonable(fila), ensure_ascii=False) + "\n")
            salida.flush()
            print(f"{n}/{len(ids)} #{cid} {fila['estado_pagina']} {fila['segundos']}s")
            if args.aplicar and n % 20 == 0:
                ruta_resp.write_text(json.dumps(respaldo, ensure_ascii=False, default=str))
                db.session.commit()
        if args.aplicar:
            ruta_resp.write_text(json.dumps(respaldo, ensure_ascii=False, default=str))
            db.session.commit()
            print("respaldo:", ruta_resp)
    total = time.monotonic() - t0
    print(dict(estados), f"| total {total:.1f}s, {total / max(len(ids), 1):.2f}s por candidato")


# ───────────────────────── reporte ─────────────────────────

def _ultima_corrida() -> dict[int, dict]:
    ult = {}
    if JSONL.exists():
        for linea in JSONL.read_text().splitlines():
            try:
                d = json.loads(linea)
                ult[d["id"]] = d
            except (ValueError, KeyError):
                pass
    return ult


def _catalogos():
    from app.catalogo.models import Bomba, Controlador, PanelSolar, Tuberia
    modelos = {"bomba": Bomba, "panel_solar": PanelSolar, "controlador": Controlador, "tuberia": Tuberia}
    return {t: [p.to_dict() for p in M.query.filter(M.deleted_at.is_(None)).all()] for t, M in modelos.items()}


def cmd_reporte(args):
    from app.catalogo.models import ProductoCandidato

    catalogos, ult = _catalogos(), _ultima_corrida()
    cuenta, filas = Counter(), []
    for f in ProductoCandidato.query.filter_by(estado="pendiente").order_by(ProductoCandidato.id):
        c = f.to_dict()
        roto = ult.get(f.id, {}).get("estado_pagina") == "roto"
        r = clasificar_fila(c, roto, catalogos[f.tipo_producto])
        cuenta[(f.tipo_producto, r["clase"])] += 1
        filas.append([f.id, f.tipo_producto, r["clase"], ",".join(r["reales_faltan"] + r["relleno_falta"]),
                      " | ".join(r["banderas"]), c["precio_mxn"], f.tienda, f.modelo, f.url,
                      ",".join(r["reales_faltan"]), ",".join(r["relleno_falta"]),
                      json.dumps(r["estimados"], ensure_ascii=False)])
    with CSV.open("w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["id", "tipo", "clase", "faltan", "banderas", "precio", "tienda", "modelo", "url",
                    "reales_faltan", "relleno_falta", "estimados"])
        w.writerows(filas)
    for (tipo, clase), n in sorted(cuenta.items()):
        print(f"{tipo:<12} {clase:<11} {n}")
    por_clase = Counter()
    for (_t, clase), n in cuenta.items():
        por_clase[clase] += n
    print(dict(por_clase), f"| con bandera: {sum(1 for r in filas if r[4])} | {len(filas)} pendientes | {CSV}")


def _ids_de_clase(clase: str) -> list[int]:
    if not CSV.exists():
        sys.exit(f"falta {CSV}: corre `reporte` primero")
    with CSV.open() as fh:
        return [int(r["id"]) for r in csv.DictReader(fh) if r["clase"] == clase]


# ───────────────────────── aprobar / descartar ─────────────────────────

def _cliente(app):
    """Cliente de pruebas con la identidad del usuario 2: se llama a las rutas reales, sin copiar su lógica."""
    from flask_jwt_extended import create_access_token, get_csrf_token
    tok = create_access_token(identity="2", additional_claims={"nivel": 100})
    c = app.test_client()
    c.set_cookie("access_token_cookie", tok, domain="localhost")
    c.environ_base["HTTP_X_CSRF_TOKEN"] = get_csrf_token(tok)
    return c


def datos_de_alta(c: dict, campos_schema) -> dict:
    """Lo que el candidato ya trae, en la forma del alta (solo campos que el esquema acepta)."""
    d = {**(c.get("specs_detectadas") or {}), "marca": c.get("marca"), "modelo": modelo_de(c)}
    if c["tipo_producto"] == "bomba" and "clave" in campos_schema:
        d["clave"] = re.sub(r"[^a-z0-9]+", "-", f"{c.get('marca') or ''} {d['modelo'] or ''}".lower()).strip("-")[:100]
    return {k: v for k, v in d.items() if k in campos_schema and not _vacio(v)}


def _respaldar(ids, etiqueta):
    from app.catalogo.models import ProductoCandidato
    ruta = Path(f"/tmp/depurar_respaldo_{etiqueta}_{datetime.now():%Y%m%d_%H%M%S}.json")
    filas = [f.to_dict() for f in ProductoCandidato.query.filter(ProductoCandidato.id.in_(ids))]
    ruta.write_text(json.dumps(filas, ensure_ascii=False, default=str))
    print("respaldo:", ruta)


def _ids(args):
    return [int(x) for x in args.ids.split(",") if x.strip()]


def _aprobar_ids(ids, aplicar, app, etiqueta="aprobar"):
    from app import db
    from app.catalogo.models import ProductoCandidato
    from app.catalogo.routes import _ESQUEMAS_POR_TIPO

    if aplicar:
        _respaldar(ids, etiqueta)
    cli, catalogos, ult = _cliente(app), _catalogos(), _ultima_corrida()
    creados = []
    for i in ids:
        f = db.session.get(ProductoCandidato, i)
        if f is None:
            print(f"#{i} no existe")
            continue
        c = f.to_dict()
        r = clasificar_fila(c, ult.get(i, {}).get("estado_pagina") == "roto", catalogos[f.tipo_producto])
        schema = _ESQUEMAS_POR_TIPO[f.tipo_producto][0]
        datos = datos_de_alta(c, schema.fields)
        cuerpo = {"modo": "nuevo", "datos": datos}
        if r["clase"] == "aprobable":
            # El relleno estimado va como valor Y como `estimados` (con su método): queda «por investigar».
            datos.update({k: e["valor"] for k, e in r["estimados"].items()})
            cuerpo["estimados"] = r["estimados"]
        if not aplicar:
            errores = schema.validate(datos)
            print(f"#{i} {f.tipo_producto} clase={r['clase']} {'valido' if not errores else errores}")
            continue
        resp = cli.post(f"/api/catalogo/candidatos/{i}/aprobar", json=cuerpo)
        j = resp.get_json() or {}
        print(f"#{i} clase={r['clase']} {resp.status_code} {'' if resp.status_code == 200 else j}")
        if resp.status_code == 200:
            creados.append((f.tipo_producto, j["producto"]["id"], i))
    if creados:
        print("creados (tipo, producto_id, candidato_id):", creados)
    return creados


def cmd_aprobar(args, app):
    _aprobar_ids(_ids(args), args.aplicar, app)


def _clave_de_orden(i):
    """Primero los que ya tienen documentos guardados, luego tienda en península/México."""
    from app import db
    from app.catalogo.models import ProductoCandidato

    f = db.session.get(ProductoCandidato, i)
    con_docs = any(d.ruta for d in f.documentos)
    mx = f.pais_origen == "MX" or (f.tienda or "").endswith(".mx") or f.url.split("/")[2].endswith(".mx")
    return (not con_docs, not f.en_peninsula, not mx, i)


def _orden_de_lote(ids):
    return sorted(ids, key=_clave_de_orden)


def cmd_lote(args, app):
    ids = _orden_de_lote(_ids_de_clase(args.clase))[:args.max]
    print(f"lote {args.clase}: {ids}")
    _aprobar_ids(ids, args.aplicar, app, f"lote_{args.clase}")


def modelo_corto(modelo: str | None) -> str | None:
    """Con un título largo (> 60), los códigos con letras y cifras («SP1500DC»); sin códigos, el título cortado por palabras."""
    m = (modelo or "").strip()
    if len(m) <= 60:
        return m or None
    codigos = list(dict.fromkeys(re.findall(r"\b(?=[\w-]*[A-Za-z])(?=[\w-]*\d)[\w-]+", m)))[:4]
    return " ".join(codigos) or m[:60].rsplit(" ", 1)[0]


def _texto_de_ficha(url: str) -> str | None:
    from app.scraping.busqueda_abierta import _texto_visible
    from app.scraping.cliente import obtener_bytes, obtener_html
    from app.scraping.pdf import texto_legible_de_pdf
    if url.lower().split("?")[0].endswith(".pdf"):
        crudo, _e = obtener_bytes(url)
        return texto_legible_de_pdf(crudo) if crudo is not None else None
    html, _e = obtener_html(url)
    return _texto_visible(html) if html else None


def misma_ficha(marca, modelo, url: str, texto: str | None) -> dict:
    """¿La ficha hallada es de ESTE producto? Mismo criterio que el bot para «otro_producto»."""
    from app.scraping.busqueda_abierta import _tokens_de_modelo, coincide_producto
    from app.scraping.tiendas import _normalizar

    objetivo = _tokens_de_modelo(modelo or "")
    hallados = sorted(objetivo & _tokens_de_modelo(texto or ""))
    marca_en_ficha = bool(marca) and _normalizar(marca) in _normalizar(f"{url} {texto or ''}")
    ok = bool(texto) and coincide_producto(marca, modelo, f"{url}\n{texto}", texto)
    return {"coincide": ok, "tokens_modelo": sorted(objetivo), "tokens_hallados": hallados,
            "marca_en_ficha": marca_en_ficha}


def cmd_fichas(args, app):
    """Busca la ficha técnica de los `incompleto` con precio y 1-2 reales faltantes (1 búsqueda cada uno)."""
    from app import db
    from app.catalogo.models import ProductoCandidato
    from app.scraping import motores
    from app.scraping.busqueda_abierta import buscar_ficha_tecnica

    catalogos = _catalogos()
    cand = []
    for i in _ids_de_clase("incompleto"):
        c = db.session.get(ProductoCandidato, i).to_dict()
        r = clasificar_fila(c, False, catalogos[c["tipo_producto"]])
        if "precio_mxn" not in r["reales_faltan"] and 1 <= len(r["reales_faltan"]) <= 2 \
                and not (c.get("specs_detectadas") or {}).get("kit"):
            cand.append((len(r["reales_faltan"]),) + _clave_de_orden(i))
    ids = [t[-1] for t in sorted(cand)][:args.max]
    if args.ids:  # a mano, sin pasar por la selección
        ids = _ids(args)
    print(f"fichas: {ids}; {'APLICANDO' if args.aplicar else 'sin escribir'}; pausa {args.pausa}s")
    if args.aplicar:
        _respaldar(ids, "fichas")
    seguidos = 0
    with JSONL_FICHAS.open("a") as salida:
        for n, i in enumerate(ids, 1):
            f = db.session.get(ProductoCandidato, i)
            c = f.to_dict()
            modelo = modelo_corto(modelo_de(c))
            consulta = f"{f.marca or ''} {modelo} ficha técnica pdf".strip()
            while True:
                res = buscar_ficha_tecnica(f.marca, modelo, f.tipo_producto)
                if res or not motores.bloqueados():
                    seguidos = 0
                    break
                seguidos += 1
                if seguidos >= 3:
                    print(f"DETENIDO: 3 bloqueos seguidos ({motores.bloqueados()}); reanuda más tarde con otra corrida")
                    return
                print(f"bloqueo de {motores.bloqueados()}: espero 10 min ({seguidos}/3)")
                time.sleep(600)
            fila = {"id": i, "consulta": consulta, "url": res and res["url"], "specs_nuevas": {}, "docs_guardados": 0}
            try:
                if res:
                    texto = _texto_de_ficha(res["url"])
                    fila["comprobacion"] = misma_ficha(f.marca, modelo, res["url"], texto)
                    if not fila["comprobacion"]["coincide"]:
                        fila["descartada"] = "otra_ficha"
                        fila["url_descartada"], fila["url"] = res["url"], None
                        res = None
                if res:
                    antes = dict(f.specs_detectadas or {})
                    nuevas = res["specs"]
                    if args.aplicar:
                        guardados, de_ficha = _guardar_docs(f, [{"url": res["url"], "tipo": "ficha", "titulo": f.titulo_pagina}])
                        fila["docs_guardados"] = guardados
                        nuevas = {**de_ficha, **nuevas}
                    despues = fusionar(antes, nuevas)
                    fila["specs_nuevas"] = {k: v for k, v in despues.items() if k not in antes}
                    if args.aplicar and despues != antes:
                        f.specs_detectadas = despues
                    c["specs_detectadas"] = despues
                fila["reales_faltan"] = reales_faltan(c)
                if args.aplicar:
                    db.session.commit()
            except Exception as e:  # noqa: BLE001
                db.session.rollback()
                fila["error"] = f"{type(e).__name__}: {e}"
            salida.write(json.dumps(_jsonable(fila), ensure_ascii=False) + "\n")
            salida.flush()
            print(f"{n}/{len(ids)} #{i} {fila['url']} nuevas={list(fila['specs_nuevas'])} faltan={fila.get('reales_faltan')}")
            if n < len(ids):
                time.sleep(args.pausa)


def cmd_descartar_clase(args, app):
    args.ids = ",".join(map(str, _ids_de_clase(args.clase)))
    print(f"descartar_clase {args.clase}: {args.ids}")
    if args.ids:
        cmd_descartar(args, app)


def cmd_descartar(args, app):
    ids = _ids(args)
    if not args.aplicar:
        print("sin --aplicar, se descartarían:", ids)
        return
    _respaldar(ids, "descartar")
    cli = _cliente(app)
    for i in ids:
        r = cli.post(f"/api/catalogo/candidatos/{i}/descartar", json={"nota": args.motivo})
        print(f"#{i} {r.status_code} {'' if r.status_code == 200 else r.get_json()}")


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("refrescar")
    p.add_argument("--limite", type=int)
    p.add_argument("--desde", type=int)
    p.add_argument("--aplicar", action="store_true")
    sub.add_parser("reporte")
    for nombre in ("aprobar", "descartar"):
        p = sub.add_parser(nombre)
        p.add_argument("--ids", required=True)
        p.add_argument("--aplicar", action="store_true")
        if nombre == "descartar":
            p.add_argument("--motivo", required=True)
    p = sub.add_parser("lote")
    p.add_argument("--clase", required=True, choices=["aprobable", "completo"])
    p.add_argument("--max", type=int, required=True)
    p.add_argument("--aplicar", action="store_true")
    p = sub.add_parser("fichas")
    p.add_argument("--ids")
    p.add_argument("--max", type=int, default=20)
    p.add_argument("--pausa", type=float, default=20)
    p.add_argument("--aplicar", action="store_true")
    p = sub.add_parser("descartar_clase")
    p.add_argument("--clase", required=True, choices=["roto", "incompleto"])
    p.add_argument("--motivo", required=True)
    p.add_argument("--aplicar", action="store_true")
    args = ap.parse_args()

    from app import create_app
    app = create_app()
    with app.app_context():
        if args.cmd == "refrescar":
            cmd_refrescar(args)
        elif args.cmd == "reporte":
            cmd_reporte(args)
        else:
            {"aprobar": cmd_aprobar, "descartar": cmd_descartar, "lote": cmd_lote, "fichas": cmd_fichas,
             "descartar_clase": cmd_descartar_clase}[args.cmd](args, app)


if __name__ == "__main__":
    main()
