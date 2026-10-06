import { useEffect, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { Hueso } from './LoadingSkeletons';
import { alertCircleOutline, bulbOutline, waterOutline } from 'ionicons/icons';
import { obtenerCatalogos, onCambioCatalogos } from '../utils/catalogos';
import { cultivoPorNombre } from '../utils/cultivos';
import Pastilla from './bits/Pastilla';
import { GrupoRadio, OpcionRadio } from './bits/JellyRadio';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import { textoArea } from '../utils/mecates';

/**
 * Con qué se riega cada cultivo — ANTES de dimensionar, no después.
 *
 * ── Por qué va en el alta ───────────────────────────────────────────────
 *
 * Esto vivía solo en el detalle de la parcela, y no tenía sentido: el
 * método de riego es una ENTRADA del cálculo —de él salen la presión, los
 * emisores y la mitad del presupuesto—, así que preguntarlo después de
 * dimensionar obliga a dimensionar dos veces. Y peor: quien no abriera el
 * detalle nunca se enteraba de que se podía.
 *
 * Va justo después de repartir los mecates porque es cuando la pregunta se
 * puede hacer: hasta entonces no se sabe qué cultivos hay.
 *
 * ── Un solo sistema, aunque haya dos métodos ────────────────────────────
 *
 * La parcela sigue teniendo una bomba y un arreglo. Lo que lo hace posible
 * es que los sectores no mezclan método: cada uno riega en su turno, así
 * que la bomba —dimensionada a la presión mayor— cubre cada turno sin
 * reguladores. Se paga en tiempo, no en piezas.
 */
const PasoRiegoCultivos = ({
    grupos, metodoParcelaId, porCultivo, onCambio,
}) => {
    const [metodos, setMetodos] = useState(() => obtenerCatalogos().metodosRiego);
    const [cargando, setCargando] = useState(() => obtenerCatalogos().cargando);
    const [noDisponibles, setNoDisponibles] = useState(() => obtenerCatalogos().metodosNoDisponibles ?? []);

    useEffect(() => onCambioCatalogos(({ metodosRiego, metodosNoDisponibles, cargando: c }) => {
        setMetodos(metodosRiego);
        setNoDisponibles(metodosNoDisponibles ?? []);
        setCargando(c);
    }), []);

    if (cargando || !metodos.length) {
        return (
            <Seccion className="alta-parcela__lista">
                <SeccionTitulo><Rotulo>Cómo riegas cada cultivo</Rotulo></SeccionTitulo>
                {grupos.map((g) => (
                    <Renglon key={g.cultivo}>
                        <span className="esqueleto__textos">
                            <Hueso ancho="35%" alto={12} />
                            <Hueso ancho="70%" alto={28} radio={8} />
                        </span>
                    </Renglon>
                ))}
            </Seccion>
        );
    }

    const nombreDe = (id) => metodos.find((m) => m.id === id)?.nombre ?? 'Sin método';

    // Qué método le CONVIENE a cada cultivo, del catálogo. Solo para
    // avisar; no decide nada y calla cuando no se sabe.
    const sugerenciaDe = (nombreCultivo) => {
        const c = cultivoPorNombre(nombreCultivo);
        if (!c?.metodo_riego_sugerido_id) return null;
        return {
            id: c.metodo_riego_sugerido_id,
            nombre: nombreDe(c.metodo_riego_sugerido_id),
            motivo: c.motivo_metodo_riego,
        };
    };

    const usados = new Set(grupos.map((g) => {
        const c = cultivoPorNombre(g.cultivo);
        return porCultivo[c?.id] ?? metodoParcelaId;
    }));
    const esMixta = usados.size > 1;

    return (
        <>
            <Seccion className="alta-parcela__lista">
                <SeccionTitulo>
                    <Rotulo>Cómo riegas cada cultivo</Rotulo>
                </SeccionTitulo>
                <Renglon lines="none">
                    <Rotulo className="ion-text-wrap">
                        <Nota>
                            Puedes regar cada cultivo distinto sin dejar de tener
                            un solo sistema: los turnos de riego no mezclan
                            método, así que la bomba entrega la presión que toca
                            en cada uno.
                            {esMixta && ' Con dos métodos el riego tarda más, porque los turnos van uno tras otro.'}
                        </Nota>
                    </Rotulo>
                </Renglon>
                {/* Un método que el cálculo sabe usar y hoy no se ofrece:
                    se dice, con el arreglo, en vez de esconderlo. */}
                {noDisponibles.map((m) => (
                    <Renglon key={m.clave} lines="none">
                        <IonIcon slot="start" icon={alertCircleOutline} color="warning" aria-hidden="true" />
                        <Rotulo className="ion-text-wrap">
                            <Nota>
                                {`«${m.nombre}» no se puede elegir ahora: está ${m.motivo} en el catálogo. `}
                                {m.motivo === 'en la papelera'
                                    ? 'Quien administra puede restaurarlo y activarlo en Catálogo → Métodos de riego.'
                                    : 'Quien administra puede activarlo en Catálogo → Métodos de riego.'}
                            </Nota>
                        </Rotulo>
                    </Renglon>
                ))}

                {grupos.map((g) => {
                    const cultivo = cultivoPorNombre(g.cultivo);
                    const id = cultivo?.id;
                    const elegido = porCultivo[id] ?? metodoParcelaId;
                    const sug = sugerenciaDe(g.cultivo);
                    const discrepa = sug && sug.id !== elegido;
                    return (
                        <Renglon key={g.cultivo} lines="full">
                            <Rotulo className="ion-text-wrap">
                                <h3>{g.cultivo}</h3>
                                <Nota>
                                    {g.mecates} mecate{g.mecates === 1 ? '' : 's'}
                                    {g.areaHa != null && `, ${textoArea(g.areaHa * 10000)}`}
                                </Nota>
                                {/* Sin método elegido todavía, el valor es '' y no se
                                    marca ninguna casilla. */}
                                <div style={{ marginTop: 8 }}>
                                    <GrupoRadio
                                        aria-label={`Método de riego de ${g.nombre ?? 'este cultivo'}`}
                                        value={String(elegido ?? '')}
                                        onIonChange={(e) => onCambio(id, Number(e.detail.value))}
                                    >
                                        {metodos.map((m) => (
                                            <OpcionRadio key={m.id} value={String(m.id)}>{m.nombre}</OpcionRadio>
                                        ))}
                                    </GrupoRadio>
                                </div>
                                {elegido == null && (
                                    <p style={{ marginTop: 6 }}>
                                        <IonIcon icon={alertCircleOutline} color="warning" aria-hidden="true" />{' '}
                                        <Nota color="warning">Falta elegir cómo se riega (obligatorio).</Nota>
                                    </p>
                                )}
                                {discrepa && (
                                    <p style={{ marginTop: 6 }}>
                                        <IonIcon icon={bulbOutline} color="warning" />{' '}
                                        <Nota>
                                            Le iría mejor por {sug.nombre.toLowerCase()}
                                            {sug.motivo ? `: ${sug.motivo}` : '.'}
                                        </Nota>
                                    </p>
                                )}
                            </Rotulo>
                        </Renglon>
                    );
                })}
            </Seccion>

            {/* Lo que va a quedar, de un vistazo: los mismos distintivos que
                se ven flotando sobre el mapa en el paso anterior. */}
            <Seccion className="alta-parcela__lista">
                <SeccionTitulo><Rotulo>Así queda</Rotulo></SeccionTitulo>
                <Renglon lines="none">
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '6px 0' }}>
                        {grupos.map((g) => {
                            const cultivo = cultivoPorNombre(g.cultivo);
                            const elegido = porCultivo[cultivo?.id] ?? metodoParcelaId;
                            return (
                                <Pastilla key={g.cultivo}>
                                    <IonIcon icon={waterOutline} />
                                    {g.cultivo}: {nombreDe(elegido).toLowerCase()}
                                </Pastilla>
                            );
                        })}
                    </div>
                </Renglon>
            </Seccion>
        </>
    );
};

export default PasoRiegoCultivos;
