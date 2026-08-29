import { useEffect, useState } from 'react';
import {
    IonList, IonListHeader, IonLabel, IonItem, IonInput, IonNote,
    IonIcon, IonButton, IonSpinner, IonText,
} from '@ionic/react';
import { waterOutline, resizeOutline, informationCircleOutline } from 'ionicons/icons';
import { avisoOk, avisoError } from '../utils/avisos';
import { actualizarParcelaTrazada } from '../utils/parcelasGuardadas';

/**
 * Las dos medidas que más mueven el presupuesto — y que nadie podía capturar.
 *
 * ── Qué son y por qué se piden ──────────────────────────────────────────────
 * En riego por goteo no se moja toda la superficie: se moja una franja a lo
 * largo de cada cinta y entre banda y banda el suelo queda seco. La planta
 * solo evapotranspira de lo mojado, así que la demanda real es una FRACCIÓN
 * de la que da el balance de superficie completa:
 *
 *     fracción mojada = ancho de la banda húmeda ÷ separación entre cintas
 *
 * Las dos se miden con una cinta métrica en la parcela. Y el efecto no es
 * menor — medido para media hectárea en goteo:
 *
 *     sin medir   1.000   22.74 m³/día   5 paneles   $43,443
 *     1.20 m      0.333    7.58 m³/día   2 paneles   $22,503
 *     0.75 m      0.533   12.13 m³/día   4 paneles   $35,232
 *
 * Dos números y una cinta métrica mueven el presupuesto a la mitad. Por eso
 * mientras no haya medida se dice, en vez de dejar correr un supuesto callado:
 * un aviso que no se puede quitar hasta que alguien vaya y mida.
 *
 * ── Por qué no hay valor por omisión en los campos ──────────────────────────
 * Vacío significa «no medido», y el motor lo trata así (reposición sobre la
 * superficie entera). Poner 0.75 de arranque convertiría un supuesto en un
 * dato capturado sin que nadie hubiera ido a la parcela — que es exactamente
 * el problema que estos campos existen para resolver.
 */

/** Lo que el motor calcularía con estas dos medidas. Es la misma división
 *  que hace `desde_parcela.fraccion_mojada`, acotada igual. */
function fraccionMojada(separacion, ancho) {
    const s = Number(separacion);
    const a = Number(ancho);
    if (!(s > 0) || !(a > 0)) return null;
    return Math.min(Math.max(a / s, 0.2), 1);
}

const RiegoMedidoPanel = ({ parcela, onGuardado }) => {
    const [separacion, setSeparacion] = useState('');
    const [ancho, setAncho] = useState('');
    const [guardando, setGuardando] = useState(false);

    // Se recarga cuando cambia la parcela: el modal se reutiliza entre
    // parcelas distintas y sin esto quedarían los valores de la anterior.
    useEffect(() => {
        setSeparacion(parcela?.separacion_cintas_m ?? '');
        setAncho(parcela?.ancho_mojado_m ?? '');
    }, [parcela?.id, parcela?.separacion_cintas_m, parcela?.ancho_mojado_m]);

    // Solo aplica al goteo: en aspersión no hay bandas, se moja todo.
    const esGoteo = (parcela?.metodo_riego ?? '').toLowerCase().includes('goteo');
    if (!esGoteo) return null;

    const fw = fraccionMojada(separacion, ancho);
    const yaMedida = parcela?.separacion_cintas_m != null
        && parcela?.ancho_mojado_m != null;
    const cambio = String(separacion) !== String(parcela?.separacion_cintas_m ?? '')
        || String(ancho) !== String(parcela?.ancho_mojado_m ?? '');

    const guardar = async () => {
        setGuardando(true);
        try {
            const idNumerico = Number(String(parcela.id).split('-').pop());
            await actualizarParcelaTrazada(idNumerico, {
                // Vaciar un campo es borrar la medida, no mandar cero.
                separacion_cintas_m: separacion === '' ? null : Number(separacion),
                ancho_mojado_m: ancho === '' ? null : Number(ancho),
            });
            avisoOk('Medidas del riego guardadas');
            onGuardado?.();
        } catch (e) {
            avisoError(e.message || 'No se pudieron guardar las medidas');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <IonList inset>
            <IonListHeader>
                <IonLabel>Riego por goteo</IonLabel>
            </IonListHeader>

            {!yaMedida && (
                <IonItem lines="none">
                    <IonIcon slot="start" icon={informationCircleOutline} color="warning" />
                    <IonLabel className="ion-text-wrap">
                        <p>
                            Sin estas dos medidas el cálculo supone que se riega
                            toda la superficie. Medirlas puede bajar la propuesta
                            a la mitad.
                        </p>
                    </IonLabel>
                </IonItem>
            )}

            <IonItem>
                <IonIcon slot="start" icon={resizeOutline} color="primary" />
                <IonInput
                    type="number"
                    inputmode="decimal"
                    label="Separación entre cintas"
                    labelPlacement="stacked"
                    placeholder="sin medir"
                    helperText="Metros de una cinta a la siguiente."
                    value={separacion}
                    onIonInput={(e) => setSeparacion(e.detail.value)}
                />
                <IonNote slot="end">m</IonNote>
            </IonItem>

            <IonItem>
                <IonIcon slot="start" icon={waterOutline} color="primary" />
                <IonInput
                    type="number"
                    inputmode="decimal"
                    label="Ancho de la banda húmeda"
                    labelPlacement="stacked"
                    placeholder="sin medir"
                    helperText="Lo que se moja a cada lado de la cinta, sumado."
                    value={ancho}
                    onIonInput={(e) => setAncho(e.detail.value)}
                />
                <IonNote slot="end">m</IonNote>
            </IonItem>

            {fw != null && (
                <IonItem lines="none">
                    <IonLabel>Superficie que se moja</IonLabel>
                    <IonNote slot="end">
                        <IonText color="success">{(fw * 100).toFixed(0)} %</IonText>
                    </IonNote>
                </IonItem>
            )}

            {cambio && (
                <IonItem lines="none">
                    <IonButton
                        expand="block"
                        onClick={guardar}
                        disabled={guardando}
                    >
                        {guardando
                            ? <IonSpinner name="dots" />
                            : 'Guardar medidas y volver a dimensionar'}
                    </IonButton>
                </IonItem>
            )}
        </IonList>
    );
};

export default RiegoMedidoPanel;
