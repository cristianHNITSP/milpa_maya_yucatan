"""Gunicorn de PRODUCCIÓN (la etapa `prod` del Dockerfile, con `-c`). El desarrollo sigue con las banderas de su CMD.

OJO con el nombre: gunicorn carga SOLO un `gunicorn.conf.py` del directorio actual; por eso este NO se llama así, o el
contenedor de desarrollo (con `--reload`) heredaría el preload y dejaría de recargar el código.

Por qué `preload_app`: sin él, cada uno de los 4 workers importa geopandas/shapely/pyproj y carga los datos de suelo
por su cuenta, y pesan ~250 MiB cada uno: 4 × 250 ≈ el 1 GiB del contenedor, a un paso del OOM (ya hubo uno, 16-nov).
Con él, el master lo carga UNA vez antes del fork y los workers comparten esas páginas (copy-on-write).

Sin `max_requests` a propósito: medido con reciclado agresivo, gunicorn corta unas pocas conexiones en cola cada vez que
recicla un worker (5 de 600), y no hay una fuga demostrada que lo justifique. Si algún día se ve crecer el RSS, ponerlo
alto (miles) y con jitter.
"""
import os

# run.py lee esto para no lanzar hilos en el master (un hilo vivo al hacer fork deja candados copiados y colgados).
os.environ["GUNICORN_PRELOAD"] = "1"

bind = "0.0.0.0:5000"
workers = 4
threads = 2
timeout = 120
accesslog = "-"
errorlog = "-"
preload_app = True


def post_fork(server, worker):
    """Corre en CADA worker recién nacido."""
    from app import db
    from app.gis.lugares import calentar
    from run import app

    # El master pudo abrir conexiones a Postgres al importar: un socket compartido entre procesos corrompe el
    # protocolo. `close=False` las suelta SIN cerrarlas (siguen siendo del master); cada worker abre las suyas.
    with app.app_context():
        db.engine.dispose(close=False)
    calentar(app)  # el índice del buscador, por proceso (ver run.py)
