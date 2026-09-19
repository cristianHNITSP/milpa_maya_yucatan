"""Rehace en escuadra las redes de tubería guardadas con el algoritmo viejo.

    docker exec simdes-api python scripts/redes_en_escuadra.py [--dry-run]

── Por qué existe ──────────────────────────────────────────────────────
La red del paso «Marca tu pozo» se GUARDA con la parcela
(`red_conduccion`, y la de cada pozo extra en `parcela_zona`), y el motor y
el mapa usan esa red tal cual. El algoritmo de antes la tensaba en
diagonal por encima de los mecates libres y llegaba del pozo recto al
borde; el de hoy va por una retícula de 5 m, en escuadra con los mecates
(ver `trazado.py::ruta_de_conduccion` y su gemelo `redConduccion.js`).
Las redes que ya estaban guardadas seguían en diagonal — reportado con
captura, parcela 13660: "no hay tuberías que vayan diagonal al terreno".

Solo toca las que tienen algún tramo cruzado respecto a la rejilla
(`red_tiene_diagonales`) y conserva los mecates quitados a mano
(`sin_tuberia`). Cambiar la red cambia los metros de tubería, así que la
propuesta guardada de esas parcelas pasa a obsoleta por su firma y pide
volver a calcular: es lo correcto, se calculó con una red que no se
tiende así.

Idempotente: la segunda corrida no encuentra nada que rehacer.
"""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import create_app, db  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="solo dice qué cambiaría")
    args = ap.parse_args()

    app = create_app()
    with app.app_context():
        from app.calculos.trazado import red_en_escuadra, red_tiene_diagonales
        from app.parcelas.models import Parcela

        rehechas = saltadas = 0
        for parcela in Parcela.query.filter(Parcela.deleted_at.is_(None)).all():
            filas = {1: parcela, **{z.numero: z for z in parcela.zonas_extra}}
            for zona in parcela.todas_las_zonas():
                fila = filas.get(zona.numero)
                red = getattr(fila, "red_conduccion", None)
                if fila is None or not red_tiene_diagonales(parcela, red):
                    continue
                nueva = red_en_escuadra(parcela, zona)
                if nueva is None:
                    saltadas += 1
                    print(f"  parcela {parcela.id} zona {zona.numero}: sin pozo o sin siembra, se deja")
                    continue
                print(f"  parcela {parcela.id} zona {zona.numero}: "
                      f"{red.get('longitud_m')} m → {nueva['longitud_m']} m")
                if not args.dry_run:
                    fila.red_conduccion = nueva
                rehechas += 1
        if args.dry_run:
            db.session.rollback()
        else:
            db.session.commit()
        print(f"{'Se rehacerían' if args.dry_run else 'Rehechas'}: {rehechas}; sin rehacer: {saltadas}")


if __name__ == "__main__":
    main()
