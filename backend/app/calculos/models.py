import uuid as _uuid
from datetime import datetime, timezone

from sqlalchemy.dialects.postgresql import JSONB, UUID

from app import db
from app.calculos.modelos_parametro import VERSION_CAPACIDADES_ACTUAL


# ─────────────────────────────────────────────────────────────
# calculos.proyecto_dimensionamiento
# ─────────────────────────────────────────────────────────────

def escenarios_ligeros(escenarios: dict | None) -> dict | None:
    """Las cuatro cifras de cada escenario que enseñan las listas (costo,
    kWp, agua, carga), con las MISMAS claves que el resultado del motor.

    Las listas mandaban el resultado entero —trazado, catálogo con tiendas,
    desglose mensual— de cada escenario de cada parcela: cientos de kB por
    fila para pintar cuatro números. El detalle se pide por zona, cuando se
    abre (GET /api/calculos/proyectos/<id>/zonas/<n>)."""
    if not isinstance(escenarios, dict):
        return None
    salida = {}
    for clave, r in escenarios.items():
        if not isinstance(r, dict):
            continue
        ing = r.get("ingenieria") or {}
        hid = r.get("hidraulica") or {}
        prop = r.get("propuesta") or {}
        costo = prop.get("costo_estimado") or {}
        salida[clave] = {
            "ingenieria": {"potencia_fv_kwp": ing.get("potencia_fv_kwp"),
                           "demanda_max_m3_dia": ing.get("demanda_max_m3_dia")},
            "hidraulica": {"cdt_calculada_m": hid.get("cdt_calculada_m")},
            "propuesta": {"costo_total_mxn": prop.get("costo_total_mxn"),
                          "costo_estimado": {k: costo.get(k) for k in
                                             ("total_mxn", "rango_bajo_mxn", "rango_alto_mxn")}},
            "supuestos": {"escenario": (r.get("supuestos") or {}).get("escenario", clave)},
            **({"_agregado": True} if r.get("_agregado") else {}),
        }
    return salida


class ProyectoDimensionamiento(db.Model):
    __tablename__ = "proyecto_dimensionamiento"
    __table_args__ = (
        db.CheckConstraint(
            # `obsoleto` faltaba aquí y SÍ estaba en la base: lo pone
            # `gis/routes.py` al cambiar el trazo de una parcela. La
            # restricción de Postgres lo aceptaba y la del modelo no, así
            # que regenerar el esquema desde los modelos habría creado una
            # base que rechaza un estado que la aplicación escribe.
            "estado_proyecto IN ('borrador','calculado','aprobado',"
            "'instalado','obsoleto')",
            name="ck_proyecto_estado",
        ),
        db.Index("ix_proyecto_parcela_id", "parcela_id"),
        db.Index("ix_proyecto_usuario_id", "usuario_id"),
        db.Index("ix_proyecto_estado_proyecto", "estado_proyecto"),
        db.Index("ix_proyecto_deleted_at", "deleted_at"),
        {"schema": "calculos"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    uuid = db.Column(UUID(as_uuid=True), unique=True, nullable=False, default=_uuid.uuid4)
    parcela_id = db.Column(
        db.BigInteger, db.ForeignKey("parcelas.parcela.id"), nullable=False
    )
    usuario_id = db.Column(
        db.BigInteger, db.ForeignKey("usuario.id"), nullable=False
    )
    nombre_proyecto = db.Column(db.String(200), nullable=True)
    metodo_demanda = db.Column(db.String(50), nullable=False, default="referencia")
    area_ha = db.Column(db.Numeric(8, 4), nullable=True)
    deficit_m3_dia = db.Column(db.Numeric(8, 2), nullable=True)
    cdt_m = db.Column(db.Numeric(6, 2), nullable=True)
    perdidas_friccion_m = db.Column(db.Numeric(6, 2), nullable=True)
    potencia_hidraulica_w = db.Column(db.Numeric(8, 2), nullable=True)
    potencia_fv_kwp = db.Column(db.Numeric(6, 2), nullable=True)
    hsp_promedio = db.Column(db.Numeric(4, 2), nullable=True)
    # Mismo criterio que `hsp_promedio`: el promedio de los 12 meses del
    # cálculo, guardado para poder mostrarlo al reabrir la parcela sin
    # tener el desglose mensual completo en memoria (ver
    # `campos_de_resultado` en calculos/routes.py).
    precipitacion_mm_promedio = db.Column(db.Numeric(7, 2), nullable=True)
    # ── Aquí vivían `num_paneles`, `bomba_id`, `panel_id` y
    #    `controlador_id`: el equipo que el sistema elegía ──────────────
    #
    # Se borraron en la migración `sin_equipo_elegido`. SIMDES es una
    # plataforma pública y guardar "para esta parcela, ESTA bomba" es dejar
    # asentado que el Estado escogió la mercancía de un particular. Choca
    # con el artículo 134 constitucional.
    #
    # `num_paneles` se fue por otra razón, además de la misma: no existe un
    # número. Las piezas dependen de la potencia del módulo, así que la
    # cifra sólo tenía sentido junto a un panel elegido.
    #
    # Lo que hay en su lugar: `requisitos` (lo que el sistema tiene que
    # dar, que es lo único que el cálculo afirma) y la tabla
    # `proyecto_producto` (todo lo que cumple, sin jerarquía).
    requisitos = db.Column(JSONB, nullable=True)
    # Mediana por categoría, su dispersión y el rango. Ver
    # app/calculos/estimacion.py.
    costo_estimado = db.Column(JSONB, nullable=True)

    calibre_cable_awg = db.Column(db.SmallInteger, nullable=True)
    costo_total_mxn = db.Column(db.Numeric(12, 2), nullable=True)
    estado_proyecto = db.Column(db.String(20), nullable=False, default="borrador")
    # ── Con qué entradas se calculó esto ───────────────────────────────
    #
    # `por_zona.firma_de_instalacion(parcela)`: una huella POR CONTENIDO del
    # trazo, de cada pozo con su orientación y su tubería, del reparto de
    # mecates entre zonas, de los cultivos con su método, y de las columnas
    # de la parcela que entran al motor.
    #
    # Existe porque el proyecto no tenía forma de saber si seguía
    # correspondiendo a la parcela: solo cambiar el TRAZO lo marcaba
    # obsoleto (`gis/routes.py`), así que mover el pozo, girar el equipo,
    # redibujar la tubería, anexar o quitar una zona, repartir los mecates
    # o repintar los cultivos dejaban en pantalla la bomba, el CDT y el
    # costo VIEJOS presentados como vigentes — y con ellos "vigentes", los
    # paneles de entrada del detalle seguían bloqueados.
    #
    # Se compara al LEER (ver `gis/routes.py::listar_parcelas_trazadas` y
    # `to_dict` aquí abajo), igual que `desactualizado` con la versión del
    # motor: así no hay que invalidar a mano en cada endpoint que escriba,
    # ni migrar datos cuando cambie qué entra en la cuenta.
    #
    # `None` en los proyectos guardados ANTES de que esto existiera. Eso
    # NO cuenta como obsoleto: no se sabe, y borrar de la pantalla un
    # dimensionamiento bueno por no tener su huella sería peor que el
    # defecto que esto arregla. Se sella en el siguiente guardado.
    firma_entradas = db.Column(db.String(32), nullable=True)
    # Cuándo se calcularon las REGLAS de esta propuesta (parámetros y Kc). Se
    # compara al leer contra el último cambio de valor de la auditoría (ver
    # `calculos/cambios_reglas.py`): así su dueño sabe que puede estar
    # desactualizada cuando el equipo técnico mueve un número. NULL = no se sabe.
    reglas_en = db.Column(db.DateTime(timezone=True), nullable=True)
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
    # Cuándo su dueño vio el aviso de que la parcela quedó dimensionada.
    # NULL = sin ver. En la BASE y no en el navegador por lo mismo que
    # `reporte.leido_en`: un aviso que solo vive en el evento del socket
    # se pierde si la app estaba cerrada.
    visto_en = db.Column(db.DateTime(timezone=True), nullable=True)
    # El GeoJSON de dónde va cada emisor y cada pieza del equipo, tal como
    # salió del dimensionado que se guardó.
    #
    # Se PERSISTE en vez de recalcularse porque la vista previa de Mis
    # Parcelas lo necesita para cada tarjeta de la lista: rehacerlo al vuelo
    # sería correr el motor entero —balance, Darcy, selección— una vez por
    # parcela solo para dibujar. Y además sería MENTIRA: enseñaría un
    # trazado con los precios y el catálogo de hoy, no el del proyecto que
    # el agricultor guardó.
    trazado = db.Column(JSONB, nullable=True)
    # Con qué supuestos se calculó esto ('neutro' | 'estudio'). Un
    # dimensionamiento no es un número: es un número BAJO UNOS SUPUESTOS, y
    # sin decir cuáles el documento no se puede juzgar. Este SIEMPRE es
    # 'neutro' en la práctica (`guardar_proyecto` lo fuerza así — "guardar
    # la propuesta optimista por accidente costaría un margen que nadie
    # eligió a propósito"), porque es el escenario que cuentan las
    # estadísticas del panel: con exactamente un valor posible aquí, esas
    # sumas nunca cuentan la misma parcela dos veces.
    escenario = db.Column(db.String(20), nullable=True)
    # Lo hondo que está el agua, y de dónde salió ese número. Casi nunca se
    # mide: se interpola de los pozos de CONAGUA cercanos. Un dato y su
    # procedencia valen más que el dato solo — 4.45 m medidos y 4.45 m
    # interpolados llevan a la misma bomba pero no merecen la misma
    # confianza, y quien va a comprarla tiene que poder distinguirlo.
    profundidad_pozo_m = db.Column(db.Numeric(6, 2), nullable=True)
    origen_profundidad = db.Column(db.String(20), nullable=True)
    # Y de dónde salieron los METROS DE TUBERÍA, por lo mismo: 'marcado'
    # (del pozo puesto en el mapa), 'medido', 'supuesto' o 'respaldo' (los
    # 24 m fijos, que no son el terreno de nadie).
    #
    # Se guarda en vez de deducirse de la parcela al leerlo, porque la
    # parcela CAMBIA: si el agricultor marca su pozo después de calcular,
    # deducirlo haría que un documento regenerado de aquel proyecto dijera
    # "medido" sobre un cálculo hecho con el respaldo. El documento tiene
    # que decir con qué se calculó ese día.
    #
    # De esto depende que el PDF publique la lectura «sin bomba» (ver
    # `sin_bomba` en calculos/selector.py).
    origen_longitud_conduccion = db.Column(db.String(20), nullable=True)
    # Los escenarios que NO quedaron en las columnas de arriba (que son
    # siempre 'neutro'), completos — no un resumen. `{clave: dict}`, uno
    # por cada escenario extra que se pidió al guardar (hoy en la práctica
    # solo 'estudio', pero la forma no asume que sean exactamente dos: el
    # día que `ESCENARIOS` crezca, este mapa admite esa clave más sin
    # migración nueva). Cada valor es el dict ENTERO que devuelve
    # `dimensionar_proyecto()` para esa clave — con eso alcanza para armar
    # su propio PDF sin recalcular nada al pedirlo (ver
    # `tasks.py::_generar_reporte`).
    #
    # Reemplaza a un campo `comparacion` que llegó a existir con este
    # mismo propósito (un resumen del escenario alterno) pero nunca tuvo
    # un dato real adentro: `guardar_proyecto` leía `resultado.get(
    # "comparacion")`, y `dimensionar_proyecto()` —de donde sale
    # `resultado`— nunca calculó ni devolvió esa clave. Comprobado contra
    # los proyectos reales de la base: siempre `None`. No había nada que
    # migrar.

    # El resultado COMPLETO del motor por escenario:
    # `{"neutro": {...}, "estudio": {...}}`.
    #
    # Es la FUENTE de la memoria de cálculo (`calculos/memoria.py`): las
    # doce iteraciones mensuales y cada fórmula con sus valores
    # sustituidos, que ven el anexo del PDF y la pantalla de detalle.
    #
    # La memoria NO se guarda armada. Sería un derivado duplicado —una
    # copia esperando a divergir— y bastaría con corregir un texto para
    # que los proyectos viejos siguieran enseñando la versión antigua sin
    # que nada avisara. Lo que persiste es esto; la memoria se construye
    # al leer, con el código de hoy sobre los números de aquel día.
    #
    # Tiene que contener SIEMPRE el escenario del propio proyecto. Se
    # guardaba solo el alterno, y así cinco de once proyectos se quedaron
    # sin nada con lo que reconstruir su cálculo.
    escenarios_calculados = db.Column(JSONB, nullable=True)
    # Ver `modelos_parametro.VERSION_CAPACIDADES_ACTUAL`. Sella con qué
    # versión del motor se guardó ESTE proyecto — server_default=1 para que
    # todo lo que ya existía en la base, de antes de que este campo
    # existiera, quede automáticamente por debajo de la versión actual sin
    # necesitar un UPDATE aparte.
    version_capacidades = db.Column(db.SmallInteger, nullable=False, server_default="1")
    # De qué se compone el total: bomba, paneles, controlador, conducción,
    # emisores y estructura. Se guarda el DESGLOSE y no solo la suma porque
    # una cifra sola no se puede juzgar — y porque sin él el documento no
    # podía decir con verdad qué queda fuera del monto.
    costos = db.Column(JSONB, nullable=True)
    # De qué se compone cada partida: cuántos aspersores y a qué marco,
    # cuántos metros de cinta, de tubería y de riel. Un monto sin la
    # cantidad que lo produce no se puede comprobar ni comprar — al llegar
    # a la tienda hace falta saber que son 5 aspersores y 1,067 m de cinta,
    # no "$4,720 de emisores".
    materiales = db.Column(JSONB, nullable=True)

    # ── De dónde salió cada precio, el día que se calculó ───────────────
    #
    # Tienda, enlace y precio de cada equipo que entró en el estimado.
    # CONGELADO, no en vivo: el catálogo cambia —los precios suben, las
    # tiendas retiran productos— y un enlace que hoy marca otra cifra no
    # explica el número que se guardó entonces. Lo que hace falta poder
    # decir es "esto costaba esto, aquí, este día".
    #
    # Antes esto solo existía mientras la propuesta estaba abierta en
    # pantalla y en el PDF. Cerrar la propuesta lo perdía, y con el PDF
    # impreso o borrado se iba la única forma de comprobar una cifra.
    precios_referencia = db.Column(JSONB, nullable=True)

    # El mismo costo, a precio normal en vez de al de la tienda más barata
    # de cada producto (ver `estimar_costo(tipico=True)`). Los dos se
    # guardan porque los dos se enseñan: un estimado que solo dice el piso
    # se lee como si dijera lo que cuesta.
    costo_tipico = db.Column(JSONB, nullable=True)
    deleted_at = db.Column(db.DateTime(timezone=True), nullable=True)

    parcela = db.relationship("Parcela")
    usuario = db.relationship("Usuario")
    productos = db.relationship(
        "ProyectoProducto", back_populates="proyecto",
        cascade="all, delete-orphan", lazy="selectin")

    resultados = db.relationship("ResultadoCalculo", back_populates="proyecto")
    # El resultado POR zona (incluida la 1) — este proyecto sigue siendo el
    # AGREGADO. Ver ProyectoZona.
    zonas = db.relationship(
        "ProyectoZona", back_populates="proyecto",
        cascade="all, delete-orphan", lazy="selectin",
        order_by="ProyectoZona.numero")
    # Referencia completa hacia los documentos: mandar el proyecto a la
    # papelera no se los lleva (ver `_dar_de_baja_proyecto` en
    # calculos/routes.py — un reporte es lo que el agricultor SE LLEVÓ, y
    # sobrevive con su estado propio), pero desde el proyecto sigue
    # siendo visible cuáles tiene, vivos o en papelera.
    reportes = db.relationship("Reporte", back_populates="proyecto",
                               lazy="select")

    def detalle_guardado(self, escenario: str | None = None
                         ) -> tuple[dict | None, str | None]:
        """El dict completo del motor que hay guardado, y de qué escenario.

        Devuelve `(detalle, clave)`. La clave es la PEDIDA cuando existe; si
        no, cualquier otra que sí esté guardada — porque los proyectos
        anteriores a que se garantizara el escenario propio solo tienen el
        alterno, y con `None` la pantalla y el PDF quedaban diciendo que
        ningún equipo del catálogo cumplía y sin los metros de material.
        Son equipos verdaderos calculados con otros supuestos: enseñarlos
        DICIENDO cuáles son (por eso vuelve la clave, y no solo el dict) es
        más honesto que no enseñar nada y culpar al catálogo.

        `(None, None)` cuando no hay ningún escenario guardado.
        """
        guardados = self.escenarios_calculados
        if not isinstance(guardados, dict):
            return None, None
        # Con varias zonas el proyecto guarda el AGREGADO (`_agregado`), que
        # no es un resultado del motor: no hay un sistema "de la parcela"
        # que explicar. El detalle vive en cada `ProyectoZona`.
        reales = {k: v for k, v in guardados.items()
                  if isinstance(v, dict) and not v.get("_agregado")}
        clave = escenario or self.escenario or "neutro"
        if clave not in reales:
            clave = next(iter(reales), None)
        return (reales[clave], clave) if clave else (None, None)

    @property
    def memoria_disponible(self) -> bool:
        """¿Se puede reconstruir el cálculo de este proyecto?

        Depende de que `escenarios_calculados` traiga algún escenario. Los
        proyectos guardados antes de que eso se garantizara no tienen con
        qué, y la pantalla necesita saberlo para no ofrecer una pestaña que
        va a salir vacía.

        No se recalcula para rellenarlos: hoy daría otros números que los
        que se entregaron, y una memoria que explica un documento distinto
        es peor que no tener memoria.
        """
        return (self.detalle_guardado()[0] is not None
                or any(isinstance(z.escenarios_calculados, dict) and z.escenarios_calculados
                       for z in self.zonas))

    def memoria(self, escenario: str | None = None) -> dict | None:
        """La memoria de cálculo, armada al leer. `None` si no hay fuente.

        Recibe escenario porque la pantalla deja alternar entre ellos, y la
        memoria tiene que seguir a lo que se está mirando: sin esto, ver el
        optimista enseñaba las sustituciones del prudente. No se guarda
        armada —sería un derivado duplicado que se desincroniza en silencio—
        sino que se construye sobre `escenarios_calculados`, que es lo que
        de verdad persiste.
        """
        detalle, _ = self.detalle_guardado(escenario)
        if detalle is None:
            return None
        from app.calculos.memoria import construir

        return construir(detalle)

    def _parcela_en_papelera(self) -> bool:
        """¿El terreno de este proyecto está eliminado? Ver `to_dict`."""
        from app.parcelas.models import Parcela
        parcela = db.session.get(Parcela, self.parcela_id)
        return parcela is not None and parcela.deleted_at is not None

    def entradas_cambiaron(self) -> bool:
        """¿La parcela cambió desde que este proyecto se calculó?

        Compara la huella guardada (`firma_entradas`) contra la de ahora.
        `False` si no hay huella (proyecto anterior a la columna) o si la
        parcela ya no existe: en los dos casos no se SABE, y no saber no
        es motivo para borrar de la pantalla un dimensionamiento bueno.

        Vive aquí y no en cada endpoint que escribe porque el defecto era
        justo eso: la invalidación estaba en UN sitio (el cambio de trazo,
        en `gis/routes.py`) y los otros seis caminos que mueven las
        entradas —pozo de la zona 1, pozo de las zonas 2+, orientación,
        tubería, anexar zona, quitar zona, repartir mecates, repintar
        cultivos— no la tenían. Comparando al leer, no hay camino que se
        pueda olvidar.
        """
        if not self.firma_entradas:
            return False
        from app.parcelas.models import Parcela
        parcela = db.session.get(Parcela, self.parcela_id)
        if parcela is None:
            return False
        from app.calculos.por_zona import firma_de_instalacion
        return self.firma_entradas != firma_de_instalacion(parcela)

    def to_dict(self, *, incluir_reportes: bool = False) -> dict:
        """`incluir_reportes=True` dispara una consulta MÁS por proyecto
        (la relación es `lazy="select"`) — se deja apagado por omisión
        porque `listar_proyectos` llama esto una vez POR FILA de una
        página entera, y un proyecto puede acumular decenas de reportes
        con cada recálculo (comprobado en la base: uno real llega a 44).
        Encenderlo solo en el detalle de UN proyecto (`obtener_proyecto`),
        donde una consulta más no se nota."""
        base = {
            "id": self.id,
            "uuid": str(self.uuid),
            "parcela_id": self.parcela_id,
            "usuario_id": self.usuario_id,
            "nombre_proyecto": self.nombre_proyecto,
            "metodo_demanda": self.metodo_demanda,
            "area_ha": float(self.area_ha) if self.area_ha else None,
            "deficit_m3_dia": float(self.deficit_m3_dia) if self.deficit_m3_dia else None,
            "cdt_m": float(self.cdt_m) if self.cdt_m else None,
            "potencia_fv_kwp": float(self.potencia_fv_kwp) if self.potencia_fv_kwp else None,
            "requisitos": self.requisitos,
            "costo_estimado": self.costo_estimado,
            # Cuántos productos del catálogo cumplen, por categoría. El
            # detalle completo se pide aparte: una lista de proyectos no
            # necesita cargar setenta productos por fila.
            "cumplen_n": self.cuenta_por_categoria(),
            "hsp_promedio": float(self.hsp_promedio) if self.hsp_promedio else None,
            "precipitacion_mm_promedio": (
                float(self.precipitacion_mm_promedio) if self.precipitacion_mm_promedio else None
            ),
            "costo_total_mxn": float(self.costo_total_mxn) if self.costo_total_mxn else None,
            "estado_proyecto": self.estado_proyecto,
            # Con qué supuestos quedaron las columnas de arriba (siempre
            # 'neutro' en la práctica) — base, no detrás de
            # `incluir_reportes`: cualquier pantalla que liste proyectos
            # (MiResumenPage, AdminResumenPage) necesita saber cuál vista
            # tiene delante para poder alternarla.
            "escenario": self.escenario,
            "escenarios_calculados": escenarios_ligeros(self.escenarios_calculados),
            # Si la pantalla puede ofrecer la pestaña de memoria. Se
            # publica el booleano y no la memoria entera: son varios kB
            # por proyecto y `listar_proyectos` llama esto una vez por
            # fila. La memoria se pide aparte, cuando alguien la abre.
            "memoria_disponible": self.memoria_disponible,
            # Estas cuatro se guardaban (`campos_de_resultado`, calculos/
            # routes.py) pero nunca salían de aquí — cualquier pantalla que
            # lee `parcela.propuesta` para un proyecto YA GUARDADO (a
            # diferencia de uno recién calculado en la misma sesión, que
            # lee el `resultado` crudo de `/dimensionar` completo) se
            # quedaba sin ellas. Reportado tal cual: "Tubería al pozo: Sin
            # dato" en un proyecto donde el pozo sí estaba marcado — el
            # dato existía en la fila (`materiales.conduccion.metros`),
            # simplemente nunca viajaba al frontend.
            "materiales": self.materiales,
            "precios_referencia": self.precios_referencia,
            "costo_tipico": self.costo_tipico,
            "trazado": self.trazado,
            "profundidad_pozo_m": (
                float(self.profundidad_pozo_m) if self.profundidad_pozo_m is not None else None
            ),
            "origen_profundidad": self.origen_profundidad,
            "origen_longitud_conduccion": self.origen_longitud_conduccion,
            "costos": self.costos,
            "created_at": self.created_at.isoformat(),
            # DERIVADO, no guardado: se compara contra la versión actual en
            # el momento de leer, así que nunca hay que migrar datos cuando
            # el motor gane una capacidad — solo subir
            # `VERSION_CAPACIDADES_ACTUAL` en el código. Distinto de
            # `estado_proyecto == 'obsoleto'` (que ya existe, y ya lo pone
            # `gis/routes.py` cuando cambia el TRAZO): una causa es
            # geometría, la otra es capacidades del motor, y conviene poder
            # decir cuál es cuál en pantalla.
            "desactualizado": (
                (self.version_capacidades or 0) < VERSION_CAPACIDADES_ACTUAL
            ),
            # También DERIVADO: la parcela cambió desde que esto se calculó.
            # Ver la columna `firma_entradas`. `False` cuando no hay huella
            # guardada (proyecto viejo): no se sabe, y no se sabe no es
            # "está mal".
            "entradas_cambiaron": self.entradas_cambiaron(),
            # ── ¿Su parcela está en la papelera? ───────────────────────
            #
            # Un proyecto VIVO cuya parcela está eliminada es un huérfano:
            # sale en la lista de Proyectos sin terreno que mirar, no
            # ocupa cupo del piloto (`_tope_de_proyectos` lo excluye por
            # el join) y no hay nada en pantalla que lo explique. Era el
            # estado real de 3 proyectos del piloto, porque borrar la
            # parcela no tocaba su cálculo.
            #
            # Ahora el borrado puede llevarse el par (ver
            # `_dar_de_baja_parcela(con_proyecto=…)`), así que no se
            # crean nuevos; esto es para los que YA existen: que se vean
            # y se puedan arreglar (restaurar la parcela, o tirar los
            # dos) en vez de quedarse ahí sin explicación.
            "parcela_en_papelera": self._parcela_en_papelera(),
        }
        # El desglose por pozo de la propuesta GUARDADA. Lista vacía en una
        # parcela de un solo sistema, que es lo normal — quien lo consume
        # distingue "no hay zonas" de "hay una sola" por su longitud.
        #
        # `ProyectoZona.to_dict()` existía y no tenía ni un llamador: las
        # filas por zona se escribían y solo las leía el worker del PDF, así
        # que "Ver detalles" no tenía forma de enseñar la propuesta guardada
        # por zona y la recalculaba al vuelo en cada apertura. Las columnas
        # de arriba son ahora el AGREGADO de estas filas (ver
        # `guardar_proyecto`), así que esta lista es lo que las explica.
        base["zonas"] = [z.to_dict() for z in sorted(self.zonas, key=lambda z: z.numero)]
        if incluir_reportes:
            # Referencia completa hacia sus documentos, con el estado de
            # CADA uno — no solo un conteo. Un reporte no muere con el
            # proyecto (ver `reportes/models.py::Reporte`, `SET NULL`), así
            # que esta lista puede traer reportes en papelera junto a los
            # vivos; el estado de cada fila dice cuál es cuál.
            base["reportes"] = [
                {
                    "id": r.id,
                    "tipo": r.tipo,
                    "estado": r.estado,
                    "titulo": r.titulo,
                    "created_at": r.created_at.isoformat(),
                    "deleted_at": r.deleted_at.isoformat() if r.deleted_at else None,
                }
                for r in sorted(self.reportes, key=lambda r: r.created_at, reverse=True)
            ]
        return base

    def cuenta_por_categoria(self) -> dict:
        """Cuántos productos cumplen en cada categoría.

        Se cuenta en Python y no con un `group by` porque `productos` ya
        viene cargado con `selectin`: pedir otra consulta por proyecto
        multiplicaría las visitas a la base al listar.
        """
        cuenta: dict = {}
        for p in self.productos:
            cuenta[p.categoria] = cuenta.get(p.categoria, 0) + 1
        return cuenta

    def __repr__(self):
        return f"<ProyectoDimensionamiento {self.id} {self.estado_proyecto}>"


# ─────────────────────────────────────────────────────────────
# calculos.proyecto_zona — el resultado POR zona
# ─────────────────────────────────────────────────────────────

class ProyectoZona(db.Model):
    """El dimensionamiento de UNA zona (un pozo, una bomba, su tubería) —
    una fila por zona, incluida la 1, dentro de un `ProyectoDimensionamiento`
    que sigue siendo el AGREGADO de todas ellas.

    Mismas columnas que `ProyectoDimensionamiento` traía para una sola
    bomba, ahora una fila por cada una. `brain.dimensionar_proyecto` no
    cambia: se le llama una vez por zona y esto guarda lo que devuelve.
    """
    __tablename__ = "proyecto_zona"
    __table_args__ = (
        db.UniqueConstraint("proyecto_id", "numero", name="uq_proyecto_zona_numero"),
        db.Index("ix_proyecto_zona_proyecto_id", "proyecto_id"),
        {"schema": "calculos"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    proyecto_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_dimensionamiento.id", ondelete="CASCADE"),
        nullable=False,
    )
    numero = db.Column(db.SmallInteger, nullable=False)
    area_ha = db.Column(db.Numeric(8, 4), nullable=True)
    deficit_m3_dia = db.Column(db.Numeric(8, 2), nullable=True)
    cdt_m = db.Column(db.Numeric(6, 2), nullable=True)
    perdidas_friccion_m = db.Column(db.Numeric(6, 2), nullable=True)
    potencia_hidraulica_w = db.Column(db.Numeric(8, 2), nullable=True)
    potencia_fv_kwp = db.Column(db.Numeric(6, 2), nullable=True)
    hsp_promedio = db.Column(db.Numeric(4, 2), nullable=True)
    costo_total_mxn = db.Column(db.Numeric(12, 2), nullable=True)
    profundidad_pozo_m = db.Column(db.Numeric(6, 2), nullable=True)
    origen_profundidad = db.Column(db.String(20), nullable=True)
    origen_longitud_conduccion = db.Column(db.String(20), nullable=True)
    requisitos = db.Column(JSONB, nullable=True)
    costo_estimado = db.Column(JSONB, nullable=True)
    trazado = db.Column(JSONB, nullable=True)
    materiales = db.Column(JSONB, nullable=True)
    escenarios_calculados = db.Column(JSONB, nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True), nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    proyecto = db.relationship("ProyectoDimensionamiento", back_populates="zonas")
    productos = db.relationship("ProyectoProducto", back_populates="zona",
                                cascade="all, delete-orphan", lazy="selectin")

    def to_dict(self) -> dict:
        return {
            "numero": self.numero,
            "area_ha": float(self.area_ha) if self.area_ha is not None else None,
            "deficit_m3_dia": float(self.deficit_m3_dia) if self.deficit_m3_dia is not None else None,
            "cdt_m": float(self.cdt_m) if self.cdt_m is not None else None,
            "perdidas_friccion_m": float(self.perdidas_friccion_m) if self.perdidas_friccion_m is not None else None,
            "potencia_hidraulica_w": float(self.potencia_hidraulica_w) if self.potencia_hidraulica_w is not None else None,
            "potencia_fv_kwp": float(self.potencia_fv_kwp) if self.potencia_fv_kwp is not None else None,
            "hsp_promedio": float(self.hsp_promedio) if self.hsp_promedio is not None else None,
            "costo_total_mxn": float(self.costo_total_mxn) if self.costo_total_mxn is not None else None,
            "profundidad_pozo_m": float(self.profundidad_pozo_m) if self.profundidad_pozo_m is not None else None,
            "origen_profundidad": self.origen_profundidad,
            "origen_longitud_conduccion": self.origen_longitud_conduccion,
            "requisitos": self.requisitos,
            "costo_estimado": self.costo_estimado,
            "materiales": self.materiales,
            # El resultado entero (los dos escenarios, con trazado, catálogo
            # y memoria) NO viaja aquí: son cientos de kB por zona y este
            # dict va dentro de la lista de parcelas. Se pide por zona con
            # GET /api/calculos/proyectos/<id>/zonas/<n>.
            "escenarios": sorted(k for k, v in (self.escenarios_calculados or {}).items()
                                 if isinstance(v, dict)),
        }

    def __repr__(self):
        return f"<ProyectoZona proyecto={self.proyecto_id} numero={self.numero}>"


# ─────────────────────────────────────────────────────────────
# calculos.proyecto_producto
# ─────────────────────────────────────────────────────────────

class ProyectoProducto(db.Model):
    """Un producto del catálogo que CUMPLE con los requisitos de un proyecto.

    Una fila por producto y categoría. Todos valen lo mismo: no hay columna
    de orden ni bandera de "elegido", y es a propósito — en el momento en que
    exista una, alguien la va a leer como una recomendación del Estado.

    ── Por qué una tabla y no un JSON en el proyecto ───────────────────

    Se guarda así, y no como una lista dentro de `ProyectoDimensionamiento`,
    por tres cosas que un JSON no da:

      · Se puede preguntar al revés. "¿En cuántos proyectos aparece este
        producto?" es la consulta que hace falta el día que un fabricante
        reclame, o que haya que avisar a quien tenga en su propuesta algo
        que resultó defectuoso. Contra un JSON eso es recorrer la tabla
        entera.
      · La clave foránea es real. Borrar un producto del catálogo no puede
        dejar proyectos apuntando al vacío; con `ondelete="SET NULL"` la
        fila sobrevive con su instantánea de precio y deja de apuntar.
      · El refresco del worker es barato: un `update` por producto en vez de
        reescribir el JSON de cada proyecto que lo mencione.

    ── Instantánea, no espejo ──────────────────────────────────────────

    `precio_referencia_mxn` y `capturado_en` guardan lo que era cierto EL DÍA
    del cálculo, y no se tocan nunca más. Es la diligencia razonable que pide
    la Ley Federal de Responsabilidad Patrimonial del Estado, donde la
    responsabilidad es objetiva y la carga de la prueba la lleva el Estado:
    si alguien reclama, hay que poder enseñar con qué datos se calculó.

    Los ENLACES de tienda, en cambio, se leen vivos del catálogo al mostrar.
    Un enlace congelado manda al agricultor a una página que ya no existe o a
    un precio que ya nadie cobra. Cuando la instantánea y el precio de hoy no
    coinciden, la pantalla lo dice.
    """
    __tablename__ = "proyecto_producto"
    __table_args__ = (
        db.UniqueConstraint("proyecto_id", "proyecto_zona_id", "categoria", "producto_id",
                            name="uq_proyecto_producto"),
        db.CheckConstraint(
            "categoria IN ('bombas','paneles','controladores','conduccion',"
            "'aspersores','goteo','estructura','laterales')",
            name="ck_proyecto_producto_categoria",
        ),
        db.Index("ix_proyecto_producto_proyecto_id", "proyecto_id"),
        # Para la pregunta al revés: en qué proyectos aparece un producto.
        db.Index("ix_proyecto_producto_producto", "categoria", "producto_id"),
        {"schema": "calculos"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    proyecto_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_dimensionamiento.id", ondelete="CASCADE"),
        nullable=False,
    )
    # NULL = de la parcela entera (agregado) — el significado que ya tenía
    # esta fila antes de que existieran las zonas. Con zona, cada una
    # compra su propia bomba: la Zona 1 y la Zona 2 pueden proponer
    # productos distintos para "bombas".
    proyecto_zona_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_zona.id", ondelete="CASCADE"),
        nullable=True,
    )
    categoria = db.Column(db.String(20), nullable=False)
    # Sin clave foránea a una tabla concreta: las siete categorías salen de
    # cuatro tablas distintas (bomba, panel_solar, controlador y tuberia,
    # que agrupa conducción, aspersores, goteo y estructura por su campo
    # `material`). Una FK polimórfica no existe en Postgres, así que la
    # integridad la mantiene el worker de catálogo al dar de baja.
    producto_id = db.Column(db.Integer, nullable=False)
    # Cuántas piezas de ESTE producto haría falta comprar. Depende del
    # producto y no del proyecto: dos paneles de 550 W o tres de 400 W dan
    # la misma potencia.
    piezas = db.Column(db.Integer, nullable=True)
    # Lo que costaría el sistema con este producto (piezas incluidas), tal
    # como estaba el día del cálculo.
    precio_referencia_mxn = db.Column(db.Numeric(12, 2), nullable=True)
    # Y el precio de UNA pieza, ese mismo día. Guardar sólo el total de
    # arriba no basta para saber después si el mercado se movió: haría falta
    # dividir por las piezas, y para los paneles eso no funciona porque el
    # total lleva dentro el costo de montaje, que no cambia con el precio
    # del módulo. Con el unitario la comparación es directa.
    precio_unitario_mxn = db.Column(db.Numeric(12, 2), nullable=True)
    capturado_en = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    proyecto = db.relationship("ProyectoDimensionamiento",
                               back_populates="productos")
    zona = db.relationship("ProyectoZona", back_populates="productos")

    def to_dict(self) -> dict:
        return {
            "categoria": self.categoria,
            "producto_id": self.producto_id,
            # None = de la parcela entera. Ver la nota junto a la columna.
            "zona_numero": self.zona.numero if self.zona else None,
            "piezas": self.piezas,
            "precio_referencia_mxn": (float(self.precio_referencia_mxn)
                                      if self.precio_referencia_mxn is not None
                                      else None),
            "precio_unitario_mxn": (float(self.precio_unitario_mxn)
                                    if self.precio_unitario_mxn is not None
                                    else None),
            "capturado_en": self.capturado_en.isoformat(),
        }

    def __repr__(self):
        return f"<ProyectoProducto {self.categoria}:{self.producto_id}>"


# ─────────────────────────────────────────────────────────────
# calculos.resultado_calculo
# ─────────────────────────────────────────────────────────────

class ResultadoCalculo(db.Model):
    __tablename__ = "resultado_calculo"
    __table_args__ = (
        db.UniqueConstraint("proyecto_id", "mes", name="uq_resultado_proyecto_mes"),
        db.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_resultado_mes"),
        db.Index("ix_resultado_proyecto_id", "proyecto_id"),
        {"schema": "calculos"},
    )

    id = db.Column(db.BigInteger, primary_key=True, autoincrement=True)
    proyecto_id = db.Column(
        db.BigInteger,
        db.ForeignKey("calculos.proyecto_dimensionamiento.id", ondelete="CASCADE"),
        nullable=False,
    )
    mes = db.Column(db.SmallInteger, nullable=False)
    irradiancia_kwh_m2 = db.Column(db.Numeric(5, 2), nullable=True)
    evaporacion_mm = db.Column(db.Numeric(6, 1), nullable=True)
    eto_mm_dia = db.Column(db.Numeric(5, 2), nullable=True)
    deficit_hidrico_m3 = db.Column(db.Numeric(8, 2), nullable=True)
    energia_requerida_kwh = db.Column(db.Numeric(8, 2), nullable=True)
    energia_disponible_kwh = db.Column(db.Numeric(8, 2), nullable=True)
    balance_energetico = db.Column(db.Numeric(8, 2), nullable=True)
    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    proyecto = db.relationship("ProyectoDimensionamiento", back_populates="resultados")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "proyecto_id": self.proyecto_id,
            "mes": self.mes,
            "irradiancia_kwh_m2": float(self.irradiancia_kwh_m2) if self.irradiancia_kwh_m2 else None,
            "eto_mm_dia": float(self.eto_mm_dia) if self.eto_mm_dia else None,
            "deficit_hidrico_m3": float(self.deficit_hidrico_m3) if self.deficit_hidrico_m3 else None,
            "energia_requerida_kwh": float(self.energia_requerida_kwh) if self.energia_requerida_kwh else None,
            "energia_disponible_kwh": float(self.energia_disponible_kwh) if self.energia_disponible_kwh else None,
            "balance_energetico": float(self.balance_energetico) if self.balance_energetico else None,
        }

    def __repr__(self):
        return f"<ResultadoCalculo proyecto={self.proyecto_id} mes={self.mes}>"


# ─────────────────────────────────────────────────────────────
# calculos.dato_referencia_mensual
# ─────────────────────────────────────────────────────────────

class DatoReferenciaMensual(db.Model):
    __tablename__ = "dato_referencia_mensual"
    __table_args__ = (
        db.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_dato_ref_mes"),
        db.Index("ix_dato_ref_municipio_id", "municipio_id"),
        {"schema": "calculos"},
    )

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    municipio_id = db.Column(
        db.Integer, db.ForeignKey("gis.municipio.id", ondelete="SET NULL"), nullable=True
    )
    mes = db.Column(db.SmallInteger, nullable=False)
    nombre_mes = db.Column(db.String(20), nullable=False)
    irradiancia_hsp = db.Column(db.Numeric(5, 2), nullable=True)
    deficit_05ha_m3 = db.Column(db.Numeric(6, 1), nullable=True)
    deficit_equiv_mm = db.Column(db.Numeric(5, 2), nullable=True)

    municipio = db.relationship("Municipio")

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "municipio_id": self.municipio_id,
            "mes": self.mes,
            "nombre_mes": self.nombre_mes,
            "irradiancia_hsp": float(self.irradiancia_hsp) if self.irradiancia_hsp else None,
            "deficit_05ha_m3": float(self.deficit_05ha_m3) if self.deficit_05ha_m3 else None,
            "deficit_equiv_mm": float(self.deficit_equiv_mm) if self.deficit_equiv_mm else None,
        }

    def __repr__(self):
        return f"<DatoReferenciaMensual mes={self.mes}>"
