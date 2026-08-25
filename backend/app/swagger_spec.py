"""
Configuración base OpenAPI 3.0 para Milpa Maya Yucatán (Flasgger).
Centraliza esquemas y definiciones compartidas.
"""

swagger_template = {
    "openapi": "3.0.0",
    "info": {
        "title": "Milpa Maya Yucatán API",
        "description": "Documentación técnica del Backend (RF-07). Framework: Flask + OpenAPI 3.0",
        "version": "1.0.0",
        "contact": {
            "name": "Equipo de Desarrollo",
            "email": "soporte@milpamaya.org"
        }
    },
    "components": {
        "securitySchemes": {
            "Bearer": {
                "type": "http",
                "scheme": "bearer",
                "bearerFormat": "JWT",
                "description": "Token JWT en formato: Bearer <token>"
            }
        },
        "schemas": {
            "RegisterSchema": {
                "type": "object",
                "required": ["email", "username", "password"],
                "properties": {
                    "email": {
                        "type": "string",
                        "format": "email",
                        "example": "usuario@ejemplo.com"
                    },
                    "username": {
                        "type": "string",
                        "minLength": 3,
                        "maxLength": 150,
                        "pattern": "^[a-zA-Z0-9_-]+$",
                        "example": "juan_perez"
                    },
                    "password": {
                        "type": "string",
                        "format": "password",
                        "minLength": 8,
                        "example": "Secreta123!"
                    }
                }
            },
            "LoginSchema": {
                "type": "object",
                "required": ["identificador", "password"],
                "properties": {
                    "identificador": {
                        "type": "string",
                        "description": "Correo o nombre de usuario",
                        "example": "usuario@ejemplo.com"
                    },
                    "password": {
                        "type": "string",
                        "format": "password",
                        "example": "Secreta123!"
                    }
                }
            },
            "LoginResponse": {
                "type": "object",
                "properties": {
                    "access_token": {
                        "type": "string",
                        "example": "eyJ0eXAi... (token)"
                    },
                    "refresh_token": {
                        "type": "string",
                        "example": "eyJ0eXAi... (refresh token)"
                    },
                    "user": {
                        "$ref": "#/components/schemas/Usuario"
                    }
                }
            },
            "TokenRefreshResponse": {
                "type": "object",
                "properties": {
                    "access_token": {
                        "type": "string",
                        "example": "eyJ0eXAi... (nuevo token)"
                    }
                }
            },
            "Usuario": {
                "type": "object",
                "properties": {
                    "id": {"type": "integer"},
                    "uuid": {"type": "string", "format": "uuid"},
                    "username": {"type": "string"},
                    "email": {"type": "string"},
                    "nombre": {"type": "string", "nullable": True},
                    "apellidos": {"type": "string", "nullable": True}
                }
            },
            "ErrorResponse": {
                "type": "object",
                "properties": {
                    "error": {
                        "type": "string",
                        "example": "Descripción del error"
                    },
                    "detalle": {
                        "type": "object",
                        "additionalProperties": {
                            "type": "array",
                            "items": { "type": "string" }
                        },
                        "example": {
                            "email": ["Email inválido"]
                        }
                    }
                }
            },
            "ParcelaInputSchema": {
                "type": "object",
                "required": ["nombre"],
                "properties": {
                    "nombre": {"type": "string", "example": "Parcela Norte"},
                    "cultivo_id": {"type": "integer", "example": 1},
                    "ciclo_riego": {"type": "string", "example": "temporal"},
                    "geometry": {
                        "type": "object",
                        "description": "GeoJSON geometry"
                    }
                }
            },
            "FeatureCollection": {
                "type": "object",
                "properties": {
                    "type": {"type": "string", "enum": ["FeatureCollection"]},
                    "features": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "type": {"type": "string", "enum": ["Feature"]},
                                "geometry": {"type": "object"},
                                "properties": {"type": "object"}
                            }
                        }
                    }
                }
            }
        }
    },
    "security": [
        {"Bearer": []}
    ]
}

swagger_config = {
    "headers": [],
    "specs": [
        {
            "endpoint": 'apispec_1',
            "route": '/api/swagger.json',
            "rule_filter": lambda rule: True,  # all in
            "model_filter": lambda tag: True, # all in
        }
    ],
    "static_url_path": "/flasgger_static",
    "swagger_ui": True,
    "specs_route": "/apidocs/",
    "openapi": "3.0.0",
    "uiversion": 3
}
