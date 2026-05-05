import time
from locust import HttpUser, task, between

class SimdesUser(HttpUser):
    wait_time = between(1, 3) # Tiempo de espera entre tareas (simula pensamiento humano)
    token = None

    def on_start(self):
        """Se ejecuta al inicio de cada usuario virtual para obtener el JWT."""
        # Nota: Usamos las credenciales por defecto del seed.py
        with self.client.post("/api/auth/login", json={
            "email": "admin@milpa.mx",
            "password": "admin123"
        }, catch_response=True) as response:
            if response.status_code == 200:
                self.token = response.json().get("access_token")
            else:
                response.failure(f"No se pudo autenticar: {response.text}")

    @task(3) # Peso 3: se ejecuta con más frecuencia
    def dimensionamiento_valladolid(self):
        """Prueba el flujo completo de cálculo para una ubicación crítica."""
        if not self.token:
            return

        headers = {"Authorization": f"Bearer {self.token}"}
        # Coordenadas de Valladolid (Zona con mucha densidad de datos GIS)
        lat, lng = 20.6903, -88.2017
        
        # 1. Solicitar datos climáticos interpolados (12 peticiones simuladas por el motor)
        # Aquí atacamos directamente al motor de dimensionamiento que hace la interpolación interna
        self.client.get(
            f"/api/calculos/dimensionar?lat={lat}&lng={lng}&area_ha=0.5&kc=1.0&tipo_riego=goteo",
            headers=headers,
            name="/api/calculos/dimensionar [Valladolid]"
        )

    @task(1) # Peso 1: menos frecuente
    def listar_catalogos(self):
        """Simula a un usuario navegando por los catálogos de hardware."""
        if not self.token:
            return
            
        headers = {"Authorization": f"Bearer {self.token}"}
        self.client.get("/api/calculos/catalogo/bombas", headers=headers)
        self.client.get("/api/calculos/catalogo/paneles", headers=headers)

    @task(2)
    def interpolacion_gis_pura(self):
        """Prueba específicamente la carga del módulo GIS."""
        if not self.token:
            return
            
        headers = {"Authorization": f"Bearer {self.token}"}
        # Mes aleatorio (1-12)
        import random
        mes = random.randint(1, 12)
        self.client.get(f"/api/gis/interpolacion/clima?lat=20.9&lon=-89.6&mes={mes}", headers=headers)
