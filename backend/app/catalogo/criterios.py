"""Criterios de admisión al catálogo — qué producto entra y cuál no.

Este archivo existe para que la decisión no dependa de quién esté buscando
ese día. Al investigar componentes para el sistema (bombas, paneles,
controladores) aparecen cientos de opciones; sin una regla escrita se
cuelan productos que técnicamente sirven pero que un agricultor de Yucatán
no puede comprar ni reponer.

Los criterios son los que se pidieron explícitamente:

  1. YUCATÁN. Que se consiga en la península — de preferencia con
     distribuidor en Mérida o en la cabecera municipal, no solo "envío a
     todo México" desde Guadalajara. Una bomba que tarda dos semanas en
     llegar deja una milpa sin riego dos semanas.

  2. ACCESO FÁCIL. Que se pueda comprar sin trámite de mayorista, sin
     pedido mínimo por volumen y sin tener que ser instalador
     certificado.

  3. RECURRENTE. Que el modelo lleve tiempo en el mercado y siga
     surtiéndose. Un modelo nuevo cada temporada no sirve: cuando se
     queme, hay que poder reponer LA MISMA pieza, no rediseñar el
     sistema.

  4. BIEN VALORADO. Que haya experiencia real de uso a favor —
     recomendación de usuarios, de instaladores de la zona o del
     programa técnico. No basta con que la ficha se vea bien.

  5. SURTIDO. Que esté en existencia cuando se busque. Un modelo
     perfecto que lleva tres visitas agotado no es una opción: es una
     espera. La rutina de precios lo marca sola (`riesgo_stock`) cuando
     lo encuentra agotado varias corridas seguidas.

  6. DOS CAMINOS PARA COMPRARLO. Que se pueda conseguir presencial Y en
     línea, o al menos que conste cuál de los dos. Una ferretería en
     Mérida sirve al que puede ir; el envío sirve al que está en Peto. Un
     catálogo con un solo camino deja fuera a la mitad.

Cómo se usan: `evaluar()` devuelve un dictamen con los criterios que
cumple y los que no. NO decide sola — un producto que falla un criterio
puede entrar igual si alguien lo justifica por escrito (`justificacion`),
que es distinto de que entre sin que nadie se dé cuenta.
"""
from dataclasses import dataclass, field

# Municipios/ciudades con distribución real conocida en la península.
# No es una lista cerrada: es el punto de partida para juzgar el criterio
# 1, y crece conforme se confirmen proveedores locales.
PLAZAS_PENINSULA = {
    "mérida", "merida", "valladolid", "tizimín", "tizimin", "ticul",
    "progreso", "motul", "oxkutzcab", "tekax", "izamal", "peto",
    "campeche", "chetumal", "cancún", "cancun", "playa del carmen",
}

# Años mínimos que un modelo debe llevar surtiéndose para considerarse
# recurrente. Cuatro es aproximadamente el tiempo tras el cual ya hay
# refacciones de terceros y técnicos que lo conocen.
ANIOS_MIN_RECURRENCIA = 4


@dataclass
class Dictamen:
    """Resultado de evaluar un producto contra los criterios."""
    cumple: list[str] = field(default_factory=list)
    falla: list[str] = field(default_factory=list)
    dudoso: list[str] = field(default_factory=list)

    @property
    def admisible(self) -> bool:
        """Admisible solo si no falla ninguno. Los dudosos NO bloquean,
        pero quedan señalados para que alguien los confirme — un dato que
        no se pudo comprobar no es lo mismo que uno que se comprobó y salió
        mal."""
        return not self.falla

    def to_dict(self) -> dict:
        return {
            "admisible": self.admisible,
            "cumple": self.cumple,
            "falla": self.falla,
            "dudoso": self.dudoso,
        }


def evaluar(
    *,
    plazas_venta: list[str] | None = None,
    envia_a_yucatan: bool | None = None,
    venta_a_publico: bool | None = None,
    pedido_minimo_piezas: int | None = None,
    anios_en_mercado: int | None = None,
    descontinuado: bool = False,
    recomendaciones: int | None = None,
    respaldo_tecnico: bool | None = None,
    riesgo_stock: bool | None = None,
    tipos_tienda: list[str] | None = None,
) -> Dictamen:
    """Evalúa un candidato. Todo argumento en None significa "no se pudo
    averiguar" y cae en `dudoso`, nunca en `cumple`: dar por bueno lo que
    no se comprobó es justo como se llenó el catálogo la primera vez.
    """
    d = Dictamen()

    # ── 1. Yucatán ──────────────────────────────────────────────────────
    plazas = {p.strip().lower() for p in (plazas_venta or [])}
    if plazas & PLAZAS_PENINSULA:
        d.cumple.append("1-yucatan: tiene punto de venta en la península")
    elif envia_a_yucatan is True:
        d.dudoso.append(
            "1-yucatan: solo envío a Yucatán, sin distribuidor local. "
            "Hay que confirmar tiempo de entrega y quién da servicio si falla"
        )
    elif envia_a_yucatan is False:
        d.falla.append("1-yucatan: no se consigue ni se envía a la península")
    else:
        # FALLA, no "dudoso": el catálogo existe para decirle a alguien
        # dónde comprar. Un producto del que no se averiguó dónde se
        # consigue no cumple ese propósito, por buenas que sean sus
        # especificaciones — así se llenó el catálogo la primera vez y por
        # eso 17 paneles quedaron sin un solo proveedor.
        d.falla.append("1-yucatan: no se averiguó dónde se consigue")

    # ── 2. Acceso fácil ─────────────────────────────────────────────────
    if venta_a_publico is False:
        d.falla.append("2-acceso: solo mayoristas o instaladores certificados")
    elif pedido_minimo_piezas is not None and pedido_minimo_piezas > 1:
        d.falla.append(f"2-acceso: pedido mínimo de {pedido_minimo_piezas} piezas")
    elif venta_a_publico is True:
        d.cumple.append("2-acceso: venta directa al público, sin pedido mínimo")
    else:
        d.dudoso.append("2-acceso: no se averiguó si se vende al público")

    # ── 3. Recurrente ───────────────────────────────────────────────────
    if descontinuado:
        d.falla.append("3-recurrencia: el fabricante ya lo descontinuó")
    elif anios_en_mercado is None:
        d.dudoso.append("3-recurrencia: no se averiguó desde cuándo se vende")
    elif anios_en_mercado >= ANIOS_MIN_RECURRENCIA:
        d.cumple.append(f"3-recurrencia: {anios_en_mercado} años en el mercado")
    else:
        d.dudoso.append(
            f"3-recurrencia: solo {anios_en_mercado} años en el mercado. "
            f"Aún no se sabe si habrá refacciones"
        )

    # ── 4. Bien valorado ────────────────────────────────────────────────
    if respaldo_tecnico is True:
        d.cumple.append("4-valoracion: respaldado por el equipo técnico del programa")
    elif recomendaciones is not None and recomendaciones > 0:
        d.cumple.append(f"4-valoracion: {recomendaciones} recomendación(es) de uso real")
    else:
        d.dudoso.append(
            "4-valoracion: sin experiencia de uso documentada. "
            "No descalifica, pero conviene no proponerlo como primera opción"
        )

    # ── 5. Surtido ──────────────────────────────────────────────────────
    if riesgo_stock is True:
        d.falla.append(
            "5-surtido: marcado sin existencias de forma recurrente. "
            "Proponerlo es proponer una espera, no un equipo"
        )
    elif riesgo_stock is False:
        d.cumple.append("5-surtido: en existencia en las últimas revisiones")
    else:
        d.dudoso.append("5-surtido: no se ha revisado la existencia")

    # ── 6. Dos caminos para comprarlo ───────────────────────────────────
    caminos = {t for t in (tipos_tienda or []) if t}
    if {"presencial", "en_linea"} <= caminos or "ambas" in caminos:
        d.cumple.append("6-caminos: se consigue presencial y en línea")
    elif caminos == {"presencial"}:
        d.dudoso.append(
            "6-caminos: solo en tienda física. Sirve a quien puede ir, "
            "no a quien está lejos de la plaza"
        )
    elif caminos == {"en_linea"}:
        d.dudoso.append(
            "6-caminos: solo en línea. Sin mostrador donde reclamar si "
            "llega mal o si falla en garantía"
        )
    else:
        d.dudoso.append("6-caminos: no se averiguó cómo se compra")

    return d
