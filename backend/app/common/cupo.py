"""Los topes por usuario (proyectos dimensionados, parcelas del invitado) y su candado.

Contar y luego insertar es una carrera: dos peticiones contaban 11 y las dos
entraban. Todo el que CREE o REVIVA (restaurar de la papelera) algo que cuenta
toma primero el mismo candado por usuario (`candado_de_usuario`, un advisory
lock de Postgres que dura hasta el commit/rollback de la transacción) y cuenta
después. No hay excepción de admin: el cupo es del DUEÑO de la fila.
"""
from __future__ import annotations

from app import db


def candado_de_usuario(usuario_id) -> None:
    """Bloquea hasta el fin de la transacción a quien quiera tocar el cupo del
    mismo usuario. Llamarlo en la MISMA transacción que inserta, sin commit
    entre medias."""
    db.session.execute(db.text("SELECT pg_advisory_xact_lock(7001, :u)"), {"u": int(usuario_id)})


def proyectos_usados(usuario_id) -> int:
    """Proyectos vivos cuya PARCELA sigue viva (lo que cuenta para el tope)."""
    from app.calculos.models import ProyectoDimensionamiento as P
    from app.parcelas.models import Parcela
    return P.query.join(Parcela, Parcela.id == P.parcela_id).filter(
        P.usuario_id == int(usuario_id), P.deleted_at.is_(None), Parcela.deleted_at.is_(None),
    ).count()


def parcelas_vivas(usuario_id) -> int:
    from app.parcelas.models import Parcela
    return Parcela.query.filter(Parcela.usuario_id == int(usuario_id), Parcela.deleted_at.is_(None)).count()


def cuerpo_limite_proyectos(usados: int) -> dict:
    from app.data import MAX_PROYECTOS_POR_USUARIO
    return {
        "error": (f"Llegaste al límite de {MAX_PROYECTOS_POR_USUARIO} parcelas "
                  "calculadas del piloto. Elimina alguna para calcular "
                  "otra; el trazo de tus parcelas no se toca."),
        "codigo": "limite_proyectos",
        "limite": MAX_PROYECTOS_POR_USUARIO,
        "usados": usados,
    }


def cuerpo_limite_invitado() -> dict:
    from app.gis.routes import MAX_PARCELAS_INVITADO
    from app.common.decorators import rechazo_de_invitado
    return rechazo_de_invitado(f"tener más de {MAX_PARCELAS_INVITADO} parcelas",
                               limite_parcelas=MAX_PARCELAS_INVITADO,
                               detalle="Borra una en Mis parcelas o crea tu cuenta.")[0].get_json()


def es_invitado_el_dueno(usuario_id) -> bool:
    from app.auth.models import Usuario
    return bool(db.session.query(Usuario.es_invitado).filter(Usuario.id == int(usuario_id)).scalar())


def antes_de_restaurar(dueno_id) -> tuple[int, int]:
    """Toma el candado del dueño y devuelve (proyectos, parcelas) que ya cuentan."""
    candado_de_usuario(dueno_id)
    return proyectos_usados(dueno_id), parcelas_vivas(dueno_id)


def despues_de_restaurar(dueno_id, antes: tuple[int, int]) -> None:
    """Tras mutar (sin commit): si lo restaurado hizo subir una cuenta por
    encima de su tope, `ErrorFila` 409 (el SAVEPOINT / rollback lo deshace)."""
    from app.common.masivo import ErrorFila
    from app.data import MAX_PROYECTOS_POR_USUARIO
    db.session.flush()
    proy, parc = proyectos_usados(dueno_id), parcelas_vivas(dueno_id)
    if proy > antes[0] and proy > MAX_PROYECTOS_POR_USUARIO:
        cuerpo = cuerpo_limite_proyectos(antes[0])
        raise ErrorFila(cuerpo["error"], 409, extra={k: v for k, v in cuerpo.items() if k != "error"})
    from app.gis.routes import MAX_PARCELAS_INVITADO
    if parc > antes[1] and parc > MAX_PARCELAS_INVITADO and es_invitado_el_dueno(dueno_id):
        cuerpo = cuerpo_limite_invitado()
        raise ErrorFila(cuerpo["error"], 409, extra={k: v for k, v in cuerpo.items() if k != "error"})
