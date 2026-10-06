/**
 * "Resumen del costo" del detalle de una parcela: lo que cuesta cada parte y
 * lo que puede costar todo.
 *
 * Con varias zonas el resumen es de UNA, y no decía cuál (reportado: "no da
 * feedback si ese costo total es de la zona 1 o de la zona 2"). Ahora lleva
 * sus propias pastillas de zona —cambian SOLO este resumen, no la pantalla
 * entera, así nada salta de sitio arriba— y al final el total de todas.
 *
 * Mientras llega el detalle de otra zona se queda el de antes, atenuado
 * (`Filtrado esperando`): sin esqueleto que encoja la página.
 */
import { useEffect, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { alertCircleOutline, cartOutline, cashOutline } from 'ionicons/icons';
import { SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import JellyRadio from './bits/JellyRadio';
import Filtrado from './Filtrado';
import { resultadoAPropuesta } from '../utils/dimensionamiento';
import { claveDeDetalle, escenarioDe, pedirDetalleZona, zonasConDatos } from '../utils/calculoZonas';

const mxn = (v) => `$${Math.round(v).toLocaleString('es-MX')}`;

export default function ResumenCosto({ p: pVista, resumen, zonaVista = null, escenario }) {
    const numeros = zonasConDatos(resumen).map((z) => z.numero);
    // La pedida aquí vale mientras arriba no se cambie de zona: entonces
    // este resumen sigue a la de arriba.
    const [pedidaDe, setPedidaDe] = useState({ vista: zonaVista, zona: null });
    const zonaPedida = pedidaDe.vista === zonaVista ? pedidaDe.zona : null;
    const zona = zonaVista == null ? null : (numeros.includes(zonaPedida) ? zonaPedida : zonaVista);
    // Los detalles de otras zonas, por la clave de su cálculo.
    const [otras, setOtras] = useState({});
    const filaZona = (resumen?.zonas ?? []).find((z) => z.numero === zona);
    const escZona = escenarioDe(filaZona, escenario);
    const clave = zona != null && zona !== zonaVista && escZona ? claveDeDetalle(resumen, zona, escZona) : null;
    useEffect(() => {
        if (!clave || otras[clave]) return undefined;
        let vivo = true;
        pedirDetalleZona(resumen, zona, escZona)
            .then((d) => { if (vivo) setOtras((o) => ({ ...o, [clave]: d?.resultado ? resultadoAPropuesta(d.resultado) : 'error' })); })
            .catch(() => { if (vivo) setOtras((o) => ({ ...o, [clave]: 'error' })); });
        return () => { vivo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `clave` resume resumen, zona y escenario
    }, [clave]);
    const pedida = clave ? otras[clave] : pVista;
    // Lo que se VE: la zona pedida si ya llegó; si no, la última que llegó.
    const [visto, setVisto] = useState({ zona: zonaVista, p: pVista });
    if (pedida && pedida !== 'error' && (visto.p !== pedida)) setVisto({ zona, p: pedida });
    const p = visto.p ?? pVista;
    const fallo = pedida === 'error';
    const compra = resumen?.compra?.[escenario] ?? resumen?.compra?.neutro ?? null;
    const t = compra?.totales;
    return (
        <>
            <SeccionTitulo>
                <Rotulo>{zona != null ? `Resumen del costo · Zona ${zona}` : 'Resumen del costo'}</Rotulo>
            </SeccionTitulo>
            {zona != null && numeros.length > 1 && (
                <div className="resumen-costo__zonas">
                    <JellyRadio
                        etiqueta="Zona del costo"
                        barge={0}
                        value={String(zona)}
                        onChange={(v) => setPedidaDe({ vista: zonaVista, zona: Number(v) })}
                        items={numeros.map((n) => ({ value: String(n), label: `Zona ${n}` }))}
                    />
                </div>
            )}
            {fallo && (
                <Renglon lines="none">
                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                    <Rotulo className="ion-text-wrap">
                        <Nota>{`No se pudo traer el costo de la Zona ${zona}. Sigue el de la Zona ${visto.zona}.`}</Nota>
                    </Rotulo>
                </Renglon>
            )}
            <Filtrado clave={String(visto.zona)} orden={numeros.map(String)} esperando={visto.zona !== zona && !fallo}>
            {/* ── El desglose, para poder SEGUIR la suma ──────
                Antes aquí sólo estaba el total. Una cifra sola
                al final de la pantalla hay que creérsela: no
                había forma de ver de dónde salía ni de
                contrastarla con las listas de arriba. Ahora
                cada parte trae su estimado, y sumados dan el
                total que va debajo.

                Las que no tienen nada que cumpla salen con su
                hueco dicho, no escondidas: son justo las que
                explican que el total se quede corto. */}
            {(p.costo?.categorias ?? [])
                .filter((c) => c.n > 0 || c.etiqueta)
                .map((c) => (
                <Renglon key={c.clave ?? c.etiqueta} lines="none"
                         className="modal-parcela__renglon-costo">
                    <Rotulo className="ion-text-wrap">
                        {c.etiqueta}
                        {c.n > 0 ? (
                            <Nota>
                                {' '}{c.unico
                                    ? 'sólo uno cumple'
                                    : `${c.n} equipos cumplen`}
                            </Nota>
                        ) : c.no_aplica ? (
                            <Nota>{zona != null ? ' No riegas así en esta zona' : ' No riegas así en esta parcela'}</Nota>
                        ) : null}
                    </Rotulo>
                    <Nota slot="end" className="mono">
                        {/* "No aplica" y no "Sin dato": una
                            parcela de puro goteo no lleva
                            aspersores, y decir "sin dato" ahí
                            hace pensar que falta algo por
                            averiguar. No falta: ese gasto no
                            existe (ver `no_aplica` en
                            selector.py). */}
                        {c.mediana_mxn != null
                            ? `$${c.mediana_mxn.toLocaleString('es-MX')}`
                            : (c.no_aplica ? 'No aplica' : 'Sin dato')}
                    </Nota>
                </Renglon>
            ))}

            <Renglon lines={p.costo ? 'full' : undefined}>
                <IonIcon slot="start" icon={cashOutline} color="success" />
                {/* "Puede costar", no "cuesta". No hay un
                    precio: hay tantos como equipos sirvan, y
                    esta cifra es el punto medio de todos. */}
                <Rotulo className="ion-text-wrap">
                    {zona != null ? `Lo que puede costar la Zona ${zona}` : 'Lo que puede costar'}
                    <Nota>
                        {' '}El precio de en medio. La mitad de los
                        equipos que cumplen cuesta menos y la otra
                        mitad cuesta más
                    </Nota>
                </Rotulo>
                <Nota slot="end" color="success" style={{ fontWeight: 700 }}>
                    ${p.costoMxn.toLocaleString('es-MX')} MXN
                </Nota>
            </Renglon>
            {/* ── Buscando bien, y a precio normal ──────────
                La cifra de arriba sale del precio de la tienda
                MÁS BARATA de cada equipo: es un piso, no lo
                que suele costar. Enseñada sola se lee como lo
                segundo, y así el estimado prometía menos de lo
                que un agricultor va a pagar si no se recorre
                todas las tiendas.

                Solo cuando difieren: si ningún equipo tiene
                más de una tienda con precio, los dos números
                son el mismo y repetirlo confundiría. */}
            {p.costoTipicoMxn != null
                && Math.round(p.costoTipicoMxn) !== Math.round(p.costoMxn) && (
                <Renglon lines="full">
                    <Rotulo className="ion-text-wrap">
                        <Nota>
                            Esa cifra supone que compras en la
                            tienda más barata de cada equipo. A
                            precio normal serían{' '}
                            <strong>
                                ${Math.round(p.costoTipicoMxn).toLocaleString('es-MX')} MXN
                            </strong>.
                        </Nota>
                    </Rotulo>
                </Renglon>
            )}
            {p.costo?.rango_bajo_mxn != null && (
                <Renglon lines="full">
                    <Rotulo className="ion-text-wrap">
                        <Nota>
                            Contando que en unas partes compres más
                            barato y en otras más caro, lo razonable
                            es esperar entre{' '}
                            <strong>${p.costo.rango_bajo_mxn.toLocaleString('es-MX')}</strong>
                            {' '}y{' '}
                            <strong>${p.costo.rango_alto_mxn.toLocaleString('es-MX')}</strong>.
                        </Nota>
                    </Rotulo>
                </Renglon>
            )}
            {/* Un total al que le falta una parte no es el costo
                del sistema. Callarlo sería enseñar una cifra que
                se queda corta sin decir en cuánto. */}
            {p.costo?.categorias_sin_datos?.length > 0 && (
                <Renglon lines="full">
                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                    <Rotulo className="ion-text-wrap">
                        <Nota>
                            En el catálogo no hay nada que cumpla
                            para{' '}
                            {p.costo.categorias_sin_datos
                                .map((x) => String(x).toLowerCase()).join(', ')}.
                            Ese gasto existe y no está sumado, así que
                            el total se queda corto.
                        </Nota>
                    </Rotulo>
                </Renglon>
            )}
            {/* Lo pone el worker cuando los precios se mueven más
                de un 15 % desde el cálculo. Ver
                tasks.py::revisar_costos_de_proyectos. */}
            {p.costo?.desviacion && (
                <Renglon lines="full">
                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                    <Rotulo className="ion-text-wrap">
                        <Nota>
                            Los precios se movieron un{' '}
                            {p.costo.desviacion.pct} % desde que se
                            calculó esto. Vuelve a calcular para tener
                            la cifra de hoy.
                        </Nota>
                    </Rotulo>
                </Renglon>
            )}
            </Filtrado>
            {/* El total de TODAS las zonas, debajo del de la zona: lo mismo que
                cierra "Lo que se compra para las N zonas". */}
            {zonaVista != null && t?.costo_total_mxn != null && (
                <Renglon lines="none" className="resumen-costo__total">
                    <IonIcon slot="start" icon={cartOutline} color="success" />
                    <Rotulo className="ion-text-wrap">
                        {`Las ${compra.zonas?.length ?? numeros.length} zonas juntas`}
                        {t.costo_rango_bajo_mxn != null && (
                            <Nota>{` Entre ${mxn(t.costo_rango_bajo_mxn)} y ${mxn(t.costo_rango_alto_mxn)}`}{t.incompleto ? '; a alguna zona le falta precio' : ''}</Nota>
                        )}
                    </Rotulo>
                    <Nota slot="end" color="success" className="mono" style={{ fontWeight: 700 }}>
                        {`${mxn(t.costo_total_mxn)} MXN`}
                    </Nota>
                </Renglon>
            )}
        </>
    );
}
