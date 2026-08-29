import { useEffect, useState } from 'react';
import {
    IonList, IonListHeader, IonLabel, IonItem, IonNote, IonIcon,
    IonSegment, IonSegmentButton, IonChip, IonSkeletonText,
} from '@ionic/react';
import { bulbOutline, waterOutline } from 'ionicons/icons';
import { obtenerCatalogos, onCambioCatalogos } from '../utils/catalogos';
import { cultivoPorNombre } from '../utils/cultivos';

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
    grupos, metodoParcelaId, porCultivo, onCambio, metodoRiegoId, onCambiarParcela,
}) => {
    const [metodos, setMetodos] = useState(() => obtenerCatalogos().metodosRiego);
    const [cargando, setCargando] = useState(() => obtenerCatalogos().cargando);

    useEffect(() => onCambioCatalogos(({ metodosRiego, cargando: c }) => {
        setMetodos(metodosRiego);
        setCargando(c);
    }), []);

    if (cargando || !metodos.length) {
        return (
            <IonList className="alta-parcela__lista">
                <IonListHeader><IonLabel>Cómo riegas cada cultivo</IonLabel></IonListHeader>
                {grupos.map((g) => (
                    <IonItem key={g.cultivo}>
                        <IonLabel>
                            <IonSkeletonText animated style={{ width: '35%', height: 12 }} />
                            <IonSkeletonText animated style={{ width: '70%', height: 28 }} />
                        </IonLabel>
                    </IonItem>
                ))}
            </IonList>
        );
    }

    const nombreDe = (id) => metodos.find((m) => m.id === id)?.nombre ?? '—';
    const claveDe = (id) => metodos.find((m) => m.id === id)?.clave ?? null;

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
            <IonList className="alta-parcela__lista">
                <IonListHeader>
                    <IonLabel>Cómo riegas cada cultivo</IonLabel>
                </IonListHeader>
                <IonItem lines="none">
                    <IonLabel className="ion-text-wrap">
                        <IonNote>
                            Puedes regar cada cultivo distinto sin dejar de tener
                            un solo sistema: los turnos de riego no mezclan
                            método, así que la bomba entrega la presión que toca
                            en cada uno.
                            {esMixta && ' Con dos métodos el riego tarda más, porque los turnos van uno tras otro.'}
                        </IonNote>
                    </IonLabel>
                </IonItem>

                {grupos.map((g) => {
                    const cultivo = cultivoPorNombre(g.cultivo);
                    const id = cultivo?.id;
                    const elegido = porCultivo[id] ?? metodoParcelaId;
                    const sug = sugerenciaDe(g.cultivo);
                    const discrepa = sug && sug.id !== elegido;
                    return (
                        <IonItem key={g.cultivo} lines="full">
                            <IonLabel className="ion-text-wrap">
                                <h3>{g.cultivo}</h3>
                                <IonNote>
                                    {g.mecates} mecate{g.mecates === 1 ? '' : 's'}
                                    {g.areaHa != null && ` · ${g.areaHa.toFixed(3)} ha`}
                                </IonNote>
                                <IonSegment
                                    value={String(elegido ?? '')}
                                    onIonChange={(e) => onCambio(id, Number(e.detail.value))}
                                    style={{ marginTop: 8 }}
                                >
                                    {metodos.map((m) => (
                                        <IonSegmentButton key={m.id} value={String(m.id)}>
                                            <IonLabel>{m.nombre}</IonLabel>
                                        </IonSegmentButton>
                                    ))}
                                </IonSegment>
                                {discrepa && (
                                    <p style={{ marginTop: 6 }}>
                                        <IonIcon icon={bulbOutline} color="warning" />{' '}
                                        <IonNote>
                                            Le iría mejor por {sug.nombre.toLowerCase()}
                                            {sug.motivo ? `: ${sug.motivo}` : '.'}
                                        </IonNote>
                                    </p>
                                )}
                            </IonLabel>
                        </IonItem>
                    );
                })}
            </IonList>

            {/* Lo que va a quedar, de un vistazo: los mismos distintivos que
                se ven flotando sobre el mapa en el paso anterior. */}
            <IonList className="alta-parcela__lista">
                <IonListHeader><IonLabel>Así queda</IonLabel></IonListHeader>
                <IonItem lines="none">
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '6px 0' }}>
                        {grupos.map((g) => {
                            const cultivo = cultivoPorNombre(g.cultivo);
                            const elegido = porCultivo[cultivo?.id] ?? metodoParcelaId;
                            return (
                                <IonChip key={g.cultivo} outline>
                                    <IonIcon icon={waterOutline} />
                                    <IonLabel>
                                        {g.cultivo}: {nombreDe(elegido).toLowerCase()}
                                    </IonLabel>
                                </IonChip>
                            );
                        })}
                    </div>
                </IonItem>
            </IonList>
        </>
    );
};

export default PasoRiegoCultivos;
