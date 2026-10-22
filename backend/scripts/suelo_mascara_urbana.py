"""Calcula `31_suelo_urbano.npy`: dónde hay ciudad, para no pintar el suelo ahí.

La carpeta de datos va montada de solo lectura en el contenedor, así que se calcula
dentro y se copia a mano:

    docker exec -w /app simdes-api python scripts/suelo_mascara_urbana.py /tmp/31_suelo_urbano.npy
    docker cp simdes-api:/tmp/31_suelo_urbano.npy backend/scripts/data/relieve/

y en producción se sube junto a `31_suelo.npz` por scp. Sin el archivo, la API lo
calcula al vuelo (unos 15 s) la primera vez de cada proceso.
"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from app import create_app  # noqa: E402

salida = sys.argv[1] if len(sys.argv) > 1 else "31_suelo_urbano.npy"
app = create_app()
with app.app_context():
    from app.gis import suelo
    datos, nombres, (lon0, dlon, lat0, dlat) = suelo._cargar()
    _, alto, ancho = datos.shape
    mascara = suelo.mascara_urbana(lon0, dlon * 2, lat0, dlat * 2, ancho // 2, alto // 2)
    np.save(salida, mascara)
    print(f"{salida}: {mascara.shape}, {mascara.mean() * 100:.1f} % de celdas urbanas")
