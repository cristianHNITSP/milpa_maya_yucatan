"""Home Depot México como fuente DIRECTA del bot (sin pasar por los buscadores web).

Su página arma la lista de productos en el navegador, así que el bot que lee
HTML nunca veía nada. Se usa la misma API pública que usa su sitio (HCL
Commerce, tienda 10351), revisada el 28-nov-2026 y permitida por su
robots.txt:

  - Búsqueda: /search/resources/api/v2/products con el perfil
    `HCL_V2_findProductsBySearchTermWithPrice`. Sin ese perfil y sin el
    contexto de una tienda física, el precio llega en 0.
  - Existencias: /wcs/resources/store/10351/inventoryavailability/byPartNumber/<sku>
    con `physicalStoreName` (el número interno de cada tienda): piezas por
    tienda (`availableQuantity`) y en todo su mercado
    (`x_AvailableQuantityInMarket`).

El precio es el de Mérida (tienda Canek, mercado 230). Las existencias se
piden a las 8 tiendas de la península en una sola consulta por producto.
Todo pasa por `cliente.obtener_html`: robots.txt, pausa por dominio y topes.
"""
from __future__ import annotations

import json
import logging
from urllib.parse import quote

from app.scraping import cliente

logger = logging.getLogger(__name__)

BASE = "https://www.homedepot.com.mx"
_STORE, _CATALOG, _CONTRACT = "10351", "10101", "4000000000000000003"

# Las tiendas de la península: (nombre, número interno, stLocId, mercado).
# Salen de /wcs/resources/store/10351/hdm/physicalStore/ids y del localizador
# por coordenadas de Mérida (28-nov-2026).
# ponytail: lista fija; si Home Depot abre o cierra una tienda aquí, se actualiza a mano.
TIENDAS_PENINSULA = (
    ("Canek", "8696", "12512", "230"),
    ("Mérida", "8743", "12582", "230"),
    ("Campeche", "8663", "12601", "380"),
    ("Ciudad del Carmen", "8693", "12573", "504"),
    ("Playa del Carmen", "8673", "12571", "210"),
    ("Cancún", "8795", "12621", "500"),
    ("Cancún Sur", "1331", "19503", "500"),
    ("Chetumal", "8675", "12510", "382"),
)
_PRECIO_DE = TIENDAS_PENINSULA[0]  # el precio que se muestra: el de Mérida (Canek)

# Consultas cortas, una por idea: su buscador es de catálogo, no de texto libre,
# y las frases largas de CONSULTAS_POR_TIPO («… ficha técnica pdf») no le sirven.
# El perfil «con precio» solo trae lo que se vende en el mercado de Mérida: hoy no hay
# bombas solares ni controladores de carga ahí (28-nov-2026), por eso van también las
# periféricas y los inversores.
CONSULTAS = {
    "bomba": ("bomba solar", "bomba sumergible", "bomba periferica"),
    "panel_solar": ("panel solar",),
    "controlador": ("controlador de carga solar", "inversor solar"),
    "tuberia": ("tubo pvc hidraulico", "manguera de riego"),
}
POR_CONSULTA = 6


def _json(url: str) -> dict | None:
    texto, error = cliente.obtener_html(url)
    if error or not texto:
        logger.info("Home Depot no respondió (%s): %s", error, url)
        return None
    try:
        return json.loads(texto)
    except ValueError:
        logger.info("Home Depot respondió algo que no es JSON: %s", url)
        return None


def _precio(producto: dict) -> float | None:
    """El precio de oferta («Offer»); si no hay, el de lista. 0 o vacío = sin precio."""
    usos = {p.get("usage"): p.get("value") for p in producto.get("price") or []}
    for uso in ("Offer", "Display"):
        try:
            valor = float(usos.get(uso) or 0)
        except (TypeError, ValueError):
            continue
        if valor > 0:
            return valor
    return None


def buscar(consulta: str, limite: int = POR_CONSULTA) -> list[dict]:
    """Productos de su buscador con el precio de Mérida. Lista vacía si falla."""
    nombre, tienda, stloc, mercado = _PRECIO_DE
    datos = _json(
        f"{BASE}/search/resources/api/v2/products?storeId={_STORE}&catalogId={_CATALOG}&langId=-5"
        f"&contractId={_CONTRACT}&currency=MXN&physicalStoreId={tienda}&marketId={mercado}&stLocId={stloc}"
        f"&profileName=HCL_V2_findProductsBySearchTermWithPrice&limit={int(limite)}"
        f"&searchTerm={quote(consulta)}")
    salida = []
    for p in (datos or {}).get("contents") or []:
        href = (p.get("seo") or {}).get("href") or ""
        if not p.get("partNumber") or not p.get("name") or not href.startswith("/"):
            continue
        salida.append({
            "sku": str(p["partNumber"]),
            "nombre": p["name"].strip(),
            "descripcion": (p.get("shortDescription") or "").strip(),
            "marca": (p.get("manufacturer") or "").strip().title() or None,
            "url": BASE + href,
            "precio_mxn": _precio(p),
        })
    return salida


def existencias(sku: str) -> dict[str, int]:
    """Piezas por tienda de la península ({"Canek": 23, ...}); solo las que tienen."""
    nombres = {t[1]: t[0] for t in TIENDAS_PENINSULA}
    datos = _json(f"{BASE}/wcs/resources/store/{_STORE}/inventoryavailability/byPartNumber/"
                  f"{quote(sku)}?physicalStoreName={','.join(nombres)}&langId=-5")
    salida = {}
    for fila in (datos or {}).get("InventoryAvailability") or []:
        try:
            piezas = int(float(fila.get("availableQuantity") or 0))
        except (TypeError, ValueError):
            continue
        nombre = nombres.get(str(fila.get("physicalStoreName")))
        if nombre and piezas > 0 and fila.get("inventoryStatus") != "Unavailable":
            salida[nombre] = piezas
    return salida


def señas_de(piezas: dict[str, int]) -> str:
    if not piezas:
        return "Home Depot: sin existencias en las tiendas de la península"
    return "Home Depot: " + ", ".join(f"{n} en {t}" for t, n in piezas.items())


def candidatos(tipo_producto: str, consulta_etiqueta: str | None = None, vistos: set | None = None) -> list[dict]:
    """Candidatos para Candidatos, con la forma de `busqueda_abierta._procesar_pagina`.

    `vistos` (URLs ya vistas en esta corrida) se lee y se actualiza.
    """
    from app.scraping.extraccion_specs import extraer_specs

    vistos = vistos if vistos is not None else set()
    salida = []
    for consulta in CONSULTAS.get(tipo_producto, ()):
        for p in buscar(consulta):
            # Sin precio en Mérida no se puede comprar aquí (o es un servicio, como
            # «azotea con paneles solares»): no es un candidato.
            if p["url"] in vistos or p["precio_mxn"] is None:
                continue
            vistos.add(p["url"])
            piezas = existencias(p["sku"])
            texto = f"{p['nombre']}. {p['descripcion']}"
            salida.append({
                "marca": p["marca"],
                "modelo": None,
                "titulo_pagina": p["nombre"],
                "specs_detectadas": extraer_specs(texto, tipo_producto) or None,
                "tienda": "homedepot.com.mx",
                "url": p["url"],
                "precio_mxn": p["precio_mxn"],
                "precio_original": p["precio_mxn"],
                "moneda": "MXN" if p["precio_mxn"] is not None else None,
                "tipo_cambio": None,
                "pais_origen": "MX",
                "ficha_pdf_url": None,
                "documentos": [],
                "en_peninsula": bool(piezas),
                "envia_zona_rural": False,
                "señas_ubicacion": señas_de(piezas)[:300],
                "consulta_busqueda": (consulta_etiqueta or f"Home Depot: {consulta}")[:200],
                "tipo_fuente": "tienda",
            })
    return salida
