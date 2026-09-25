"""
Esquemas de validación — módulo auth.

Conforme a OWASP Top 10 (DOC4 CIB-2402):
  A03 — Inyección    : marshmallow valida y tipifica antes de tocar la BD
  A04 — Diseño Inseg.: validación en la frontera del sistema (input externo)
  A07 — Autenticación: longitud mínima de contraseña, email bien formado
"""
from marshmallow import Schema, ValidationError, fields, validate, validates

# Tope máximo de contraseña — antes no existía ninguno (`validate.Length(min=8)`
# sin `max`). No es por el mito de "bcrypt trunca a 72 bytes" (este proyecto
# usa `scrypt` vía Werkzeug, que no tiene ese límite — verificado: hashea
# 1,000,000 de caracteres en <0.1s sin truncar nada). Es para cerrar un vector
# de abuso más simple: sin tope, cualquiera puede mandar una "contraseña" de
# varios MB en cada intento de login/registro y el servidor la hashea entera
# cada vez — barato por request, pero gratis para quien ataca y no para quien
# lo sirve. 128 es holgado (NIST SP 800-63B solo pide soportar *al menos* 64)
# y no estorba a nadie con una passphrase larga de verdad.
PASSWORD_MAX = 128

# Tope de correo — mismo espíritu que PASSWORD_MAX: sin límite, `fields.Email`
# igual intenta parsear/validar formato sobre lo que sea que llegue antes de
# fallar, así que un correo de sobra largo era trabajo gratis para quien
# ataca. 254 es el máximo real de un email (RFC 5321) y coincide con
# `Usuario.email` (String(254), auth/models.py) — sin este tope, un correo
# más largo pasaba la validación de formato y recién reventaba como error
# 500 de Postgres al insertar.
EMAIL_MAX = 254


class RegisterSchema(Schema):
    email = fields.Email(
        required=True,
        validate=validate.Length(max=EMAIL_MAX),
        error_messages={"required": "El email es requerido", "invalid": "Email inválido"},
    )
    # Opcional: el formulario de registro del frontend (RegistroPage.jsx) no
    # pide username, solo nombre/correo/contraseña — se autogenera del
    # correo si no llega (ver register() en routes.py). Sigue aceptándose
    # explícito para quien use la API directo (o un futuro formulario que sí
    # lo pida).
    username = fields.Str(validate=validate.Length(min=3, max=150))
    nombre = fields.Str(
        required=True,
        validate=validate.Length(min=1, max=150),
        error_messages={"required": "El nombre es requerido"},
    )
    # Opcionales, igual que en PerfilUpdateSchema — no todo el mundo tiene
    # los dos apellidos, y el registro no debe bloquearse por eso.
    apellido_paterno = fields.Str(validate=validate.Length(max=100), allow_none=True)
    apellido_materno = fields.Str(validate=validate.Length(max=100), allow_none=True)
    password = fields.Str(
        required=True,
        validate=validate.Length(min=8, max=PASSWORD_MAX),
        error_messages={"required": "La contraseña es requerida"},
    )
    # Consentimiento del aviso de datos. Requerido Y con `validate.Equal(True)`:
    # mandar `false` no vale, tiene que ser un sí explícito.
    #
    # Vive AQUÍ, en el servidor, y no solo en la casilla del formulario. La
    # comprobación del navegador (RegistroPage.jsx) sigue estando —da el aviso
    # al instante, sin viaje— pero era la única, así que quien llamara a
    # POST /api/auth/register directo se registraba sin pasar por ella: el
    # servidor ni sabía que la casilla existía.
    acepta_datos = fields.Bool(
        required=True,
        validate=validate.Equal(True, error="Hay que aceptar el uso de tus datos para crear una cuenta"),
        error_messages={"required": "Hay que aceptar el uso de tus datos para crear una cuenta"},
    )

    @validates("username")
    def username_alfanumerico(self, value: str) -> None:
        if not value.replace("_", "").replace("-", "").isalnum():
            raise ValidationError(
                "El username solo puede contener letras, números, guiones y guiones bajos"
            )


class AdminAltaUsuarioSchema(RegisterSchema):
    """POST /api/auth/admin/usuarios — alta de usuario CON rol explícito,
    para admin y técnico (ver investigador_required en routes.py; un
    técnico no puede asignar 'admin', ese chequeo vive en la vista, no
    aquí). Reutiliza las mismas reglas de nombre/email/password de
    RegisterSchema; `rol` es lo único que agrega, porque el registro
    público (RegisterSchema solo) nunca lo pide — ahí el rol siempre es
    'agricultor', fijo en el servidor."""

    class Meta:
        # `acepta_datos` se HEREDA de RegisterSchema como requerido, y aquí no
        # tiene sentido: nadie puede consentir en nombre de otro. Un admin que
        # da de alta a alguien no puede marcar esa casilla por él, así que la
        # cuenta nace con `consentimiento_en = NULL` — "no consta", que es la
        # verdad, en vez de un consentimiento fabricado por un tercero.
        exclude = ("acepta_datos",)

    rol = fields.Str(
        required=True,
        validate=validate.Length(min=1, max=50),
        error_messages={"required": "El rol es requerido"},
    )


class AdminEditarUsuarioSchema(Schema):
    """PATCH /api/auth/admin/usuarios/<id> — edición de OTRO usuario desde el
    panel de administración. Todos los campos son opcionales: se actualiza solo
    lo que llega.

    Qué se puede tocar y qué no, y por qué:

      · `nombre` / `apellido_*` — aquí SÍ, a diferencia de Mi Perfil
        (PerfilUpdateSchema los rechaza a propósito). El motivo no es de
        seguridad sino de quién corrige a quién: tú no te renombras solo, pero
        quien administra el padrón sí necesita arreglar un nombre mal capturado.
      · `email` — identidad de acceso. Se comprueba que no lo tenga otro (409).
      · `rol` — la razón de ser de esta pantalla. Que un técnico no pueda
        asignar 'admin' se valida en la VISTA, igual que en el alta: marshmallow
        no sabe quién está pidiendo.
      · `activo` — NO está aquí. Ya tiene su propio endpoint
        (PATCH .../activo), que además deja su propia entrada de auditoría con
        la acción ADMIN_TOGGLE_ACTIVO. Duplicarlo daría dos caminos para lo
        mismo y dos formas distintas de quedar registrado.
      · `password` — tampoco. Reponer la contraseña de otra persona es un flujo
        aparte, con su propio aviso al interesado; colarlo como un campo más de
        un formulario de edición es justo como se filtran las cuentas.

    Los máximos espejan las columnas reales de `Usuario` (auth/models.py):
    nombre es String(150), los apellidos String(100)."""
    nombre = fields.Str(validate=validate.Length(min=1, max=150))
    apellido_paterno = fields.Str(validate=validate.Length(max=100), allow_none=True)
    apellido_materno = fields.Str(validate=validate.Length(max=100), allow_none=True)
    email = fields.Email(validate=validate.Length(max=EMAIL_MAX), error_messages={"invalid": "Email inválido"})
    telefono = fields.Str(validate=validate.Length(max=20), allow_none=True)
    organizacion = fields.Str(validate=validate.Length(max=200), allow_none=True)
    rol = fields.Str(validate=validate.Length(min=1, max=50))


class LoginSchema(Schema):
    # Correo O username, no específicamente uno de los dos — por eso no es
    # `fields.Email` (rechazaría cualquier username que no tenga forma de
    # correo). El límite de longitud es el más grande de los dos que puede
    # llegar aquí (email: 254 por RFC 5321; username: 150, columna real de
    # `Usuario`) — mismo espíritu que EMAIL_MAX/PASSWORD_MAX: sin tope,
    # trabajo gratis para quien ataca.
    identificador = fields.Str(
        required=True,
        validate=validate.Length(max=EMAIL_MAX),
        error_messages={"required": "El correo o usuario es requerido"},
    )
    password = fields.Str(required=True, validate=validate.Length(max=PASSWORD_MAX))
    # "Mantener sesión iniciada" — controla cuánto dura el refresh token
    # (ver login() en routes.py). `load_default=True`: mismo comportamiento
    # de siempre (90 días, JWT_REFRESH_TOKEN_EXPIRES) si el cliente no manda
    # el campo — no rompe nada de lo que ya llamaba a /login sin él.
    recordar = fields.Bool(load_default=True)


class CambiarPasswordSchema(Schema):
    """POST /api/auth/password — cambio de contraseña desde Mi Perfil."""
    actual = fields.Str(
        required=True,
        error_messages={"required": "La contraseña actual es requerida"},
    )
    nueva = fields.Str(
        required=True,
        validate=validate.Length(min=8, max=PASSWORD_MAX),
        error_messages={"required": "La nueva contraseña es requerida"},
    )


class UbicacionSchema(Schema):
    lat = fields.Float(required=True, validate=validate.Range(min=-90, max=90))
    lng = fields.Float(required=True, validate=validate.Range(min=-180, max=180))


class PerfilUpdateSchema(Schema):
    """PATCH /api/auth/me — todos los campos opcionales, se actualiza solo lo
    que llega. Las longitudes máximas espejan las columnas reales de
    `Usuario` (auth/models.py) para que un valor demasiado largo falle aquí,
    con un mensaje claro, en vez de reventar como error 500 de Postgres.

    A propósito NO tiene `nombre`/`apellido_paterno`/`apellido_materno`: el
    nombre de la persona es de SOLO LECTURA en Mi Perfil (ver
    actualizar_perfil() en routes.py) — mandarlos aquí lo rechaza marshmallow
    solo, como campos desconocidos. `username` sí se puede editar (pide
    contraseña, ver la ruta)."""
    username = fields.Str(validate=validate.Length(min=3, max=150))
    email = fields.Email(validate=validate.Length(max=EMAIL_MAX), error_messages={"invalid": "Email inválido"})
    telefono = fields.Str(validate=validate.Length(max=20), allow_none=True)
    organizacion = fields.Str(validate=validate.Length(max=200), allow_none=True)
    municipio = fields.Str(validate=validate.Length(max=150), allow_none=True)
    incluir_detalle_calculo = fields.Bool()
    # Compartir la ubicación: el punto real ({lat, lng}) —el servidor saca de
    # ahí el municipio y marca la decisión como 'aceptada'— o solo la
    # decisión ('rechazada': el mapa no vuelve a preguntar).
    ubicacion = fields.Nested(UbicacionSchema)
    ubicacion_decision = fields.Str(validate=validate.OneOf(["aceptada", "rechazada"]))
    # Hace falta cuando `username` o `email` cambian — confirmación de
    # identidad para un dato sensible, no para el resto del perfil. Se
    # valida "presente y correcta" a mano en la ruta, no aquí: marshmallow
    # no sabe si esos campos de verdad cambiaron respecto al actual.
    password = fields.Str(validate=validate.Length(max=PASSWORD_MAX))

    @validates("username")
    def username_alfanumerico(self, value: str) -> None:
        if not value.replace("_", "").replace("-", "").isalnum():
            raise ValidationError(
                "El username solo puede contener letras, números, guiones y guiones bajos"
            )
