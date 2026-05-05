# Guía de Pruebas — SIMDES

Este documento detalla cómo ejecutar las nuevas herramientas de testeo y seguridad.

## 1. Instalación de Herramientas
Desde la carpeta `backend/`:
```bash
pip install -r requirements-dev.txt
```

## 2. Pruebas Unitarias (Lógica de Cálculo)
Para verificar que las fórmulas de ingeniería son correctas:
```bash
pytest tests/test_calculos_engine.py -v
```

## 3. Análisis de Seguridad (Bandit)
Escanea el código en busca de vulnerabilidades conocidas:
```bash
bandit -r app -c bandit.yml
```

## 4. Pruebas de Estrés (Locust)

### Ejecución Local (Docker local)
1. Levanta el sistema: `docker compose --profile dev up`
2. Ejecuta Locust: `locust -f locustfile.py`
3. Abre `http://localhost:8089` en tu navegador.
4. Host a testear: `http://localhost:5000`

### Ejecución contra DigitalOcean (Servidor de Pruebas)
1. Asegúrate de que el servidor en DigitalOcean esté corriendo (`--profile prod`).
2. Ejecuta Locust desde tu máquina local: `locust -f locustfile.py`
3. Abre `http://localhost:8089`.
4. Host a testear: `https://tu-dominio.duckdns.org` (o la IP del Droplet).
5. **Observación:** Al probar contra el servidor real, estarás midiendo también la latencia de red de Yucatán.

## 5. Auditoría de Dependencias
```bash
pip-audit
```
