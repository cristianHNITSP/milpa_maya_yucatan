from datetime import datetime, timezone

from app import db


class Reporte(db.Model):
    __tablename__ = "reporte"
    __table_args__ = (
        db.CheckConstraint(
            "tipo IN ('propuesta','tecnico','resumen')",
            name="ck_reporte_tipo",
        ),
        db.Index("ix_reporte_proyecto_id", "proyecto_id"),
        db.Index("ix_reporte_usuario_id", "usuario_id"),
        db.Index("ix_reporte_tipo", "tipo"),
        {"schema": "reportes"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    # ── Puede quedarse HUÉRFANO, y está bien ────────────────────────────
    #
    # Era `NOT NULL` con `ON DELETE NO ACTION`, así que un documento generado
    # impedía borrar su proyecto: había que borrar el documento primero. Eso
    # es tenerlo al revés. El documento es lo que el agricultor SE LLEVÓ —lo
    # imprimió, se lo enseñó a alguien, lo guardó— y el proyecto es el cálculo
    # que lo produjo. Obligar a destruir el papel para poder tirar el borrador
    # no protege nada.
    #
    # Con `SET NULL` el proyecto se borra y el documento sobrevive con su
    # archivo, su fecha y su título. Lo único que pierde es de dónde salió, y
    # eso tiene consecuencia visible: no se puede volver a generar (no hay con
    # qué), y la pantalla lo dice en vez de ofrecer un botón que fallaría.
    proyecto_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_dimensionamiento.id",
                      ondelete="SET NULL"),
        nullable=True,
    )
    usuario_id = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id"), nullable=False
    )
    tipo = db.Column(db.String(30), nullable=False)
    # De qué escenario es ESTE documento ('neutro' | 'estudio' | ...) —
    # nullable porque solo aplica a `tipo='propuesta'`; 'tecnico'/'resumen'
    # no son de un escenario en particular y se quedan en `None`. Con dos
    # escenarios pudiendo coexistir vivos para el mismo `proyecto_id`
    # (`ProyectoDimensionamiento.escenarios_calculados`), hacía falta poder
    # distinguir CUÁL de los dos documentos es cuál sin abrir el PDF.
    escenario = db.Column(db.String(20), nullable=True)
    # Paleta de la app con la que salió el documento (default | selva | deep);
    # NULL = la de siempre (default). Ver `generador._PALETAS`.
    paleta = db.Column(db.String(20), nullable=True)
    # NULL = documento COMBINADO (todas las zonas, el que se genera por
    # omisión). Con un número, es el documento de ESA zona sola — la
    # opción de "separar" que pidió el usuario. `SET NULL` y no CASCADE:
    # el PDF ya generado sigue siendo un documento válido aunque la zona
    # que lo originó se borre después.
    proyecto_zona_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_zona.id", ondelete="SET NULL"),
        nullable=True,
    )
    titulo = db.Column(db.String(200), nullable=True)
    # Nullable: un documento GENERÁNDOSE todavía no tiene archivo. Era
    # obligatorio cuando la fila solo nacía al terminar.
    archivo_url = db.Column(db.String(500), nullable=True)
    # generando | listo | error. La fila se crea al ENCOLAR, así que un
    # documento en curso se ve desde cualquier dispositivo y uno que falla
    # deja rastro en vez de silencio.
    estado = db.Column(db.String(20), nullable=False, default="generando",
                       server_default="listo")
    # El porqué del fallo. No se le enseña crudo al agricultor —no le sirve
    # un traceback— pero sin esto, quien da soporte tiene que ir a los
    # registros del worker.
    error_mensaje = db.Column(db.String(500), nullable=True)
    # Por dónde va, mientras se genera. 0-100.
    #
    # `paso` además del número porque un 40% no dice nada y "calculando la
    # hidráulica" sí: el porcentaje es para la barra, el paso para la
    # persona que espera. Una espera que se entiende se siente más corta
    # que una que solo gira.
    progreso = db.Column(db.SmallInteger, nullable=False, default=0,
                         server_default="0")
    paso = db.Column(db.String(80), nullable=True)
    tamano_bytes = db.Column(db.Integer, nullable=True)
    # Cuándo QUEDÓ LISTO, que no es cuándo se pidió (`created_at`). Entre
    # una cosa y la otra hay medio minuto de cálculo, y en la lista de
    # avisos lo que se busca es "el de esta tarde", no el de cuándo le di
    # al botón. Nulo mientras se genera y en los que fallaron.
    generado_en = db.Column(db.DateTime(timezone=True), nullable=True)
    hash_archivo = db.Column(db.String(64), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    # ── Cuándo lo vio su dueño ──────────────────────────────────────────────
    # `NULL` = todavía no lo ha visto. Es lo que cuenta la campana.
    #
    # Vive AQUÍ y no en el navegador. La primera versión guardaba los avisos en
    # `localStorage`, y estaba mal por tres motivos que se ven en cuanto se usa:
    #   · Crece sin control y hay que inventarle un tope arbitrario.
    #   · Un reporte terminado con la app cerrada no dejaba aviso: el evento del
    #     socket es efímero y no había quien lo recogiera. Al volver a entrar, la
    #     propuesta estaba lista y nadie te lo decía.
    #   · La marca no viajaba: leído en el teléfono seguía sin leer en el
    #     ordenador, y borrar los datos del navegador lo resucitaba todo.
    #
    # En la base, "sin leer" es una consulta y no un estado que haya que
    # sincronizar. El socket pasa a ser solo una comodidad —avisa en el momento
    # en vez de al siguiente refresco— y si no está, no se pierde nada.
    leido_en = db.Column(db.DateTime(timezone=True), nullable=True)

    # Baja reversible, como el resto del sistema. El archivo en disco NO se
    # borra al dar de baja: si se restaura, el documento tiene que seguir
    # descargándose. Solo el borrado definitivo toca el disco.
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    proyecto = db.relationship("ProyectoDimensionamiento", back_populates="reportes")
    zona = db.relationship("ProyectoZona")
    usuario = db.relationship("Usuario")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "proyecto_id": self.proyecto_id,
            "usuario_id": self.usuario_id,
            # Booleano y no la marca de tiempo: al cliente le importa si ya lo
            # vio, no cuándo. La fecha se queda en la base por si algún día hace
            # falta para auditoría.
            "leido": self.leido_en is not None,
            "tipo": self.tipo,
            "escenario": self.escenario,
            # None = combinado (todas las zonas). Ver la columna.
            "proyecto_zona_id": self.proyecto_zona_id,
            # El NÚMERO de la zona, que es lo que el usuario reconoce. Sin
            # esto, los documentos por zona de una parcela salían en la lista
            # como "v2", "v3", "v4" del mismo título: ni decían de qué zona
            # eran ni que no eran versiones una de otra.
            "zona_numero": self.zona.numero if self.zona is not None else None,
            "titulo": self.titulo,
            "archivo_url": self.archivo_url,
            "estado": self.estado,
            "progreso": self.progreso,
            "paso": self.paso,
            "error_mensaje": self.error_mensaje,
            "tamano_bytes": self.tamano_bytes,
            "created_at": self.created_at.isoformat(),
            "generado_en": (self.generado_en.isoformat()
                            if self.generado_en else None),
            # De qué parcela es este documento. Sin esto el aviso decía
            # "Tu propuesta está lista" y ya: con varias parcelas no había
            # forma de saber de cuál, ni desde la campana ni desde la
            # lista de reportes.
            "parcela_id": (self.proyecto.parcela_id
                           if self.proyecto else None),
            "parcela_nombre": (
                self.proyecto.parcela.nombre
                if self.proyecto and self.proyecto.parcela else None),
            "deleted_at": self.deleted_at.isoformat() if self.deleted_at else None,
            # De qué proyecto sale este documento, y en qué estado está.
            # Mandar el proyecto a la papelera NO se lleva sus reportes
            # (siguen siendo lo que el agricultor se llevó), pero sin esto
            # la pantalla no tenía forma de decir "no se puede regenerar,
            # su proyecto está en la papelera" — parecía un documento
            # normal hasta que se intentaba.
            #
            # Tres estados posibles, y solo dos se pueden distinguir:
            # `None` cuando `proyecto_id` es NULL —nunca tuvo proyecto, O
            # su proyecto se PURGÓ (`ondelete="SET NULL"`, arriba): la
            # base no guarda cuál de los dos pasó, y no hay nada que
            # inventar aquí. `'vivo'`/`'papelera'` cuando sí hay proyecto.
            "proyecto_estado": (
                None if self.proyecto is None
                else "papelera" if self.proyecto.deleted_at is not None
                else "vivo"
            ),
        }

    def __repr__(self):
        return f"<Reporte {self.id} {self.tipo}>"
