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
from app.catalogo.models import PanelSolar, guardar_version  # noqa: E402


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
        if not args.dry_run:
            db.session.commit()
        print(f"\nPaneles: {altas} altas, {updates} actualizados, {iguales} ya estaban al día"
              f"{' (DRY RUN, no se escribió nada)' if args.dry_run else ''}")
        if updates and not args.dry_run:
            print("Se archivó una versión previa de cada producto actualizado "
                  "(catalogo.version_producto) — se puede restaurar.")


if __name__ == "__main__":
    main()
