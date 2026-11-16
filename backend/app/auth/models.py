import uuid as _uuid
from datetime import datetime, timezone

from geoalchemy2 import Geometry
from sqlalchemy.dialects.postgresql import INET, UUID

from app import db


class Rol(db.Model):
    __tablename__ = "rol"
    __table_args__ = (
        db.CheckConstraint("nivel BETWEEN 0 AND 100", name="ck_rol_nivel"),
        db.Index("ix_rol_nivel", "nivel"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(50), unique=True, nullable=False)
    nombre = db.Column(db.String(100), nullable=False)
    descripcion = db.Column(db.Text, nullable=True)
    nivel = db.Column(db.SmallInteger, nullable=False, default=0)
    es_sistema = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    permisos = db.relationship("Permiso", secondary="rol_permiso", backref="roles", lazy="dynamic")
    asignaciones = db.relationship("UsuarioRol", back_populates="rol")

    def __repr__(self):
        return f"<Rol {self.clave}>"


class Permiso(db.Model):
    __tablename__ = "permiso"
    __table_args__ = (db.Index("ix_permiso_modulo", "modulo"),)

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    clave = db.Column(db.String(100), unique=True, nullable=False)
    nombre = db.Column(db.String(150), nullable=False)
    modulo = db.Column(db.String(50), nullable=False)
    descripcion = db.Column(db.Text, nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    def __repr__(self):
        return f"<Permiso {self.clave}>"


class RolPermiso(db.Model):
    __tablename__ = "rol_permiso"
    __table_args__ = (
        db.UniqueConstraint("rol_id", "permiso_id", name="uq_rol_permiso"),
        db.Index("ix_rol_permiso_rol_id", "rol_id"),
        db.Index("ix_rol_permiso_permiso_id", "permiso_id"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    rol_id = db.Column(db.Integer, db.ForeignKey("rol.id", ondelete="CASCADE"), nullable=False)
    permiso_id = db.Column(db.Integer, db.ForeignKey("permiso.id", ondelete="CASCADE"), nullable=False)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class Usuario(db.Model):
    __tablename__ = "usuario"
    __table_args__ = (
        db.Index("ix_usuario_activo", "activo"),
        db.Index("ix_usuario_deleted_at", "deleted_at"),
        db.Index("ix_usuario_pais_id", "pais_id"),
        db.Index("ix_usuario_estado_id", "estado_id"),
        db.Index("ix_usuario_municipio_id", "municipio_id"),
        db.Index("ix_usuario_ubicacion", "ubicacion", postgresql_using="gist"),
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    uuid = db.Column(
        UUID(as_uuid=True), unique=True, nullable=False, default=_uuid.uuid4
    )
    username = db.Column(db.String(150), unique=True, nullable=False)
    email = db.Column(db.String(254), unique=True, nullable=False)
    email_verificado = db.Column(db.Boolean, nullable=False, default=False)
    password_hash = db.Column(db.String(255), nullable=False)

    # Setter de conveniencia — ADITIVO, no reemplaza a hash_password()/
    # verify_password() (auth/utils.py), que siguen siendo lo que usan
    # register()/login()/cambiar_password()/crear_usuario_admin() en
    # routes.py, sin cambios. Pensado para UsuarioAdminView
    # (admin_panel.py): el formulario genérico de Flask-Admin no sabía
    # que `password_hash` necesita pasar por hash_password() antes de
    # guardarse — con esto, `usuario.password = "algo"` hashea solo,
    # una vez, sobre el texto plano que le llegue. Solo-escritura a
    # propósito (el getter revienta) para que nadie intente leer una
    # contraseña "de vuelta" de aquí — no existe, nunca se guarda plana.
    @property
    def password(self):
        raise AttributeError("password no es legible, solo escribible. Usa verify_password() contra password_hash")

    @password.setter
    def password(self, valor: str):
        # Import local: mismo motivo que get_claims_usuario en
        # auth/utils.py (utils ← app ← routes ← utils, circular si fuera
        # a nivel de módulo).
        from app.auth.utils import hash_password
        self.password_hash = hash_password(valor)

    nombre = db.Column(db.String(150), nullable=True)
    apellido_paterno = db.Column(db.String(100), nullable=True)
    apellido_materno = db.Column(db.String(100), nullable=True)
    telefono = db.Column(db.String(20), nullable=True)
    organizacion = db.Column(db.String(200), nullable=True)

    # Consentimiento del aviso de datos, aceptado al registrarse.
    #
    # Dos columnas y no un booleano: `true` no dice desde cuándo ni a qué texto
    # se dijo que sí, y el aviso cambia con el tiempo. Anulables porque las
    # cuentas anteriores a esto —y las que crea un admin desde el panel, que no
    # pasan por el formulario público— no tienen consentimiento: NULL significa
    # "no consta", que es la verdad. Ver la migración f3a7c21b8d40.
    consentimiento_en = db.Column(db.DateTime(timezone=True), nullable=True)
    consentimiento_version = db.Column(db.String(20), nullable=True)
    pais_id = db.Column(
        db.Integer, db.ForeignKey("gis.pais.id"), nullable=False, default=1
    )
    estado_id = db.Column(
        db.Integer, db.ForeignKey("gis.estado.id"), nullable=True
    )
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id"), nullable=True
    )
    ubicacion = db.Column(Geometry(geometry_type="POINT", srid=4326), nullable=True)
    # La decisión sobre compartir la ubicación ('aceptada'/'rechazada'; NULL =
    # aún no se le preguntó) y cuándo se guardó el punto. Ver la migración
    # b3e7a1c9d052.
    ubicacion_decision = db.Column(db.String(16), nullable=True)
    ubicacion_actualizada_en = db.Column(db.DateTime(timezone=True), nullable=True)
    avatar_url = db.Column(db.String(500), nullable=True)

    # ── Dimensionar sin cuenta ──────────────────────────────────────────
    #
    # Un invitado es un usuario de verdad, con su fila y su rol. No es un
    # caso especial que haya que recordar en cada consulta: las parcelas,
    # los proyectos, la auditoría y las estadísticas lo cuentan solos,
    # exactamente igual que a cualquiera. Lo que cambia es lo que PUEDE
    # hacer, y eso ya lo decide el nivel del rol.
    es_invitado = db.Column(db.Boolean, nullable=False, default=False,
                            server_default=db.text("false"))
    # El almacenamiento es temporal. Sin fecha, cada persona que abre la
    # aplicación y traza un cuadro deja una fila para siempre.
    invitado_expira_en = db.Column(db.DateTime(timezone=True), nullable=True)
    # Cuándo dejó de ser invitado. Al registrarse esta MISMA fila se
    # convierte en la cuenta: no se copia el trabajo a una nueva. Copiar
    # obligaría a mover parcelas, proyectos, reportes y auditoría, y lo que
    # se quedara atrás sería trabajo perdido del agricultor.
    adjudicado_en = db.Column(db.DateTime(timezone=True), nullable=True)
    idioma = db.Column(db.String(10), nullable=False, default="es-MX")
    zona_horaria = db.Column(db.String(50), nullable=False, default="America/Merida")
    # Preferencia para el checkbox "Incluir el detalle del cálculo" del
    # modal de la parcela (MecateDetalleModal.jsx) — si el documento que
    # se genera al guardar una propuesta lleva el anexo con cada fórmula
    # (tipo "tecnico" en reportes.reporte) o no (tipo "propuesta", el
    # default). Vive en la BASE, no en el navegador: es del USUARIO, no
    # del dispositivo — se pidió explícito que sea persistente entre
    # proyectos futuros, no una casilla que se olvida al cambiar de
    # equipo. Antes de esto era un `useState(false)` suelto en
    # MiResumenPage.jsx, sin guardarse en ningún lado y en el lugar
    # equivocado (esa pantalla es para REGENERAR el documento de un
    # proyecto ya guardado, no para elegir el tipo al guardar por
    # primera vez).
    incluir_detalle_calculo = db.Column(
        db.Boolean, nullable=False, default=False, server_default=db.text("false"))
    activo = db.Column(db.Boolean, nullable=False, default=True)
    bloqueado_hasta = db.Column(db.DateTime(timezone=True), nullable=True)
    intentos_fallidos = db.Column(db.SmallInteger, nullable=False, default=0, server_default="0")
    ultimo_login = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    pais = db.relationship("Pais", foreign_keys=[pais_id])
    estado = db.relationship("Estado", foreign_keys=[estado_id])
    municipio = db.relationship("Municipio", foreign_keys=[municipio_id])
    roles = db.relationship("UsuarioRol", foreign_keys="UsuarioRol.usuario_id", back_populates="usuario")
    sesiones = db.relationship("Sesion", back_populates="usuario")

    def _ubicacion_lnglat(self):
        """[lng, lat] de `ubicacion`, o `None`."""
        if self.ubicacion is None:
            return None
        from geoalchemy2.shape import to_shape

        punto = to_shape(self.ubicacion)
        return [round(punto.x, 6), round(punto.y, 6)]

    def _municipio_centro(self):
        """[lng, lat] del municipio del perfil, o `None`.

        Se lee del `centroide` que ya trae la tabla de municipios. No es el
        centro exacto de la mancha urbana —es el centroide del polígono— pero
        para abrir el mapa cerca de casa sobra: la diferencia son unos
        kilómetros sobre un municipio, no sobre un estado.
        """
        muni = self.municipio
        if muni is None or muni.centroide is None:
            return None
        try:
            from geoalchemy2.shape import to_shape
            punto = to_shape(muni.centroide)
            return [float(punto.x), float(punto.y)]
        except Exception:  # noqa: BLE001
            # Un centroide ilegible no puede tumbar el perfil entero: el mapa
            # se abre en el estado, que es lo que hacía siempre.
            return None

    def to_dict(self) -> dict:
        # Determinar rol y nivel actual para la UI
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        
        # Obtenemos el rol de mayor nivel que esté vigente
        rol_info = {"rol": "sin_rol", "nivel": 0}
        if self.roles:
            vigentes = [
                ur for ur in self.roles 
                if ur.valido_desde <= now and (ur.valido_hasta is None or ur.valido_hasta >= now)
            ]
            if vigentes:
                mejor = max(vigentes, key=lambda a: a.rol.nivel)
                rol_info = {"rol": mejor.rol.clave, "nivel": mejor.rol.nivel}

        return {
            "id": self.id,
            "uuid": str(self.uuid),
            "username": self.username,
            "email": self.email,
            "email_verificado": self.email_verificado,
            "nombre": self.nombre,
            "apellido_paterno": self.apellido_paterno,
            "apellido_materno": self.apellido_materno,
            "telefono": self.telefono,
            "organizacion": self.organizacion,
            "municipio_id": self.municipio_id,
            "municipio": self.municipio.nomgeo if self.municipio else None,
            # DÓNDE cae ese municipio, en [lng, lat].
            #
            # Sin esto el mapa no podía usar el municipio del perfil para
            # nada: sabía el nombre pero no el punto, así que abría sobre
            # Yucatán entero aunque el usuario tuviera su municipio puesto,
            # y había que buscar el terreno entre 106.
            "municipio_centro": self._municipio_centro(),
            # Dónde está la persona de verdad ([lng, lat]), si la compartió:
            # el mapa abre ahí en cualquiera de sus dispositivos.
            "ubicacion": self._ubicacion_lnglat(),
            "ubicacion_decision": self.ubicacion_decision,
            "ubicacion_actualizada_en": (
                self.ubicacion_actualizada_en.isoformat() if self.ubicacion_actualizada_en else None
            ),
            "avatar_url": self.avatar_url,
            "idioma": self.idioma,
            "zona_horaria": self.zona_horaria,
            "incluir_detalle_calculo": self.incluir_detalle_calculo,
            "rol": rol_info["rol"],
            "nivel": rol_info["nivel"],
            # Una sesión sin cuenta (POST /auth/invitado). El panel la
            # enseña como "Invitado" y solo la deja eliminar: no hay datos
            # que editar ni rol que asignar (reportado: "deja editar a
            # usuarios invitados… y dice que no tienen rol").
            "es_invitado": self.es_invitado,
            "activo": self.activo,
            "ultimo_login": self.ultimo_login.isoformat() if self.ultimo_login else None,
            "created_at": self.created_at.isoformat(),
            # La papelera del panel enseña desde cuándo está ahí.
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
            # `None` significa "no consta", no "no aceptó" — ver las columnas.
            "consentimiento_en": self.consentimiento_en.isoformat() if self.consentimiento_en else None,
            "consentimiento_version": self.consentimiento_version,
        }

    def __repr__(self):
        return f"<Usuario {self.username}>"


class UsuarioRol(db.Model):
    __tablename__ = "usuario_rol"
    __table_args__ = (
        db.UniqueConstraint(
            "usuario_id", "rol_id", "estado_id", "municipio_id",
            name="uq_usuario_rol_ambito",
        ),
        db.Index("ix_usuario_rol_usuario_id", "usuario_id"),
        db.Index("ix_usuario_rol_rol_id", "rol_id"),
        db.Index("ix_usuario_rol_estado_id", "estado_id"),
        db.Index("ix_usuario_rol_municipio_id", "municipio_id"),
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    usuario_id = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id", ondelete="CASCADE"), nullable=False
    )
    rol_id = db.Column(
        db.Integer, db.ForeignKey("rol.id", ondelete="CASCADE"), nullable=False
    )
    estado_id = db.Column(
        db.Integer, db.ForeignKey("gis.estado.id", ondelete="SET NULL"), nullable=True
    )
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id", ondelete="SET NULL"), nullable=True
    )
    asignado_por = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id", ondelete="SET NULL"), nullable=True
    )
    valido_desde = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    valido_hasta = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    usuario = db.relationship("Usuario", foreign_keys=[usuario_id], back_populates="roles")
    rol = db.relationship("Rol", back_populates="asignaciones")
    estado = db.relationship("Estado", foreign_keys=[estado_id])
    municipio = db.relationship("Municipio", foreign_keys=[municipio_id])


class Sesion(db.Model):
    __tablename__ = "sesion"
    __table_args__ = (
        db.Index("ix_sesion_usuario_id", "usuario_id"),
        db.Index("ix_sesion_expira_en", "expira_en"),
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    usuario_id = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id", ondelete="CASCADE"), nullable=False
    )
    refresh_token_hash = db.Column(db.String(255), unique=True, nullable=False)
    ip_origen = db.Column(INET, nullable=True)
    user_agent = db.Column(db.Text, nullable=True)
    expira_en = db.Column(db.DateTime(timezone=True), nullable=False)
    revocada = db.Column(db.Boolean, nullable=False, default=False)
    # "Mantener sesión iniciada" del login que la creó — se guarda para que
    # /refresh sepa cuánto volver a extenderla en CADA rotación (ver
    # routes.py::refresh()). Sin esto, la segunda renovación perdería el
    # "no recordar" y volvería a los 90 días de siempre.
    recordar = db.Column(db.Boolean, nullable=False, default=True, server_default="true")
    # ── Cuándo se usó por última vez ────────────────────────────────────────
    # Se actualiza cada vez que esta sesión renueva su token, que es el único
    # momento en que DEMUESTRA que sigue viva.
    #
    # Antes no existía y la lista de "sesiones activas" mostraba `created_at`
    # bajo la etiqueta "último acceso": una sesión creada hace diez minutos y
    # abandonada al segundo siguiente seguía diciendo "hace 10 minutos" durante
    # los 90 días que dura su refresh token. No había forma de distinguir una
    # sesión en uso de una muerta, que es justo lo que esa pantalla existe para
    # decir.
    ultimo_uso = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    usuario = db.relationship("Usuario", back_populates="sesiones")

    def __repr__(self):
        return f"<Sesion usuario={self.usuario_id} expira={self.expira_en}>"


class TokenBlocklist(db.Model):
    """Lista de revocación de access tokens JWT.

    Cuando un usuario hace logout, su `jti` (JWT ID) se inserta aquí; el
    callback ``token_in_blocklist_loader`` lo consulta en cada request y
    rechaza tokens revocados aunque la firma siga siendo válida.

    Una tarea Celery (``app.tasks.purgar_token_blocklist``) limpia entradas
    cuyo ``expira_en`` ya pasó, evitando que la tabla crezca sin control.
    """

    __tablename__ = "token_blocklist"
    __table_args__ = (
        db.Index("ix_token_blocklist_jti", "jti", unique=True),
        db.Index("ix_token_blocklist_expira_en", "expira_en"),
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    jti = db.Column(db.String(36), nullable=False, unique=True)
    usuario_id = db.Column(db.BigInteger, nullable=True)
    expira_en = db.Column(db.DateTime(timezone=True), nullable=False)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class Usuario2FA(db.Model):
    """El doble factor TOTP de un usuario (app/auth/doble_factor.py).

    El secreto va CIFRADO. `activo` es falso mientras se está dando de alta (secreto generado, código aún no
    confirmado): solo cuando la persona demuestra que su app genera el código correcto se activa. `ultimo_paso`
    es el último paso de 30 s aceptado, para que un mismo código no sirva dos veces."""

    __tablename__ = "usuario_2fa"

    usuario_id = db.Column(db.BigInteger, db.ForeignKey("usuario.id", ondelete="CASCADE"), primary_key=True)
    secreto_cifrado = db.Column(db.Text, nullable=False)
    activo = db.Column(db.Boolean, nullable=False, default=False)
    ultimo_paso = db.Column(db.BigInteger, nullable=True)
    activado_en = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class CodigoRecuperacion(db.Model):
    """Un código de recuperación de un solo uso. Solo se guarda su hash: no se puede volver a mostrar."""

    __tablename__ = "codigo_recuperacion"
    __table_args__ = (db.Index("ix_codigo_recuperacion_usuario", "usuario_id"),
                      db.Index("ix_codigo_recuperacion_hash", "codigo_hash"))

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    usuario_id = db.Column(db.BigInteger, db.ForeignKey("usuario.id", ondelete="CASCADE"), nullable=False)
    codigo_hash = db.Column(db.String(64), nullable=False)
    usado_en = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
