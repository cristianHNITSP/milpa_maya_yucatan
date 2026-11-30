"""Completa los productos ACTIVOS del catálogo con datos reales, solo en campos
vacíos, desde fuentes del MISMO producto (ficha, documentos guardados, enlaces
de tienda y, al final, una búsqueda cuya ficha se acepta solo si `misma_ficha`).

    docker exec -e PYTHONPATH=/app simdes-api python scripts/completar_catalogo.py reporte
    docker exec -e PYTHONPATH=/app simdes-api python scripts/completar_catalogo.py completar \
        [--tipo T] [--ids 1,2] [--max N] [--pausa S] [--sin-busqueda] [--aplicar]

    ... completar_catalogo.py exportar --salida F.json   (producción)
    ... completar_catalogo.py completar --desde F.json --plan P.jsonl [--ids ..] [--intentos N] [--pausa S]   (local, sin tocar la base)
    ... completar_catalogo.py aplicar-plan P.jsonl [--aplicar]   (producción)
    ... completar_catalogo.py estimar [--tipo T] [--ids 1,2] [--aplicar]   (estimados de lo que siga vacío)

Sin `--aplicar` no se escribe nada. Con `--aplicar` se guarda antes un respaldo
JSON y se escribe por la API real (PATCH), así pasa por validación y auditoría.
"""
import argparse
import csv
import json
import os
import re
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import depurar_candidatos as dep  # noqa: E402  (RANGOS, misma_ficha, modelo_corto, _cliente, estado_de_error)



def _ruta(nombre: str) -> Path:
    """Bitácora, CSV y respaldos van a COMPLETAR_DIR (por omisión /tmp)."""
    return Path(os.environ.get("COMPLETAR_DIR", "/tmp")) / nombre


RECURSO = {"bomba": "bombas", "panel_solar": "paneles", "controlador": "controladores", "tuberia": "tuberias"}


def _modelos():
    from app.catalogo.models import Bomba, Controlador, PanelSolar, Tuberia
    return {"bomba": Bomba, "panel_solar": PanelSolar, "controlador": Controlador, "tuberia": Tuberia}


def _a_dict(obj) -> dict:
    d = {}
    for c in obj.__table__.columns:
        v = getattr(obj, c.name)
        d[c.name] = float(v) if hasattr(v, "as_tuple") else (v.isoformat() if isinstance(v, datetime) else v)
    return d


def _activos(tipo, ids=None):
    M = _modelos()[tipo]
    q = M.query.filter(M.activo.is_(True), M.deleted_at.is_(None))
    if ids:
        q = q.filter(M.id.in_(ids))
    return q.order_by(M.id).all()


# ───────────────────────── reporte ─────────────────────────

def cmd_reporte(args):
    from app.catalogo.completitud import faltantes

    filas, cuenta, totales = [], {}, Counter()
    for tipo in _modelos():
        for p in map(_a_dict, _activos(tipo)):
            clave = f"{tipo}/{p['material']}" if tipo == "tuberia" else tipo
            totales[clave] += 1
            falta = faltantes(tipo, p)
            for c in falta:
                cuenta.setdefault(clave, Counter())[c] += 1
            filas.append([p["id"], tipo, p.get("material") or "", p.get("marca") or "", p.get("modelo") or "", " ".join(falta)])
    for clave in sorted(totales):
        print(f"\n{clave}: {totales[clave]} activos")
        for campo, n in sorted(cuenta.get(clave, {}).items(), key=lambda t: -t[1]):
            print(f"  {campo:28s} vacío en {n:4d}")
    CSV = _ruta("completar_reporte.csv")
    with CSV.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "tipo", "material", "marca", "modelo", "faltantes"])
        w.writerows(filas)
    print(f"\n{len(filas)} filas en {CSV}")


# ───────────────────────── fuentes ─────────────────────────

def _layout(crudo: bytes) -> str | None:
    """Texto del PDF con su disposición de columnas (para leer tablas); None si esa función aún no existe."""
    try:
        from app.scraping.pdf import texto_layout_de_pdf
        return texto_layout_de_pdf(crudo)
    except ImportError:
        return None


_IMAGEN = (".jpg", ".jpeg", ".png", ".webp")


def _util(texto: str | None) -> bool:
    return len(re.sub(r"\s+", "", texto or "")) >= 80


def _importar(nombre: str):
    """La función de OCR de pdf.py u ocr.py; None si aún no existe."""
    for modulo in ("app.scraping.ocr", "app.scraping.pdf"):
        try:
            m = __import__(modulo, fromlist=[nombre])
        except ImportError:
            continue
        if hasattr(m, nombre):
            return getattr(m, nombre)
    return None


def _ocr(nombre: str, crudo: bytes):
    """(plano, layout) del OCR, o None si falta la función, falla o no lee nada."""
    fn = _importar(nombre)
    if fn is None or not crudo:
        return None
    try:
        r = fn(crudo)
    except Exception:  # noqa: BLE001
        return None
    if isinstance(r, str):
        r = (r, r)
    return r if r and _util(r[0]) else None


def _leer_pdf(crudo: bytes) -> tuple:
    """(texto, estado, layout, ocr): el texto normal y, si no trae nada útil, el del OCR."""
    from app.scraping.pdf import texto_legible_de_pdf
    texto = texto_legible_de_pdf(crudo)
    if _util(texto):
        return texto, "ok", _layout(crudo), False
    r = _ocr("texto_de_pdf_con_ocr", crudo)
    if r:
        return r[0], "ok", r[1], True
    return texto, ("ok" if texto else "sin_datos"), _layout(crudo) if texto else None, False


def _leer_imagen(crudo: bytes) -> tuple:
    r = _ocr("texto_ocr_de_imagen", crudo)
    return (r[0], "ok", r[1], True) if r else (None, "sin_datos", None, False)


def _fila_de_tabla(layout: str | None, modelo: str | None, tipo: str) -> str | None:
    """Texto sintético de la fila del modelo en una tabla de la ficha; None si no hay o la función aún no existe."""
    if not layout or not modelo:
        return None
    try:
        from app.scraping.tablas import fila_del_modelo
    except ImportError:
        return None
    return fila_del_modelo(layout, modelo, tipo)


def _bajar_texto(url: str, ficha: bool, modelo: str | None) -> tuple[str | None, str]:
    """(texto, estado) con estado ok|roto|sin_datos|bloqueada|pesado|temporal. Página de tienda
    (no ficha): solo el trozo alrededor del modelo, como `_leer_pagina`."""
    from app.scraping.busqueda_abierta import _texto_cerca_de, _texto_visible
    from app.scraping.cliente import obtener_bytes, obtener_html
    from app.scraping.pdf import texto_legible_de_pdf

    if url.lower().split("?")[0].endswith(".pdf"):
        crudo, error = obtener_bytes(url)
        if crudo is None:
            return None, dep.estado_de_error(error) if error else "roto"
        return _leer_pdf(crudo)
    html, error = obtener_html(url)
    if not html:
        return None, dep.estado_de_error(error) if error else "roto"
    texto = _texto_visible(html)
    if not ficha:
        texto = _texto_cerca_de(texto, modelo) or ""
    return texto, "ok" if texto else "sin_datos", None, False, (html, url)  # la página va para leer sus imágenes


def _bajar_enlace(url: str, ficha: bool, modelo: str | None) -> tuple:
    """Enlace del producto: una imagen que es ficha se lee con OCR; lo demás como `_bajar_texto`."""
    if ficha and url.lower().split("?")[0].endswith(_IMAGEN):
        from app.scraping.cliente import obtener_bytes
        crudo, error = obtener_bytes(url)
        return _leer_imagen(crudo) if crudo else (None, dep.estado_de_error(error) if error else "roto")
    return _bajar_texto(url, ficha, modelo)


def _fuentes_locales(tipo: str, p: dict) -> list[dict]:
    """Fuentes ya conocidas del producto, en orden: ficha_tecnica_url, documentos guardados, enlaces."""
    from app.catalogo.fichas import ruta_absoluta
    from app.catalogo.models import CandidatoDocumento, EnlaceProducto

    sal = []
    if "_enlaces" in p:  # producto de un JSON exportado: sin base y sin documentos guardados (no existen en local)
        if p.get("ficha_tecnica_url"):
            sal.append({"url": p["ficha_tecnica_url"], "leer": lambda u=p["ficha_tecnica_url"]: _bajar_texto(u, True, p.get("modelo"))})
        for e in sorted((e for e in p["_enlaces"] if e.get("url")), key=lambda e: e.get("es_ficha") is not True):
            sal.append({"url": e["url"], "leer": lambda u=e["url"], f=bool(e.get("es_ficha")): _bajar_enlace(u, f, p.get("modelo"))})
        return sal
    if p.get("ficha_tecnica_url"):
        sal.append({"url": p["ficha_tecnica_url"], "leer": lambda u=p["ficha_tecnica_url"]: _bajar_texto(u, True, p.get("modelo"))})
    for d in CandidatoDocumento.query.filter_by(producto_tipo=tipo, producto_id=p["id"]).filter(CandidatoDocumento.ruta.isnot(None)):
        def leer(ruta=d.ruta, url_doc=d.url):
            f = ruta_absoluta(ruta)
            crudo = f.read_bytes() if f else None
            if not crudo:
                return None, "roto", None, False
            return _leer_imagen(crudo) if url_doc.lower().split("?")[0].endswith(_IMAGEN) else _leer_pdf(crudo)
        sal.append({"url": d.url, "leer": leer})
    if tipo in RECURSO and tipo != "tuberia":  # el CHECK de enlace_producto no admite tubería
        enl = EnlaceProducto.query.filter_by(tipo_producto=tipo, producto_id=p["id"], activo=True).filter(EnlaceProducto.url.isnot(None)).all()
        enl.sort(key=lambda e: e.es_ficha is not True)
        for e in enl:
            sal.append({"url": e.url, "leer": lambda u=e.url, f=bool(e.es_ficha): _bajar_enlace(u, f, p.get("modelo"))})
    return sal


def _tienda_json(p: dict):
    from types import SimpleNamespace
    e = next((e for e in p["_enlaces"] if e.get("url")), None)
    return SimpleNamespace(tienda=e["tienda"], url=e["url"]) if e else None


def _tienda_de(tipo: str, pid: int):
    from app.catalogo.models import EnlaceProducto
    if tipo == "tuberia":
        return None
    return EnlaceProducto.query.filter_by(tipo_producto=tipo, producto_id=pid, activo=True) \
        .filter(EnlaceProducto.url.isnot(None)).order_by(EnlaceProducto.id).first()


_LISTADO = re.compile(r"/(marcas?|brands?|categor[ií]as?|category|collections|search|buscar)(/|\?|$)|[?&]s=|/tienda/\?", re.I)


def es_listado(url: str, marca: str | None = None) -> bool:
    """URL de marca, categoría, búsqueda o colección: sirve de proveedor, no de fuente de datos.
    También la que TERMINA en el nombre de la marca («/paneles-solares/jinko-solar»): es la página
    de la marca, no del producto (de ahí salió un Tiger Neo como «PERC»)."""
    if bool(_LISTADO.search(url)) and "/products/" not in url:
        return True
    ultimo = re.sub(r"[^a-z0-9]+", "-", url.split("?")[0].rstrip("/").rsplit("/", 1)[-1].lower()).strip("-")
    m = re.sub(r"[^a-z0-9]+", "-", (marca or "").lower()).strip("-")
    return bool(m) and (ultimo == m or ultimo.startswith(m + "-") and len(ultimo) <= len(m) + 8)


_CODIGO = re.compile(r"\b[A-Za-z]{1,8}-?\d{1,}[A-Za-z0-9-]*\b")


def ventana_de_serie(texto: str, modelo: str | None) -> str | None:
    """Si el texto nombra 3+ códigos distintos de la misma familia que `modelo`, solo ±400 caracteres
    alrededor del código del producto; None si ese código no aparece. Si no es documento de serie, el texto entero."""
    cods = [c for c in _CODIGO.findall(modelo or "") if any(ch.isdigit() for ch in c) and len(c) >= 3]
    if not cods or not texto:
        return texto
    pref = {re.match(r"[A-Za-z]+", c).group(0).upper() for c in cods}
    en_texto = {re.sub(r"[- ]", "", c).upper() for c in _CODIGO.findall(texto)
                if re.match(r"[A-Za-z]+", c) and re.match(r"[A-Za-z]+", c).group(0).upper() in pref}
    if len(en_texto) < 3:
        return texto
    for c in cods:
        partes = [re.escape(x) for x in re.split(r"[- ]", c) if x]
        m = re.search(r"[\s-]*".join(partes), texto, re.I)
        if m:
            return texto[max(0, m.start() - 400): m.end() + 400]
    return None


# Los que más se confunden con datos de otro producto: se revisan después de los demás.
_DEPENDIENTES = {"potencia_hp", "fv_min_kwp", "fv_max_kwp", "num_celdas", "corriente_max_a", "peso_kg"}


def _valido(tipo: str, campo: str, v, contexto: dict | None = None) -> bool:
    if dep._vacio(v):
        return False
    from app.catalogo.completitud import coherente
    if contexto is not None and not coherente(tipo, campo, v, contexto):
        return False
    lo_hi = dep.RANGOS.get(tipo, {}).get(campo)
    if lo_hi:
        n = dep._num(v)
        if n is None or not lo_hi[0] <= n <= lo_hi[1]:
            return False
    if tipo == "controlador" and campo == "voltaje_entrada_v":
        from app.calculos.electrico import rango_voltaje_de
        return rango_voltaje_de(str(v)) is not None
    return True


def _pendientes(tipo, p, nuevos):
    from app.catalogo.completitud import campos_de, faltantes
    actual = {**p, **{k: v for k, (v, _u) in nuevos.items()}}
    est = set(p.get("estimados") or {}) & set(campos_de(tipo, p))
    return [c for c in faltantes(tipo, actual)] + [c for c in est if c not in nuevos]


_BASURA = re.compile(r"reddit\.com|facebook\.com|youtube\.com|youtu\.be|pinterest\.|manualslib\.com/brand/|"
                     r"amazon\.[a-z.]+/s\?|listado\.mercadolibre", re.I)


def _consultas(p: dict) -> list[str]:
    marca, modelo = p.get("marca") or "", dep.modelo_corto(p.get("modelo")) or ""
    from app.scraping.busqueda_abierta import consulta_por_potencia
    por_potencia = consulta_por_potencia(marca, modelo)  # «Seraphim 530 STC» se busca como «Seraphim 530W»
    return [q.strip() for q in (por_potencia, f"{marca} {modelo} ficha técnica pdf", f"{modelo} datasheet pdf",
                                f"{marca} {modelo} especificaciones") if q]


def _consultar(consulta: str) -> list[str]:
    """URLs de una consulta (PDF primero, sin basura). Si los buscadores están bloqueados espera como
    `cmd_fichas`. [] = nada o detenido."""
    from app.scraping import motores
    from app.scraping.tiendas import EXCLUIDAS
    seguidos = 0
    while True:
        res = motores.buscar_multi_motor(consulta, max_resultados_por_motor=6)
        if res or not motores.bloqueados():
            break
        seguidos += 1
        if seguidos >= 3:
            print(f"DETENIDO: 3 bloqueos seguidos ({motores.bloqueados()})")
            return []
        print(f"bloqueo de {motores.bloqueados()}: espero 10 min ({seguidos}/3)")
        time.sleep(600)
    urls = [r["href"] for r in res if r.get("href") and not _BASURA.search(r["href"])
            and not any(x in r["href"] for x in EXCLUIDAS)]
    return sorted(dict.fromkeys(urls), key=lambda u: not u.lower().split("?")[0].endswith(".pdf"))


def planear(tipo: str, p: dict, sin_busqueda: bool = False, pausa: float = 0, intentos: int = 3) -> dict:
    """Qué cambiaría en el producto `p` (dict de columnas). No escribe nada."""
    from app.catalogo.completitud import derivados
    from app.scraping.extraccion_specs import extraer_specs

    log = {"id": p["id"], "tipo": tipo, "material": p.get("material"), "fuentes": [], "nuevos": {}}
    nuevos: dict[str, tuple] = {}  # campo -> (valor, url)

    def usar(url, texto, rechazados, layout=None, de_imagenes=None):
        serie = ventana_de_serie(texto, p.get("modelo"))
        fila = _fila_de_tabla(layout, p.get("modelo"), tipo)
        if serie is None and not fila and not (de_imagenes or {}).get("specs"):
            return "serie_sin_modelo"
        # la fila de la tabla (PDF o imagen) es del modelo exacto: manda sobre el texto completo
        specs = {**(extraer_specs(serie, tipo) if serie else {}), **(de_imagenes or {}).get("specs", {}),
                 **(extraer_specs(fila, tipo) if fila else {})}
        if tipo == "tuberia" and specs.get("material") not in (None, p.get("material")):
            return "otro_material"
        pend = set(_pendientes(tipo, p, nuevos))
        hubo = False
        for k in sorted((k for k in specs if k in pend), key=lambda k: k in _DEPENDIENTES):
            v = specs[k]
            if not _valido(tipo, k, v):
                rechazados.append({"campo": k, "valor": v, "motivo": "fuera_de_rango"})
            elif not _valido(tipo, k, v, {**p, **{c: x for c, (x, _u) in nuevos.items()}}):
                rechazados.append({"campo": k, "valor": v, "motivo": "incoherente"})
            else:
                nuevos[k] = (v, url)
                hubo = True
        return "ok" if hubo else "sin_datos"

    def probar(url, texto, estado, layout=None, ocr=False, pagina=None):
        rech = []
        imgs = None
        if pagina and estado == "ok":
            from app.scraping.imagenes_specs import specs_de_imagenes
            imgs = specs_de_imagenes(pagina[0], pagina[1], tipo, p.get("modelo"))
        r = usar(url, texto, rech, layout, imgs) if estado == "ok" and (texto or imgs and imgs["specs"]) else estado
        if imgs and imgs["imagenes"]:
            log.setdefault("imagenes_doc", {})[url] = imgs["imagenes"]
        log["fuentes"].append({"url": url, "resultado": r, **({"ocr": True} if ocr else {}),
                               **({"imagenes": len(imgs["imagenes"])} if imgs and imgs["imagenes"] else {}),
                               **({"rechazados": rech} if rech else {})})

    if _pendientes(tipo, p, nuevos):
        for f in _fuentes_locales(tipo, p):
            if es_listado(f["url"], p.get("marca")):
                log["fuentes"].append({"url": f["url"], "resultado": "listado"})
                continue
            texto, estado, *layout = f["leer"]()
            probar(f["url"], texto, estado, *layout)
            if not _pendientes(tipo, p, nuevos):
                break
    if not sin_busqueda:
        probadas = {x["url"] for x in log["fuentes"]}
        for n, consulta in enumerate(_consultas(p)[:intentos]):
            if not _pendientes(tipo, p, nuevos):
                break
            if n:
                time.sleep(pausa)
            probadas_ahora = 0
            for url in _consultar(consulta):
                if probadas_ahora >= 3:
                    break
                if url in probadas:
                    continue
                probadas.add(url)
                probadas_ahora += 1
                if es_listado(url, p.get("marca")):
                    log["fuentes"].append({"url": url, "resultado": "listado"})
                    continue
                texto, estado, *layout = _bajar_texto(url, True, p.get("modelo"))
                if estado == "ok" and not dep.misma_ficha(p.get("marca"), dep.modelo_corto(p.get("modelo")), url, texto)["coincide"]:
                    log["fuentes"].append({"url": url, "resultado": "otra_ficha"})
                    continue
                probar(url, texto, estado, *layout)
                if not _pendientes(tipo, p, nuevos):
                    break
    cambios = {k: v for k, (v, _u) in nuevos.items()}
    deriv = derivados(tipo, {**p, **cambios})
    cambios.update(deriv)
    urls = list(dict.fromkeys(u for _v, u in nuevos.values()))
    if cambios and urls:
        cambios["specs_fuente"] = (urls[0] if len(urls) == 1 else "varias: " + " | ".join(urls))[:500]
    if dep._vacio(p.get("proveedor")) and dep._vacio(p.get("proveedor_url")) and (e := _tienda_json(p) if "_enlaces" in p else _tienda_de(tipo, p["id"])):
        cambios.update(proveedor=e.tienda, proveedor_url=e.url)
    log["nuevos"] = {k: {"valor": v, "fuente": u} for k, (v, u) in nuevos.items()}
    log["cambios"] = cambios
    log["estimados_reemplazados"] = [k for k in cambios if k in (p.get("estimados") or {})]
    log["faltantes_final"] = _pendientes(tipo, p, {**nuevos, **{k: (v, None) for k, v in deriv.items()}})
    return log


# ───────────────────────── completar ─────────────────────────

def aplicar_cambios(cli, tipo, pid, cambios) -> tuple[int, dict]:
    """PATCH por la API real. `specs_verificadas_en` no está en el esquema: se pone aparte si hubo datos."""
    from app import db
    body = {k: v for k, v in cambios.items() if k != "specs_verificadas_en"}
    r = cli.patch(f"/api/catalogo/{RECURSO[tipo]}/{pid}", json=body)
    if r.status_code == 200 and "specs_fuente" in cambios:
        obj = db.session.get(_modelos()[tipo], pid)
        obj.specs_verificadas_en = datetime.now(timezone.utc)
        db.session.commit()
    return r.status_code, (r.get_json() or {})


def cmd_completar(args, app):
    from app import db

    tipos = [args.tipo] if args.tipo else list(_modelos())
    ids = [int(x) for x in args.ids.split(",")] if args.ids else None
    if args.desde:  # planear sin base: lee el JSON de `exportar` y escribe un plan, nada más
        if not args.plan:
            sys.exit("--desde necesita --plan P.jsonl")
        args.aplicar = False
        prods = [(t, p) for t, ps in json.loads(Path(args.desde).read_text()).items() if t in tipos
                 for p in ps if ids is None or p["id"] in ids]
    else:
        prods = [(t, _a_dict(o)) for t in tipos for o in _activos(t, ids)]
    # También los que solo tienen estimados: siguen «por investigar» y una fuente real los reemplaza.
    prods = [(t, p) for t, p in prods if _pendientes(t, p, {}) or dep._vacio(p.get("proveedor"))]
    if args.max:
        prods = prods[:args.max]
    print(f"{len(prods)} productos; {'APLICANDO' if args.aplicar else 'en seco'}; bitácora {_ruta('completar_catalogo.jsonl')}")
    cli = dep._cliente(app) if args.aplicar else None
    respaldo, ruta = [], _ruta(f"completar_respaldo_{datetime.now():%Y%m%d_%H%M%S}.json")
    with (Path(args.plan) if args.desde else _ruta("completar_catalogo.jsonl")).open("a") as sal:
        for n, (tipo, p) in enumerate(prods, 1):
            try:
                log = planear(tipo, p, args.sin_busqueda, args.pausa, args.intentos)
                if args.desde:
                    log.update(marca=p.get("marca"), modelo=p.get("modelo"))
                if args.aplicar and log["cambios"]:
                    respaldo.append({"tipo": tipo, **dep._jsonable(p)})
                    ruta.write_text(json.dumps(respaldo, ensure_ascii=False))
                    log["http"], det = aplicar_cambios(cli, tipo, p["id"], log["cambios"])
                    if log["http"] != 200:
                        log["error"] = det
                    else:  # las fichas (PDF) e imágenes de donde salió el dato quedan anexadas al producto
                        log["documentos"] = _anexar_fuentes(tipo, p, log["cambios"], log)
            except Exception as e:  # noqa: BLE001
                db.session.rollback()
                log = {"id": p["id"], "tipo": tipo, "error": f"{type(e).__name__}: {e}"}
            sal.write(json.dumps(dep._jsonable(log), ensure_ascii=False) + "\n")
            sal.flush()
            print(f"{n}/{len(prods)} {tipo}#{p['id']} {p.get('marca') or ''} {p.get('modelo') or ''}: "
                  f"nuevos={list(log.get('cambios', {}))} faltan={log.get('faltantes_final')} {log.get('error', '')}")
            if n < len(prods) and not args.sin_busqueda:
                time.sleep(args.pausa)
    if respaldo:
        print("respaldo:", ruta)


def cmd_exportar(args):
    """Productos activos (todas sus columnas) + sus enlaces activos, a JSON: {tipo: [producto, ...]}."""
    from app.catalogo.models import EnlaceProducto
    salida = {}
    for tipo in _modelos():
        salida[tipo] = []
        for o in _activos(tipo):
            p = _a_dict(o)
            enl = [] if tipo == "tuberia" else EnlaceProducto.query.filter_by(tipo_producto=tipo, producto_id=o.id, activo=True).all()
            p["_enlaces"] = [{"url": e.url, "tienda": e.tienda, "es_ficha": e.es_ficha} for e in enl]
            salida[tipo].append(p)
    Path(args.salida).write_text(json.dumps(dep._jsonable(salida), ensure_ascii=False))
    print({t: len(v) for t, v in salida.items()}, "->", args.salida)


_META = {"specs_fuente", "specs_verificadas_en", "proveedor", "proveedor_url"}


def filtrar_plan(tipo: str, actual: dict, linea: dict) -> dict:
    """Los cambios del plan que SIGUEN valiendo contra el estado ACTUAL del producto: solo campos que ya no
    estén llenos (o que sigan estimados), que pasen rangos y coherencia contra lo de ahora, y el derivado recalculado."""
    from app.catalogo.completitud import derivados
    est = set(actual.get("estimados") or {})
    nuevos = linea.get("nuevos") or {}
    ok, ctx = {}, dict(actual)
    for k in sorted(nuevos, key=lambda k: k in _DEPENDIENTES):
        if not (dep._vacio(actual.get(k)) or k in est):
            continue
        if _valido(tipo, k, nuevos[k]["valor"]) and _valido(tipo, k, nuevos[k]["valor"], ctx):
            ok[k] = nuevos[k]["valor"]
            ctx[k] = ok[k]
    deriv = derivados(tipo, ctx)
    cambios = {**ok, **{k: v for k, v in deriv.items() if k not in ok}}
    urls = list(dict.fromkeys(nuevos[k]["fuente"] for k in ok))
    plan = linea.get("cambios") or {}
    if cambios:
        fuente = (urls[0] if len(urls) == 1 else "varias: " + " | ".join(urls)) if urls else plan.get("specs_fuente")
        if fuente:
            cambios["specs_fuente"] = fuente[:500]
    pdfs = [u for u in urls if u.lower().split("?")[0].endswith(".pdf")]
    if cambios and pdfs and dep._vacio(actual.get("ficha_tecnica_url")):
        cambios["ficha_tecnica_url"] = pdfs[0]  # el esquema de actualización la acepta (fields.Url, máx. 500)
    if "proveedor" in plan and dep._vacio(actual.get("proveedor")) and dep._vacio(actual.get("proveedor_url")):
        cambios.update(proveedor=plan["proveedor"], proveedor_url=plan.get("proveedor_url"))
    return cambios


def fuentes_pdf(cambios: dict, linea: dict) -> list[str]:
    """Las fuentes PDF (por extensión) de los campos que de verdad se aplican, sin repetir."""
    urls = [v["fuente"] for k, v in (linea.get("nuevos") or {}).items() if k in cambios and v.get("fuente")]
    return [u for u in dict.fromkeys(urls) if u.lower().split("?")[0].endswith(".pdf")]


def fuentes_imagenes(cambios: dict, linea: dict) -> list[str]:
    """Las imágenes de especificaciones leídas en las páginas de donde salió algún dato que se aplica."""
    fuentes = {v["fuente"] for k, v in (linea.get("nuevos") or {}).items() if k in cambios and v.get("fuente")}
    return [u for f in fuentes for u in (linea.get("imagenes_doc") or {}).get(f, [])]


def _anexar_fuentes(tipo: str, actual: dict, cambios: dict, linea: dict) -> list[dict]:
    """Anexa al producto los PDF e imágenes de especificaciones de donde salieron `cambios`; hace commit."""
    from app import db
    from app.catalogo.fichas import anexar_documento_a_producto
    nombre = f"{actual.get('marca') or ''} {actual.get('modelo') or ''}".strip()
    docs = []
    for u, titulo, tipo_doc in [*((u, f"Ficha técnica {nombre}", "ficha") for u in fuentes_pdf(cambios, linea)),
                                *((u, f"Especificaciones (imagen) {nombre}", "otro") for u in fuentes_imagenes(cambios, linea))]:
        d = anexar_documento_a_producto(tipo, actual["id"], u, titulo, tipo_doc, marca=actual.get("marca"),
                                       modelo=actual.get("modelo"), pagina_tienda=actual.get("proveedor_url"))
        docs.append({"url": u, "documento_id": d.id if d else None})
    db.session.commit()
    return docs


def cmd_aplicar_plan(args, app):
    from app import db
    cli = dep._cliente(app) if args.aplicar else None
    respaldo, ruta = [], _ruta(f"completar_respaldo_plan_{datetime.now():%Y%m%d_%H%M%S}.json")
    lineas = [json.loads(l) for l in Path(args.plan).read_text().splitlines() if l.strip()]
    print(f"{len(lineas)} líneas; {'APLICANDO' if args.aplicar else 'en seco'}")
    for linea in lineas:
        tipo, pid = linea.get("tipo"), linea.get("id")
        if tipo not in _modelos() or not (linea.get("cambios") or linea.get("nuevos")):
            continue
        obj = db.session.get(_modelos()[tipo], pid)
        if obj is None or not obj.activo or obj.deleted_at is not None:
            print(f"{tipo}#{pid}: ya no existe o no está activo")
            continue
        actual = _a_dict(obj)
        cambios = filtrar_plan(tipo, actual, linea)
        quitados = [k for k in {**(linea.get("cambios") or {}), **(linea.get("nuevos") or {})}
                    if k not in cambios and k not in _META]
        print(f"{tipo}#{pid} {actual.get('modelo')}: aplicaría {cambios} (descartados: {quitados})")
        st = None
        if args.aplicar and cambios:
            respaldo.append({"tipo": tipo, **dep._jsonable(actual)})
            ruta.write_text(json.dumps(respaldo, ensure_ascii=False))
            st, det = aplicar_cambios(cli, tipo, pid, cambios)
            print("  ->", st, "" if st == 200 else det)
        docs = []
        if st == 200:  # la ficha de donde salió el dato queda anexada al producto
            docs = _anexar_fuentes(tipo, actual, cambios, linea)
            print("  documentos:", docs)
        # la cita (de los planes de investigación) no se escribe en el producto: queda en la bitácora
        citas = {k: v["cita"] for k, v in (linea.get("nuevos") or {}).items() if k in cambios and v.get("cita")}
        with _ruta("completar_aplicar.jsonl").open("a") as b:
            b.write(json.dumps(dep._jsonable({"tipo": tipo, "id": pid, "aplicado": bool(args.aplicar and st == 200),
                                              "http": st, "cambios": cambios, "descartados": quitados, "citas": citas, "documentos": docs}),
                               ensure_ascii=False) + "\n")
    if respaldo:
        print("respaldo:", ruta)


def campos_estimables(tipo: str, p: dict) -> set[str]:
    """Lo que el cálculo lee (CAMPOS_DEL_MOTOR) más rugosidad_mm (tubería), diámetro de descarga y potencia (bomba)."""
    from app.catalogo.campos import CAMPOS_DEL_MOTOR
    c = {k for k, d in CAMPOS_DEL_MOTOR.get(tipo, {}).items()
         if d.get("usa_el_calculo") and ("aplica" not in d or p.get("material") in d["aplica"])}
    extra = {"rugosidad_mm"} if tipo == "tuberia" else {"diametro_descarga_pulg", "potencia_hp"} if tipo == "bomba" else set()
    return c | extra


def planear_estimados(tipo: str, p: dict, catalogo: list[dict]) -> dict:
    """{campo: {valor, metodo, n}} para lo que SIGUE vacío y el cálculo usa."""
    from app.catalogo.completitud import faltantes
    from app.catalogo.estimador import estimar
    vacios = set(faltantes(tipo, p)) | ({"rugosidad_mm"} if tipo == "tuberia" and dep._vacio(p.get("rugosidad_mm")) else set())
    return {k: e for k, e in estimar(tipo, p, catalogo).items() if k in vacios & campos_estimables(tipo, p)}


def cmd_estimar(args, app):
    from app import db
    tipos = [args.tipo] if args.tipo else list(_modelos())
    ids = [int(x) for x in args.ids.split(",")] if args.ids else None
    cli = dep._cliente(app) if args.aplicar else None
    respaldo, ruta = [], _ruta(f"completar_respaldo_estimar_{datetime.now():%Y%m%d_%H%M%S}.json")
    for tipo in tipos:
        catalogo = [_a_dict(o) for o in _activos(tipo)]
        for p in [q for q in catalogo if ids is None or q["id"] in ids]:
            est = planear_estimados(tipo, p, catalogo)
            if not est:
                continue
            print(f"{tipo}#{p['id']} {p.get('modelo')}: " + "; ".join(f"{k}={e['valor']} ({e['metodo']})" for k, e in est.items()))
            if args.aplicar:
                respaldo.append({"tipo": tipo, **dep._jsonable(p)})
                ruta.write_text(json.dumps(respaldo, ensure_ascii=False))
                r = cli.patch(f"/api/catalogo/{RECURSO[tipo]}/{p['id']}", json={"estimados": est})
                print("  ->", r.status_code, "" if r.status_code == 200 else r.get_json())
                if r.status_code != 200:
                    db.session.rollback()
    if respaldo:
        print("respaldo:", ruta)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("reporte")
    p = sub.add_parser("completar")
    p.add_argument("--tipo", choices=list(RECURSO))
    p.add_argument("--ids")
    p.add_argument("--max", type=int)
    p.add_argument("--pausa", type=float, default=20)
    p.add_argument("--intentos", type=int, default=3, help="consultas por producto (máx. 3)")
    p.add_argument("--sin-busqueda", action="store_true")
    p.add_argument("--desde", help="JSON de `exportar`: planea sin leer la base")
    p.add_argument("--plan", help="con --desde: archivo .jsonl donde queda el plan")
    p.add_argument("--aplicar", action="store_true")
    p = sub.add_parser("exportar")
    p.add_argument("--salida", required=True)
    p = sub.add_parser("aplicar-plan")
    p.add_argument("plan")
    p.add_argument("--aplicar", action="store_true")
    p = sub.add_parser("estimar")
    p.add_argument("--tipo", choices=list(RECURSO))
    p.add_argument("--ids")
    p.add_argument("--aplicar", action="store_true")
    args = ap.parse_args()
    from app import create_app
    app = create_app()
    with app.app_context():
        {"reporte": lambda: cmd_reporte(args), "completar": lambda: cmd_completar(args, app),
         "estimar": lambda: cmd_estimar(args, app), "exportar": lambda: cmd_exportar(args),
         "aplicar-plan": lambda: cmd_aplicar_plan(args, app)}[args.cmd]()


if __name__ == "__main__":
    main()
