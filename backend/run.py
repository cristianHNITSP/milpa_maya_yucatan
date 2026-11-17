import os
import sys

from app import create_app

app = create_app()

# Cada proceso de gunicorn arma el índice del buscador (lugares + negocios
# del DENUE) al arrancar, no en la primera búsqueda. Ver gis/lugares.py.
if "gunicorn" in sys.modules:
    if os.environ.get("GUNICORN_PRELOAD"):
        # Producción (gunicorn.prod.py): esto corre en el MASTER, antes del fork. El buscador lo arma cada worker en
        # `post_fork` (un hilo vivo aquí se copiaría a medias). El suelo (~1 MB, ~2 s de cálculo en frío) se calcula
        # UNA vez y los 4 workers lo comparten: antes cada uno lo recalculaba en su primera petición.
        from app.gis.suelo import mapa_binario
        with app.app_context():
            mapa_binario()
    else:
        from app.gis.lugares import calentar
        calentar(app)

if __name__ == "__main__":
    # threaded=True: el servidor de desarrollo de Werkzeug, por defecto,
    # atiende UNA sola petición a la vez. Los .pmtiles de dosel/relieve
    # (backend/app/relieve/routes.py) se piden por HTTP Range en paralelo
    # desde el frontend —hasta 4 idas y vueltas por tile (cabecera,
    # directorio raíz, directorio hoja, bytes)— y sin esto se encolaban una
    # por una en vez de correr a la vez: medido, un remuestreo de árboles
    # 3D que debía tardar ~1s llegaba a 40s con 30 chunks en pantalla,
    # aunque el propio dibujo (WebGL) tardaba <5ms. No aplica a producción,
    # donde Nginx sirve esos archivos directo de disco y sí es concurrente.
    app.run(debug=True, threaded=True)
