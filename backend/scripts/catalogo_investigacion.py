#!/usr/bin/env python3
"""Alta/actualización del catálogo con productos VERIFICADOS contra la ficha
técnica del fabricante.

Por qué un script y no un seed más: el catálogo original se llenó con
descripciones genéricas ("Inversor senoidal 120V", "Policristalina 275W")
que no corresponden a ningún producto comprable, y con generaciones que los
distribuidores mexicanos ya no manejan. Aquí cada registro trae:

  · marca y MODELO exacto del fabricante,
  · especificaciones leídas de la ficha técnica oficial (no de un
    listado de tienda, que suele copiarlas mal),
  · `ficha_tecnica_url` — el PDF del que salieron, para que la tarea
    `validar_fichas_catalogo` (app/tasks.py) pueda comprobarlas después,
  · `specs_fuente` — de dónde se sacó, por escrito.

Regla de la casa: NADA inventado. Un campo que no aparece en la ficha se
deja en None; no se rellena "por parecido" con otro modelo.

Es IDEMPOTENTE: se identifica por (marca, modelo) y actualiza en vez de
duplicar, así que puede correrse las veces que haga falta.

Uso:
    docker exec simdes-api python scripts/catalogo_investigacion.py
    docker exec simdes-api python scripts/catalogo_investigacion.py --dry-run
"""
import argparse
import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import create_app, db  # noqa: E402
from app.catalogo.models import Controlador, PanelSolar, Tuberia, guardar_version  # noqa: E402


# ─────────────────────────────────────────────────────────────
# Paneles solares
# ─────────────────────────────────────────────────────────────
#
# SOLAREVER — fabricante con planta en México (Colima), de los más
# distribuidos en el país. Ficha oficial:
# https://solarever.com.mx/wp-content/uploads/2021/03/SOLAREVER-MONO-182-545560W-2278x1134x35-2022-light.pdf
#
# Todos los valores eléctricos son STC, leídos de la tabla "Características
# Eléctricas" de esa ficha. Comunes a los 4 modelos: celda monocristalina
# PERC de medio corte 182x91mm, arreglo 6x24 (144 celdas), 2278x1134x35 mm,
# 28.0 kg, coeficiente de temperatura de Pmax -0.35 %/°C, garantía de
# producto 12 años (potencia 25 años).
_SOLAREVER_FICHA = (
    "https://solarever.com.mx/wp-content/uploads/2021/03/"
    "SOLAREVER-MONO-182-545560W-2278x1134x35-2022-light.pdf"
)
_SOLAREVER_COMUN = {
    "marca": "Solarever",
    "tipo_celda": "Monocristalinas",
    "num_celdas": 144,
    "largo_mm": 2278,
    "ancho_mm": 1134,
    "espesor_mm": 35,
    "peso_kg": 28.0,
    "coef_temp_pmax_pct": -0.350,
    "garantia_anios": 12,
    "ficha_tecnica_url": _SOLAREVER_FICHA,
    "specs_fuente": "Ficha técnica oficial Solarever SE-182*91-M-144 (545-560W), leída del PDF del fabricante",
    "activo": True,
    "descontinuado": False,
}

PANELES = [
    {**_SOLAREVER_COMUN, "modelo": "SE-182*91-545M-144", "potencia_w": 545,
     "voltaje_oc_v": 49.61, "corriente_sc_a": 13.93, "voltaje_mpp_v": 41.77,
     "corriente_mpp_a": 13.05, "eficiencia_pct": 21.12},
    {**_SOLAREVER_COMUN, "modelo": "SE-182*91-550M-144", "potencia_w": 550,
     "voltaje_oc_v": 49.72, "corriente_sc_a": 14.02, "voltaje_mpp_v": 41.99,
     "corriente_mpp_a": 13.10, "eficiencia_pct": 21.31},
    {**_SOLAREVER_COMUN, "modelo": "SE-182*91-555M-144", "potencia_w": 555,
     "voltaje_oc_v": 49.87, "corriente_sc_a": 14.08, "voltaje_mpp_v": 42.14,
     "corriente_mpp_a": 13.17, "eficiencia_pct": 21.48},
    {**_SOLAREVER_COMUN, "modelo": "SE-182*91-560M-144", "potencia_w": 560,
     "voltaje_oc_v": 50.02, "corriente_sc_a": 14.14, "voltaje_mpp_v": 42.29,
     "corriente_mpp_a": 13.24, "eficiencia_pct": 21.68},
]


# ── Emisores: a qué presión TRABAJAN, según su ficha ─────────────────────
#
# Hasta 2026-09-16 la presión del emisor que entraba al CDT era una constante
# por método (`parcelas.metodo_riego.presion_emisor_m`). Ahora la dice el
# producto (`catalogo.tuberia.presion_operacion_m`), y estos son los tres
# emisores activos con su valor leído de la ficha — con caudal y alcance A
# ESA MISMA presión, para que las tres cifras cuenten la misma historia:
#
#   · Truper ASP-3/4BR (código 10316). Ficha oficial: presión de trabajo
#     30 a 90 psi. Tabla del distribuidor (El Ferretero, misma ficha):
#     30 psi → 1 300 L/h, radio 10 m … 90 psi → 2 550 L/h, 14 m. Se toma
#     el MÍNIMO del rango de trabajo: es el punto de operación válido de
#     menor energía, que es lo que conviene a una bomba solar.
#     30 psi = 21.09 m.c.a.
#   · Truper ASP-1BR (código 10317). Ficha oficial: 40 a 90 psi. Tabla:
#     40 psi → 2 700 L/h, radio 12 m … 90 psi → 4 350 L/h, 15 m.
#     40 psi = 28.12 m.c.a.
#   · Golden Tree BlueDrip BL015-100-30 (cinta de goteo). Ficha (Ferrepat):
#     presión de trabajo 0.7-1.0 bar, NOMINAL 1.0 bar, 1.0 L/h por gotero
#     a 1.0 bar, salidas a 30 cm, pared 0.15 mm, 5/8". 1.0 bar = 10.20 m.
#     El caudal por METRO de cinta (3.33 L/h·m = 1.0 L/h × 3.33 goteros/m)
#     es lo que ya guardaba la fila y se conserva.
#
# 1 psi = 0.7031 m.c.a.; 1 bar = 10.197 m.c.a.
_PSI = 0.7031
EMISORES = [
    {
        "marca": "Truper", "modelo": "Aspersor agricola Truper ASP-3/4BR 3/4\" laton",
        "presion_operacion_m": round(30 * _PSI, 2),   # 21.09
        "caudal_lph": 1300.0, "alcance_m": 10.0,
        "ficha_tecnica_url": "https://www.truper.com/ficha_merca/ficha-print.php?code=10316",
        "specs_fuente": "Ficha oficial Truper 10316 (2026-09-16): presión de trabajo 30-90 psi; "
                        "tabla El Ferretero 10316: 30 psi → 1 300 L/h, radio 10 m. Punto de "
                        "operación = mínimo del rango.",
    },
    {
        "marca": "Truper", "modelo": "Aspersor agricola Truper ASP-1BR 1\" laton",
        "presion_operacion_m": round(40 * _PSI, 2),   # 28.12
        "caudal_lph": 2700.0, "alcance_m": 12.0,
        "ficha_tecnica_url": "https://www.truper.com/ficha_merca/ficha-print.php?code=10317",
        "specs_fuente": "Ficha oficial Truper 10317 (2026-09-16): presión de trabajo 40-90 psi; "
                        "tabla El Ferretero 10317: 40 psi → 2 700 L/h, radio 12 m. Punto de "
                        "operación = mínimo del rango.",
    },
    {
        "marca": "GOLDEN TREE", "modelo": "Cinta de goteo BL015-100-30-3050",
        "presion_operacion_m": 10.20,                 # 1.0 bar nominal
        "ficha_tecnica_url": "https://www.ferrepat.com/riego/cinta-de-goteo-para-riego-15738",
        "specs_fuente": "Ficha Ferrepat BL015-100-30 (2026-09-16): presión de trabajo 0.7-1.0 bar, "
                        "nominal 1.0 bar; 1.0 L/h por gotero a 1.0 bar; salidas 30 cm; pared 0.15 mm; 5/8\".",
    },
]


# ── Controladores con ficha del distribuidor ────────────────────────────
#
# El INVT BPD 1500W lo puso la migración b03e7a91d5c8 renombrando la fila
# genérica 'VFD solar 220V trifásico' y dejando su ficha en `specs_fuente`.
# Desde que el seed ya lo siembra con su nombre real, esa migración no
# encuentra la fila genérica y la ficha se queda en blanco en una base
# nueva. Aquí, por marca+modelo, que es donde debe vivir.
CONTROLADORES = [
    {
        "marca": "INVT", "modelo": "BPD 1500W",
        "tipo": "vfd", "voltaje_salida_v": "220", "potencia_max_w": 1500,
        "ficha_tecnica_url": "https://enertik.com/mx/tienda/bombeo-solar/vfd-solares/inversor-de-bombeo-solar-invt-linea-bpd-1500w/",
        "specs_fuente": "Ficha Enertik del INVT BPD 1500W (2026-08-27): línea BPD en 750 W y 1500 W, "
                        "mono y trifásico 220 VCA.",
    },
]


def _upsert(Modelo, tipo_producto: str, datos: dict, dry_run: bool) -> tuple[str, list[str]]:
    """Alta o actualización por (marca, modelo).

    Si el producto YA EXISTE no se duplica: se actualiza solo lo que de
    verdad cambió, y ANTES de tocarlo se archiva una foto completa en
    `catalogo.version_producto` — así siempre se puede volver a como
    estaba, y queda registrado qué día cambió.

    Devuelve (accion, campos_cambiados).
    """
    existente = Modelo.query.filter_by(
        marca=datos["marca"], modelo=datos["modelo"]
    ).first()
    ahora = datetime.now(timezone.utc)

    if not existente:
        if not dry_run:
            obj = Modelo(**datos)
            obj.specs_verificadas_en = ahora
            db.session.add(obj)
        return "alta", []

    # Qué cambia de verdad. Comparar antes de escribir evita archivar una
    # versión por una corrida que no cambió nada — si no, cada ejecución
    # llenaría el historial de fotos idénticas.
    cambios = []
    for campo, valor in datos.items():
        actual = getattr(existente, campo, None)
        if isinstance(actual, Decimal) and valor is not None:
            distinto = Decimal(str(valor)) != actual
        else:
            distinto = actual != valor
        if distinto:
            cambios.append(campo)

    if not cambios:
        # Sin cambios reales: solo se deja constancia de que HOY se
        # comprobó contra la ficha y seguía correcto. Eso es información
        # (el dato está fresco), no un cambio.
        if not dry_run:
            existente.specs_verificadas_en = ahora
        return "sin cambios", []

    if not dry_run:
        guardar_version(
            tipo_producto, existente, motivo="investigacion",
            detalle="antes de actualizar desde ficha del fabricante: "
                    + ", ".join(sorted(cambios)),
        )
        for campo in cambios:
            setattr(existente, campo, datos[campo])
        existente.specs_verificadas_en = ahora
    return "update", cambios


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true", help="No escribe; solo dice qué haría")
    args = ap.parse_args()

    app = create_app()
    with app.app_context():
        altas = updates = iguales = 0
        for datos in PANELES:
            accion, cambios = _upsert(PanelSolar, "panel_solar", dict(datos), args.dry_run)
            altas += accion == "alta"
            updates += accion == "update"
            iguales += accion == "sin cambios"
            detalle = f" ({', '.join(cambios)})" if cambios else ""
            print(f"  [{accion:11}] {datos['marca']} {datos['modelo']} — {datos['potencia_w']}W{detalle}")
        c_upd = c_igual = c_falta = 0
        for datos in CONTROLADORES:
            existente = Controlador.query.filter_by(marca=datos["marca"], modelo=datos["modelo"]).first()
            if not existente:
                c_falta += 1
                print(f"  [no está    ] {datos['marca']} {datos['modelo']} — se salta")
                continue
            accion, cambios = _upsert(Controlador, "controlador", dict(datos), args.dry_run)
            c_upd += accion == "update"; c_igual += accion == "sin cambios"
            detalle = f" ({', '.join(cambios)})" if cambios else ""
            print(f"  [{accion:11}] {datos['marca']} {datos['modelo']}{detalle}")
        print(f"Controladores: {c_upd} actualizados, {c_igual} al día, {c_falta} no están")

        e_alta = e_upd = e_igual = e_falta = 0
        for datos in EMISORES:
            # Los emisores se casan por el MODELO que YA está en la base (el
            # nombre guardado puede llevar sufijos de la tienda): se busca
            # por prefijo del modelo y solo se ACTUALIZA — un emisor nuevo se
            # da de alta con su ficha completa por otro camino, no aquí.
            prefijo = datos["modelo"].split(" ASP-")[0] if " ASP-" in datos["modelo"] else datos["modelo"][:24]
            clave_asp = datos["modelo"].split(" ASP-")[1].split(" ")[0] if " ASP-" in datos["modelo"] else None
            q = Tuberia.query.filter(Tuberia.modelo.ilike(prefijo + "%"))
            if clave_asp:
                q = q.filter(Tuberia.modelo.ilike("%ASP-" + clave_asp + "%"))
            existente = q.first()
            if not existente:
                e_falta += 1
                print(f"  [no está    ] {datos['marca']} {datos['modelo']} — se salta (dar de alta con ficha completa)")
                continue
            campos = {k: v for k, v in datos.items() if k not in ("marca", "modelo")}
            campos["marca"] = existente.marca or datos["marca"]
            campos["modelo"] = existente.modelo
            accion, cambios = _upsert(Tuberia, "tuberia", campos, args.dry_run)
            e_alta += accion == "alta"; e_upd += accion == "update"; e_igual += accion == "sin cambios"
            detalle = f" ({', '.join(cambios)})" if cambios else ""
            print(f"  [{accion:11}] {existente.marca} {existente.modelo} — {campos['presion_operacion_m']} m.c.a.{detalle}")
        if not args.dry_run:
            db.session.commit()
        print(f"\nEmisores: {e_upd} actualizados, {e_igual} al día, {e_falta} no están")
        print(f"Paneles: {altas} altas, {updates} actualizados, {iguales} ya estaban al día"
              f"{' (DRY RUN, no se escribió nada)' if args.dry_run else ''}")
        if updates and not args.dry_run:
            print("Se archivó una versión previa de cada producto actualizado "
                  "(catalogo.version_producto) — se puede restaurar.")


if __name__ == "__main__":
    main()
