from app import create_app

app = create_app()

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
