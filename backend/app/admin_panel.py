"""Panel admin interno de respaldo (`/interno`) — Flask-Admin.

── Por qué `/interno` y no `/admin` ────────────────────────────────────────
Porque `/admin` YA ES una ruta de la app Ionic (su panel de
administración, el que usa el técnico). Los dos reclamaban la misma URL, y
en producción eso no es un empate: Nginx manda `/` al frontend, así que
este panel quedaba INALCANZABLE — se llegaba siempre a la SPA. En
desarrollo no se notaba porque Flask y Vite escuchan en puertos distintos.

Ahora cada uno tiene la suya, y el reparto queda explícito:
    /admin    → panel de la app Ionic  (técnico)
    /interno  → este panel de Flask     (admin)

No sustituye el panel de administración de usuarios de la app (Ionic,
`AdminResumenPage.jsx` + `/api/auth/admin/usuarios`): ese es lo que ven
los admins reales dentro de la app. Este es un panel HTML aparte, pensado
para que un desarrollador corrija algo rápido (un precio, un
`riesgo_stock`, dar de baja un usuario) sin tener que abrir `psql` a
mano — el equivalente de "en un apuro" al admin de Django.

Autenticación: reutiliza el mismo JWT en cookies que ya usa el resto de
la API (login en `/api/auth/login`) — sin sesión ni login propios.
DE ADMIN salvo una excepción (`nivel_minimo` = NIVEL_ADMIN, el default de
`_AccesoMixin`). La excepción son los tres catálogos de presets del
asistente de parcela (separaciones de cinta, texturas de suelo y
accesorios de la conducción), que bajan a NIVEL_INVESTIGADOR para que el
técnico también los mantenga: quien sabe qué valores son razonables en
esta zona va a campo, no administra el sistema. Ver `_PresetAdminView`.
Un técnico que entre aquí ve esas tres vistas y ninguna más, porque
Flask-Admin oculta del menú lo que su `is_accessible` rechaza.

El catálogo (Bombas/Paneles/Controladores/Tuberías) sí lo administra
también técnico, pero desde la app Ionic (endpoints REST propios, ver
`app/catalogo/routes.py` y el frontend), no desde este panel.

CSRF: las peticiones POST/PUT/DELETE que genera Flask-Admin son formularios
HTML propios (no llamadas a `/api/...`), así que NO pasan por el esquema
CSRF de doble cookie de Flask-JWT-Extended (pensado para peticiones AJAX
con la cabecera `X-CSRF-TOKEN`). Se usa en su lugar el CSRF de Flask-WTF
(token de sesión, integrado de forma nativa en los formularios de
Flask-Admin) — por eso `is_accessible()` decodifica el JWT directamente
en vez de llamar a `verify_jwt_in_request()`, que exigiría también la
cabecera X-CSRF-TOKEN y rompería los formularios propios de Flask-Admin.
"""

from __future__ import annotations

from flask import abort, current_app, redirect, request, url_for
from flask_admin import Admin, AdminIndexView, expose
from flask_admin.menu import MenuLink
from flask_admin.contrib.sqla import ModelView
from flask_admin.theme import Bootstrap4Theme
from flask_jwt_extended import decode_token
from wtforms import PasswordField
from wtforms.validators import Length
from wtforms.validators import Optional as WtfOptional
from flask_wtf import CSRFProtect

from app import db
from app.calculos.modelos_parametro import ESCENARIOS
from app.common.decorators import NIVEL_ADMIN, NIVEL_INVESTIGADOR


def _claims_desde_cookie(nivel_minimo: int) -> dict | None:
    """Decodifica el JWT de la cookie de acceso y valida el nivel mínimo.

    Deliberadamente NO usa verify_jwt_in_request(): ese helper exige
    también el CSRF de doble cookie (X-CSRF-TOKEN) pensado para las
    llamadas AJAX de /api/..., que los formularios propios de
    Flask-Admin no envían. El CSRF de este panel lo cubre Flask-WTF por
    separado (ver módulo). Esto solo verifica identidad/rol, no
    reemplaza protección CSRF.

    Pero saltarse ese helper significaba saltarse también la LISTA DE
    REVOCADOS, que flask-jwt-extended consulta dentro de él
    (token_in_blocklist_loader en app/__init__.py). O sea que un token
    cerrado seguía abriendo este panel: comprobado en vivo tras añadir el
    botón de salir — la cookie vieja devolvía 200. Se consulta aquí a
    mano.
    """
    cookie_name = current_app.config.get("JWT_ACCESS_COOKIE_NAME", "access_token_cookie")
    token = request.cookies.get(cookie_name)
    if not token:
        return None
    try:
        claims = decode_token(token)
    except Exception:
        return None
    if claims.get("nivel", 0) < nivel_minimo:
        return None
    # ¿Se cerró esta sesión? Misma comprobación que hace el API.
    from app.auth.models import Sesion, TokenBlocklist
    jti = claims.get("jti")
    if jti and db.session.query(TokenBlocklist.id).filter_by(jti=jti).first():
        return None

    # Y la sesión, no solo el token: cerrarla desde otro dispositivo revoca
    # la SESIÓN (`Sesion.revocada`), no el jti de esta cookie. Sin esta
    # comprobación el panel de /interno seguía abriéndose con una cookie de
    # una sesión ya cerrada — mismo agujero que había en la API, que se
    # cierra en el `token_in_blocklist_loader` de app/__init__.py. Aquí hace
    # falta aparte porque esta ruta NO pasa por @jwt_required: decodifica la
    # cookie a mano.
    sid = claims.get("sid")
    if sid and db.session.query(Sesion.id).filter(
        Sesion.id == sid, Sesion.revocada.is_(True),
    ).first():
        return None
    return claims


class _AccesoMixin:
    # Todas las vistas del panel heredan la piel de base_simdes.html. Se
    # pone en el mixin y no vista por vista porque ya son siete y la
    # siguiente que se añada la hereda sin acordarse de nada.
    list_template = "admin/lista_simdes.html"
    edit_template = "admin/editar_simdes.html"
    create_template = "admin/crear_simdes.html"

    # Nivel mínimo para entrar a la vista — todo este panel es exclusivo
    # de admin, ninguna vista lo baja (ver docstring del módulo).
    nivel_minimo = NIVEL_ADMIN

    def is_accessible(self):
        return _claims_desde_cookie(self.nivel_minimo) is not None

    def inaccessible_callback(self, name, **kwargs):
        # Se distingue "no hay sesión" de "hay sesión sin permiso", y NO por
        # si existe la cookie: una cookie revocada o caducada existe igual.
        # Antes se miraba solo su presencia, así que tras cerrar sesión
        # —cuando la cookie sigue en el navegador hasta que se borre— salía
        # un 403 seco en vez de mandar a volver a entrar.
        #
        # `_claims_desde_cookie(0)`: nivel 0 = "¿esta cookie vale para
        # algo?", sin exigir permiso todavía.
        if _claims_desde_cookie(0) is None:
            return redirect("/login")
        # Sesión buena, pero de un rol que no entra aquí (técnico). Eso sí
        # es un 403: no se gana nada volviendo a iniciar sesión.
        abort(403)


class SimdesAdminIndexView(_AccesoMixin, AdminIndexView):
    # Exclusivo de admin (nivel_minimo por defecto) — este panel completo
    # (/interno, Flask) ya NO es territorio de técnico (decisión explícita:
    # el catálogo lo administra desde la app Ionic, no desde aquí — ver
    # las vistas de Catálogo más abajo, que volvieron a admin-only).
    @expose("/")
    def index(self):
        """Portada con conteos reales.

        Estaba vacía —solo el título "Home"— y había que adivinar que todo
        vivía en los desplegables de arriba. Se reportó así. Cada tarjeta
        dice cuánto hay y lleva a su tabla.
        """
        from sqlalchemy import func

        from app.auth.models import Usuario
        from app.calculos.models import ProyectoDimensionamiento
        # Dentro del método, no arriba: los modelos del catálogo se importan
        # en init_admin_panel() y a nivel de módulo no existen todavía.
        from app.audit.models import Auditoria
        from app.catalogo.models import (
            Bomba, Controlador, EnlaceProducto, HistorialPrecio, PanelSolar,
            Tuberia,
            VersionProducto,
        )
        from app.calculos.modelos_parametro import ParametroIngenieria
        from app.parcelas.models import (
        Cultivo, MetodoRiego, Parcela, ParcelaCultivo)
        from app.reportes.models import Reporte

        def _cuenta(modelo, solo_vivos=True):
            consulta = db.session.query(func.count(modelo.id))
            # Sin los eliminados: un panel que cuenta lo dado de baja miente,
            # y miente hacia arriba (mismo criterio que app/panel/routes.py).
            if solo_vivos and hasattr(modelo, "deleted_at"):
                consulta = consulta.filter(modelo.deleted_at.is_(None))
            return consulta.scalar() or 0

        tarjetas = [
            # Agronomía primero: son los dos catálogos que MUEVEN el
            # resultado del dimensionamiento, y hasta ahora no se podían
            # tocar sin entrar por SQL.
            {"nombre": "Cultivos y Kc", "url": url_for("cultivo.index_view"),
             "total": _cuenta(Cultivo),
             "pie": "coeficiente que usa el cálculo"},
            {"nombre": "Métodos de riego", "url": url_for("metodoriego.index_view"),
             "total": _cuenta(MetodoRiego),
             "pie": "aprovechamiento y presión"},
            {"nombre": "Usuarios", "url": url_for("usuario.index_view"),
             "total": _cuenta(Usuario), "pie": "cuentas activas en el sistema"},
            {"nombre": "Bombas", "url": url_for("bomba.index_view"),
             "total": _cuenta(Bomba), "pie": "catálogo de bombas solares"},
            {"nombre": "Paneles solares", "url": url_for("panelsolar.index_view"),
             "total": _cuenta(PanelSolar), "pie": "catálogo fotovoltaico"},
            {"nombre": "Controladores", "url": url_for("controlador.index_view"),
             "total": _cuenta(Controlador), "pie": "variadores e inversores"},
            {"nombre": "Tuberías y cinta", "url": url_for("tuberia.index_view"),
             "total": _cuenta(Tuberia), "pie": "conducción y riego"},
            {"nombre": "Tiendas", "url": url_for("enlaceproducto.index_view"),
             "total": _cuenta(EnlaceProducto), "pie": "dónde comprar cada producto"},
            {"nombre": "Historial de precios", "url": url_for("historialprecio.index_view"),
             "total": _cuenta(HistorialPrecio, solo_vivos=False),
             "pie": "capturas de la rutina y a mano"},
            {"nombre": "Parcelas", "url": url_for("parcela.index_view"),
             "total": _cuenta(Parcela), "pie": "trazadas por los usuarios"},
            {"nombre": "Proyectos", "url": url_for("proyectodimensionamiento.index_view"),
             "total": _cuenta(ProyectoDimensionamiento),
             "pie": "dimensionamientos guardados"},
            {"nombre": "Documentos", "url": url_for("reporte.index_view"),
             "total": _cuenta(Reporte), "pie": "propuestas en PDF generadas"},
            {"nombre": "Versiones", "url": url_for("versionproducto.index_view"),
             "total": _cuenta(VersionProducto, solo_vivos=False),
             "pie": "estados archivados del catálogo"},
            {"nombre": "Auditoría", "url": url_for("auditoria.index_view"),
             "total": _cuenta(Auditoria, solo_vivos=False), "pie": "acciones registradas"},
        ]
        return self.render("admin/index.html", tarjetas=tarjetas)

    @expose("/salir")
    def salir(self):
        """Cierra la sesión desde aquí.

        Hace falta porque un admin YA NO ENTRA a la app Ionic (App.jsx lo
        manda a este panel antes de montar nada), así que sin esto se
        quedaba encerrado: el único botón de cerrar sesión vivía en una app
        a la que no puede llegar.

        Revoca de verdad, igual que POST /api/auth/logout: mete el `jti` en
        la blocklist, marca la sesión como revocada y lo audita. Borrar
        solo las cookies dejaría el token válido en el servidor hasta que
        caducara, y quien lo tuviera podría seguir usándolo.
        """
        from datetime import datetime, timezone

        from flask_jwt_extended import unset_jwt_cookies
        from flask import make_response

        from app.auth.models import Sesion
        from app.auth.utils import revocar_jti
        from app.common.audit import log_accion

        claims = _claims_desde_cookie(0) or {}
        jti, exp, sub = claims.get("jti"), claims.get("exp"), claims.get("sub")
        if jti and exp:
            try:
                usuario_id = int(sub) if sub is not None else None
            except (TypeError, ValueError):
                usuario_id = None
            revocar_jti(jti, usuario_id, datetime.fromtimestamp(int(exp), tz=timezone.utc))
            sid = claims.get("sid")
            if sid:
                sesion = db.session.get(Sesion, sid)
                if sesion:
                    sesion.revocada = True
            log_accion(accion="LOGOUT", tabla_afectada="auth.token_blocklist",
                       registro_id=usuario_id, usuario_id=usuario_id)
            db.session.commit()

        # `?sesion=cerrada`: el aviso lo da la app, que es donde aterriza.
        # Flask redirige y desaparece, así que no puede enseñar un toast él
        # mismo — se reportó que al salir no salía ningún mensaje.
        respuesta = make_response(redirect("/login?sesion=cerrada"))
        unset_jwt_cookies(respuesta)
        return respuesta


class UsuarioAdminView(_AccesoMixin, ModelView):
    # Alta "oficial" sigue viviendo en POST /api/auth/admin/usuarios
    # (asigna rol, registra auditoría, dispara el correo de aviso) — esto
    # de aquí es el atajo de emergencia: crea la cuenta con contraseña
    # bien hasheada (ver Usuario.password en auth/models.py), pero SIN
    # rol asignado (usuario_rol no se toca desde esta vista) ni las demás
    # cortesías del alta real.
    can_create = True
    can_delete = False
    # 'roles'/'sesiones': EXCLUIDOS A PROPÓSITO — bug real, encontrado en
    # vivo, dos veces. Usuario tiene relaciones uno-a-muchos hacia
    # UsuarioRol y Sesion (auth/models.py) que Flask-Admin, si no se
    # excluyen, expone como widgets editables en el formulario:
    #   · 'roles' sin excluir: editar/crear un usuario CUALQUIERA reescribió
    #     por accidente la fila de rol de OTRO usuario (confirmado en vivo:
    #     le borró el rol admin a admin@milpa.mx y le puso 'admin' a una
    #     cuenta de prueba que nunca debía tener rol).
    #   · 'sesiones' sin excluir: un guardado intentó poner `usuario_id =
    #     NULL` en filas de `sesion` de otro usuario (confirmado en vivo:
    #     violó la restricción NOT NULL de esa columna — Postgres lo
    #     rechazó, no llegó a corromper nada, pero la intención maliciosa/
    #     accidental del formulario era la misma).
    # Ambas relaciones se administran por su propio camino explícito
    # (roles: POST /api/auth/admin/usuarios; sesiones:
    # DELETE /api/auth/sessions[/<id>]) — nunca desde este formulario
    # genérico.
    form_excluded_columns = ["password_hash", "ubicacion", "uuid", "roles", "sesiones"]
    column_exclude_list = ["password_hash", "ubicacion"]
    column_searchable_list = ["email", "username", "nombre"]
    column_filters = ["activo", "email_verificado"]
    column_default_sort = ("created_at", True)

    # Campo virtual, NO llamado 'password' — el nombre importa. Flask-Admin
    # hace `form.populate_obj(model)` (setattr por cada campo) ANTES de
    # llamar a on_model_change, en creación Y edición. Si este campo se
    # llamara igual que el setter de auth/models.py::Usuario.password, dejar
    # la casilla en blanco al EDITAR dispararía ese setter con '' y
    # resetearía la contraseña real a un hash de cadena vacía — con un
    # nombre que no coincide con ninguna property/columna real, ese setattr
    # automático solo crea un atributo Python suelto sin efecto; la única
    # vía que de verdad toca password_hash es el `if nueva:` explícito de
    # on_model_change, más abajo.
    form_extra_fields = {
        "nueva_contrasena": PasswordField(
            "Nueva contraseña",
            validators=[WtfOptional(), Length(min=8, max=128)],  # mismo tope que PASSWORD_MAX, auth/schemas.py
        ),
    }

    def on_model_change(self, form, model, is_created):
        # Este panel es la única vía donde un admin podría editar CUALQUIER
        # Usuario a través de un formulario genérico de SQLAlchemy — sin
        # este guard, el `PATCH /admin/usuarios/<id>/activo` (que sí se
        # protege contra auto-edición, ver auth/routes.py) se podría saltar
        # entrando aquí y desactivando/editando la propia cuenta directo.
        claims = _claims_desde_cookie(self.nivel_minimo)
        if claims and str(model.id) == str(claims.get("sub")):
            from wtforms.validators import ValidationError
            raise ValidationError("No puedes editar tu propia cuenta desde este panel.")

        nueva = form.nueva_contrasena.data
        if is_created and not nueva:
            from wtforms.validators import ValidationError
            raise ValidationError("La contraseña es requerida al crear un usuario")
        if nueva:
            model.password = nueva  # dispara Usuario.password (auth/models.py) — hashea una sola vez

        return super().on_model_change(form, model, is_created)


class RolAdminView(_AccesoMixin, ModelView):
    # Roles queda exclusivo de admin (nivel_minimo por defecto) — cambiar
    # el nivel/clave de un rol es más sensible que tocar el catálogo, y
    # un técnico no debería poder alterar los propios niveles con los que
    # se calculan sus permisos.
    column_default_sort = "nivel"
    # 'asignaciones'/'permisos' EXCLUIDOS — mismo bug real que se encontró
    # y arregló en UsuarioAdminView (ver el comentario grande ahí): son
    # relaciones uno-a-muchos/muchos-a-muchos que Flask-Admin expondría
    # como widget editable si no se excluyen, y aquí el alcance es peor —
    # 'asignaciones' es TODA la tabla usuario_rol que apunta a este rol,
    # de TODOS los usuarios que lo tienen, no solo uno.
    form_excluded_columns = ["asignaciones", "permisos"]


# ─── Catálogo — EXCLUSIVO DE ADMIN (nivel_minimo por defecto). Técnico
#     ya no administra el catálogo desde aquí — decisión explícita: lo
#     hace desde la app Ionic (ver frontend, sección de catálogo del
#     panel de administración). Este panel de Flask es solo de respaldo
#     para admin, no territorio de técnico en absoluto. ──────────────

class BombaAdminView(_AccesoMixin, ModelView):
    # can_delete=False: el borrado del catálogo tiene DOS pasos (baja
    # reversible y, aparte, borrado definitivo) y vive en la API, que además
    # deja instantánea en el historial y registro en auditoría. El botón de
    # Flask-Admin hace un DELETE directo sobre la fila y se los salta todos
    # — así se perdió un enlace de producto con su descuento. Para dar de
    # baja algo, la app Ionic; esta vista es de consulta y edición.
    can_delete = False

    column_searchable_list = ["clave", "marca", "modelo"]
    column_filters = ["tipo_bomba", "activo", "riesgo_stock"]
    column_default_sort = "marca"


class PanelSolarAdminView(_AccesoMixin, ModelView):
    # can_delete=False: el borrado del catálogo tiene DOS pasos (baja
    # reversible y, aparte, borrado definitivo) y vive en la API, que además
    # deja instantánea en el historial y registro en auditoría. El botón de
    # Flask-Admin hace un DELETE directo sobre la fila y se los salta todos
    # — así se perdió un enlace de producto con su descuento. Para dar de
    # baja algo, la app Ionic; esta vista es de consulta y edición.
    can_delete = False

    column_searchable_list = ["marca", "modelo"]
    column_filters = ["activo", "riesgo_stock"]
    column_default_sort = "marca"


class ControladorAdminView(_AccesoMixin, ModelView):
    # can_delete=False: el borrado del catálogo tiene DOS pasos (baja
    # reversible y, aparte, borrado definitivo) y vive en la API, que además
    # deja instantánea en el historial y registro en auditoría. El botón de
    # Flask-Admin hace un DELETE directo sobre la fila y se los salta todos
    # — así se perdió un enlace de producto con su descuento. Para dar de
    # baja algo, la app Ionic; esta vista es de consulta y edición.
    can_delete = False

    # 'bombas' EXCLUIDO — mismo patrón de bug que UsuarioAdminView/
    # RolAdminView (ver el comentario grande en UsuarioAdminView): es la
    # relación uno-a-muchos hacia Bomba.controlador_id: sin excluirla,
    # editar un controlador expondría un widget editable de TODAS las
    # bombas que lo referencian, con el mismo riesgo de reasignar/romper
    # esa relación por accidente.
    form_excluded_columns = ["bombas"]
    column_searchable_list = ["marca", "modelo"]
    column_filters = ["tipo", "activo", "riesgo_stock"]
    column_default_sort = "marca"



class ParcelaCultivoAdminView(_AccesoMixin, ModelView):
    """Lo que se sale de la norma en una parcela concreta.

    Normalmente esta tabla está VACÍA: la milpa maya se siembra de una vez
    y con un solo sistema de cintas, así que todo se hereda de la parcela.
    Una fila aquí dice «este cultivo va distinto».

    Un campo en blanco NO es cero: es «hereda». Por eso no hay valores por
    omisión en el formulario — ponerlos convertiría una herencia en un
    dato escrito, que es justo lo que esta tabla no debe hacer.
    """
    can_delete = True   # borrar una fila aquí es volver a heredar, no perder nada
    column_list = ["parcela_id", "cultivo", "separacion_cintas_m",
                   "ancho_mojado_m", "fecha_siembra"]
    column_filters = ["cultivo_id"]
    column_labels = {
        "separacion_cintas_m": "Separación entre cintas (m)",
        "ancho_mojado_m": "Ancho de banda húmeda (m)",
    }
    column_descriptions = {
        "separacion_cintas_m": "En blanco hereda la de la parcela.",
        "ancho_mojado_m": "En blanco hereda el de la parcela.",
        "fecha_siembra": (
            "Solo para resiembra escalonada. En blanco hereda la de la "
            "parcela, que es lo normal: la milpa se siembra de una vez."),
    }


class TuberiaAdminView(_AccesoMixin, ModelView):
    """Conducción y cinta de goteo.

    Lo que NO tiene esta pantalla, a propósito: un campo de caudal. Una
    tubería no tiene caudal máximo — tiene un diámetro interior, y el
    caudal sale de qué velocidad se acepte dentro, que la decide el
    escenario del cálculo. Ponerlo aquí lo haría parecer una propiedad
    del producto y congelaría una decisión donde nadie la vería.

    Por lo mismo, el campo obligatorio es `diametro_interior_mm` y no el
    nominal: un tubo "de 2 pulgadas" mide 51 mm por dentro, y la pérdida
    por fricción va con la quinta potencia inversa de ESE número.
    """
    can_delete = False   # mismo motivo que en las demás del catálogo
    column_searchable_list = ["marca", "modelo", "clase_presion"]
    column_filters = ["material", "activo", "riesgo_stock", "descontinuado"]
    column_default_sort = [("material", False), ("diametro_interior_mm", False)]
    column_list = [
        "marca", "modelo", "material", "diametro_nominal_pulg",
        "diametro_interior_mm", "clase_presion", "longitud_tramo_m",
        "precio_mxn", "proveedor", "activo", "riesgo_stock", "descontinuado",
    ]
    column_labels = {
        "diametro_nominal_pulg": "Ø nominal (pulg)",
        "diametro_interior_mm": "Ø INTERIOR (mm)",
        "longitud_tramo_m": "Tramo / rollo (m)",
        "precio_mxn": "Precio del tramo",
        "presion_max_kg_cm2": "Presión máx (kg/cm²)",
        "rugosidad_mm": "Rugosidad (mm)",
    }
    column_descriptions = {
        "diametro_interior_mm": (
            "El de adentro, no el del nombre comercial. Es el que entra en "
            "Darcy-Weisbach."),
        "longitud_tramo_m": (
            "Como se vende: 6 m el tubo de PVC, 50 o 100 el rollo de "
            "poliducto, 3050 el rollo de cinta."),
        "precio_mxn": (
            "Del tramo o rollo completo, no del metro. El precio por metro "
            "se calcula."),
        "rugosidad_mm": "PVC y polietileno ≈ 0.0015. Solo cambia si la pared no es lisa.",
    }


class EnlaceProductoAdminView(_AccesoMixin, ModelView):
    """Tiendas donde comprar cada producto — varias por producto.

    Existe aquí además de en la app Ionic porque se pidió poder hacerlo
    desde los dos sitios. Es la MISMA tabla, así que lo que se capture en
    cualquiera de los dos lo ve el otro.

    OJO al editar precios aquí: un enlace de `origen='manual'` está
    protegido de la tarea automática (ver verificar_precios_catalogo), y
    poner `origen='rutina'` a mano lo deja expuesto a que la corrida
    diaria lo sobrescriba. Si el precio se confirmó por teléfono con el
    distribuidor, debe quedarse en 'manual'.

    `precio_observado_mxn` es de solo referencia: es lo que la rutina vio
    en un enlace manual pero NO aplicó, para que una persona decida.
    """
    # can_delete=False: el borrado del catálogo tiene DOS pasos (baja
    # reversible y, aparte, borrado definitivo) y vive en la API, que además
    # deja instantánea en el historial y registro en auditoría. El botón de
    # Flask-Admin hace un DELETE directo sobre la fila y se los salta todos
    # — así se perdió un enlace de producto con su descuento. Para dar de
    # baja algo, la app Ionic; esta vista es de consulta y edición.
    can_delete = False

    column_list = [
        "tipo_producto", "producto_id", "tienda", "precio_mxn", "moneda",
        "descuento_pct", "descuento_vigente_hasta", "origen", "activo",
        "precio_verificado_en",
    ]
    column_searchable_list = ["tienda", "url"]
    column_filters = ["tipo_producto", "origen", "activo", "principal", "moneda"]
    column_default_sort = ("precio_verificado_en", True)
    # Se calculan solos en la tarea de precios; escribirlos a mano dejaría
    # un rastro de conversión que no corresponde a ninguna consulta real.
    form_excluded_columns = ["tipo_cambio", "tipo_cambio_fecha", "precio_observado_en"]
    column_labels = {
        "tipo_producto": "Tipo",
        "producto_id": "Id del producto",
        "precio_mxn": "Precio (MXN)",
        "precio_original": "Precio publicado",
        "descuento_pct": "Descuento %",
        "descuento_precio_antes_mxn": "Antes de la oferta",
        "descuento_vigente_hasta": "La oferta vence el",
        "precio_verificado_en": "Verificado",
        "precio_observado_mxn": "La tienda marca (sin aplicar)",
        "origen": "Capturado por",
    }


class HistorialPrecioAdminView(_AccesoMixin, ModelView):
    # Solo lectura — es un log generado por la tarea Celery
    # verificar_precios_catalogo, no algo que se edite a mano.
    can_create = False
    can_edit = False
    can_delete = False
    column_filters = ["tipo_producto", "exito", "descuento_detectado"]
    column_default_sort = ("capturado_en", True)


class _SoloLectura(_AccesoMixin, ModelView):
    """Tabla que solo se consulta. Ni crear, ni editar, ni borrar.

    Son registros que NACEN de un hecho —una acción auditada, una captura
    de precio, una versión archivada— y editarlos a mano es falsificar el
    historial, no corregirlo. Se pueden mirar y filtrar, que es para lo que
    se viene aquí.
    """
    can_create = False
    can_edit = False
    can_delete = False
    can_view_details = True


class ProductoCandidatoAdminView(_SoloLectura):
    """Lo que `descubrir_productos_candidatos` encontró buscando en la web
    abierta — SOLO LECTURA a propósito, y no por descuido.

    "Aprobar" un candidato no es poner `estado = 'aprobado'`: crea (o
    actualiza) el producto real Y su enlace de compra, con instantánea de
    versión y registro de auditoría (ver POST /api/catalogo/candidatos/
    <id>/aprobar). Un formulario de Flask-Admin editando `estado` a mano
    saltaría todo eso y dejaría el candidato marcado 'aprobado' sin que
    nada de lo que ese estado promete haya pasado en realidad — un
    candidato fantasma.

    Aprobar/descartar se hace desde la app Ionic (`/admin` → Catálogo →
    Candidatos), a la que también entra el admin — mismo nivel mínimo
    (investigador) que técnico. Esta vista es para mirar y filtrar rápido
    sin salir de `/interno`.
    """
    column_list = [
        "tipo_producto", "marca", "modelo", "tienda", "precio_mxn",
        "en_peninsula", "envia_zona_rural", "producto_relacionado_id",
        "estado", "encontrado_en",
    ]
    column_searchable_list = ["marca", "modelo", "titulo_pagina", "tienda", "url"]
    column_filters = ["tipo_producto", "estado", "en_peninsula", "envia_zona_rural"]
    column_default_sort = ("encontrado_en", True)
    column_labels = {
        "tipo_producto": "Tipo",
        "precio_mxn": "Precio (MXN)",
        "en_peninsula": "¿Península?",
        "envia_zona_rural": "¿Envía zona rural?",
        "producto_relacionado_id": "Posible actualización de",
        "señas_ubicacion": "Señas de ubicación",
        "consulta_busqueda": "Consulta que lo encontró",
        "encontrado_en": "Encontrado",
    }


class ParcelaAdminView(_AccesoMixin, ModelView):
    """Parcelas trazadas por los usuarios.

    `geom`/`centroide` EXCLUIDOS del formulario: son geometrías PostGIS y
    Flask-Admin las renderizaría como una caja de texto con el WKB crudo —
    un guardado accidental dejaría la parcela sin forma. Se dibujan en el
    mapa de la app, que es donde se editan.
    """
    form_excluded_columns = ["geom", "centroide", "celdas", "rejilla_meta"]
    column_exclude_list = ["geom", "centroide", "rejilla_meta", "uuid"]
    column_searchable_list = ["nombre"]
    column_filters = ["estado_parcela", "ciclo_riego"]
    column_default_sort = ("created_at", True)
    can_delete = False
    can_create = False


class ProyectoAdminView(_AccesoMixin, ModelView):
    """Dimensionamientos guardados.

    Sin crear ni borrar: un proyecto nace del cálculo (calculos/brain.py) y
    escribirlo a mano aquí produciría números que ninguna fórmula respalda.
    Se deja editar por si hay que corregir el nombre o el estado.
    """
    column_exclude_list = ["uuid"]
    column_searchable_list = ["nombre_proyecto"]
    column_filters = ["estado_proyecto", "metodo_demanda"]
    column_default_sort = ("created_at", True)
    form_excluded_columns = ["resultados", "uuid"]
    can_create = False
    can_delete = False


class ReporteAdminView(_SoloLectura):
    """Documentos PDF generados, con descarga.

    `archivo_url` es una ruta del sistema de archivos del CONTENEDOR
    (/var/lib/simdes/reportes/...). Enseñarla a secas no sirve de nada
    —nadie puede abrirla desde su navegador— así que se sustituye por un
    enlace de descarga, que es lo que se viene a hacer aquí.
    """
    column_searchable_list = ["titulo"]
    column_filters = ["tipo"]
    column_default_sort = ("created_at", True)
    # Fuera la ruta interna: en su lugar va la columna `descarga`.
    column_exclude_list = ["archivo_url", "hash_archivo"]
    column_list = ["created_at", "tipo", "titulo", "proyecto", "usuario",
                   "tamano_bytes", "descarga"]
    column_labels = {"created_at": "Generado", "tamano_bytes": "Tamaño",
                     "descarga": "Archivo"}

    def _columna_descarga(self, contexto, fila, nombre):
        from markupsafe import Markup
        from pathlib import Path

        if not fila.archivo_url or not Path(fila.archivo_url).is_file():
            # La fila existe y el archivo no: pasa si se restauró la base
            # sin el volumen. Se dice, en vez de ofrecer un enlace que da 404.
            return Markup('<span style="color:var(--text-muted,#6e7372)">'
                          'no está en el servidor</span>')
        # url_for arma la ruta con el id numérico de la fila: no hay texto del usuario aquí.
        return Markup(  # nosec B704
            '<a href="{}">Descargar</a>'.format(
                url_for(".descargar", reporte_id=fila.id))
        )

    column_formatters = {"descarga": _columna_descarga}

    @expose("/descargar/<int:reporte_id>")
    def descargar(self, reporte_id):
        """Entrega el PDF.

        No reusa GET /api/reportes/<id>/archivo porque esa ruta exige el
        CSRF de doble cookie que los enlaces de este panel no llevan (mismo
        motivo por el que `_claims_desde_cookie` existe). El permiso sí se
        comprueba igual: `is_accessible` ya corrió, y este panel es solo de
        admin.
        """
        from pathlib import Path

        from flask import send_file

        if not self.is_accessible():
            return self.inaccessible_callback("descargar")

        from app.reportes.models import Reporte
        reporte = db.session.get(Reporte, reporte_id)
        if reporte is None:
            abort(404)
        ruta = Path(reporte.archivo_url or "")
        if not ruta.is_file():
            abort(410)
        return send_file(ruta, mimetype="application/pdf",
                         as_attachment=True, download_name=ruta.name)


class AuditoriaAdminView(_SoloLectura):
    """Quién hizo qué. La tabla que más se consulta cuando algo salió mal.

    `datos_antes`/`datos_despues` son JSON y ya han servido para recuperar
    un registro borrado por accidente (ver la migración
    d8e3f5a91c60_enlace_soft_delete_historial), así que se dejan visibles
    en el detalle.
    """
    column_searchable_list = ["accion", "tabla_afectada"]
    column_filters = ["accion", "tabla_afectada"]
    column_default_sort = ("created_at", True)
    column_exclude_list = ["datos_antes", "datos_despues"]


class VersionProductoAdminView(_SoloLectura):
    """Versiones archivadas del catálogo. Restaurar una se hace desde la
    app, que archiva antes el estado actual; desde aquí solo se consultan."""
    column_filters = ["tipo_producto", "motivo"]
    column_default_sort = ("creado_en", True)


class CultivoAdminView(_AccesoMixin, ModelView):
    """Cultivos y su coeficiente Kc.

    `kc_medio` es el que consume el dimensionamiento: la app lo pondera por
    la superficie de cada celda de la parcela y lo manda al cálculo. Un Kc
    mal puesto aquí desplaza TODO el resultado —déficit, potencia, número
    de paneles y costo—, así que es de las pocas tablas donde una edición a
    mano tiene consecuencias inmediatas en lo que se le propone a alguien.

    `parcelas` excluido del formulario: es la relación uno-a-muchos hacia
    Parcela y Flask-Admin la expondría como un widget editable de todas las
    parcelas que usan este cultivo, con el mismo riesgo de reasignarlas por
    accidente que ya se documentó en UsuarioAdminView.
    """
    form_excluded_columns = ["parcelas", "created_at"]
    column_list = ["clave", "nombre", "nombre_cientifico", "kc_inicial",
                   "kc_medio", "kc_final", "profundidad_raiz_m", "ciclo_dias",
                   "activo", "deleted_at"]
    column_searchable_list = ["clave", "nombre", "nombre_cientifico"]
    # `deleted_at` a la vista y filtrable: si no, una fila en la papelera se
    # ve aquí igual que una viva y se edita creyendo que sigue en uso.
    column_filters = ["activo", "deleted_at"]
    column_default_sort = "nombre"
    can_delete = False


class MetodoRiegoAdminView(_AccesoMixin, ModelView):
    """Métodos de riego, con lo que el cálculo necesita de cada uno.

    `aprovechamiento` (0 a 1) es cuánta del agua aplicada llega a la
    planta, y `presion_m` la carga que hay que darle al emisor para que
    funcione. Los dos entran directo al dimensionamiento.

    Estos números vivían ADEMÁS escritos en el código, y no coincidían con
    los de aquí: el cálculo usaba los del código, así que esta tabla estaba
    de adorno. Ya no. Editar una fila cambia el resultado del siguiente
    dimensionamiento, comprobado.
    """
    form_excluded_columns = ["parcelas", "created_at"]
    column_list = ["clave", "nombre", "aprovechamiento", "presion_m",
                   "activo", "deleted_at"]
    column_searchable_list = ["clave", "nombre"]
    column_filters = ["activo", "deleted_at"]
    column_default_sort = "clave"
    can_delete = False


class _PresetAdminView(_AccesoMixin, ModelView):
    """Base de los tres catálogos de presets del asistente de parcela.

    Los tres tienen la misma forma y el mismo propósito: ofrecerle al
    agricultor opciones en SU lenguaje para un dato que, si no, saldría de
    un supuesto fijo escondido en el código. Y los tres se administran
    aquí, y no desde la app, porque quien sabe qué valores son razonables
    en esta zona es un técnico, no quien traza su parcela.

    ── La excepción de nivel de todo el panel ──────────────────────────

    El resto del panel es de admin (nivel 80) y estas tres vistas bajan a
    50, que es el del técnico. No es un descuido: es justamente el punto.
    Quien conoce la separación con la que se siembra aquí, cómo se porta
    el kankab al regarlo o cuántos codos lleva un tendido real es el
    técnico que va a campo, no el administrador del sistema. Dejar estos
    catálogos solo en manos de admin significaba que nadie con el criterio
    para corregirlos podía tocarlos.

    Lo que NO se abre es el resto: usuarios, catálogo de equipo, auditoría
    y proyectos siguen en 80. Flask-Admin oculta del menú las vistas cuyo
    `is_accessible` da falso, así que un técnico entra a `/interno` y ve
    estas tres y nada más.

    ── Lo demás que comparten ──────────────────────────────────────────

    `como_se_reconoce` es la columna que los hace usables y por eso está a
    la vista en la lista: un agricultor sabe si su tierra encharca o si la
    manguera da vueltas, pero no va a saber decir "franco-arcilloso" ni
    contar los codos de su tendido. Si esa descripción no está en sus
    términos, la opción no sirve aunque el número sea correcto.

    `activo` en vez de borrar: una parcela ya calculada puede estar
    apuntando a la fila, así que se retira de la lista sin romper el
    histórico. Por eso `can_delete = False`.
    """
    # Ver el porqué arriba. NIVEL_INVESTIGADOR (50) es el nivel del rol
    # `tecnico` (auth.rol), no un número suelto.
    nivel_minimo = NIVEL_INVESTIGADOR

    column_searchable_list = ["clave", "nombre"]
    column_filters = ["activo"]
    column_default_sort = "orden"
    can_delete = False


class SeparacionCintaPresetAdminView(_PresetAdminView):
    """De cuánto en cuánto va la cinta de goteo.

    Es el ÚLTIMO respaldo: solo se usa cuando el cultivo no trae una
    sugerida y nadie midió la real. Ver `SeparacionCintaPreset`.
    """
    # `eje` en primer lugar visible: la tabla guarda DOS magnitudes
    # distintas (de cinta a cinta, y de gotero a gotero a lo largo de la
    # misma cinta) y sin esa columna se leerían revueltas.
    column_list = ["orden", "eje", "clave", "nombre", "como_se_reconoce",
                   "separacion_m", "fuente", "activo"]


class TexturaSueloAdminView(_PresetAdminView):
    """Cómo reparte el agua el suelo, que es lo que fija el ancho de la
    banda húmeda del goteo. No es del cultivo ni del emisor: es del suelo.
    """
    # `fuente` a la vista: hoy está vacía en las tres filas, y eso es
    # justo lo que hay que ver. Estos anchos son el numerador de la
    # fracción mojada de todo el goteo del sistema.
    column_list = ["orden", "clave", "nombre", "nombre_maya", "equivalencia_wrb",
                   "como_se_reconoce", "ancho_mojado_m", "fuente", "activo"]


class TemporadaSiembraAdminView(_PresetAdminView):
    """Cuándo se siembra: ventanas de fechas. El cálculo prueba cada fecha
    de la ventana y dimensiona con la peor. `fin` antes que `inicio` en el
    calendario = la ventana cruza el año.
    """
    column_list = ["orden", "clave", "nombre", "como_se_reconoce", "inicio_mes",
                   "inicio_dia", "fin_mes", "fin_dia", "fuente", "activo"]


class AccesoriosPresetAdminView(_PresetAdminView):
    """Qué lleva la tubería entre el pozo y la parcela.

    `accesorios` es un JSON `{tipo: cantidad}` y los tipos válidos son las
    claves de `calculos.accesorio_k`, la tabla de factores K (hoy: te,
    codo_90, codo_45, valvula_compuerta, valvula_globo, check,
    filtro_malla y reduccion). Un tipo mal escrito no revienta nada: suma
    cero y desaparece del cálculo en silencio, que es peor. Conviene
    copiar la clave de esa tabla tal cual al editar.

    Estas cantidades entran en la CDT que la bomba tiene que vencer, así
    que suponer de menos elige una bomba que se queda corta.
    """
    column_list = ["orden", "clave", "nombre", "como_se_reconoce",
                   "accesorios", "activo"]


class NotaPresupuestoAdminView(_AccesoMixin, ModelView):
    """Las líneas de "Este presupuesto no incluye" que salen en el
    documento y en la app. `orden` decide el orden; `activo` la oculta sin
    borrarla."""
    can_create = True
    can_delete = True
    column_list = ["orden", "texto", "activo"]
    column_default_sort = ("orden", False)
    form_columns = ["orden", "texto", "activo"]


class ParametroFichaAdminView(_AccesoMixin, ModelView):
    """La ficha de cada parámetro (nombre, tema, qué mueve, rango esperado)
    que lee la Guía del panel. La `clave` es la de `calculos.parametro`: se
    fija al crear y no se edita, por la misma razón que allá."""
    can_create = True
    can_delete = True
    column_list = ["clave", "nombre", "grupo", "orden", "rango_min", "rango_max", "afecta"]
    column_default_sort = ("orden", False)
    form_columns = ["clave", "nombre", "grupo", "orden", "rango_min", "rango_max",
                    "rango_fuente", "afecta", "efecto"]
    form_edit_rules = form_columns[1:]


class ParametroAdminView(_AccesoMixin, ModelView):
    """Los números con los que calcula el motor.

    Aquí se toca el resultado del dimensionamiento de todo el sistema, así
    que la pantalla enseña de dónde salió cada valor y a qué escenario
    pertenece.

    CRUD completo, con la misma regla que ya aplica
    POST/DELETE /api/calculos/parametros:

      · Crear pide `clave` y `escenario` — ESE es el único momento en que
        esa identidad nace. `escenario` es un desplegable cerrado a los dos
        que el motor conoce (`ESCENARIOS`, ver
        `calculos/modelos_parametro.py`): cualquier otro texto no lo
        consultaría nunca `calculos/parametros.py::cargar`, y crear uno así
        sería una fila muerta con apariencia de dato real.
      · Editar NO deja tocar `clave` ni `escenario` (`form_edit_rules`):
        son la identidad de la fila, y renombrar una desde aquí dejaría al
        motor buscando algo que ya no existe y cayendo al respaldo sin
        avisar.
      · Borrar no necesita papelera ni permanente: esta tabla no tiene
        `deleted_at`. Si la clave borrada es de las que el motor SÍ lee, el
        respaldo de `cargar()` la cubre sola en cuanto la fila desaparece
        —la misma red de seguridad que ya usa GET /api/calculos/parametros
        cuando la migración todavía no sembró algo—; si es una clave que
        nadie consume, el borrado no cambia nada del cálculo.

    La API equivalente es GET/POST/PATCH/DELETE /api/calculos/parametros,
    que además valida los rangos (una fracción entre 0 y 1, una carga en
    metros entre 0 y 500); esta vista es el respaldo de siempre.
    """
    can_create = True
    can_delete = True
    column_list = ["clave", "escenario", "valor", "unidad", "fuente", "actualizado_en"]
    column_searchable_list = ["clave", "fuente"]
    column_filters = ["escenario", "clave"]
    column_default_sort = [("clave", False), ("escenario", False)]
    # Reglas DISTINTAS para crear y editar — no un solo `form_columns`—
    # porque son las únicas dos que no coinciden: `clave`/`escenario` se
    # fijan al nacer la fila y ya no se tocan.
    form_create_rules = ["clave", "escenario", "valor", "unidad", "fuente", "descripcion"]
    form_edit_rules = ["valor", "fuente", "descripcion"]
    # Desplegable cerrado, no una caja de texto libre — mismo motivo que la
    # validación de la API (`escenario not in ESCENARIOS` → 400).
    form_choices = {"escenario": [(e, e) for e in ESCENARIOS]}
    column_descriptions = {
        "escenario": "neutro = el prudente, el que usa la app. "
                     "estudio = los supuestos del informe de Valladolid.",
        "fuente": "De dónde sale el número. No es adorno: es lo que permite "
                  "discutirlo.",
    }

    def on_model_change(self, form, model, is_created):
        # Mismo 409 que ya da la API: (clave, escenario) es la identidad de
        # la fila, y sin este guard Flask-Admin dejaría crear dos filas
        # para el mismo par — `cargar()` se quedaría con la que la consulta
        # de SQLAlchemy devolviera primero, sin avisar de que hay otra.
        if is_created:
            from app.calculos.modelos_parametro import ParametroIngenieria as _Parametro
            if _Parametro.query.filter_by(clave=model.clave, escenario=model.escenario).first():
                from wtforms.validators import ValidationError
                raise ValidationError(
                    f"Ya existe '{model.clave}' para el escenario '{model.escenario}'.")
        return super().on_model_change(form, model, is_created)


def init_admin_panel(app):
    """Registra el panel en /interno. Llamar desde create_app() DESPUÉS de
    registrar los blueprints de /api/... (necesita eximirlos, ver abajo)."""
    app.config.setdefault("WTF_CSRF_TIME_LIMIT", None)
    csrf = CSRFProtect(app)

    # CSRFProtect de Flask-WTF, por defecto, protege TODAS las rutas de la
    # app (cualquier POST/PUT/PATCH/DELETE) — incluida toda la API JSON de
    # /api/..., que ya tiene su propio esquema CSRF (doble cookie de
    # Flask-JWT-Extended, cabecera X-CSRF-TOKEN) y NO envía el token de
    # sesión que Flask-WTF espera. Sin este exempt, login/register y
    # cualquier endpoint que muta estado se rompen con "CSRF token
    # missing" — se detectó justo así en pruebas en vivo. Solo debe
    # proteger las rutas propias que registra Flask-Admin más abajo.
    # La lista NO se escribe a mano. Estuvo hardcodeada y pasó lo previsible:
    # al añadir los blueprints `panel` y `reportes` quedaron fuera y sus POST
    # empezaron a devolver 400 "The CSRF session token is missing" — un error
    # que además apunta al sitio equivocado (parece del JWT y es de Flask-WTF).
    # Se deduce del mapa de rutas ya registrado: todo lo que sirve bajo /api/
    # usa el esquema CSRF del JWT y queda exento; lo que registre Flask-Admin
    # después, no.
    _de_api = {r.endpoint.split(".")[0] for r in app.url_map.iter_rules()
               if r.rule.startswith("/api/") and "." in r.endpoint}
    for _bp_name in sorted(_de_api):
        _bp = app.blueprints.get(_bp_name)
        if _bp is not None:
            csrf.exempt(_bp)

    from app.auth.models import Usuario, Rol
    from app.audit.models import Auditoria
    from app.calculos.models import ProyectoDimensionamiento
    from app.calculos.modelos_parametro import NotaPresupuesto, ParametroFicha, ParametroIngenieria
    from app.catalogo.models import (
        Bomba, PanelSolar, Controlador, Tuberia, HistorialPrecio,
        EnlaceProducto, VersionProducto, ProductoCandidato,
    )
    from app.parcelas.models import (
        AccesoriosPreset, Cultivo, MetodoRiego, Parcela, ParcelaCultivo,
        SeparacionCintaPreset, TemporadaSiembra, TexturaSuelo)
    from app.reportes.models import Reporte

    admin = Admin(
        app,
        name="Panel interno",
        theme=Bootstrap4Theme(swatch="flatly"),
        # `url` y `static_url_path` juntos: sin el segundo, Flask-Admin
        # sigue sirviendo su CSS/JS bajo /admin/static y en producción eso
        # se lo lleva el frontend — el panel cargaría sin estilos.
        url="/interno",
        static_url_path="/interno/static",
        index_view=SimdesAdminIndexView(url="/interno"),
    )
    admin.add_view(UsuarioAdminView(Usuario, db.session, name="Usuarios", category="Cuentas"))
    admin.add_view(RolAdminView(Rol, db.session, name="Roles", category="Cuentas"))
    admin.add_view(BombaAdminView(Bomba, db.session, name="Bombas", category="Catálogo"))
    admin.add_view(PanelSolarAdminView(PanelSolar, db.session, name="Paneles solares", category="Catálogo"))
    admin.add_view(ControladorAdminView(Controlador, db.session, name="Controladores", category="Catálogo"))
    admin.add_view(TuberiaAdminView(Tuberia, db.session, name="Tuberías y cinta", category="Catálogo"))
    admin.add_view(EnlaceProductoAdminView(EnlaceProducto, db.session, name="Tiendas", category="Catálogo"))
    admin.add_view(HistorialPrecioAdminView(HistorialPrecio, db.session, name="Historial de precios", category="Catálogo"))
    admin.add_view(ProductoCandidatoAdminView(ProductoCandidato, db.session, name="Candidatos (web)", category="Catálogo"))

    # Salir, a la vista. Un admin ya no entra a la app Ionic (App.jsx lo
    # trae aquí antes de montar nada), así que sin este enlace el único
    # botón de cerrar sesión quedaba en una app a la que no puede llegar.
    admin.add_view(CultivoAdminView(Cultivo, db.session, name="Cultivos y Kc", category="Agronomía"))
    admin.add_view(MetodoRiegoAdminView(MetodoRiego, db.session, name="Métodos de riego", category="Agronomía"))
    # Los tres catálogos de opciones que ve el agricultor en el asistente.
    # Estaban sembrados por migración y sin forma de tocarlos: para agregar
    # una separación o corregir un ancho de banda había que escribir otra
    # migración. Ahora los mantiene quien sabe, sin desplegar.
    admin.add_view(SeparacionCintaPresetAdminView(
        SeparacionCintaPreset, db.session,
        name="Separaciones de cinta", category="Agronomía"))
    admin.add_view(TexturaSueloAdminView(
        TexturaSuelo, db.session, name="Texturas de suelo", category="Agronomía"))
    admin.add_view(TemporadaSiembraAdminView(
        TemporadaSiembra, db.session, name="Temporadas de siembra", category="Agronomía"))
    admin.add_view(AccesoriosPresetAdminView(
        AccesoriosPreset, db.session,
        name="Accesorios de la conducción", category="Agronomía"))
    admin.add_view(ParametroAdminView(ParametroIngenieria, db.session, name="Parámetros del cálculo", category="Agronomía"))
    admin.add_view(ParametroFichaAdminView(ParametroFicha, db.session, name="Guía de parámetros", category="Agronomía"))
    admin.add_view(NotaPresupuestoAdminView(NotaPresupuesto, db.session,
                                            name="Lo que no incluye el presupuesto",
                                            category="Agronomía"))
    admin.add_view(ParcelaAdminView(Parcela, db.session, name="Parcelas", category="Operación"))
    admin.add_view(ParcelaCultivoAdminView(ParcelaCultivo, db.session,
                                           name="Riego por cultivo",
                                           category="Operación"))
    admin.add_view(ProyectoAdminView(ProyectoDimensionamiento, db.session, name="Proyectos", category="Operación"))
    admin.add_view(ReporteAdminView(Reporte, db.session, name="Documentos", category="Operación"))
    admin.add_view(VersionProductoAdminView(VersionProducto, db.session, name="Versiones", category="Catálogo"))
    admin.add_view(AuditoriaAdminView(Auditoria, db.session, name="Auditoría", category="Cuentas"))

    admin.add_link(MenuLink(name="Cerrar sesión", url="/interno/salir"))
    return admin
