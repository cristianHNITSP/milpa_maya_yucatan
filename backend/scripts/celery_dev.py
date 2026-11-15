"""Celery con recarga automática, SOLO para desarrollo.

Celery no recarga el código al cambiar (lo quitó en la 4.0). Con el código
montado del host, el worker se quedaba corriendo la versión con la que
arrancó: el API empezó a encolar `generar_reporte_proyecto` con un argumento
nuevo, el worker de hacía cuatro días no lo aceptaba, y ningún documento
llegó a generarse.

Un supervisor mínimo: arranca `celery` como proceso hijo (así conserva el
hilo principal y sus señales, que el recargador de Werkzeug no le da) y lo
reinicia cuando cambia un .py de `app/`.

Uso (docker-compose.override.yml):
    python scripts/celery_dev.py worker --loglevel=info
"""
import signal
import subprocess
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CODIGO = RAIZ / "app"
# Ver el comentario junto a `terminate()`: el tope duro más largo de una
# tarea, con margen. A mano y no importado de app.tasks: este script no
# debe cargar la app (es justo lo que se está recargando).
ESPERA_APAGADO_S = 600


def firma():
    return max((p.stat().st_mtime for p in CODIGO.rglob("*.py")), default=0)


def main():
    # En el contenedor este script es el PID 1, y el PID 1 ignora SIGTERM si no
    # tiene manejador: `docker stop` (y el apagado de la laptop) esperaba los
    # 600 s de stop_grace_period completos. Así SIGTERM sigue el mismo camino
    # que Ctrl+C: apagado en caliente del worker (termina lo que tenga).
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    orden = [sys.executable, "-m", "celery", "-A", "app.tasks.celery_app", *sys.argv[1:]]
    while True:
        vista = firma()
        hijo = subprocess.Popen(orden, cwd=RAIZ)
        try:
            while hijo.poll() is None and firma() == vista:
                time.sleep(1)
        except KeyboardInterrupt:
            hijo.terminate()
            hijo.wait()
            return
        if hijo.poll() is None:
            print("[celery_dev] cambió el código: reiniciando", flush=True)
            # `terminate` es un apagado en caliente: Celery deja de tomar
            # tareas y espera a que terminen las que tiene. Esperaba 20 s y
            # luego mataba — y 20 s es menos que cualquier trozo de búsqueda
            # (180 s de tope duro, `SEGUNDOS_PASO_CATEGORIA_DURO` en
            # app/tasks.py), así que editar un .py con una búsqueda corriendo
            # la mataba a medias: el trozo no terminaba, no encolaba el
            # siguiente ni publicaba el aviso final, y la pantalla se
            # quedaba en 90 % (medido en los logs del worker). Se espera
            # hasta el tope duro más largo (`SEGUNDOS_BUSQUEDA_CATEGORIA_DURO`,
            # 540 s) y un poco más; sin nada corriendo, sale al instante.
            hijo.terminate()
            try:
                hijo.wait(timeout=5)
            except subprocess.TimeoutExpired:
                print("[celery_dev] hay tareas corriendo: se espera a que "
                      "terminen antes de reiniciar (hasta 10 min)", flush=True)
                try:
                    hijo.wait(timeout=ESPERA_APAGADO_S)
                except subprocess.TimeoutExpired:
                    print("[celery_dev] no terminaron: se mata", flush=True)
                    hijo.kill()
        else:
            # Salió solo (error al importar, p. ej.): se espera un cambio
            # antes de volver a intentar, en vez de reiniciar en bucle.
            while firma() == vista:
                time.sleep(1)


if __name__ == "__main__":
    main()
