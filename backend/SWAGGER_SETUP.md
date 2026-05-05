# Documentación Continua de OpenAPI / Swagger (Flasgger)

Este documento detalla los estándares de documentación para el componente Backend de **Milpa Maya Yucatán**. 

Utilizamos **Flasgger** configurado en modo **OpenAPI 3.0** (véase `app/swagger_spec.py`). La documentación YAML está integrada en los **docstrings** de cada ruta.

## Dónde modificar las cosas de Swagger

- **Esquemas globales y Definiciones de Seguridad (JWT)**: `app/swagger_spec.py`
  - Aquí agregas los *schemas* o los formatos genéricos para que puedan ser referidos vía `$ref: '#/components/schemas/NombreDelEsquema'`.
- **Docstrings de Enpoints**: Deben escribirse usando YAML de OpenAPI 3 sobre la función del decorador. Ej. en `auth/routes.py`.

## Formato del Docstring

Agrega el formato a todas las funciones nuevas:

```python
@mi_bp.route("/un_endpoint", methods=["POST"])
def un_endpoint():
    """
    Título General Corto
    ---
    tags:
      - Nombre del grupo (ej. Módulo X)
    summary: "Descripción breve para el endpoint"
    description: "Detalle profundo sobre la acción y su propósito."
    security:
      - Bearer: []
    requestBody:
      required: true
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/EsquemaNuevo'
    responses:
      200:
        description: Respuesta Correcta
        content:
          application/json:
            schema:
              type: object
              properties:
                data:
                  type: string
                  example: "OK"
      400:
        description: Validación fallida
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ErrorResponse'
      401:
        description: No autenticado
    """
```

### Tips de Mantenimiento
- Las **mayúsculas** y la indentación de los esquemas YAML de `Flasgger` son sensibles y muy propensas a errores. Trata de mantener la tabulación base con saltos de 2 espacios.
- Cuando uses **Marshmallow** o cambies su comportamiento, actualiza manualmente la contraparte del schema JSON respectivo en `swagger_spec.py`. Puesto que Marshmallow valida fronteras fuertemente, OpenAPI 3 nos sirve como front documentativo claro entre front y back devs.
- Puedes navegar al endpoint `/apidocs` tras reiniciar `Flask` (`docker compose up / run.py`) para confirmar que el docstring se registró y parseó correctamente.
- Puedes descargar tu documentación `openapi.yaml/json` desde `/api/swagger.json`.