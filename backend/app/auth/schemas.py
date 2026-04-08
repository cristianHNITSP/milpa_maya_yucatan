"""
Esquemas de validación — módulo auth.

Conforme a OWASP Top 10 (DOC4 CIB-2402):
  A03 — Inyección    : marshmallow valida y tipifica antes de tocar la BD
  A04 — Diseño Inseg.: validación en la frontera del sistema (input externo)
  A07 — Autenticación: longitud mínima de contraseña, email bien formado
"""
from marshmallow import Schema, ValidationError, fields, validate, validates


class RegisterSchema(Schema):
    email = fields.Email(
        required=True,
        error_messages={"required": "El email es requerido", "invalid": "Email inválido"},
    )
    username = fields.Str(
        required=True,
        validate=validate.Length(min=3, max=150),
        error_messages={"required": "El username es requerido"},
    )
    password = fields.Str(
        required=True,
        validate=validate.Length(min=8),
        error_messages={"required": "La contraseña es requerida"},
    )

    @validates("username")
    def username_alfanumerico(self, value: str) -> None:
        if not value.replace("_", "").replace("-", "").isalnum():
            raise ValidationError(
                "El username solo puede contener letras, números, guiones y guiones bajos"
            )


class LoginSchema(Schema):
    email = fields.Email(required=True)
    password = fields.Str(required=True)
